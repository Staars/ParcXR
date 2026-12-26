#include "fadenwache.hpp"

#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>

using questxhr::Vec3;
using namespace questxhr::spider_defense;

void require(bool condition, const char* message) {
    if (!condition) {
        std::cerr << message << '\n';
        std::exit(1);
    }
}

constexpr Player middle{{0,1.58f,12.55f}, 1}, left{{-1.45f,1.58f,12.55f}, 0};

void tick(Game& game, int frames, Player player = middle) {
    for (int i = 0; i < frames; ++i) game.advance(1.0 / 90.0, player);
}

int main(int argc, char** argv) {
    Game game;
    require(!game.startWave() && !game.placeEntrance({0, 0, 2}), "Setup must start with the lantern");
    require(!game.placeLantern({NAN, 0, 0}) && !game.placeLantern({0, .5f, 0}), "Invalid floor points");
    require(game.placeLantern({}), "Lantern placement failed");
    require(!game.placeEntrance({0, 0, .1f}) && !game.placeEntrance({0, 0, 11}), "Route limits");
    require(game.placeEntrance({0, 0, 2}) && game.placeEntrance({2, 0, 0}, 1), "Two entrances");
    require(!game.placeTower({5, 0, 5}) && !game.placeTrap({5, 0, 5}), "Defense must reach a path");
    require(game.startWave() && !game.placeTower({0, 0, 1}), "Cannot build during a wave");
    tick(game, 1);
    require(game.spiders().size() == 1, "First spider did not spawn");
    require(game.shoot({0, 1, 0}, {0, 1, 0}, Pistol::cyan) == Hit::miss, "A backwards shot must miss");
    game.pause();
    const auto position = game.spiders()[0].position;
    tick(game, 180);
    require(game.spiders()[0].position.z == position.z && game.shoot({0, 1, 0}, {0, -1, 2}, Pistol::cyan) == Hit::miss,
            "Paused game must not advance or shoot");
    game.resume();
    {
        const auto spider = game.spiders().front();
        const auto origin = spider.position + Vec3{0, 1, 0};
        const auto wrong = spider.color == Pistol::cyan ? Pistol::gold : Pistol::cyan;
        require(game.shoot(origin, {0, -1, 0}, wrong) == Hit::blocked && game.defeated() == 0 &&
                game.spiders().size() == 1, "Wrong pistol must not defeat a spider");
    }

    bool runner = false, secondLane = false, cleared = false, towerKill = false;
    Level previous{};
    int total = 0;
    for (int wave = 1; wave <= Game::waveCount; ++wave) {
        require(game.wave() == wave, "Incorrect wave number");
        const auto level = game.level();
        require(game.waveSize() == 20 && (wave == 1 ||
                (level.interval < previous.interval && level.speed > previous.speed)),
                "Each room should have 20 increasingly fast and frequent enemies");
        previous = level;
        if (wave > 1) {
            require(!game.placeEntrance({0, 0, 3}), "Routes lock after wave one");
            require(game.placeTower({.3f, 0, 1.35f}) && game.placeTrap({1, 0, 0}), "Rebuild between waves");
            require(game.startWave(), "Next wave failed to start");
        }
        total += game.waveSize();
        for (int frame = 0; frame < 14000 && game.phase() == Phase::wave; ++frame) {
            tick(game, 1, game.leap() ? left : middle);
            towerKill |= game.pulse().remaining > 0;
            if (game.webbed()) {
                const auto top = game.tower() + Vec3{0, 1, 0};
                require(game.shoot(top, {0, -1, 0}, Pistol::cyan) == Hit::web && !game.webbed(), "Shoot web to restore tower");
                cleared = true;
            }
            if (!game.spiders().empty()) {
                const auto spider = game.spiders().front();
                secondLane |= spider.lane == 1;
                runner |= spider.species == Species::runner;
                const auto origin = spider.position + Vec3{0, 1, 0};
                require(game.shoot(origin, {0, -1, 0}, spider.color) == Hit::spider, "Aimed shot missed");
            }
        }
        require(game.phase() == (wave == Game::waveCount ? Phase::won : Phase::ready), "Wave transition failed");
        require(game.coins() == total + wave * 15, "Bank kills and surviving lights once per room");
        if (wave == 1) {
            Game shop = game;
            const int balance = shop.coins();
            const int price = shop.towerPrice();
            require(!shop.placeTower({8, 0, 0}, 1) && shop.coins() == balance, "Invalid placement must not charge");
            require(shop.placeTower({1.6f, 0, 0}, 1) && shop.coins() == balance - price, "Purchase extra tower");
            require(shop.placeTower({1.65f, 0, 0}, 1) && !shop.upgrade(1) && shop.coins() == balance - price,
                    "Free relocation and no overdraft");
            require(shop.startWave() && !shop.upgrade(0), "Cannot buy during combat");
            tick(shop, 120);
            require(shop.defeated() > total, "Extra tower should fire independently");
            tick(shop, 12500);
            require(shop.phase() == Phase::lost, "Unattended towers should not win alone");
            shop.retry();
            require(shop.coins() == balance - price && shop.towerCount() == 2 &&
                    shop.wave() == 2 && shop.defeated() == total && shop.health() == 5,
                    "Retry rolls back failed room earnings and preserves purchases");
        }
        if (wave == 20) {
            Game shop = game;
            require(shop.upgrade(0) && shop.upgrade(0) && !shop.upgrade(0), "Tower rank cap");
            for (int i = 1; i < Game::towerLimit; ++i)
                require(shop.placeTower({.45f + (i - 1) * .49f, 0, .54f}, i), "Fill tower slots");
            require(!shop.placeTower({.1f, 0, 1.8f}, Game::towerLimit) && !shop.towerPrice(), "Tower cap");
            std::array<Tower, Game::towerLimit> towers{};
            for (int i = 0; i < Game::towerLimit; ++i) towers[i] = shop.defense(i);
            Game restored;
            require(restored.placeLantern({}) && restored.placeEntrance({0, 0, 2}) &&
                    restored.placeEntrance({2, 0, 0}, 1) && restored.placeTrap({1, 0, 0}), "Restore layout");
            require(!restored.restore(21, total, shop.coins() + 1, towers), "Invalid balance must be rejected");
            require(restored.restore(21, total, shop.coins(), towers) && restored.defense(0).rank == 3 &&
                    restored.towerCount() == 5 && restored.wave() == 21, "Restore room checkpoint");
        }
    }
    require(total == 600 && runner && secondLane && cleared && towerKill && game.health() == 5 && game.defeated() == total,
            "Expected all species, routes, tower and a perfect win");
    game.retry();
    require(game.wave() == 1 && game.defeated() == 0 && game.lanes() == 2 && game.hasTower(), "Retry keeps layout");
    game.clearExtraEntrances();
    require(game.lanes() == 1, "Remove extra entrance");

    Game hall;
    require(hall.placeLantern({0, 0, 9.5f}) && hall.placeEntrance({-1.6f, 0, 0}) &&
            hall.placeEntrance({}, 1) && hall.placeEntrance({1.6f, 0, 0}, 2), "Three-lane layout");
    require(!hall.placeEntrance({}, 3) && !hall.placeEntrance({-1.55f, 0, 0}, 2),
            "Keep three distinct entrances");
    require(hall.placeTrap({1.6f, 0, 6}) && hall.placeTower({-1.6f, 0, 6}),
            "Placement should follow the parallel sections of the routes");
    require(hall.startWave(), "Start hall");
    tick(hall, 90);
    require(hall.spiders().size() == 3, "Opening group should arrive in one second");
    for (int i = 0; i < 3; ++i) {
        require(hall.spiders()[i].lane == i, "First group should use all three lanes");
        const auto entrance = hall.entrance(i);
        const auto position = hall.routePoint(i, 6);
        require(std::abs(position.x - entrance.x) < .001f && std::abs(position.z - 6) < .001f,
                "Lanes should stay parallel until the final approach");
    }

    while (!hall.leap() && hall.phase() == Phase::wave) tick(hall, 1);
    require(hall.leap() && hall.leap()->warning() == 3 && hall.leap()->targetLane == 1, "Lock current lane");
    hall.pause();
    tick(hall, 350, left);
    require(hall.leap()->warning() == 3 && hall.leap()->onTarget, "Pause freezes the countdown");
    hall.resume();
    tick(hall, 269, left);
    require(hall.leap()->warning() > 0 && !hall.leap()->onTarget && hall.leap()->position.y == 0,
            "Allow a full three seconds for a dodge");
    tick(hall, 1, left);
    require(hall.leap()->warning() == 0 && hall.leap()->targetLane == 1, "Target must stay locked");
    tick(hall, 27, left);
    require(hall.leap()->position.y > 1 && hall.leap()->flight() == .5f, "Jumper must leave the floor");
    auto returned = hall;
    tick(returned, 27);
    require(returned.phase() == Phase::lost && returned.caught() && returned.health() == 5,
            "Returning to the marked lane before impact is fatal even with full lights");
    returned.retry();
    require(!returned.leap() && !returned.caught() && returned.phase() == Phase::ready, "Clear leap on retry");
    tick(hall, 27, left);
    require(!hall.leap() && hall.phase() == Phase::wave && hall.defeated() == 1 && hall.coins() == 1,
            "Staying in another lane resolves the jumper once");

    Game tracked;
    require(tracked.placeLantern({9,0,0}) && tracked.placeEntrance({}) && tracked.startWave(), "Tracked lane");
    const Player headset{{11,1.65f,0}};
    while (!tracked.leap() && tracked.phase() == Phase::wave) tick(tracked, 1, headset);
    require(tracked.leap().has_value(), "Tracked warning");
    auto stationary = tracked;
    tick(stationary, 324, {{11.5f,1.3f,.04f}});
    require(stationary.caught(), "Head bob and forward motion do not clear a lateral attack");
    tick(tracked, 324, {{11,1.65f,.34f}});
    require(!tracked.leap() && tracked.defeated() == 1, "Tracked sideways movement works in a rotated room");

    Game lost;
    require(lost.placeLantern({}) && lost.placeEntrance({0, 0, 1}) && lost.startWave(), "Setup failed");
    tick(lost, 2000);
    require(lost.phase() == Phase::lost && lost.health() == 0, "Five arrivals should lose the game");
    lost.retry();
    require(lost.health() == 5 && lost.spiders().empty() && lost.phase() == Phase::ready, "Loss recovery");

    Game slow;
    slow.placeLantern({});
    slow.placeEntrance({0, 0, 2});
    slow.placeTrap({0, 0, 2});
    slow.startWave();
    tick(slow, 90);
    require(slow.spiders().front().distance < .15f, "Foam trap must slow movement");

    Fadenwache room;
    Controls controls{.left = {{0, 1, 0}, {0, -1, 0}, true}, .right = {{0, 1, 2}, {0, -1, 0}, true}};
    room.advance(.01, controls);
    controls.leftTrigger = 1;
    room.advance(.01, controls);
    controls.left.origin.z = 2;
    room.advance(.01, controls);
    require(room.game().hasLantern() && !room.game().lanes(), "Holding trigger must not duplicate placement");
    controls.leftTrigger = 0;
    room.advance(.01, controls);
    controls.leftTrigger = 1;
    room.advance(.01, controls);
    controls.a = true;
    room.advance(.01, controls);
    controls.a = false;
    room.advance(.02, controls);
    require(room.game().spiders().size() == 1, "Controller wave start");
    std::vector<Instance> instances;
    room.draw(instances);
    require(!instances.empty() && !room.hud().status.empty(), "Room geometry and controls");
    controls.rightTrigger = 1;
    room.advance(.02, controls);
    require(room.game().defeated() == 1, "Right controller must clear gold");
    controls.leftTrigger = 0;
    for (int i = 0; i < 9; ++i) room.advance(.09, controls);
    require(room.game().defeated() == 1 && room.game().shot().hit == Hit::blocked,
            "Held gold trigger must not clear cyan");
    controls.rightTrigger = 0;
    controls.leftTrigger = 1;
    room.advance(.02, controls);
    require(room.game().defeated() == 2, "Left controller must clear cyan independently");
    controls.left.tracked = false;
    room.advance(.02, controls);
    require(room.game().phase() == Phase::paused, "Losing the cyan hand should pause");
    controls.b = true;
    room.advance(.02, controls);
    require(room.game().phase() == Phase::paused, "Require both controllers to resume");
    controls.left.tracked = true;
    room.advance(.02, controls);
    controls.b = false;
    require(room.game().phase() == Phase::wave, "Resume when both controllers return");
    controls.right.tracked = false;
    room.advance(.02, controls);
    require(room.game().phase() == Phase::paused, "Tracking loss should pause");

    Fadenwache manor;
    Controls in{.left = controls.left, .right = controls.right, .head = {3,1.6f,2}, .forward = {1,0,0}};
    in.right.tracked = true;
    manor.advance(.02, in);
    require(manor.game().phase() == Phase::ready && manor.game().lanes() == 3 &&
            manor.game().hasTower() && manor.game().hasTrap(), "Ready hall needs all three lanes and defenses");
    const auto light = manor.game().lantern();
    require(std::abs(light.x-5.45f)<.001f && light.y == 0 && light.z == 2 &&
            manor.game().entrance(0).z < 2 && manor.game().entrance(2).z > 2, "Hall aligned to initial gaze");
    in.forward = {0,0,-1};
    in.head.x = 2;
    manor.advance(.02, in);
    manor.draw(instances);
    require(instances.front().model == Model::hall && manor.game().lantern().x == light.x,
            "Hall moved with head tracking");
    in.b = true;
    manor.advance(.02, in);
    in.b = false;
    manor.advance(.02, in);
    require(!manor.game().hasLantern() && manor.game().phase() == Phase::setup,
            "Manual passthrough setup not available");
    manor.reset();
    manor.advance(.02, in);
    in.a = true;
    manor.advance(.02, in);
    in.a = false;
    manor.advance(.02, in);
    require(manor.game().phase() == Phase::wave && manor.game().spiders().size() == 1, "Start in hall");

    require(argc == 2, "Missing Fadenwache asset path");
    std::ifstream file(argv[1], std::ios::binary);
    const std::vector<uint8_t> bytes(std::istreambuf_iterator<char>{file}, {});
    const auto atlas = makeAtlas(bytes);
    bool rejected = false;
    try { makeAtlas(std::span(bytes).first(bytes.size() - 1)); }
    catch (const std::runtime_error&) { rejected = true; }
    require(rejected, "Atlas loader accepted a truncated file");
    require(atlas.chunks.size() == static_cast<size_t>(Model::count), "Missing model");
    for (const auto& range : atlas.chunks)
        require(range.indexCount > 0 && range.firstIndex + range.indexCount <= atlas.indices.size(), "Invalid model range");
    for (const auto index : atlas.indices) require(index < atlas.vertices.size(), "Invalid atlas index");
    for (const auto& v : atlas.vertices)
        require(std::isfinite(v.position.x + v.position.y + v.position.z), "Non-finite model geometry");
}
