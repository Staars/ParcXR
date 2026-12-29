#include "lantern_shelf.hpp"

using namespace questxhr::sharks;
using questxhr::Matrix;
using questxhr::Vec3;

// Keep every game decision in the shared simulation. JavaScript supplies one pointer ray
// and draws the snapshot. level-sim.ts reads the fields in the same order.
#define API(name) extern "C" __attribute__((export_name(#name)))

namespace {
LanternShelf game;
int hovered = -1;
constexpr const auto& shell = LanternShelf::shell;
constexpr float eyes = 1.65f;

// On Quest the player walks through the real rooms. The browser walks this body instead.
struct Walker {
    Vec3 at = home::start, speed;
    float yaw{}, spin{};
    void advance(float dt, float forward, float strafe, float turn) {
        spin += (std::clamp(turn,-1.f,1.f)*1.75f-spin)*(1-std::exp(-dt*11));
        yaw = wrap(yaw+spin*dt);
        const Vec3 ahead{-std::sin(yaw),0,-std::cos(yaw)}, side{std::cos(yaw),0,-std::sin(yaw)};
        Vec3 wish = ahead*forward+side*strafe;
        if (length(wish)>1) wish = unit(wish);
        speed = speed+(wish*1.4f-speed)*(1-std::exp(-dt*9));
        std::array<Body,1+LanternShelf::dens> obstacles;
        obstacles[0] = {LanternShelf::lantern,{},.14f};
        for (int i=0; i<LanternShelf::dens; ++i) obstacles[i+1] = {home::dens[i].mouth,{},.2f};
        const Vec3 next = shell.walk(at,speed*dt,.25f,obstacles);
        if (dt>1e-5f) speed = (next-at)*(1/dt);
        at = next;
    }
} walker;

// Point the held pistol so its offset muzzle, not the camera, lines up with the target.
Aim converge(Vec3 origin, Vec3 target) {
    Aim aim{origin,unit(target-origin),up,true};
    for (int i=0; i<4; ++i) {
        Pistol pistol;
        pistol.hold(aim);
        aim.direction = unit(target-transform(pistol.grip,pistolMuzzle));
    }
    return aim;
}

// The view draws the pistol here. Discs may start closer to the head, see clearAim.
constexpr Vec3 hand{.27f,-.235f,-.45f};
Aim shown;

// Moves the hand towards the eye until neither a wall nor a door frame blocks the disc on
// its way to the mark. The last resort launches from the eye itself, along the pointer.
Aim clearAim(Vec3 head, Vec3 ray, Vec3 mark, float view) {
    const Vec3 target = head+ray*std::max(length(mark-head),.8f);
    for (float reach : {1.f,.7f,.4f,.15f}) {
        const Aim aim = converge(head+transform(questxhr::yaw(view),hand*reach),target);
        Pistol pistol;
        pistol.hold(aim);
        const Vec3 muzzle = transform(pistol.grip,pistolMuzzle);
        const float need = dot(mark-muzzle,aim.direction);
        if (need>.1f && shell.sees(head,muzzle) && shell.reach(muzzle,aim.direction,need)>=need-.03f) return aim;
    }
    Aim aim{head,ray,up,true};
    Pistol pistol;
    pistol.hold(aim);
    aim.origin = head*2.f-transform(pistol.grip,pistolMuzzle);
    return aim;
}
}  // namespace

API(reset) void reset() { game = {}; walker = {}; shown = {}; hovered = -1; }
API(start) void start() { game.start(); }
API(pause) void pauseGame(bool on) { game.pause(on); }
API(moveEel) bool moveEel(int den) { return game.moveEel(den); }

API(walk) const float* walk(float seconds, float forward, float strafe, float turn) {
    static float data[4];
    if (!game.paused()) walker.advance(std::clamp(seconds,0.f,.1f),forward,strafe,turn);
    data[0] = walker.at.x; data[1] = eyes; data[2] = walker.at.z; data[3] = walker.yaw;
    return data;
}

// The ray starts at the head. view is the camera's yaw, so the pistol stays at the player's side.
API(tick) void tick(double seconds, float hx, float hy, float hz, float dx, float dy, float dz, float view,
                    float command, float fire, float squeeze) {
    questxhr::sharks::Controls input;
    input.head = {hx,hy,hz};
    const Vec3 ray = unit({dx,dy,dz},{0,0,-1});
    input.left = {input.head,ray,up,true};
    float distance = std::min(5.f,shell.reach(input.head,ray,5));
    hovered = game.aimed(input.left,&distance);
    const Vec3 mark = input.head+ray*distance;
    if (!game.paused()) shown = converge(input.head+transform(questxhr::yaw(view),hand),input.head+ray*std::max(distance,.8f));
    input.right = clearAim(input.head,ray,mark,view);
    input.command = command;
    input.fire = fire;
    input.squeeze = squeeze;
    game.advance(seconds,input);
}

API(route) const float* route(int side) {
    static float data[3*Route::points];
    auto* p = data;
    for (Vec3 at : game.route(side!=0).at) { *p++ = at.x; *p++ = at.y; *p++ = at.z; }
    return data;
}

// The home and the course, exactly as the rules use them.
API(place) const float* place() {
    static float data[256];
    auto* p = data;
    const auto put = [&](auto... v) { ((*p++ = float(v)),...); };
    const auto point = [&](Vec3 v) { put(v.x,v.y,v.z); };
    put(LanternShelf::size,Eel::range);
    point(home::start);
    point(home::lantern);
    put(shell.rooms.size());
    for (const auto& room : shell.rooms) {
        put(room.height,room.floor.size());
        for (Vec3 corner : room.floor) point(corner);
    }
    put(shell.openings.size());
    for (const auto& o : shell.openings) {
        put(int(o.kind),o.room,o.beyond,o.bottom,o.top,o.depth,o.walkable);
        point(o.a);
        point(o.b);
    }
    put(std::size(home::dens));
    for (const auto& den : home::dens) { point(den.mouth); point(den.out); }
    put(std::size(home::routes));
    for (const auto& r : home::routes) put(r.entrance);
    return data;
}

API(snapshot) const float* snapshot() {
    // Read synchronously before another simulation call. Events are handed over once.
    static float data[640];
    auto* p = data;
    const auto put = [&](auto... v) { ((*p++ = float(v)),...); };
    const auto point = [&](Vec3 v) { put(v.x,v.y,v.z); };
    put(int(game.phase()),game.paused(),game.wave(),LanternShelf::waves,game.waveSize(),game.spawned(),
        game.lights(),LanternShelf::initialLights,game.stars(),game.bites(),game.eelCatches(),hovered);
    put(game.nextRoute(),game.nextSpawn(),game.remainingRoutes());

    const auto& shark = game.shark();
    point(shark.at);
    put(shark.yaw,shark.tilt,shark.bank,shark.bend,shark.clock);
    put(shark.task!=Hunter::patrol,shark.task==Hunter::attack,game.strikeAge());
    point(shark.goal);

    const auto& eel = game.eel();
    put(eel.den,eel.clock,eel.rest,eel.lunge());
    point(eel.target);

    Pistol pistol = game.pistol();
    pistol.hold(shown);
    put(pistol.count,pistol.bottom,pistol.reload,pistol.drop);
    const Matrix held = pistol.held();
    for (const auto& column : held.a) for (float v : column) put(v);
    for (const auto& shot : pistol.shots) {
        put(shot.live);
        point(shot.position());
    }

    put(LanternShelf::capacity);
    for (const auto& s : game.swimmers()) {
        put(int(s.kind),s.hp,s.hits,s.route,s.along/game.route(s.route).length(),s.age,s.flash,s.slowed);
        point(game.position(s));
        point(game.heading(s));
    }

    const auto events = game.events();
    put(events.size());
    for (const auto& e : events) { put(int(e.type)); point(e.at); }
    game.clearEvents();
    return data;
}
