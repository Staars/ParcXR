#include "actors.hpp"

namespace questxhr::sharks {

float angle(Vec3 v) { return std::atan2(-v.z,v.x); }
float wrap(float a) { return std::remainder(a,2*pi); }
Vec3 direction(float a) { return {std::cos(a),0,-std::sin(a)}; }

// Intersect a finite ray with each diver's body capsule. The cross product
// solution covers the cylinder, including end-on views via the two caps.
int nearest(std::span<const Body> bodies, Vec3 origin, Vec3 ray, float reach, float radius, float* distance) {
    int result = -1;
    for (int i=0; i<int(bodies.size()); ++i) {
        const auto& body = bodies[i];
        if (!body.active) continue;
        const Vec3 axis = body.axis, delta = body.at-origin;
        const float lo = body.tail, hi = body.nose;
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
    if (distance && result>=0) *distance = reach;
    return result;
}

Matrix Shark::world() const {
    return translation(at)*questxhr::yaw(yaw)*pitch(tilt)*roll(bank)*scale(animalScale);
}
Vec3 Shot::position() const { return transform(start,{age*shotSpeed,0,0}); }
Matrix Pistol::held() const {
    float turn = smooth(0,.32f,reload)-smooth(lastDrop()+.04f,lastDrop()+.35f,reload);
    return grip*roll(-turn*.85f)*pitch(.055f*std::sin(pi*drop));
}

bool Trigger::pressed(float value, bool tracked) {
    if (!tracked) ready = false;
    else if (value<.25f) ready = true;
    else if (value>.68f && ready) {
        ready = false;
        return true;
    }
    return false;
}

Clicks::Press Clicks::press(float value, Aim at) {
    if (!trigger.pressed(value,at.tracked)) return none;
    if (pending>0) {
        pending = 0;
        return second;
    }
    aim = at;
    pending = window;
    return first;
}

float moveDepth(Aim aim) {
    // Stop steep rays where they enter the floor or ceiling margin.
    float depth = 2.6f;
    if (aim.direction.y>.001f) depth = std::min(depth,(2.35f-aim.origin.y)/aim.direction.y);
    if (aim.direction.y<-.001f) depth = std::min(depth,(.52f-aim.origin.y)/aim.direction.y);
    return std::max(0.f,depth);
}

Vec3 swimPoint(Aim aim) {
    Vec3 goal = aim.origin+aim.direction*moveDepth(aim);
    goal.y = std::clamp(goal.y,.52f,2.35f);
    return goal;
}

void Shark::order(const Anatomy& anatomy, Vec3 goal, bool attack, Vec3 head) {
    Vec3 start = direction(yaw), delta = flat(goal-at);
    Vec3 exit = unit(delta,start);
    if (attack && length(delta)<1) exit = unit(cross(start,up));
    float heading = angle(exit);
    if (attack) {
        goal = goal-transform(questxhr::yaw(heading),anatomy.jaw*animalScale);
    }
    const float dist = length(goal-at);
    const float turn = wrap(heading-yaw);
    const float handle = std::clamp(dist*.35f,.35f,1.45f);
    const Vec3 side = cross(up,start)*(std::sin(turn*.5f)*handle);
    Vec3 b = at+start*(handle*.62f), c = goal-exit*handle+side;
    // Bow long crossings around the player's head instead of cutting through it.
    Vec3 chord = flat(goal-at);
    float along = dot(flat(head-at),chord)/std::max(.001f,dot(chord,chord));
    if (along>.15f && along<.85f) {
        Vec3 normal = unit(cross(chord,up));
        float distance = dot(flat(at-head),normal);
        float sign = distance<0 ? -1.f : 1.f;
        Vec3 detour = normal*(sign*std::max(0.f,1.3f-std::abs(distance)));
        b = b+detour;
        c = c+detour;
    }
    path = {at, b, c, goal, 0,
            attack ? anatomy.strike() : .65f+dist*.32f+std::abs(turn)*.14f, yaw, turn, tilt, bank, attack};
}

std::optional<Vec3> Shark::follow(float dt, const Anatomy& anatomy, float& rate) {
    std::optional<Vec3> contact;
    float prev = path.age;
    path.age += dt;
    float t = std::min(1.f,path.age/path.duration);
    float u = path.attack ? t*(.67f+.33f*t) : t;
    Vec3 a = mix(path.a,path.b,u), b = mix(path.b,path.c,u), c = mix(path.c,path.d,u);
    Vec3 v = mix(a,b,u), w = mix(b,c,u);
    at = mix(v,w,u);
    float rot = smooth(0,.76f,t);
    float next = path.yaw+path.turn*rot;
    // Follow the curve through the turn, settling on the exact intercept heading.
    float follow = smooth(0,.22f,t)*(1-smooth(.46f,.86f,t));
    next += follow*std::clamp(wrap(angle(w-v)-next),-.72f,.72f);
    rate = std::clamp(wrap(next-yaw)/dt,-3.f,3.f);
    yaw = next;
    tilt = path.initialPitch*(1-rot)+std::clamp((path.d.y-path.a.y)*.32f,-.5f,.5f)*std::sin(pi*t);
    bank = path.initialBank*(1-rot)-.11f*path.turn*std::sin(pi*rot);
    if (path.attack && prev<path.duration && path.age>=path.duration) contact = transform(world(),anatomy.jaw);
    if (path.attack) at = at+direction(yaw)*(.12f*smooth(path.duration,path.duration+.54f,path.age));
    float end = path.duration+(path.attack ? anatomy.bite-anatomy.contact : 0);
    if (path.age>=end) path = {};
    return contact;
}

void Shark::cruise(float dt, Vec3 desired, float height, float speed, float& rate) {
    rate = std::clamp(wrap(angle(desired)-yaw)*3,-1.7f,1.7f);
    yaw = wrap(yaw+rate*dt);
    tilt += (std::clamp(height-at.y,-.5f,.5f)-tilt)*dt*3;
    bank += (-.115f*bend-bank)*dt*4;
    at = at+(direction(yaw)*std::cos(tilt)+up*std::sin(tilt))*(speed*dt);
}

void Shark::finish(float dt, float rate) {
    bend += (rate-bend)*dt*6;
    clock += dt*(path.duration>0 ? 1.6f : 1.f);
}

int Shot::fly(std::span<const Body> bodies, float dt, float radius) {
    Vec3 from = position();
    age += dt;
    int id = nearest(bodies,from,transform(start,{1,0,0},0),shotSpeed*dt,radius);
    live = id<0 && age<1.f && position().y>0;
    return id;
}

void Pistol::hold(Aim aim) {
    visible = aim.tracked;
    if (visible) grip = facing(aim.origin,aim.direction,aim.vertical)*translation({.045f,.035f,0});
}

void Pistol::advance(float dt) {
    drop = std::max(0.f,drop-dt/.14f);
    if (reload>=0) {
        reload += dt;
        while (count<10 && reload>=.61f+.072f*(count-firstEmpty)) ++count;
        if (reload>=lastDrop()+.35f) reload = -1;
    }
}

bool Pistol::topUp() {
    if (count>=10 || reload>=0) return false;
    firstEmpty = count;
    reload = 0;
    return true;
}

bool Pistol::fire(Vec3 muzzle, int firstModel) {
    if (!count || reload>=0) return false;
    shots[bottom] = {grip*translation(muzzle),firstModel+bottom,0,true};
    bottom = (bottom+1)%10;
    --count;
    drop = 1;
    return true;
}

}  // namespace questxhr::sharks
