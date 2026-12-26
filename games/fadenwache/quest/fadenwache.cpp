#include "fadenwache.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>

namespace questxhr::spider_defense {
namespace {
constexpr float tau = 2 * std::numbers::pi_v<float>;
float length(Vec3 v) { return std::sqrt(v.x*v.x + v.y*v.y + v.z*v.z); }
Vec3 cross(Vec3 a, Vec3 b) {
    return {a.y*b.z - a.z*b.y, a.z*b.x - a.x*b.z, a.x*b.y - a.y*b.x};
}

void ring(std::vector<Instance>& out, Model model, Vec3 at, float radius) {
    out.push_back({model, at, {radius, 0, 0}, {0, 1, 0}, {0, 0, radius}});
}

void beam(std::vector<Instance>& out, Model model, Vec3 from, Vec3 to, float radius) {
    const auto delta = to - from;
    const float d = length(delta);
    if (d < .001f) return;
    const auto y = delta * (1.f / d);
    const auto x = cross(y, std::abs(y.y) < .9f ? Vec3{0, 1, 0} : Vec3{1, 0, 0});
    const auto unit = x * (1.f / length(x));
    out.push_back({model, from, unit * radius, delta, cross(unit, y) * radius});
}

void lane(std::vector<Instance>& out, Vec3 from, Vec3 to, float shift, bool highlight) {
    const int steps = std::max(1, static_cast<int>(std::round(length(to - from) * 2.4f)));
    const auto stride = (to - from) * (1.f / steps);
    for (int i = 0; i < steps; ++i) {
        const auto start = from + stride * (i + shift) + Vec3{0, .018f, 0};
        beam(out, highlight ? Model::whiteBeam : Model::goldBeam,
             start, start + stride * std::min(.44f, steps-i-shift), highlight ? .018f : .011f);
    }
}

Model pose(Model first, float stride) {
    return static_cast<Model>(static_cast<int>(first) + int(stride * stridePoses / tau) % stridePoses);
}
}

void Fadenwache::enterHall(Vec3 head, Vec3 forward) {
    // Match browser/bridge.cpp's defaults, rigidly anchored at the first floor pose.
    // The local +Z axis runs from the doors toward the player.
    const Vec3 z = forward * (-1.f / length(forward));
    const Vec3 x{z.z, 0, -z.x};
    const Vec3 origin = Vec3{head.x, 0, head.z} - z * 12.55f;
    const auto floor = [&](float side, float depth) { return origin + x * side + z * depth; };
    hall_ = Instance{Model::hall, origin, x, {0,1,0}, z};
    game_.placeLantern(floor(0, 10.1f));
    for (int i = 0; i < Game::laneLimit; ++i) game_.placeEntrance(floor((i-1)*1.68f, .55f), i);
    game_.placeTower(floor(-1.09f, 7.8f));
    game_.placeTrap(floor(1.45f, 5.85f));
}

void Fadenwache::reset() { *this = {}; }

void Fadenwache::suspend() {
    game_.pause();
    pointer_ = {};
    placementArmed_ = false;
    hands_ = {};
}

std::optional<Vec3> Fadenwache::floorPoint(const Ray& pointer) {
    if (!pointer.tracked || pointer.direction.y >= -.05f || pointer.origin.y < .03f) return {};
    const float distance = -pointer.origin.y / pointer.direction.y;
    if (!(distance > 0 && distance < 15.f)) return {};
    auto point = pointer.origin + pointer.direction * distance;
    point.y = 0;
    return point;
}

bool Fadenwache::valid(Vec3 point) const {
    if (hall_) {
        const auto delta = point - hall_->at;
        const float side = delta.x * hall_->x.x + delta.z * hall_->x.z;
        const float depth = delta.x * hall_->z.x + delta.z * hall_->z.z;
        if (std::abs(side) > 1.94f || depth < .42f || depth > 11.f) return false;
    }
    if (!game_.hasLantern()) return true;
    if (game_.lanes() == 0) return game_.canPlaceEntrance(point, 0);
    if (tool_ == Tool::entrance) return game_.canPlaceEntrance(point, game_.lanes());
    return game_.canPlaceDefense(point, tool_ == Tool::trap, slot_);
}

void Fadenwache::place(Vec3 point) {
    if (!game_.hasLantern()) game_.placeLantern(point);
    else if (!game_.lanes()) game_.placeEntrance(point);
    else if (tool_ == Tool::entrance) {
        if (game_.placeEntrance(point, game_.lanes())) tool_ = Tool::tower;
    } else if (tool_ == Tool::tower) {
        if (game_.placeTower(point, slot_) && !game_.hasTrap()) tool_ = Tool::trap;
    } else game_.placeTrap(point);
}

void Fadenwache::advance(double seconds, const Controls& c) {
    head_ = c.head;
    if (!customRoom_ && !hall_ && !game_.hasLantern() && length(c.forward) > .01f)
        enterHall(c.head, c.forward);
    const auto dt = static_cast<float>(std::clamp(seconds, 0., .1));
    const auto phase = game_.phase();
    if (phase != Phase::paused) animation_ += dt;
    damage_ = std::max(0.f, damage_ - dt);
    if (phase == Phase::won || phase == Phase::lost || phase == Phase::paused) {
        pointer_ = {};
        if (c.x) reset();
        else if (phase == Phase::paused && c.b && c.left.tracked && c.right.tracked) game_.resume();
        else if (c.a) {
            game_.retry();
            slot_ = 0;
            tool_ = Tool::tower;
        }
        return;
    }
    if (phase == Phase::wave) {
        if (c.b || !c.left.tracked || !c.right.tracked) {
            suspend();
            return;
        }
        const int before = game_.health();
        game_.advance(dt, {c.head});
        if (before != game_.health()) damage_ = .45f;
        for (size_t i = 0; i < hands_.size() && game_.phase() == Phase::wave; ++i) {
            auto& hand = hands_[i];
            hand.aim = i ? c.right : c.left;
            const float trigger = i ? c.rightTrigger : c.leftTrigger;
            hand.cooldown = std::max(0.f, hand.cooldown - dt);
            hand.impact.remaining -= dt;
            if (trigger < .25f) {
                hand.armed = true;
                hand.firing = false;
            }
            if (hand.armed && trigger > .65f) hand.firing = true;
            if (hand.firing && hand.cooldown <= 0) {
                hand.origin = hand.aim.origin;
                game_.shoot(hand.origin, hand.aim.direction, i ? Pistol::gold : Pistol::cyan);
                hand.impact = game_.shot();
                hand.cooldown = .2f;
            }
        }
        if (game_.phase() != Phase::wave) {
            pointer_ = {};
            placementArmed_ = false;
            hands_ = {};
            slot_ = 0;
            tool_ = Tool::tower;
        }
        return;
    }

    pointer_ = c.left;
    if (c.b) {
        if (tool_ == Tool::entrance) tool_ = Tool::tower;
        else {
            const bool useRoom = hall_.has_value() && game_.wave() == 1;
            reset();
            customRoom_ = useRoom;
        }
        return;
    }
    if (phase == Phase::ready) {
        if (c.x) {
            if (tool_ != Tool::tower) {
                tool_ = Tool::tower;
                slot_ = 0;
            } else {
                const bool canShop = game_.wave() > 1 && game_.towerPrice() > 0;
                if (++slot_ >= game_.towerCount() + static_cast<int>(canShop)) {
                    tool_ = Tool::trap;
                    slot_ = 0;
                }
            }
        }
        if (c.y && game_.wave() > 1 && tool_ == Tool::tower) game_.upgrade(slot_);
        if (c.y && game_.wave() == 1 && !hall_) {
            slot_ = 0;
            if (game_.lanes() == Game::laneLimit) game_.clearExtraEntrances();
            else tool_ = tool_ == Tool::entrance ? Tool::tower : Tool::entrance;
        }
        if (c.a && c.left.tracked && c.right.tracked && tool_ != Tool::entrance) {
            game_.startWave();
            pointer_ = {};
            hands_ = {};
            hands_[0].aim = c.left;
            hands_[1].aim = c.right;
            return;
        }
    }
    if (!pointer_.tracked) placementArmed_ = false;
    else if (c.leftTrigger < .25f) placementArmed_ = true;
    else if (placementArmed_ && c.leftTrigger > .65f) {
        placementArmed_ = false;
        if (const auto point = floorPoint(pointer_); point && valid(*point)) place(*point);
    }
}

Hud Fadenwache::hud(bool hands) const {
    Hud h;
    h.style = Hud::Style::manor;
    const auto phase = game_.phase();
    const auto wave = "LV " + std::to_string(game_.wave()) + "/" + std::to_string(Game::waveCount);
    const auto lights = std::to_string(game_.health()) + " LIGHTS";
    if (phase == Phase::won || phase == Phase::lost) {
        h.title = phase == Phase::won ? "HOUSE SECURED" : game_.caught() ? "JUMPER HIT YOU" : "LANTERN OUT";
        h.status = wave + "  /  " + std::to_string(game_.defeated()) + " SPIDERS CLEARED";
        h.details[0] = phase == Phase::won ? "A PLAY AGAIN  /  X NEW ROOM" : "A RETRY LEVEL  /  X NEW ROOM";
    } else if (phase == Phase::paused) {
        h.title = "FADENWACHE";
        h.status = "B RESUME WITH BOTH HANDS";
        h.details[0] = "A RETRY  /  X NEW ROOM";
    } else if (phase == Phase::wave) {
        h.title = wave + "  /  " + lights;
        h.progress = static_cast<float>(game_.resolved()) / game_.waveSize();
        h.status = game_.webbed() ? "SHOOT THE WEB ON YOUR TOWER" :
                   damage_ > 0 ? "LANTERN HIT" : hands ? "LEFT CYAN / RIGHT GOLD" : "L CYAN  /  R GOLD  /  B PAUSE";
        if (hands && !game_.leap()) h.details[0] = "INDEX FIRE / R MIDDLE PAUSE";
        for (size_t i = 0; i < hands_.size(); ++i)
            if (hands_[i].impact.remaining > 0 && hands_[i].impact.hit == Hit::blocked)
                h.status = i ? "USE LEFT CYAN" : "USE RIGHT GOLD";
        if (const auto& jump = game_.leap()) {
            h.style = jump->onTarget ? Hud::Style::danger : Hud::Style::clear;
            h.progress = std::max(0.f, jump->warning() / 3.f);
            h.title = jump->warning() > 0 ? "JUMP IN " + std::to_string(int(std::ceil(jump->warning()))) : "JUMP";
            h.status = jump->onTarget ? "RED SPIDER / LEAN SIDEWAYS" : "CLEAR / HOLD POSITION";
        }
    } else {
        h.progress = static_cast<float>(game_.health()) / Game::initialHealth;
        if (phase == Phase::setup || tool_ == Tool::entrance) {
            h.title = !game_.hasLantern() ? "PLACE LANTERN" :
                      !game_.lanes() ? "MARK ENTRANCE" : game_.lanes() == 1 ? "SECOND ENTRANCE" : "THIRD ENTRANCE";
            h.status = hands ? "AIM LEFT / PINCH LEFT INDEX" : "AIM LEFT AT FLOOR  /  L PLACE";
            h.details[0] = !game_.hasLantern() ? "CHOOSE A CLEAR FLOOR AREA" : "KEEP ROUTE CLEAR  /  0.8-10 M";
            h.details[1] = hands ? "HOLD RIGHT MIDDLE TO GO BACK" : "B BACK";
        } else {
            h.title = wave + "  /  " + lights;
            const bool buying = slot_ == game_.towerCount();
            const auto item = tool_ == Tool::trap ? std::string("FOAM") :
                buying ? "BUY " + std::to_string(game_.towerPrice()) :
                "TOWER " + std::to_string(slot_ + 1) + " R" + std::to_string(game_.defense(slot_).rank);
            const auto coins = std::to_string(game_.coins()) + "C";
            h.status = hands ? item + " / " + coins : "L " + item + " / X NEXT / " + coins;
            h.details[0] = hands ? "L INDEX PLACE / R INDEX START" : "A START  /  B RESET";
            h.details[3] = hands ? "L MIDDLE NEXT / HOLD R MID RESET" : "L CYAN / R GOLD / DODGE RED";
            const std::string option = hands ? "L RING " : "Y ";
            if (hall_ && game_.wave() == 1) {
                h.title = "FADENWACHE";
                h.details[0] = hands ? "R INDEX START / L INDEX PLACE" : "A START / L PLACE";
                h.details[1] = hands ? "L MIDDLE NEXT / HOLD R MID AR" : "X NEXT / B PASSTHROUGH";
                h.details[3] = "LEAN SIDEWAYS TO DODGE RED";
            } else if (game_.wave() == 1)
                h.details[1] = option + (game_.lanes() == 1 ? "ADD SECOND ENTRANCE" :
                                game_.lanes() == 2 ? "ADD THIRD ENTRANCE" : "REMOVE EXTRA ENTRANCES");
            else if (buying) h.details[1] = game_.coins() < game_.towerPrice() ? "SAVE MORE COINS" :
                hands ? "L INDEX PLACE TO BUY" : "L PLACE TO BUY";
            else if (tool_ == Tool::tower && game_.upgradePrice(slot_))
                h.details[1] = option + "UPGRADE " + std::to_string(game_.upgradePrice(slot_)) + " COINS";
            else h.details[1] = "SHOOT WEBS TO FREE THE TOWER";
        }
        if (const auto point = floorPoint(pointer_); point && !valid(*point) &&
            !(tool_ == Tool::tower && slot_ == game_.towerCount() && game_.coins() < game_.towerPrice()))
            h.details[2] = phase == Phase::ready && tool_ != Tool::entrance ? "MOVE CLOSER TO A PATH" : "MOVE ENTRANCE FARTHER AWAY";
    }
    if (hands && (phase == Phase::won || phase == Phase::lost || phase == Phase::paused)) {
        if (phase == Phase::paused) h.status = "PINCH RIGHT MIDDLE TO RESUME";
        h.details[0] = phase == Phase::won ? "RIGHT INDEX PLAY AGAIN" : "RIGHT INDEX RETRY";
        h.details[1] = "HOLD LEFT MIDDLE FOR A NEW ROOM";
    }
    return h;
}

void Fadenwache::draw(std::vector<Instance>& out) const {
    out.clear();
    const bool building = game_.phase() == Phase::setup || game_.phase() == Phase::ready;
    if (hall_) out.push_back(*hall_);
    const Vec3 facing = hall_ ? hall_->z : Vec3{0,0,1};
    const Vec3 right{facing.z, 0, -facing.x};
    const auto lantern = game_.lantern();
    if (game_.hasLantern()) {
        out.push_back({Model::lantern, lantern, right, {0,1,0}, facing});
        for (int i = 0; i < game_.health(); ++i) {
            const float a = tau * i / Game::initialHealth + animation_ * .55f;
            out.push_back({Model::lamp, lantern + Vec3{.25f*std::cos(a), .36f + .015f*std::sin(3*a), .25f*std::sin(a)}});
        }
        ring(out, damage_ > 0 ? Model::dangerRing : Model::goldRing, lantern, .30f + .012f*std::sin(animation_*4));
    }
    for (int i = 0; i < game_.lanes(); ++i) {
        const auto from = game_.entrance(i);
        const auto route = game_.bend(i) - from;
        const auto front = route * (1.f / length(route));
        const Vec3 side{front.z, 0, -front.x};
        out.push_back({Model::entrance, from, side, {0,1,0}, front});
        const float shift = std::fmod(animation_ * (building ? .66f : 2.16f), 1.f);
        const bool live = !building && game_.incomingLane() == i && game_.incomingTime() < .42f;
        lane(out, from, game_.bend(i), shift, live);
        lane(out, game_.bend(i), lantern, shift, live);
        if (live) {
            const float size = .33f + std::max(game_.incomingTime(), 0.f) * .5f;
            out.push_back({Model::whiteRing, from + Vec3{0,.29f,0}, side*size, front, {0,size,0}});
        } else if (building && hall_) {
            out.push_back({pose(i%2 ? Model::goldSpider : Model::cyanSpider, animation_*14),
                           from + front*.28f, side, {0,1,0}, front});
        }
    }
    for (int i = 0; i < game_.towerCount(); ++i) {
        const auto& tower = game_.defense(i);
        if (!tower.placed) continue;
        const auto model = static_cast<Model>(static_cast<int>(Model::tower) + tower.rank - 1);
        out.push_back({model, tower.position});
        if (tower.webbed) out.push_back({Model::web, tower.position});
        if (building) ring(out, tool_ == Tool::tower && slot_ == i ? Model::goldRing : Model::cyanRing,
                           tower.position, Game::towerRange);
    }
    if (game_.hasTrap()) {
        out.push_back({Model::trap, game_.trap()});
        ring(out, Model::foamRing, game_.trap(), Game::trapRange);
    }
    for (const auto& spider : game_.spiders()) {
        const auto towards = game_.routePoint(spider.lane, spider.distance + .02f) - game_.routePoint(spider.lane, spider.distance);
        const auto front = towards * (1.f / length(towards));
        const bool cyan = spider.color == Pistol::cyan;
        const auto model = pose(cyan ? Model::cyanSpider : Model::goldSpider,
                                animation_ * (spider.species == Species::runner ? 22 : 14) + spider.stride);
        out.push_back({model, spider.position, {front.z, 0, -front.x}, {0, 1, 0}, front});
        if (spider.species != Species::crawler) {
            auto accessory = out.back();
            accessory.model = spider.species == Species::runner ? Model::runnerFins : Model::weaverCrown;
            out.push_back(accessory);
        }
        // The chevron also identifies the correct hand without relying on hue.
        const Vec3 eye{head_.x - spider.position.x, 0, head_.z - spider.position.z};
        const Vec3 across = length(eye) > .01f ? Vec3{eye.z,0,-eye.x} * (1.f/length(eye)) : right;
        const float size = std::max(.06f, length(eye) * .011f);
        const auto center = spider.position + Vec3{0,.27f + size,0};
        const auto arrow = across * (cyan ? -size*.58f : size*.58f);
        for (float dy : {-size, size})
            beam(out, cyan ? Model::cyanBeam : Model::goldBeam,
                 center + arrow, center - arrow + Vec3{0,dy,0}, size*.22f);
    }
    if (const auto& jump = game_.leap(); jump && !jump->landed()) {
        const auto side = jump->sideways;
        const Vec3 front{-side.z, 0, side.x};
        const float anger = std::min(1.f, jump->ticks / float(Leap::chargeTicks));
        const float gleam = .5f + .5f * std::sin(anger * (22.f + 16.f * anger));
        const float scale = 1.15f + .21f * anger + .11f * gleam;
        out.push_back({pose(Model::redSpider, animation_*18), jump->position,
                       side * scale, {0, scale, 0}, front * scale});
        const Vec3 floor{jump->position.x,0,jump->position.z};
        ring(out, Model::dangerRing, floor, .25f + .07f * gleam);
        if (jump->warning() > 0) ring(out, Model::dangerRing, floor, .72f - .48f * anger);
        ring(out, jump->onTarget ? Model::dangerRing : Model::foamRing,
             {jump->target.x, 0, jump->target.z}, .30f);
        const auto marker = jump->position + Vec3{0,.32f,0};
        beam(out, Model::dangerBeam, marker, marker + Vec3{0,.12f,0}, .016f + .012f * gleam);
        beam(out, Model::dangerBeam, marker - Vec3{0,.045f,0}, marker - Vec3{0,.066f,0}, .019f);
    }
    if (pointer_.tracked) {
        const auto point = floorPoint(pointer_);
        const bool ok = point && (!building || valid(*point));
        const auto color = building ? (ok ? Model::cyanBeam : Model::dangerBeam) : Model::whiteBeam;
        beam(out, color, pointer_.origin, point.value_or(pointer_.origin + pointer_.direction * 3.f), .0025f);
        if (point) {
            ring(out, !building ? Model::whiteRing : ok ? Model::cyanRing : Model::dangerRing, *point, building ? .09f : .042f);
            if (building && ok) {
                if (game_.hasLantern() && (!game_.lanes() || tool_ == Tool::entrance)) lane(out, *point, lantern, 0, true);
                else if (game_.lanes()) {
                    const bool trap = tool_ == Tool::trap;
                    ring(out, trap ? Model::foamRing : Model::cyanRing, *point, trap ? Game::trapRange : Game::towerRange);
                }
            }
        }
    }
    if (game_.phase() != Phase::wave) return;
    for (size_t i = 0; i < hands_.size(); ++i) {
        const auto& aim = hands_[i].aim;
        if (!aim.tracked) continue;
        const auto z = aim.direction;
        const auto across = cross(std::abs(z.y) < .99f ? Vec3{0,1,0} : Vec3{0,0,1}, z);
        const auto x = across * (1.f / length(across));
        const auto recoil = std::max(0.f, hands_[i].cooldown * 7.f - .4f);
        out.push_back({i ? Model::goldPistol : Model::cyanPistol,
                       aim.origin - z * (.018f*recoil), x, cross(z,x), z});
        const auto point = floorPoint(aim);
        beam(out, i ? Model::goldBeam : Model::cyanBeam, aim.origin,
             point.value_or(aim.origin + z * 3.f), .0018f);
        if (point) ring(out, i ? Model::goldRing : Model::cyanRing, *point, .043f);
    }
    for (int i = -2; i < game_.towerCount(); ++i) {
        const bool pulse = i >= 0;
        const auto* effect = pulse ? &game_.defense(i).pulse : &hands_[i+2].impact;
        if (effect->remaining <= 0) continue;
        const auto from = pulse ? game_.defense(i).position + Vec3{0, .29f, 0} : hands_[i+2].origin;
        const auto color = pulse ? Model::whiteBeam : i == -2 ? Model::cyanBeam : Model::goldBeam;
        beam(out, color, from, effect->position, .007f);
        if (effect->hit == Hit::blocked) {
            ring(out, Model::dangerRing, effect->position, .18f);
        } else if (effect->hit != Hit::miss) {
            const float spread = .04f + (.16f - effect->remaining);
            for (int i = 0; i < 6; ++i) {
                const float a = tau * i / 6;
                out.push_back({Model::spark, effect->position + Vec3{std::cos(a), .4f, std::sin(a)} * spread});
            }
        }
    }
}

}  // namespace questxhr::spider_defense
