#include "lantern_shelf.hpp"

#include <iostream>
#include <stdexcept>
#include <string>

using namespace questxhr;
using namespace questxhr::sharks;

namespace {
constexpr auto& shell = LanternShelf::shell;
constexpr Vec3 eyes{0,1.65f,0};
constexpr int crowd = 28;

void check(bool valid, const std::string& message) {
    if (!valid) throw std::runtime_error(message);
}
bool near(float a, float b) { return std::abs(a-b)<1e-4f; }

Controls stand(Vec3 feet) {
    Controls c;
    c.head = feet+eyes;
    c.left = {c.head,{0,0,-1},up,true};
    c.right = {c.head-up*.1f,{0,0,-1},up,true};
    return c;
}

int count(const LanternShelf& game, Event type) {
    return int(std::ranges::count_if(game.events(),[type](const auto& e) { return e.type==type; }));
}

void run(LanternShelf& game, const Controls& c, double seconds) {
    for (; seconds>1e-8; seconds-=1./90) game.advance(std::min(seconds,1./90),c);
}

void order(LanternShelf& game, Controls& c, Vec3 at, int clicks) {
    c.left.direction = unit(at-c.left.origin);
    for (int i=0; i<clicks; ++i) {
        c.command = 1;
        game.advance(0,c);
        c.command = 0;
        run(game,c,.1);
    }
}

void rooms() {
    const auto size = [](int room) {
        Vec3 low{99,0,99}, high{-99,0,-99};
        for (auto p : shell.rooms[room].floor) {
            low = {std::min(low.x,p.x),0,std::min(low.z,p.z)};
            high = {std::max(high.x,p.x),0,std::max(high.z,p.z)};
        }
        return high-low;
    };
    check(near(size(0).x,1.5f) && near(size(0).z,3),"hallway size");
    check(near(size(1).x,4) && near(size(1).z,3),"room size");
    for (const auto& r : shell.rooms) check(near(r.height,2.5f),"ceiling");
    const auto& door = shell.openings[0];
    check(near(length(door.b-door.a),.9f) && near(door.top,2.05f) && near(door.depth,.12f),"doorway size");
    check(shell.room({0,1,1})==0 && shell.room({0,1,-1})==1 && shell.room({1.5f,1,1})<0,"room lookup");

    // Walk from many places in every direction. Nobody leaves the two rooms and the doorway.
    constexpr float radius = .25f;
    for (int i=0; i<72; ++i) {
        const Vec3 step = direction(i*pi/36)*.023f;
        for (Vec3 p : {home::start,Vec3{1.8f,0,-1.4f},Vec3{0,0,2},Vec3{-.9f,0,-2.6f}}) {
            for (int k=0; k<400; ++k) {
                p = shell.walk(p,step,radius);
                check(shell.clearance(p+up)>radius-.005f,"player inside a wall");
            }
        }
    }
    Vec3 p{0,0,2.5f};
    for (int k=0; k<280; ++k) p = shell.walk(p,{0,0,-.023f},radius);
    check(p.z<-2.7f,"player must pass the doorway");
    for (int k=0; k<280; ++k) p = shell.walk(p,{0,0,.023f},radius);
    check(p.z>2.8f,"player must return through the doorway");
    // Oblique steps slide.
    p = {-.45f,0,1};
    for (int k=0; k<40; ++k) p = shell.walk(p,{-.01f,0,.02f},radius);
    check(p.z>1.7f,"wall slide");

    check(!shell.sees({.6f,1.6f,1},{2,1.6f,-1}) && shell.sees({0,1.6f,1},{0,1.6f,-1}),"sight through the doorway only");
}

void routes() {
    const LanternShelf game;
    for (int side=0; side<2; ++side) {
        const auto& r = game.route(side);
        check(r.length()>6 && r.length()<7.2f,"route length");
        check(length(r.position(r.length())-LanternShelf::lantern)<1e-4f,"route end");
        check(shell.room(r.position(0))<0,"route starts outside");
        const auto entrance = home::routes[side].entrance;
        bool entered = false;
        for (float s=0; s<r.length(); s+=.02f) {
            const Vec3 p = r.position(s), x = r.heading(s);
            check(dot(x,unit(r.position(s+.05f)-r.position(s)))>.9f || s>r.length()-.05f,"route heading");
            entered |= shell.opening(p)==entrance;
            if (s<.9f) continue;
            // Mask to fins, .85 m long at the size of the level.
            for (float along : {-.39f,-.2f,0.f,.2f,.36f}) check(shell.clearance(p+x*along)>.15f,"route clearance");
        }
        check(entered,"route entrance");
    }
    for (const auto& den : home::dens) {
        check(shell.room(den.mouth)>=0 && std::abs(length(den.out)-1)<.01f,"den");
        float closest = 9;
        for (int side=0; side<2; ++side)
            for (float s=0; s<game.route(side).length(); s+=.02f)
                if (shell.sees(den.mouth,game.route(side).position(s)))
                    closest = std::min(closest,length(game.route(side).position(s)-den.mouth));
        check(closest<Eel::range,"every den must reach a route");
    }
}

void rules() {
    LanternShelf game;
    auto c = stand(home::start);
    game.advance(0,c);
    run(game,c,8);
    check(game.spawned()==0 && game.phase()==Phase::setup,"spawned during setup");
    check(shell.room(game.shark().at)>=0,"patrol leaves the home");
    game.moveEel(0);
    game.start();
    check(!game.moveEel(1),"eel moved during a wave");
    game.advance(.02,c);
    check(game.spawned()==1,"first diver");
    const int side = game.swimmers()[0].route;
    // Watch the entrance of the first diver.
    c = stand(side ? Vec3{1.7f,0,-.6f} : home::start);
    while (shell.room(game.position(game.swimmers()[0]))<0) run(game,c,.1);
    run(game,c,1.2);

    // Discs slow a scuba diver but never finish it.
    auto& s = game.swimmers()[0];
    for (int i=0; i<4; ++i) {
        const float eta = length(game.position(s)-c.right.origin)/shotSpeed;
        c.right.direction = unit(game.route(side).position(s.along+s.ahead(eta))-c.right.origin-up*.058f);
        c.fire = 1;
        game.advance(0,c);
        c.fire = 0;
        run(game,c,.45);
    }
    check(count(game,Event::discHit)==4 && s.hp==1 && s.slowed>.5f,"disc slowdown");
    const float before = s.along;
    run(game,c,.4);
    check(std::abs(s.along-before-.4f*.09f)<.002f,"half speed");

    const float held = s.along;
    game.pause(true);
    run(game,c,2);
    check(s.along==held,"pause");
    game.pause(false);

    // A double click sends the shark. It arrives after real travel time and bites once.
    game.clearEvents();
    game.advance(0,c);
    order(game,c,game.position(s),1);
    order(game,c,game.position(s),1);
    check(count(game,Event::rush)<=1 && game.shark().task==Hunter::attack && game.shark().duration>=greatWhite.strike()-.21f,"attack order");
    double wait = 0;
    while (!game.bites() && wait<8) {
        run(game,c,1./90);
        wait += 1./90;
    }
    check(game.bites()==1 && count(game,Event::caught)==1,"moving bite");
    for (const auto& e : game.events())
        if (e.type==Event::caught)
            check(length(game.shark().jaw(greatWhite)-e.at)<.02f,"jaw contact");
}

// Nothing reaches a diver on the far side of a wall.
void walls() {
    LanternShelf game;
    // Behind the wall beside the doorway, facing the diver at the window.
    auto c = stand({.45f,0,1.4f});
    game.moveEel(0);
    game.start();
    int hidden = 0, fired = 0;
    double last = 0;
    for (int frame=0; frame<90*40 && game.phase()==Phase::wave; ++frame) {
        game.advance(1./90,c);
        c.command = c.fire = 0;
        for (const auto& s : game.swimmers()) {
            const Vec3 p = game.position(s);
            if (!s.hp || shell.room(p)!=1 || shell.sees(c.head,p)) continue;
            const Aim aim{c.head,unit(p-c.head),up,true};
            check(game.aimed(aim)<0 || shell.sees(c.head,game.position(game.swimmers()[game.aimed(aim)])),"aim through a wall");
            ++hidden;
            if (frame/90.-last<.5) continue;
            last = frame/90.;
            ++fired;
            c.left.direction = c.right.direction = aim.direction;
            c.fire = 1;
            if (!game.pistol().count) c.squeeze = 1;
        }
        for (const auto& e : game.events())
            if (e.type==Event::discHit) check(shell.sees(c.right.origin,e.at),"disc through a wall");
        game.clearEvents();
    }
    check(hidden>300 && fired>5,"no diver behind the wall");
}

struct Audit { long frames{}, tail{}; float closest{9}; };
Audit audit;
// No part of the animal may enter a wall. The view bends the four spine joints the same way.
void inspect(const LanternShelf& game, Vec3 head) {
    const auto& s = game.shark();
    const Vec3 x = direction(s.yaw), z = cross(x,up);
    for (Vec3 p : {s.at,s.at+x*.45f,s.at+z*.2f,s.at-z*.2f}) {
        check(shell.clearance(p)>-.02f,"shark body inside a wall");
        audit.closest = std::min(audit.closest,length(p-head));
    }
    Vec3 p = s.at;
    float yaw = s.yaw;
    bool clear = true;
    for (float bone : {.095f,.095f,.09f,.0875f,.25f}) {
        p = p-direction(yaw)*bone;
        yaw -= .066f*s.bend;
        clear &= shell.clearance(p)>0;
    }
    ++audit.frames;
    audit.tail += !clear;
}

void navigation() {
    LanternShelf game;
    auto c = stand(home::start);
    game.advance(0,c);
    for (int trip=0; trip<6; ++trip) {
        const Vec3 goal = trip%2 ? Vec3{1.2f+.3f*trip/5,1.5f,-1.6f} : Vec3{0,1.4f,2.2f};
        order(game,c,goal,1);
        run(game,c,.3);
        double time = 0;
        while (game.shark().task==Hunter::swim && time<20) {
            run(game,c,1./90);
            inspect(game,c.head);
            time += 1./90;
        }
        check(time<12 && shell.room(game.shark().at)==trip%2,"shark must reach the other room");
        run(game,c,1);
    }
}

struct Result { Phase phase; int wave, lights, bites, eel; };

// A player who notices a diver after .8 s, walks to the doorway or into the room, sends the
// shark and strips armor. games/sharks-vs-aliens/browser/check-level.mjs plays it through WebAssembly.
Result play(int hz, bool shark, bool pistol, int den) {
    LanternShelf game;
    Vec3 feet = home::start;
    auto c = stand(feet);
    check(game.moveEel(den),"eel den");
    game.start();
    double commandAt = -9, shotAt = -9;
    for (int frame=0; frame<hz*400; ++frame) {
        const double now = double(frame)/hz;
        if (game.phase()==Phase::between) game.start();
        if (game.phase()==Phase::won || game.phase()==Phase::lost) break;
        int target = -1, urgent = -1, plated = -1;
        float soonest = 99;
        for (int i=0; i<LanternShelf::capacity; ++i) {
            const auto& s = game.swimmers()[i];
            const Vec3 p = game.position(s);
            if (!s.hp || s.age<.8f || shell.room(p)<0) continue;
            const bool seen = shell.sees(c.head,p);
            if (seen && s.hp==2 && plated<0) plated = i;
            const float eta = (game.route(s.route).length()-s.along)/s.speed();
            if (eta<1.8f || eta>=soonest) continue;
            soonest = eta;
            urgent = i;
            if (seen) target = i;
        }
        if (shark || pistol) {
            const bool hall = urgent>=0 && shell.room(game.position(game.swimmers()[urgent]))==0;
            const Vec3 way = (hall ? Vec3{-.15f,0,.4f} : Vec3{.35f,0,-.5f})-feet;
            if (length(way)>.05f) feet = shell.walk(feet,unit(way)*std::min(length(way),1.4f/hz),.25f);
            const Vec3 aim = c.left.direction;
            c = stand(feet);
            c.left.direction = aim;
        }
        const double t = now-commandAt;
        c.command = t<.08 || (t>=.16 && t<.24);
        if (shark && t>3 && target>=0) {
            commandAt = now;
            c.command = 1;
        }
        if (target>=0) c.left.direction = unit(game.position(game.swimmers()[target])-c.head);
        if (pistol && !game.pistol().count) c.squeeze = 1;
        else if (pistol && plated>=0 && now-shotAt>=.45) {
            const auto& s = game.swimmers()[plated];
            const float eta = length(game.position(s)-c.right.origin)/shotSpeed;
            c.right.direction = unit(game.route(s.route).position(s.along+s.ahead(eta))-c.right.origin-up*.058f);
            c.fire = 1;
            shotAt = now;
        }
        game.advance(1./hz,c);
        for (const auto& e : game.events()) {
            // The eel cracks armor too.
            const bool eel = e.type==Event::eelCaught || (e.type==Event::armor && game.eel().clock>=Eel::contact && length(e.at-game.eel().target)<1e-4f);
            if (!eel && (e.type==Event::caught || e.type==Event::armor))
                check(length(game.shark().jaw(greatWhite)-e.at)<.3f && shell.sees(game.shark().jaw(greatWhite),e.at),"bite through a wall");
            if (eel) check(shell.sees(home::dens[game.eel().den].mouth,e.at),"eel through a wall");
        }
        inspect(game,c.head);
        game.clearEvents();
    }
    return {game.phase(),game.wave(),game.lights(),game.bites(),game.eelCatches()};
}

void outcomes(int hz) {
    const std::string rate = " at "+std::to_string(hz)+" Hz";
    for (int den=0; den<LanternShelf::dens; ++den) {
        const auto idle = play(hz,false,false,den);
        check(idle.phase==Phase::lost && idle.eel>0,"idle play must lose"+rate);
        const auto full = play(hz,true,true,den);
        std::cout << hz << " Hz, den " << den << ": idle lost in wave " << idle.wave+1 << ", full play kept "
                  << full.lights << " lights with " << full.bites << "+" << full.eel << " catches\n";
        check(full.phase==Phase::won && full.lights>=3,"scripted player must win"+rate);
        check(full.bites+full.eel+LanternShelf::initialLights-full.lights==crowd,"every diver accounted for"+rate);
    }
}
}  // namespace

int main() try {
    rooms();
    routes();
    rules();
    walls();
    navigation();
    for (int hz : {30,60,90,144}) outcomes(hz);
    std::cout << "tail in a wall for " << audit.tail << " of " << audit.frames << " frames, closest to the head "
              << audit.closest << " m\n";
    // Tight turns at the doorway may still brush a jamb with the tail fin.
    check(audit.tail<audit.frames*.002 && audit.closest>.2f,"shark clearance");
    std::cout << "Lantern Shelf checks passed\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
