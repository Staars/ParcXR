#include "anatomy.hpp"
#include "sharks.hpp"

#include <fstream>
#include <iostream>
#include <stdexcept>

using namespace questxhr;
using namespace questxhr::sharks;

namespace {
void check(bool valid, const char* message) {
    if (!valid) throw std::runtime_error(message);
}

Controls touch() {
    Controls c;
    c.head = {0,1.65f,0};
    c.left = {{-.23f,1.2f,0},{0,0,-1},up,true};
    c.right = {{.23f,1.2f,0},{0,0,-1},up,true};
    return c;
}

void run(Sandbox& game, const Controls& c, double seconds, int hz=90) {
    for (;seconds>1e-8; seconds-=1./hz) game.advance(std::min(seconds,1./hz),c);
}
int alive(const Sandbox& game) {
    return std::count_if(game.divers().begin(),game.divers().end(),[](const auto& d){ return d.hp>0; });
}
void cycle(Sandbox& game, Controls c) {
    c.cycle = true;
    game.advance(0,c);
}
void attack(Sandbox& game, Controls c, Vec3 point) {
    c.left.direction = unit(point-c.left.origin);
    c.command = 1;
    game.advance(0,c);
    c.command = 0;
    run(game,c,.1);
    c.command = 1;
    game.advance(0,c);
    check(game.cues()&Sandbox::rush,"missing dash cue");
}
void shoot(Sandbox& game, Controls c) {
    const auto& d = game.divers()[0];
    const float eta = (length(d.position()-c.right.origin)-.13f)/9;
    c.right.direction = unit(d.position(eta)-c.right.origin-up*.058f);
    c.fire = 1;
    game.advance(0,c);
    c.fire = 0;
    run(game,c,.51);
}

void models(Assets& assets, const Geometry& geometry) {
    check(std::abs(assets.contact-.4f)<1e-5f,"contact");
    for (int i=0; i<6; ++i) {
        const auto& rig = assets.rigs[i];
        check(geometry.ranges[i].count>40000,"missing GLB triangles");
        if (i<3) check(geometry.jpeg[i].at(0)==255 && rig.bitePoint.x>.6f,"missing skin or jaw");
        std::array<Matrix,16> a,b;
        rig.sample(a,swim,0,0);
        rig.sample(b,swim,rig.clips[swim].duration*.29f,.5f);
        float shift = 0;
        for (size_t j=0; j<rig.joints.size(); ++j) {
            Vec3 v{.3f,.3f,.3f};
            shift += length(transform(a[j],v)-transform(b[j],v));
        }
        check(shift>.1f,"static rig");
    }
    for (const auto& s : assets.sounds) check(s.size()>10000,"PCM effects");
    const auto jaws = assets.anatomy(white);
    check(length(jaws.jaw-greatWhite.jaw)<.001f && std::abs(jaws.dash-greatWhite.dash)<1e-4f &&
          std::abs(jaws.bite-greatWhite.bite)<1e-4f && std::abs(jaws.contact-greatWhite.contact)<1e-4f &&
          length(assets.muzzle-pistolMuzzle)<1e-4f,"update shared/anatomy.hpp");
    check(assets.muzzle.x>.08f && assets.offset[disc+9].y>assets.offset[disc].y,"pistol rig");
}

const Matrix& drawn(const Frame& f, int model) {
    for (auto draw : f.draws) if (draw.model==model) return f.palette.at(draw.first).world;
    throw std::runtime_error("expected model missing");
}

void presentation(const Assets& assets) {
    Sandbox game(assets,11);
    auto c = touch();
    Frame frame;
    game.advance(0,c);
    game.draw(frame);
    for (int model : {white,bull,hammer,kelp,amphora,shell,lid,acrylic}) drawn(frame,model);
    for (int i=0; i<10; ++i) drawn(frame,disc+i);
    Vec3 bottom = transform(drawn(frame,disc),{});
    Vec3 muzzle = transform(drawn(frame,shell),assets.muzzle);
    auto guides = [&] {
        return std::find_if(frame.draws.begin(),frame.draws.end(),[](auto d){ return d.model==guide; });
    };
    auto lines = guides();
    check(lines!=frame.draws.end() && lines->instances==2,"two tracked aim lines");
    const auto& left = frame.palette.at(lines->first).world;
    const auto& right = frame.palette.at(lines->first+1).world;
    check(length(transform(left,{0,1,0})-(c.left.origin+c.left.direction*2.6f))<.0001f,"swim endpoint");
    check(length(transform(right,{0,-1,0})-muzzle)<.0001f,"guide muzzle");
    check(dot(unit(transform(right,{0,1,0},0)),c.right.direction)>.999f,"disc aim");
    c.fire = 1;
    game.advance(0,c);
    game.draw(frame);
    check(length(transform(drawn(frame,disc),{})-muzzle)<.0001f,"bottom disc muzzle position");
    c.fire = 0;
    run(game,c,.16);
    game.draw(frame);
    check(length(transform(drawn(frame,disc+1),{})-bottom)<.0001f,"stack did not drop");
    c.squeeze = 1;
    game.advance(0,c);
    run(game,c,.4);
    game.draw(frame);
    check(guides()!=frame.draws.end() && guides()->instances==1,"hide reload guide");
    auto x = [](const Matrix& m){ return transform(m,{1,0,0},0); };
    check(std::abs(dot(x(drawn(frame,lid)),x(drawn(frame,shell)))-std::cos(1.94f))<.001f,"hinge angle");
    run(game,c,.6);
    game.draw(frame);
    check(dot(x(drawn(frame,lid)),x(drawn(frame,shell)))>.999f,"lid failed to close");
    check(frame.draws.back().model==acrylic,"tube drawn before contents");
    game.suspend();
    game.draw(frame);
    check(guides()==frame.draws.end(),"stale aim lines");
}

void controls(const Assets& assets) {
    auto c = touch();
    Sandbox game(assets,4);
    game.advance(0,c);
    auto initial = game.sharks();
    run(game,c,1);
    for (int i=0; i<3; ++i) check(length(initial[i].at-game.sharks()[i].at)>.4f,"idle swimmer stopped");
    for (int i=1; i<=3; ++i) {
        cycle(game,c);
        check(game.selected()==i%3,"Y order");
    }
    c.command = c.fire = 1;
    game.advance(0,c);
    c.left.direction = {1,0,0};
    run(game,c,.21);
    check(game.sharks()[0].path.duration==0,"premature single");
    run(game,c,.13);
    const auto& path = game.sharks()[0].path;
    check(path.duration>0 && !path.attack && length(path.d-Vec3{-.23f,1.2f,-2.6f})<.001f,"single aim snapshot");
    check(game.pistol().count==9,"held trigger repeated");
    c.squeeze = 1;
    game.advance(0,c);
    c.fire = 0;
    run(game,c,.4);
    c.fire = 1;
    game.advance(0,c);
    check(game.pistol().count==9 && game.pistol().reload>0,"partial reload lockout");
    run(game,c,.7);
    check(game.pistol().count==10 && game.pistol().reload<0,"top up");
    game.suspend();
    check(!game.pistol().visible,"stale held pistol");
    game.advance(0,c);
    check(game.pistol().count==10,"held on recovery");
    c.squeeze = c.command = 0;
    for (int i=0; i<11; ++i) {
        c.fire = 0;
        game.advance(.04,c);
        c.fire = 1;
        game.advance(.04,c);
    }
    check(game.pistol().count==0,"magazine capacity");
    Frame f;
    game.draw(f);
    check(std::any_of(f.draws.begin(),f.draws.end(),[](auto d){ return d.model==quad && d.instances>12; }),
          "missing wake");
    c.squeeze = 1;
    run(game,c,1.8);
    check(game.pistol().count==10 && game.pistol().reload<0,"full reload");
    c.right.tracked = false;
    game.advance(.01,c);
    game.draw(f);
    check(std::none_of(f.draws.begin(),f.draws.end(),[](auto d){ return d.model==shell; }),"lost right pose");
    game.reset();
    c = touch();
    game.advance(0,c);
    check(game.caught()==0 && alive(game)==1,"stage reset");
    c.command = 1;
    game.advance(0,c);
    c.left.tracked = false;
    run(game,c,.5);
    check(!game.sharks()[0].path.duration,"lost command executed");
}

void hunt(const Assets& assets, int hz) {
    Controls c = touch();
    bool seen[3]{};
    for (unsigned seed=0; seed<100; ++seed) {
        Sandbox game(assets,seed);
        game.advance(0,c);
        auto& d = game.divers()[0];
        auto kind = d.model-scuba;
        if (seen[kind]) continue;
        seen[kind] = true;
        for (int i=0; i<4; ++i) {
            shoot(game,c);
            check(d.hp==(kind && i<2 ? 2 : 1) && game.caught()==0,"disc damage or nonlethal floor");
            if (kind) check(d.hits==std::min(i+1,3),"swept hits");
        }
        for (int i=0; i<kind; ++i) cycle(game,c);
        attack(game,c,d.position());
        check(game.sharks()[kind].path.attack,"selected shark dash");
        run(game,c,1.68,hz);
        check(game.caught()==0,"early kill");
        run(game,c,.021,hz);
        Frame f;
        game.draw(f);
        const Vec3 jaw = transform(drawn(f,kind),assets.rigs[kind].bitePoint);
        check(length(jaw-d.position())<.025f,"drawn jaw misses moving chest");
        check(game.caught()==1 && !d.hp,"moving jaw contact");
        check(std::any_of(f.draws.begin(),f.draws.end(),[](auto p){return p.model==quad && p.instances>=30;}),
              "catch cloud missing");
        run(game,c,.7,hz);
        check(!game.sharks()[kind].path.attack && game.caught()==1,"recovery and single contact");
        if (kind) {
            Sandbox fresh(assets,seed);
            fresh.advance(0,c);
            auto& target = fresh.divers()[0];
            attack(fresh,c,target.position());
            run(fresh,c,2.4,hz);
            check(target.hp==1 && fresh.caught()==0,"intact armor");
            attack(fresh,c,target.position());
            run(fresh,c,1.8,hz);
            check(!target.hp && fresh.caught()==1,"second bite");
        }
    }
    check(seen[0] && seen[1] && seen[2],"random variants");
    Sandbox game(assets,7);
    game.advance(0,c);
    attack(game,c,{0,1,3});
    run(game,c,4.89,hz);
    check(alive(game)==1 && !game.caught(),"miss or early spawn");
    run(game,c,.01,hz);
    check(alive(game)==2,"five second tick");
    run(game,c,102,hz);
    check(alive(game)==capacity,"spawn cap");
    Frame frame;
    game.draw(frame);
    check(frame.palette.size()<maxBones,"palette budget");
    for (const auto& bone : frame.palette) check(std::isfinite(length(transform(bone.world,{}))),"invalid matrix");
    for (const auto& s : game.sharks()) check(length(s.at-c.head)<4 && s.at.y>.35f,"orbit drift");
}
}  // namespace

int main(int argc, char** argv) try {
    check(argc==2,"pack path");
    std::ifstream in(argv[1],std::ios::binary);
    std::vector<uint8_t> bytes(std::istreambuf_iterator<char>(in),{});
    Assets assets;
    auto geometry = assets.load(bytes);
    models(assets,geometry);
    presentation(assets);
    controls(assets);
    hunt(assets,30);
    hunt(assets,90);
    bytes.pop_back();
    bool rejected = false;
    try { assets.load(bytes); } catch (const std::runtime_error&) { rejected = true; }
    check(rejected,"truncated pack accepted");
    std::cout << "Sharks sandbox checks passed\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
