#include "sharks.hpp"

namespace questxhr::sharks {
namespace {
constexpr float orbit[] = {2.35f,1.8f,2.85f};
}  // namespace

Sandbox::Sandbox(const Assets& assets, uint32_t seed) : assets_(assets), random_(seed) {
    for (int i=0; i<3; ++i) anatomy_[i] = assets.anatomy(i);
}

std::array<Body,capacity> Sandbox::bodies() const {
    std::array<Body,capacity> result;
    for (int i=0; i<capacity; ++i) {
        const auto& d = divers_[i];
        if (d.hp) result[i] = {d.position(),d.heading(),noseLength(d.model==dpv),true};
    }
    return result;
}

Vec3 Diver::position(float after) const {
    float a = angle+speed*(age+after);
    return center + direction(a)*radius + up*(height+.105f*std::sin(3*a+phase));
}
Vec3 Diver::heading() const {
    float a = angle+speed*age;
    return unit((direction(a+pi/2)*radius + up*(.315f*std::cos(3*a+phase)))*(speed<0 ? -1.f : 1.f));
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

void Sandbox::suspend() {
    clicks_ = {};
    fire_ = reload_ = {};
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

    if (!input.left.tracked || input.cycle) clicks_.pending = 0;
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
    if (clicks_.press(input.command,input.left)==Clicks::second) steer(selected_,input.left,true);

    pistol_.hold(input.right);
    if (reload_.pressed(input.squeeze,input.right.tracked)) pistol_.topUp();
    if (fire_.pressed(input.fire,input.right.tracked)) pistol_.fire(assets_.muzzle,disc);
}

void Sandbox::emit(Vec3 at, bool cloud) {
    wisps_[nextWisp_++%wisps_.size()] = {at,0,cloud ? 3.35f : 7.f,cloud};
}

void Sandbox::steer(int index, Aim aim, bool attack) {
    Vec3 goal = swimPoint(aim);
    if (attack) {
        int target = nearest(bodies(),aim.origin,aim.direction,9,.29f);
        if (target>=0) goal = divers_[target].position(anatomy_[index].strike());
        cues_ |= rush;
    }
    sharks_[index].order(anatomy_[index],goal,attack,head_);
}

void Sandbox::contact(Vec3 jaw) {
    // Evaluate the physical jaws once at the clip cue, independent of the original target.
    int id = nearest(bodies(),jaw,{1,0,0},0,.21f);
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
    int id = shot.fly(bodies(),dt);
    if (id<0) return;
    auto& d = divers_[id];
    d.flash = 1;
    if (d.hp==2 && ++d.hits==3) {
        d.hp = 1;
        emit(d.position(),false);
    }
}

void Sandbox::tick(float dt) {
    if (clicks_.settle(dt)) steer(selected_,clicks_.aim,false);
    pistol_.advance(dt);
    for (auto& w : wisps_) if (w.age<w.life) w.age += dt;
    traceTime_ += dt;
    bool trace = traceTime_>=1.f/15;
    if (trace) traceTime_ -= 1.f/15;
    for (auto& d : divers_) if (d.hp) {
        d.age += dt;
        d.flash = std::max(0.f,d.flash-3*dt);
        if (trace && d.hp==1 && d.model!=scuba) emit(d.position()-d.heading()*.14f,false);
    }
    for (auto& shot : pistol_.shots) if (shot.live) fly(shot,dt);
    for (int i=0; i<3; ++i) {
        auto& s = sharks_[i];
        float rate = 0;
        if (s.path.duration>0) {
            if (auto jaw = s.follow(dt,anatomy_[i],rate)) contact(*jaw);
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
            float height = .74f+.34f*i+.19f*std::sin(phase*1.35f);
            s.cruise(dt,desired,height,.64f+.09f*i+.085f*std::sin(phase),rate);
        }
        s.finish(dt,rate);
    }
}
}  // namespace questxhr::sharks
