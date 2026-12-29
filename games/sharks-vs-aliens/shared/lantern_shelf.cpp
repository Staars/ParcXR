#include "lantern_shelf.hpp"

namespace questxhr::sharks {
namespace {
struct Entry { Kind kind; int route; };
struct Wave { std::span<const Entry> divers; float spacing; };
constexpr auto S = Kind::scuba, A = Kind::armored, D = Kind::dpv;
// Route 0 leads through the hallway, route 1 through the window.
constexpr Entry first[]{{S,1},{S,1},{S,0},{S,1},{S,0},{S,1}};
constexpr Entry second[]{{S,1},{A,0},{S,1},{S,0},{A,1},{S,0},{S,1},{A,0},{S,1}};
constexpr Entry third[]{{S,1},{D,0},{S,1},{A,0},{S,1},{D,1},{A,0},{S,1},{D,0},{A,1},{S,0},{D,1},{A,0}};
constexpr Wave plan[LanternShelf::waves]{{first,5},{second,3.6f},{third,2.9f}};
constexpr float swimPace = 1.5f, attackPace = 2.4f, cruisePace = .5f;
}  // namespace

Route::Route(std::span<const Vec3> corners) {
    const int last = int(corners.size())-1;
    const auto corner = [&](int i) { return corners[std::clamp(i,0,last)]; };
    for (int i=0; i<points; ++i) {
        const float place = float(i)*last/(points-1);
        const int k = std::min(int(place),last-1);
        const float t = place-k;
        // Catmull-Rom spline through all corners.
        const Vec3 a = corner(k-1), b = corner(k), c = corner(k+1), d = corner(k+2);
        at[i] = (b*2 + (c-a)*t + (a*2-b*5+c*4-d)*(t*t) + (b*3-a-c*3+d)*(t*t*t))*.5f;
        distance[i] = i ? distance[i-1]+sharks::length(at[i]-at[i-1]) : 0;
    }
}
std::pair<int,float> Route::locate(float along) const {
    along = std::clamp(along,0.f,length());
    int i = int(std::upper_bound(distance.begin(),distance.end(),along)-distance.begin());
    i = std::clamp(i,1,points-1);
    return {i,(along-distance[i-1])/(distance[i]-distance[i-1])};
}
Vec3 Route::position(float along) const {
    const auto [i,t] = locate(along);
    return mix(at[i-1],at[i],t);
}
Vec3 Route::heading(float along) const {
    const auto [i,t] = locate(along);
    const Vec3 before = at[i]-at[std::max(i-2,0)], after = at[std::min(i+1,points-1)]-at[i-1];
    return unit(mix(unit(before),unit(after),t));
}

float Swimmer::ahead(float delay) const {
    return speed()*(delay-(1-LanternShelf::slowFactor)*std::min(slowed,delay));
}

float Eel::lunge() const {
    return smooth(.25f,contact,clock)*(1-smooth(.75f,recovered,clock));
}

LanternShelf::LanternShelf() : routes_{
    Route(home::routes[0].points), Route(home::routes[1].points)} {
    shark_.at = home::roomLoop[0].at;
    shark_.yaw = home::roomLoop[0].yaw;
}

int LanternShelf::waveSize() const { return int(plan[wave_].divers.size()); }

int LanternShelf::nextRoute() const {
    if (phase_==Phase::won || phase_==Phase::lost || spawned_>=waveSize()) return -1;
    return plan[wave_].divers[spawned_].route;
}
unsigned LanternShelf::remainingRoutes() const {
    unsigned result = 0;
    if (phase_!=Phase::won && phase_!=Phase::lost)
        for (const auto& entry : plan[wave_].divers.subspan(spawned_)) result |= 1u<<entry.route;
    return result;
}

void LanternShelf::start() {
    paused_ = false;
    if (phase_==Phase::won || phase_==Phase::lost) {
        const int den = eel_.den;
        *this = {};
        eel_.den = den;
        return;
    }
    if (phase_==Phase::wave) return;
    phase_ = Phase::wave;
    spawned_ = 0;
    spawnTime_ = 0;
}

bool LanternShelf::moveEel(int den) {
    if (den<0 || den>=dens || (phase_!=Phase::setup && phase_!=Phase::between)) return false;
    eel_ = {};
    eel_.den = den;
    return true;
}

void LanternShelf::pause(bool on) {
    paused_ = on;
    clicks_ = {};
    fire_ = reload_ = {};
}

void LanternShelf::emit(Event type, Vec3 at) {
    if (eventCount_<events_.size()) events_[eventCount_++] = {type,at};
}

std::array<Body,LanternShelf::capacity> LanternShelf::bodies() const {
    std::array<Body,capacity> result;
    for (int i=0; i<capacity; ++i) {
        const auto& s = swimmers_[i];
        if (s.hp) result[i] = {position(s),heading(s),(s.kind==Kind::dpv ? 1.18f : .45f)*size,true,-1.38f*size};
    }
    return result;
}

int LanternShelf::aimed(Aim aim, float* distance) const {
    const Vec3 ray = unit(aim.direction,{0,0,-1});
    return nearest(bodies(),aim.origin,ray,shell.reach(aim.origin,ray,9),aimRadius,distance);
}

void LanternShelf::advance(double seconds, const Controls& input) {
    if (paused_) return;
    head_ = input.head;
    if (!input.left.tracked) clicks_.pending = 0;
    double left = std::clamp(seconds,0.,.25);
    while (left>1e-10) {
        const double step = std::min(left,1./120);
        tick(float(step));
        left -= step;
    }
    if (clicks_.press(input.command,input.left)==Clicks::second) {
        if (!intercept(input.left)) steer(input.left);
    }
    pistol_.hold(input.right);
    if (reload_.pressed(input.squeeze,input.right.tracked)) pistol_.topUp();
    if (fire_.pressed(input.fire,input.right.tracked)) {
        const int slot = pistol_.bottom;
        if (!pistol_.fire(pistolMuzzle)) return;
        // A muzzle pushed into a wall shoots nothing.
        const auto& shot = pistol_.shots[slot];
        const Vec3 from = shot.position();
        range_[slot] = shell.sees(head_,from) ? shell.reach(from,transform(shot.start,{1,0,0},0),shotSpeed) : 0;
    }
}

// Sends the shark to the pointed place, or as close as its body fits.
void LanternShelf::steer(Aim aim) {
    const Vec3 ray = unit(aim.direction,{0,0,-1});
    for (float depth=std::min(2.4f,shell.reach(aim.origin,ray,9)-.1f); depth>.3f; depth-=.08f) {
        Vec3 goal = aim.origin+ray*depth;
        goal.y = std::clamp(goal.y,.5f,1.75f);
        if (shell.room(goal)<0 || shell.clearance(goal)<.35f) continue;
        std::array<Pose,12> poses;
        for (int i=0; i<12; ++i) poses[i] = {goal,i*pi/6};
        Track track;
        if (!shark_.route(shell,poses,swimPace,head_,lantern,track)) continue;
        shark_.follow(track,Hunter::swim,0);
        shark_.goal = goal;
        return;
    }
}

// Aims ahead of a diver. The bite lands after the time the shark really needs to get there.
bool LanternShelf::intercept(Aim aim) {
    const int id = aimed(aim);
    if (id<0) return false;
    const auto& s = swimmers_[id];
    // A repeated order for the same diver keeps the running attack.
    if (shark_.task==Hunter::attack && shark_.age<shark_.duration && prey_==s.id) return true;
    const auto& route = routes_[s.route];
    const float least = greatWhite.strike();
    float seconds = least;
    for (int attempt=0; attempt<9; ++attempt) {
        const Vec3 target = route.position(s.along+s.ahead(seconds));
        const Vec3 post = length(target-lantern)<.55f ? Vec3{99,0,99} : lantern;
        std::array<Pose,16> poses;
        for (int i=0; i<16; ++i) {
            const float yaw = i*pi/8;
            poses[i] = {target-transform(questxhr::yaw(yaw),greatWhite.jaw*size),yaw};
        }
        Track track;
        if (shell.room(target)<0 || !shark_.route(shell,poses,attackPace,head_,post,track)) {
            seconds += .5f;
        } else if (track.duration()>seconds+.02f) {
            seconds = track.duration();
        } else {
            shark_.follow(track,Hunter::attack,seconds,greatWhite.bite-greatWhite.contact);
            shark_.goal = target;
            prey_ = s.id;
            emit(Event::rush,shark_.at);
            return true;
        }
    }
    return false;
}

void LanternShelf::prowl(float dt) {
    if (shark_.task==Hunter::attack && shark_.age<shark_.duration) {
        // Follow small changes of the prey's speed, so a disc never spoils the bite.
        for (const auto& s : swimmers_) if (s.hp && s.id==prey_) {
            const Vec3 now = routes_[s.route].position(s.along+s.ahead(shark_.duration-shark_.age));
            const Vec3 off = now-shark_.goal;
            shark_.shift = off*std::min(1.f,.3f/std::max(1e-4f,length(off)));
        }
    }
    if (!shark_.idle()) {
        const bool attack = shark_.task==Hunter::attack;
        if (shark_.advance(dt,head_) && attack) bite(shark_.jaw(greatWhite),false);
        return;
    }
    retry_ -= dt;
    if (retry_>0) return;
    const int room = std::max(0,shell.room(shark_.at));
    std::array<Pose,8> stops;
    size_t n = 0;
    for (const auto& stop : home::loops[room])
        if (length(flat(stop.at-shark_.at))>.3f) stops[n++] = {stop.at,stop.yaw};
    Track track;
    if (shark_.route(shell,{stops.data(),n},cruisePace,head_,lantern,track)) shark_.follow(track,Hunter::patrol,0);
    else retry_ = .5f;
}

void LanternShelf::bite(Vec3 jaw, bool eel) {
    const int id = nearest(bodies(),jaw,{1,0,0},0,biteRadius);
    if (id<0) return emit(Event::snap,jaw);
    auto& s = swimmers_[id];
    s.flash = 1;
    if (--s.hp) return emit(Event::armor,jaw);
    ++(eel ? eelCatches_ : bites_);
    emit(eel ? Event::eelCaught : Event::caught,jaw);
}

void LanternShelf::hunt(float dt) {
    auto& e = eel_;
    if (e.clock>=0) {
        const float previous = e.clock;
        e.clock += dt;
        if (previous<Eel::contact && e.clock>=Eel::contact) bite(e.target,true);
        if (e.clock>=Eel::recovered) {
            e.clock = -1;
            e.rest = Eel::cooldown-Eel::recovered;
        }
        return;
    }
    e.rest = std::max(0.f,e.rest-dt);
    if (e.rest>0) return;
    // Strike the diver closest to the lantern among those that will be in reach.
    float closest = 1e9f;
    for (const auto& s : swimmers_) {
        if (!s.hp) continue;
        const auto& route = routes_[s.route];
        const float along = s.along+s.ahead(Eel::contact), remaining = route.length()-along;
        const Vec3 at = route.position(along);
        if (remaining<=0 || remaining>=closest || length(at-home::dens[e.den].mouth)>Eel::range) continue;
        if (!shell.sees(home::dens[e.den].mouth,at)) continue;
        closest = remaining;
        e.target = at;
        e.clock = 0;
    }
    if (e.clock>=0) emit(Event::strike,home::dens[e.den].mouth);
}

void LanternShelf::tick(float dt) {
    if (clicks_.settle(dt)) steer(clicks_.aim);
    pistol_.advance(dt);

    const bool over = phase_==Phase::won || phase_==Phase::lost;
    if (!over) for (auto& s : swimmers_) if (s.hp) {
        s.age += dt;
        s.flash = std::max(0.f,s.flash-3*dt);
        s.along += s.ahead(dt);
        s.slowed = std::max(0.f,s.slowed-dt);
        if (s.along<routes_[s.route].length() || phase_!=Phase::wave) continue;
        s.hp = 0;
        --lights_;
        emit(Event::stolen,lantern);
        if (!lights_) {
            phase_ = Phase::lost;
            emit(Event::lost,lantern);
        }
    }

    for (int i=0; i<10; ++i) if (auto& shot = pistol_.shots[i]; shot.live) {
        const float left = range_[i]/shotSpeed-shot.age;
        const int id = left>0 ? shot.fly(bodies(),std::min(dt,left),discRadius) : -1;
        if (id<0) {
            shot.live = shot.live && left>dt;
            continue;
        }
        auto& s = swimmers_[id];
        s.flash = 1;
        s.slowed = slowTime;
        const bool stripped = s.hp==2 && ++s.hits==3;
        if (stripped) s.hp = 1;
        emit(stripped ? Event::stripped : Event::discHit,shot.position());
    }

    prowl(dt);
    if (phase_==Phase::lost) return;
    hunt(dt);

    if (phase_!=Phase::wave) return;
    const auto& wave = plan[wave_];
    if (spawned_<waveSize() && (spawnTime_-=dt)<=0) {
        for (auto& s : swimmers_) {
            if (s.hp) continue;
            const auto entry = wave.divers[spawned_++];
            s = {};
            s.id = ++serial_;
            s.kind = entry.kind;
            s.route = entry.route;
            s.hp = entry.kind==Kind::scuba ? 1 : 2;
            break;
        }
        spawnTime_ += wave.spacing;
    }
    if (spawned_<waveSize() || std::ranges::any_of(swimmers_,[](const auto& s) { return s.hp>0; })) return;
    emit(Event::waveClear,lantern);
    if (wave_+1==waves) {
        phase_ = Phase::won;
        emit(Event::won,lantern);
    } else {
        ++wave_;
        spawned_ = 0;
        phase_ = Phase::between;
    }
}

}  // namespace questxhr::sharks
