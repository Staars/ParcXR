#pragma once

#include "game.hpp"

#include <optional>

namespace questxhr::spider_defense {

enum class Phase { setup, ready, wave, paused, won, lost };
enum class Species { crawler, runner, weaver };
enum class Hit { miss, spider, web, blocked };
enum class Pistol { cyan, gold };

struct Spider {
    Vec3 position;
    float distance{};
    int lane{};
    Species species{};
    bool spunWeb{};
    float stride{};
    Pistol color{};
};

struct Ray {
    Vec3 origin, direction;
    bool tracked{};
};

struct Impact {
    Vec3 position{};
    float remaining{};
    Hit hit{};
};

struct Tower {
    Vec3 position{};
    int rank{1};
    bool placed{}, webbed{};
    float timer{};
    Impact pulse{};
};

struct Level {
    float interval, speed;
    int runnerPercent, weaverPercent;
    bool rush;
};

// Browser players occupy discrete lanes. With a tracked headset, measure
// lateral displacement across the attack line instead, in metres.
struct Player {
    Vec3 head{};
    int lane{-1};
};

struct Leap {
    static constexpr int ticksPerSecond = 90;
    static constexpr int chargeTicks = 3 * ticksPerSecond;
    static constexpr int flightTicks = 54;
    Vec3 position, launch, target, sideways;
    int lane{}, targetLane{-1}, ticks{};
    bool onTarget{true};
    float warning() const { return float(chargeTicks - ticks) / ticksPerSecond; }
    float flight() const { return ticks > chargeTicks ? float(ticks - chargeTicks) / flightTicks : 0.f; }
    bool landed() const { return ticks >= chargeTicks + flightTicks; }
};

// Metres in a stable, floor-level room space. Persistence and camera motion
// belong to the presentation layer so headsets can keep the real room fixed.
class Game {
public:
    static constexpr int initialHealth = 5;
    static constexpr int waveCount = 30;
    static constexpr int spidersPerLevel = 20;
    static constexpr int laneLimit = 3;
    static constexpr int towerLimit = 5;
    static constexpr int rankLimit = 3;
    static constexpr float towerRange = 1.f;
    static constexpr float trapRange = .58f;
    static constexpr float minLane = .8f;
    static constexpr float maxLane = 10.f;

    bool placeLantern(Vec3 position);
    bool placeEntrance(Vec3 position, int lane = 0);
    bool placeTower(Vec3 position, int slot = 0);
    bool placeTrap(Vec3 position);
    void clearExtraEntrances();
    bool startWave();
    void pause();
    void resume();
    void retry();
    void advance(double seconds, Player player);
    Hit shoot(Vec3 origin, Vec3 direction, Pistol pistol);

    Phase phase() const { return phase_; }
    int health() const { return health_; }
    int spawned() const { return spawned_; }
    int resolved() const { return spawned_ - static_cast<int>(spiders_.size()) - int(leap_.has_value()); }
    const std::optional<Leap>& leap() const { return leap_; }
    bool caught() const { return leap_ && leap_->landed(); }
    int defeated() const { return defeated_; }
    int wave() const { return wave_ + 1; }
    int waveSize() const { return spidersPerLevel; }
    Level level() const;
    int coins() const { return bank_ + earned_; }
    int reward() const { return reward_; }
    int towerCount() const { return owned_; }
    int towerPrice() const;
    int upgradePrice(int slot) const;
    bool upgrade(int slot);
    bool restore(int level, int cleared, int coins, std::span<const Tower> towers);
    bool hasLantern() const { return hasLantern_; }
    int lanes() const { return lanes_; }
    bool hasTower() const { return towers_[0].placed; }
    bool hasTrap() const { return hasTrap_; }
    bool webbed() const;
    Vec3 lantern() const { return lantern_; }
    Vec3 entrance(int lane = 0) const { return entrances_[lane]; }
    Vec3 bend(int lane) const { return bends_[lane]; }
    Vec3 routePoint(int lane, float distance) const;
    int incomingLane() const;
    float incomingTime() const { return spawnTimer_; }
    Vec3 tower() const { return towers_[0].position; }
    Vec3 trap() const { return trap_; }
    const Tower& defense(int slot) const { return towers_[slot]; }
    const Impact& pulse() const { return towers_[0].pulse; }
    const Impact& shot() const { return shot_; }
    const std::vector<Spider>& spiders() const { return spiders_; }
    bool canPlaceEntrance(Vec3 position, int lane) const;
    bool canPlaceDefense(Vec3 position, bool trap, int slot = 0) const;

private:
    void step(float seconds, Player player);
    void advanceLeap(Player player);
    void checkWave();
    void rebuildRoutes();
    Phase phase_{Phase::setup};
    Vec3 lantern_{}, trap_{};
    std::array<Vec3, laneLimit> entrances_{}, bends_{};
    std::array<float, laneLimit> lengths_{}, firstSegments_{};
    std::array<Tower, towerLimit> towers_{};
    bool hasLantern_{}, hasTrap_{};
    int lanes_{}, wave_{}, health_{initialHealth}, spawned_{}, defeated_{};
    int owned_{1}, bank_{}, earned_{}, reward_{};
    float spawnTimer_{};
    double accumulator_{};
    Impact shot_{};
    std::optional<Leap> leap_;
    std::vector<Spider> spiders_;
};

}  // namespace questxhr::spider_defense
