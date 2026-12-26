#include "sharks.hpp"

namespace questxhr::sharks {

Hud Sandbox::hud() const {
    static constexpr const char* names[]{"GREAT WHITE","BULL","HAMMERHEAD"};
    Hud hud;
    hud.style = Hud::Style::ocean;
    hud.title = std::string(names[selected_])+"   /   "+std::to_string(caught_)+" CAUGHT   /   "+
        (pistol_.reload>=0 ? "RELOADING" : std::to_string(pistol_.count)+" DISCS");
    return hud;
}

void Sandbox::draw(Frame& f) const {
    f.draws.clear();
    f.palette.clear();
    f.eye = head_;
    f.time = float(elapsed_);
    if (!started_) return;
    auto rigid = [&](int model, const Matrix& m, Color tint = whiteInk) {
        if (!f.draws.empty() && f.draws.back().model==model) ++f.draws.back().instances;
        else f.draws.push_back({model,uint32_t(f.palette.size()),1});
        f.palette.push_back({m,tint});
    };
    auto skin = [&](int model, Matrix world, Motion motion, float t, float bend, float flash, float swimTime) {
        std::array<Matrix,16> pose;
        const auto& rig = assets_.rigs[model];
        rig.sample(pose,motion,t,bend,swimTime);
        f.draws.push_back({model,uint32_t(f.palette.size()),1});
        for (size_t j=0; j<rig.joints.size(); ++j)
            f.palette.push_back({world*pose[j],{1+flash*3,1+flash,1,1}});
    };
    for (int i=0; i<3; ++i) {
        const auto& s = sharks_[i];
        Motion motion = swim;
        float t = s.clock;
        if (s.path.attack) {
            float run = assets_.rigs[i].clips[dash].duration;
            motion = s.path.age<run ? dash : bite;
            t = motion==dash ? s.path.age : s.path.age-run;
        }
        skin(i,s.world(),motion,t,s.bend,0,s.clock);
    }
    for (const auto& d : divers_) if (d.hp) {
        Matrix m = facing(d.position(),d.heading())*pitch(.16f*d.flash)*scale(animalScale);
        skin(d.model,m,swim,d.age+d.phase,0,d.flash,0);
    }
    for (int i=0; i<11; ++i) {
        float a = i*2.4f, radius = 1.27f+.49f*(i%5);
        Vec3 at = floor_+Vec3{std::cos(a),0,std::sin(a)}*radius;
        rigid(kelp,translation(at)*yaw(a)*scale(.62f+.14f*(i%4)));
        if (i%4==0) rigid(amphora,translation(at+Vec3{.23f,0,.09f})*scale(.77f+.08f*i));
    }

    const auto& p = pistol_;
    if (p.visible) {
        Matrix grip = p.held();
        rigid(shell,grip);
        float hinge = 1.94f*(smooth(.07f,.38f,p.reload)-smooth(p.lastDrop(),p.lastDrop()+.26f,p.reload));
        rigid(lid,grip*translation(assets_.offset[lid])*pitch(hinge));
        float spacing = assets_.offset[disc+1].y-assets_.offset[disc].y;
        for (int i=0; i<10; ++i) {
            Vec3 slot = assets_.offset[disc+i]+up*(spacing*p.drop*(2-p.drop));
            float size = 1;
            if (i>=p.count) {
                float t = std::clamp((p.reload-.38f-(i-p.firstEmpty)*.072f)/.23f,0.f,1.f);
                if (p.reload<0 || t<=0) continue;
                float above = assets_.offset[disc].y+16*spacing;
                slot.y = above+(slot.y-above)*t*(.35f+.65f*t);
                size = smooth(0,.22f,t);
            }
            rigid(disc+(p.bottom+i)%10,grip*translation(slot)*scale(size));
        }
    }
    for (const auto& s : p.shots) if (s.live) {
        rigid(s.model,s.start*translation({shotSpeed*s.age,0,0})*roll(.24f*std::sin(s.age*22))*
            yaw(35*s.age)*scale(1+smooth(0,.4f,s.age)),{1.35f,1.35f,1.35f,1});
    }

    // Face each thin ribbon toward the viewer while keeping its axis on the shot or command ray.
    auto ray = [&](Vec3 origin, Vec3 dir, float distance, Color color) {
        if (distance<=.01f) return;
        Vec3 side = unit(cross(dir,head_-origin),unit(cross(dir,up)));
        Vec3 half = dir*(distance*.5f);
        rigid(guide,basis(origin+half,side*.003f,half,cross(side,dir)),color);
    };
    if (leftAim_.tracked)
        ray(leftAim_.origin,leftAim_.direction,moveDepth(leftAim_),{.22f,1,.92f,.65f});
    if (p.visible && p.reload<0)
        ray(transform(p.grip,assets_.muzzle),transform(p.grip,{1,0,0},0),4.f,{1,.48f,1,.65f});

    // All translucent billboards share a single indexed instanced draw.
    auto sprite = [&](Vec3 at, float width, float height, Color ink) {
        Vec3 z = unit(head_-at), x = unit(cross(up,z));
        rigid(quad,basis(at,x*width,cross(z,x)*height,z),ink);
    };
    for (const auto& d : divers_) if (d.hp && d.model!=scuba) {
        Vec3 at = d.position()+up*.28f;
        Vec3 side = unit(cross(up,head_-at));
        for (int j=0; j<2; ++j) {
            Color c = j>=d.hp ? Color{.07f,.09f,.12f,1} : d.hp==1 ? Color{1,.38f,.06f,1} :
                d.model==dpv ? Color{.1f,.91f,.8f,1} : Color{1,.65f,.18f,1};
            for (int k=0; k<3; ++k) c[k] += d.flash;
            sprite(at+side*(j ? .057f : -.057f),.048f,.014f,c);
        }
        if (d.hp==2) for (int j=0; j<d.hits; ++j)
            sprite(at+side*(.04f*(j-1))-up*.041f,.012f,.008f,whiteInk);
    }
    for (size_t i=0; i<wisps_.size(); ++i) {
        const auto& w = wisps_[i];
        if (w.age>=w.life) continue;
        float seed = i*2.39996f, t = w.age;
        float spread = w.cloud ? .46f*(1-std::exp(-t*1.65f)) : .024f+.019f*t;
        Vec3 at = w.at+Vec3{std::cos(seed+t*.3f),std::sin(seed*1.7f),std::sin(seed)}*spread+
                  Vec3{-.035f,.055f,0}*t;
        float size = w.cloud ? .105f+.1f*t : .036f+.029f*t;
        sprite(at,size,size,{.56f,.008f,.034f,.57f*(1-smooth(.2f,w.life,t))});
    }
    for (const auto& s : p.shots) if (s.live) {
        // Two irregular counter-rotating filaments expand and break up behind the rim.
        for (int i=1; i<=24; ++i) {
            float u = i/24.f, behind = u*.56f;
            if (behind>s.age*shotSpeed) break;
            for (float sign : {-1.f,1.f}) {
                float a = sign*(u*11-s.age*17)+.52f*std::sin(u*23+s.age*13);
                float r = (.013f+u*.046f)*sign;
                Vec3 at = transform(s.start,{s.age*shotSpeed-behind,r*std::sin(a)+.019f*u,r*std::cos(a)});
                float size = .016f+.017f*u;
                sprite(at,size,size,{.42f,.9f,1,.28f*(1-u)});
            }
        }
    }
    if (p.visible) rigid(acrylic,p.held()*translation(assets_.offset[acrylic]));
}
}  // namespace questxhr::sharks
