#include "sharks.hpp"

namespace questxhr::sharks {
namespace {
constexpr float orbit[] = {2.35f,1.8f,2.85f};
float angle(Vec3 v) { return std::atan2(-v.z,v.x); }
float wrap(float a) { return std::remainder(a,2*pi); }
Vec3 direction(float a) { return {std::cos(a),0,-std::sin(a)}; }

// Intersect a finite ray with each diver's body capsule. The cross product
// solution covers the cylinder, including end-on views via the two caps.
int nearest(const std::array<Diver,capacity>& divers, Vec3 origin, Vec3 ray, float reach, float radius) {
    int result = -1;
    for (int i=0; i<capacity; ++i) {
        const auto& d = divers[i];
        if (!d.hp) continue;
        const Vec3 axis = d.heading(), delta = d.position()-origin;
        const float lo = -1.38f*animalScale, hi = (d.model==dpv ? 1.18f : .45f)*animalScale;
        auto hit = [&](Vec3 center, Vec3 velocity, bool cylinder) {
            float a = dot(velocity,velocity), b = dot(center,velocity), c = dot(center,center)-radius*radius;
            if (a<1e-7f || b*b<a*c) return;
            float t = c<=0 ? 0 : (b-std::sqrt(b*b-a*c))/a;
            if (t<0 || t>reach) return;
            float along = dot(ray*t-delta,axis);
            if (cylinder && (along<lo || along>hi)) return;
            result = i;
            reach = t;
        };
        hit(delta+axis*lo,ray,false);
        hit(delta+axis*hi,ray,false);
        hit(cross(delta,axis),cross(ray,axis),true);
    }
    return result;
}
}  // namespace

Vec3 Diver::position(float after) const {
    float a = angle+speed*(age+after);
    return center + direction(a)*radius + up*(height+.105f*std::sin(3*a+phase));
}
Vec3 Diver::heading() const {
    float a = angle+speed*age;
    return unit((direction(a+pi/2)*radius + up*(.315f*std::cos(3*a+phase)))*(speed<0 ? -1.f : 1.f));
}
Matrix Shark::world() const {
    return translation(at)*questxhr::yaw(yaw)*pitch(tilt)*roll(bank)*scale(animalScale);
}
Vec3 Shot::position() const { return transform(start,{age*shotSpeed,0,0}); }
Matrix Pistol::held() const {
    float turn = smooth(0,.32f,reload)-smooth(lastDrop()+.04f,lastDrop()+.35f,reload);
    return grip*roll(-turn*.85f)*pitch(.055f*std::sin(pi*drop));
}

void Sandbox::spawn() {
    for (auto& d : divers_) {
        if (d.hp) continue;
        auto range = [&](float a, float b) { return std::uniform_real_distribution<float>(a,b)(random_); };
        d = {};
        d.model = std::uniform_int_distribution<int>(scuba,dpv)(random_);
        d.hp = d.model==scuba ? 1 : 2;
        d.radius = range(2.15f,3.8f);
        d.angle = angle(forward_)+range(-.63f,.63f);
        d.speed = (d.model==dpv ? .4f : .2f)*(range(-1,1)>0 ? 1 : -1);
        d.phase = range(0,2*pi);
        d.height = range(.61f,std::max(1.2f,head_.y+.25f));
        d.center = flat(head_);
        return;
    }
}

bool Sandbox::Trigger::pressed(float value, bool tracked) {
    if (!tracked) ready = false;
    else if (value<.25f) ready = true;
    else if (value>.68f && ready) {
        ready = false;
        return true;
    }
    return false;
}

void Sandbox::suspend() {
    command_ = fire_ = reload_ = {};
    pending_ = 0;
    leftAim_ = {};
    pistol_.visible = false;
    cues_ = 0;
}
void Sandbox::reset() {
    suspend();
    started_ = false;
    elapsed_ = spawnTime_ = traceTime_ = 0;
    selected_ = caught_ = 0;
    divers_ = {};
    for (auto& w : wisps_) w = {};
    sharks_ = {};
    pistol_ = {};
}

void Sandbox::advance(double seconds, const Controls& input) {
    cues_ = 0;
    leftAim_ = input.left;
    head_ = input.head;
    forward_ = unit(flat(input.forward),forward_);
    if (!started_) {
        started_ = true;
        floor_ = flat(head_);
        for (int i=0; i<3; ++i) {
            auto& s = sharks_[i];
            float a = angle(forward_)+(i-1)*1.12f;
            s.at = floor_+direction(a)*orbit[i]+up*(.8f+i*.32f);
            s.yaw = a+(i==bull ? -1 : 1)*pi/2;
            s.clock = i*.69f;
        }
        spawn();
    }

    if (!input.left.tracked || input.cycle) pending_ = 0;
    // Substep for swept hits and contact timing. Never catch up a suspended session.
    double left = std::clamp(seconds,0.,.25);
    while (left>1e-10) {
        double step = std::min(left,1./120);
        elapsed_ += step;
        spawnTime_ += step;
        tick(float(step));
        if (spawnTime_>=5-1e-9) {
            spawnTime_ -= 5;
            spawn();
        }
        left -= step;
    }
    if (input.cycle) selected_ = (selected_+1)%3;
    if (command_.pressed(input.command,input.left.tracked)) {
        if (pending_>0) {
            pending_ = 0;
            steer(selected_,input.left,true);
        } else {
            firstAim_ = input.left;
            pending_ = .30f;
        }
    }

    auto& p = pistol_;
    const auto& r = input.right;
    p.visible = r.tracked;
    if (p.visible) p.grip = facing(r.origin,r.direction,r.vertical)*translation({.045f,.035f,0});
    if (reload_.pressed(input.squeeze,r.tracked) && p.count<10 && p.reload<0) {
        p.firstEmpty = p.count;
        p.reload = 0;
    }
    if (fire_.pressed(input.fire,r.tracked) && p.count && p.reload<0) {
        auto& shot = p.shots[p.bottom];
        shot = {p.grip*translation(assets_.muzzle),disc+p.bottom,0,true};
        p.bottom = (p.bottom+1)%10;
        --p.count;
        p.drop = 1;
    }
}

float Sandbox::moveDepth(Aim aim) const {
    // Stop steep rays where they enter the floor or ceiling margin.
    float depth = 2.6f;
    if (aim.direction.y>.001f) depth = std::min(depth,(2.35f-aim.origin.y)/aim.direction.y);
    if (aim.direction.y<-.001f) depth = std::min(depth,(.52f-aim.origin.y)/aim.direction.y);
    return std::max(0.f,depth);
}

void Sandbox::steer(int index, Aim aim, bool attack) {
    auto& s = sharks_[index];
    auto& path = s.path;
    const auto& rig = assets_.rigs[index];
    const float delay = rig.clips[dash].duration+assets_.contact;
    Vec3 goal = aim.origin+aim.direction*moveDepth(aim);
    goal.y = std::clamp(goal.y,.52f,2.35f);
    if (attack) {
        int target = nearest(divers_,aim.origin,aim.direction,9,.29f);
        if (target>=0) goal = divers_[target].position(delay);
        cues_ |= rush;
    }
    Vec3 start = direction(s.yaw), delta = flat(goal-s.at);
    Vec3 exit = unit(delta,start);
    if (attack && length(delta)<1) exit = unit(cross(start,up));
    float heading = angle(exit);
    if (attack) {
        std::array<Matrix,16> pose;
        rig.sample(pose,bite,assets_.contact,0);
        goal = goal-transform(yaw(heading),transform(pose[0],rig.bitePoint)*animalScale);
    }
    const float dist = length(goal-s.at);
    const float turn = wrap(heading-s.yaw);
    const float handle = std::clamp(dist*.35f,.35f,1.45f);
    const Vec3 side = cross(up,start)*(std::sin(turn*.5f)*handle);
    Vec3 b = s.at+start*(handle*.62f), c = goal-exit*handle+side;
    // Bow long crossings around the player's head instead of cutting through it.
    Vec3 chord = flat(goal-s.at);
    float along = dot(flat(head_-s.at),chord)/std::max(.001f,dot(chord,chord));
    if (along>.15f && along<.85f) {
        Vec3 normal = unit(cross(chord,up));
        float distance = dot(flat(s.at-head_),normal);
        float sign = distance<0 ? -1.f : 1.f;
        Vec3 detour = normal*(sign*std::max(0.f,1.3f-std::abs(distance)));
        b = b+detour;
        c = c+detour;
    }
    path = {s.at, b, c, goal, 0,
            attack ? delay : .65f+dist*.32f+std::abs(turn)*.14f, s.yaw, turn, s.tilt, s.bank, attack};
}

void Sandbox::emit(Vec3 at, bool cloud) {
    wisps_[nextWisp_++%wisps_.size()] = {at,0,cloud ? 3.35f : 7.f,cloud};
}

void Sandbox::contact(int index) {
    const auto& rig = assets_.rigs[index];
    std::array<Matrix,16> pose;
    rig.sample(pose,bite,assets_.contact,0);
    Vec3 jaw = transform(sharks_[index].world()*pose[0],rig.bitePoint);
    // Evaluate the physical jaws once at the clip cue, independent of the original target.
    int id = nearest(divers_,jaw,{1,0,0},0,.21f);
    if (id<0) { cues_ |= snap; return; }
    auto& d = divers_[id];
    d.flash = 1;
    if (--d.hp) {
        cues_ |= snap;
        emit(jaw,false);
    } else {
        cues_ |= chomp;
        ++caught_;
        for (int i=0; i<30; ++i) emit(jaw,true);
    }
}

void Sandbox::fly(Shot& shot, float dt) {
    Vec3 from = shot.position();
    shot.age += dt;
    int id = nearest(divers_,from,transform(shot.start,{1,0,0},0),shotSpeed*dt,.158f);
    if (id>=0) {
        auto& d = divers_[id];
        d.flash = 1;
        if (d.hp==2 && ++d.hits==3) {
            d.hp = 1;
            emit(d.position(),false);
        }
    }
    shot.live = id<0 && shot.age<1.f && shot.position().y>0;
}

void Sandbox::tick(float dt) {
    if (pending_>0 && (pending_-=dt)<=0) steer(selected_,firstAim_,false);
    auto& gun = pistol_;
    gun.drop = std::max(0.f,gun.drop-dt/.14f);
    if (gun.reload>=0) {
        gun.reload += dt;
        while (gun.count<10 && gun.reload>=.61f+.072f*(gun.count-gun.firstEmpty)) ++gun.count;
        if (gun.reload>=gun.lastDrop()+.35f) gun.reload = -1;
    }
    for (auto& w : wisps_) if (w.age<w.life) w.age += dt;
    traceTime_ += dt;
    bool trace = traceTime_>=1.f/15;
    if (trace) traceTime_ -= 1.f/15;
    for (auto& d : divers_) if (d.hp) {
        d.age += dt;
        d.flash = std::max(0.f,d.flash-3*dt);
        if (trace && d.hp==1 && d.model!=scuba) emit(d.position()-d.heading()*.14f,false);
    }
    for (auto& shot : gun.shots) if (shot.live) fly(shot,dt);
    for (int i=0; i<3; ++i) {
        auto& s = sharks_[i];
        auto& p = s.path;
        float rate = 0;
        if (p.duration>0) {
            float prev = p.age;
            p.age += dt;
            float t = std::min(1.f,p.age/p.duration);
            float u = p.attack ? t*(.67f+.33f*t) : t;
            Vec3 a = mix(p.a,p.b,u), b = mix(p.b,p.c,u), c = mix(p.c,p.d,u);
            Vec3 v = mix(a,b,u), w = mix(b,c,u);
            s.at = mix(v,w,u);
            float rot = smooth(0,.76f,t);
            float next = p.yaw+p.turn*rot;
            // Follow the curve through the turn, settling on the exact intercept heading.
            float follow = smooth(0,.22f,t)*(1-smooth(.46f,.86f,t));
            next += follow*std::clamp(wrap(angle(w-v)-next),-.72f,.72f);
            rate = std::clamp(wrap(next-s.yaw)/dt,-3.f,3.f);
            s.yaw = next;
            s.tilt = p.initialPitch*(1-rot)+std::clamp((p.d.y-p.a.y)*.32f,-.5f,.5f)*std::sin(pi*t);
            s.bank = p.initialBank*(1-rot)-.11f*p.turn*std::sin(pi*rot);
            if (p.attack && prev<p.duration && p.age>=p.duration) contact(i);
            if (p.attack) s.at = s.at+direction(s.yaw)*(.12f*smooth(p.duration,p.duration+.54f,p.age));
            float end = p.duration+(p.attack ? assets_.rigs[i].clips[bite].duration-assets_.contact : 0);
            if (p.age>=end) p = {};
        } else {
            Vec3 radial = flat(s.at-head_);
            float radius = length(radial);
            Vec3 out = unit(radial,forward_);
            float phase = float(elapsed_)*.73f+i*2.3f;
            Vec3 desired = cross(up,out)*(i==bull ? -1.f : 1.f) +
                           out*((orbit[i]+.23f*std::sin(phase)-radius)*1.7f);
            for (const auto& other : sharks_) if (&other!=&s) {
                Vec3 away = s.at-other.at;
                desired = desired+flat(away)*std::max(0.f,1.4f-length(away))*2;
            }
            rate = std::clamp(wrap(angle(desired)-s.yaw)*3,-1.7f,1.7f);
            s.yaw = wrap(s.yaw+rate*dt);
            float height = .74f+.34f*i+.19f*std::sin(phase*1.35f);
            s.tilt += (std::clamp(height-s.at.y,-.5f,.5f)-s.tilt)*dt*3;
            s.bank += (-.115f*s.bend-s.bank)*dt*4;
            s.at = s.at+(direction(s.yaw)*std::cos(s.tilt)+up*std::sin(s.tilt))*
                ((.64f+.09f*i+.085f*std::sin(phase))*dt);
        }
        s.bend += (rate-s.bend)*dt*6;
        s.clock += dt*(p.duration>0 ? 1.6f : 1.f);
    }
}
}  // namespace questxhr::sharks
