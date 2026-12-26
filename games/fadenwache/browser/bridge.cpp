#include "spider_defense.hpp"

#include <algorithm>
#include <cmath>
#include <utility>

using namespace questxhr::spider_defense;
using questxhr::Vec3;

namespace {
Game game;
enum Tool { tower, foam, lantern, doorA, doorB, doorC };
constexpr Vec3 floor(float x, float z) { return {x, 0, z}; }

bool layout(Game& next, Vec3 light, Vec3 first, Vec3 second, Vec3 third) {
    return next.placeLantern(light) && next.placeEntrance(first) && next.placeEntrance(second, 1) &&
           next.placeEntrance(third, 2);
}

// A level checkpoint has no browser objects, wall-clock times or live enemies.
// Header: level, total kills, coins, lantern, three entrances, foam, tower count.
// Tower records: rank, present flag, position.
constexpr int saveSize = 15 + Game::towerLimit * 4;
std::array<float, saveSize> saved{};
}

// Keep all game decisions in the native simulation. JavaScript supplies 3D rays.
#define API(name) extern "C" __attribute__((export_name(#name)))

API(reset) void reset() {
    game = {};
    layout(game, floor(0, 10.1f), floor(-1.68f, .55f), floor(0, .55f), floor(1.68f, .55f));
    game.placeTower(floor(-1.09f, 7.8f));
    game.placeTrap(floor(1.45f, 5.85f));
}

API(place) bool place(int tool, float x, float z, bool commit, int slot) {
    if (game.phase() != Phase::ready || tool < tower || tool > doorC) return false;
    const auto position = floor(x, z);
    if (tool == tower || tool == foam) {
        if (!commit) return game.canPlaceDefense(position, tool == foam, slot);
        return tool == tower ? game.placeTower(position, slot) : game.placeTrap(position);
    }
    if (game.wave() != 1) return false;
    Game next;
    if (!layout(next, tool == lantern ? position : game.lantern(),
                tool == doorA ? position : game.entrance(), tool == doorB ? position : game.entrance(1),
                tool == doorC ? position : game.entrance(2))) return false;
    if (commit) {
        if (game.hasTower()) next.placeTower(game.tower());
        if (game.hasTrap()) next.placeTrap(game.trap());
        game = std::move(next);
    }
    return true;
}

API(upgrade) bool upgrade(int slot) { return game.upgrade(slot); }
API(start) bool start() { return game.startWave(); }
API(pause) void pauseGame() { game.pause(); }
API(resume) void resume() { game.resume(); }
API(retry) void retry() { game.retry(); }
API(tick) void tick(double seconds, float x, float y, float z, int lane) {
    game.advance(seconds, {{x, y, z}, lane});
}
API(shoot) int shoot(float x, float y, float z, float dx, float dy, float dz, int hand) {
    if (hand < 0 || hand > 1) return 0;
    return static_cast<int>(game.shoot({x, y, z}, {dx, dy, dz}, static_cast<Pistol>(hand)));
}

API(saveSize) int checkpointSize() { return saveSize; }
API(save) float* save() {
    saved.fill(0);
    auto* p = saved.data();
    const auto point = [&](Vec3 pos) { *p++ = pos.x; *p++ = pos.z; };
    *p++ = game.wave();
    *p++ = game.defeated();
    *p++ = game.coins();
    point(game.lantern());
    point(game.entrance());
    point(game.entrance(1));
    point(game.entrance(2));
    *p++ = game.hasTrap();
    point(game.trap());
    *p++ = game.towerCount();
    for (int i = 0; i < game.towerCount(); ++i) {
        const auto& tower = game.defense(i);
        *p++ = tower.rank;
        *p++ = tower.placed;
        point(tower.position);
    }
    return saved.data();
}

API(load) bool load(bool legacy) {
    if (!std::ranges::all_of(saved, [](float v) { return std::isfinite(v) && std::abs(v) <= 10000; })) return false;
    const auto point = [](int i) { return floor(saved[i], saved[i + 1]); };
    const auto inside = [](Vec3 v) { return std::abs(v.x) < 1.94f && v.z > .32f && v.z < 10.52f; };
    const int count = static_cast<int>(saved[14]);
    Game next;
    if (count < 1 || count > Game::towerLimit || !inside(point(3)) || !inside(point(5)) || !inside(point(7)) ||
        !inside(point(9)) || !layout(next, point(3), point(5), point(7), point(9)) ||
        (saved[11] && (!inside(point(12)) || !next.placeTrap(point(12))))) return false;
    std::array<Tower, Game::towerLimit> towers{};
    for (int i = 0; i < count; ++i) {
        const int offset = 15 + 4 * i;
        towers[i].rank = static_cast<int>(saved[offset]);
        towers[i].placed = saved[offset + 1] != 0;
        towers[i].position = point(offset + 2);
        if (towers[i].placed && !inside(towers[i].position)) return false;
    }
    if (legacy) {
        // Validate the old 100-spider ledger before replaying its purchases at
        // today's prices. Keep the level, lost lights, and placement priority.
        constexpr int oldPrice[]{0, 70, 245, 445, 695};
        constexpr int oldBoost[]{0, 110, 300};
        const int rooms = static_cast<int>(saved[0]) - 1;
        const int lost = 100 * rooms - static_cast<int>(saved[1]);
        if (rooms < 0 || rooms >= Game::waveCount || lost < 0 || lost > 4 * rooms) return false;
        int spent = 0;
        for (int i = 0; i < count; ++i) {
            if (towers[i].rank < 1 || towers[i].rank > 3 || (i && !towers[i].placed)) return false;
            spent += oldPrice[i] + oldBoost[towers[i].rank - 1];
        }
        const int bonus = 3 * (rooms * Game::initialHealth - lost);
        if (saved[2] < 0 || saved[2] + spent != saved[1] + bonus) return false;
        const int kills = rooms * Game::spidersPerLevel - lost;
        Tower starter = towers.front();
        starter.rank = 1;
        if (!next.restore(rooms + 1, kills, kills + bonus, std::span(&starter, 1))) return false;
        for (int i = 1; i < count && next.coins() >= next.towerPrice(); ++i)
            if (!next.placeTower(towers[i].position, i)) return false;
        for (int i = 0; i < next.towerCount(); ++i)
            for (int j = 1; j < towers[i].rank; ++j)
                if (!next.upgrade(i)) break;
    } else if (!next.restore(saved[0], saved[1], saved[2], std::span(towers).first(count))) return false;
    game = std::move(next);
    return true;
}

API(snapshot) const float* snapshot() {
    // Read synchronously before another simulation call. See read() in the HTML.
    static float data[47 + 9 * Game::towerLimit + 5 * Game::spidersPerLevel];
    auto* p = data;
    const auto point = [&](Vec3 pos) { *p++ = pos.x; *p++ = pos.z; };
    *p++ = static_cast<int>(game.phase());
    *p++ = game.health();
    *p++ = game.wave();
    *p++ = game.waveSize();
    *p++ = game.spawned();
    *p++ = game.defeated();
    *p++ = game.lanes();
    *p++ = game.hasTrap();
    point(game.lantern());
    point(game.entrance());
    point(game.entrance(1));
    point(game.trap());
    point(game.shot().position);
    *p++ = game.coins();
    *p++ = game.reward();
    *p++ = game.towerPrice();
    *p++ = Game::waveCount;
    *p++ = game.level().rush;
    *p++ = game.level().runnerPercent;
    *p++ = game.towerCount();
    *p++ = game.spiders().size();
    point(game.entrance(2));
    for (int i = 0; i < Game::laneLimit; ++i) point(game.bend(i));
    *p++ = game.incomingLane();
    *p++ = game.incomingTime();
    *p++ = game.resolved();
    *p++ = game.caught();
    *p++ = game.leap().has_value();
    if (const auto& jump = game.leap()) {
        point(jump->position);
        *p++ = jump->position.y;
        *p++ = jump->targetLane;
        *p++ = jump->onTarget;
        *p++ = jump->warning();
        *p++ = jump->flight();
        *p++ = std::atan2(-jump->sideways.z, jump->sideways.x);
    } else p += 8;
    for (int i = 0; i < game.towerCount(); ++i) {
        const auto& tower = game.defense(i);
        point(tower.position);
        *p++ = tower.placed;
        *p++ = tower.rank;
        *p++ = tower.webbed;
        *p++ = game.upgradePrice(i);
        point(tower.pulse.position);
        *p++ = tower.pulse.remaining;
    }
    for (const auto& spider : game.spiders()) {
        point(spider.position);
        *p++ = static_cast<int>(spider.species);
        *p++ = spider.lane;
        *p++ = static_cast<int>(spider.color);
    }
    return data;
}
