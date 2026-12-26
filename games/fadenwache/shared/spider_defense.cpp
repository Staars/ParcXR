#include "spider_defense.hpp"

#include <algorithm>
#include <cmath>

namespace questxhr::spider_defense {
namespace {
constexpr std::array<int, Game::towerLimit - 1> prices{30, 80, 150, 230};
constexpr std::array<int, Game::rankLimit - 1> upgrades{55, 90};
constexpr std::array<float, Game::rankLimit> cooldown{3.f, 2.4f, 1.9f};
constexpr double fixedStep = 1.0 / Leap::ticksPerSecond;
float dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
float length(Vec3 v) { return std::sqrt(dot(v, v)); }
bool onFloor(Vec3 v) { return std::isfinite(v.x) && v.y == 0 && std::isfinite(v.z); }
}

Level Game::level() const {
    // Tighten the spawn spacing and add more specialists in each new hall.
    const float difficulty = static_cast<float>(wave_) / (waveCount - 1);
    return {.interval = .66f - .38f * difficulty, .speed = .60f + .54f * difficulty,
            .runnerPercent = wave_ ? 10 + wave_ : 0, .weaverPercent = wave_ >= 2 ? 4 + wave_ / 3 : 0,
            .rush = wave() % 5 == 0};
}

int Game::towerPrice() const { return owned_ < towerLimit ? prices[owned_ - 1] : 0; }

int Game::upgradePrice(int slot) const {
    if (slot < 0 || slot >= owned_ || towers_[slot].rank >= rankLimit) return 0;
    return upgrades[towers_[slot].rank - 1];
}

bool Game::upgrade(int slot) {
    const int cost = upgradePrice(slot);
    if (phase_ != Phase::ready || !cost || bank_ < cost) return false;
    bank_ -= cost;
    ++towers_[slot].rank;
    return true;
}

bool Game::webbed() const {
    return std::ranges::any_of(towers_, [](const Tower& tower) { return tower.webbed; });
}

// Load only a completed level's checkpoint, into a freshly validated room.
bool Game::restore(int level, int cleared, int coins, std::span<const Tower> towers) {
    if (phase_ != Phase::ready || wave_ || defeated_ || level < 1 || level > waveCount ||
        cleared < (level - 1) * (spidersPerLevel - initialHealth + 1) ||
        cleared > (level - 1) * spidersPerLevel || coins < 0 || coins > (level - 1) * (spidersPerLevel + 3 * initialHealth) ||
        towers.empty() || towers.size() > towerLimit) return false;
    Game next = *this;
    next.towers_ = {};
    next.owned_ = static_cast<int>(towers.size());
    int spent = 0;
    for (int i = 0; i < next.owned_; ++i) {
        const auto& tower = towers[i];
        if (tower.rank < 1 || tower.rank > rankLimit || (i && !tower.placed)) return false;
        if (i) spent += prices[i - 1];
        for (int r = 1; r < tower.rank; ++r) spent += upgrades[r - 1];
        if (tower.placed && !next.placeTower(tower.position, i)) return false;
        next.towers_[i].rank = tower.rank;
    }
    const int lostLights = (level - 1) * spidersPerLevel - cleared;
    if (coins + spent != cleared + 3 * ((level - 1) * initialHealth - lostLights)) return false;
    next.wave_ = level - 1;
    next.defeated_ = cleared;
    next.bank_ = coins;
    *this = next;
    return true;
}

bool Game::placeLantern(Vec3 position) {
    if (phase_ != Phase::setup || !onFloor(position)) return false;
    lantern_ = position;
    hasLantern_ = true;
    return true;
}

bool Game::canPlaceEntrance(Vec3 position, int lane) const {
    if ((phase_ != Phase::setup && phase_ != Phase::ready) || !hasLantern_ || wave_ != 0 ||
        lane < 0 || lane > lanes_ || lane >= laneLimit || !onFloor(position)) return false;
    const float distance = length(lantern_ - position);
    if (distance < minLane || distance > maxLane) return false;
    for (int i = 0; i < lanes_; ++i)
        if (lane != i && length(position - entrances_[i]) < .6f) return false;
    return true;
}

bool Game::placeEntrance(Vec3 position, int lane) {
    if (!canPlaceEntrance(position, lane)) return false;
    entrances_[lane] = position;
    lanes_ = std::max(lanes_, lane + 1);
    rebuildRoutes();
    phase_ = Phase::ready;
    return true;
}

void Game::clearExtraEntrances() {
    if (phase_ == Phase::ready && wave_ == 0) {
        lanes_ = 1;
        rebuildRoutes();
    }
}

void Game::rebuildRoutes() {
    // When three far entrances line up, keep the lanes separate until the
    // last quarter. Irregular or short room layouts use direct routes.
    const Vec3 middle = lantern_ - entrances_[1];
    const float distance = length(middle);
    for (int i = 0; i < lanes_; ++i) {
        const Vec3 route = lantern_ - entrances_[i];
        bends_[i] = entrances_[i] + route * .75f;
        if (lanes_ == laneLimit && distance > 3.f &&
            length(entrances_[i] - entrances_[1]) < distance * .35f &&
            std::abs(dot(entrances_[i] - entrances_[1], middle)) < distance * distance * .1f)
            bends_[i] = entrances_[i] + middle * .75f;
        firstSegments_[i] = length(bends_[i] - entrances_[i]);
        lengths_[i] = firstSegments_[i] + length(lantern_ - bends_[i]);
    }
}

Vec3 Game::routePoint(int lane, float distance) const {
    const auto bend = bends_[lane];
    const float first = firstSegments_[lane];
    if (distance <= first)
        return entrances_[lane] + (bend - entrances_[lane]) * (distance / first);
    return bend + (lantern_ - bend) * ((distance - first) / (lengths_[lane] - first));
}

int Game::incomingLane() const {
    if (!lanes_ || spawned_ == waveSize()) return -1;
    if (lanes_ < laneLimit) return (spawned_ + wave_) % lanes_;
    // Sweep across all three lanes, reverse, then alternate double attacks.
    constexpr int pattern[]{0, 1, 2, 1, 0, 2, 2, 0, 1, 1, 2, 0};
    return (pattern[spawned_ % 12] + wave_ + spawned_ / 12) % lanes_;
}

bool Game::canPlaceDefense(Vec3 position, bool trap, int slot) const {
    if (phase_ != Phase::ready || !onFloor(position) || length(position - lantern_) < .4f) return false;
    if (!trap && (slot < 0 || slot > owned_ || slot >= towerLimit ||
        (slot == owned_ && bank_ < towerPrice()) || (hasTrap_ && length(position - trap_) < .45f))) return false;
    for (int i = 0; i < owned_; ++i) {
        if ((trap || slot != i) && towers_[i].placed && length(position - towers_[i].position) < .45f)
            return false;
    }
    // Keep each defense within reach of at least one path.
    for (int i = 0; i < lanes_; ++i) {
        auto from = entrances_[i];
        for (const auto to : {bends_[i], lantern_}) {
            const auto leg = to - from;
            const float along = std::clamp(dot(position - from, leg) / std::max(.000001f, dot(leg, leg)), 0.f, 1.f);
            if (length(position - (from + leg * along)) <= (trap ? trapRange : towerRange))
                return true;
            from = to;
        }
    }
    return false;
}

bool Game::placeTower(Vec3 position, int slot) {
    if (!canPlaceDefense(position, false, slot)) return false;
    // Charge only when the new tower is successfully placed.
    if (slot == owned_) {
        bank_ -= towerPrice();
        ++owned_;
    }
    towers_[slot].position = position;
    towers_[slot].placed = true;
    return true;
}

bool Game::placeTrap(Vec3 position) {
    if (!canPlaceDefense(position, true)) return false;
    trap_ = position;
    hasTrap_ = true;
    return true;
}

bool Game::startWave() {
    if (phase_ != Phase::ready) return false;
    phase_ = Phase::wave;
    spawned_ = 0;
    spawnTimer_ = 0;
    shot_ = {};
    reward_ = 0;
    for (auto& tower : towers_) {
        tower.timer = 0;
        tower.pulse = {};
        tower.webbed = false;
    }
    accumulator_ = 0;
    return true;
}

void Game::pause() {
    if (phase_ == Phase::wave) {
        phase_ = Phase::paused;
        accumulator_ = 0;
    }
}

void Game::resume() {
    if (phase_ == Phase::paused) phase_ = Phase::wave;
}

void Game::retry() {
    if (phase_ != Phase::won && phase_ != Phase::lost && phase_ != Phase::paused) return;
    if (phase_ == Phase::won) {
        wave_ = defeated_ = bank_ = 0;
        owned_ = 1;
        towers_[0].rank = 1;
        std::fill(towers_.begin() + 1, towers_.end(), Tower{});
    } else defeated_ -= earned_;
    spawned_ = earned_ = reward_ = 0;
    health_ = initialHealth;
    spiders_.clear();
    leap_.reset();
    for (auto& tower : towers_) {
        tower.webbed = false;
        tower.pulse = {};
    }
    shot_ = {};
    phase_ = Phase::ready;
}

void Game::advance(double seconds, Player player) {
    if (phase_ != Phase::wave || !std::isfinite(seconds) || seconds <= 0) return;
    accumulator_ += std::min(seconds, .1);
    while (accumulator_ >= fixedStep && phase_ == Phase::wave) {
        step(static_cast<float>(fixedStep), player);
        accumulator_ -= fixedStep;
    }
}

void Game::checkWave() {
    if (spawned_ != waveSize() || !spiders_.empty() || leap_) return;
    for (auto& tower : towers_) tower.webbed = false;
    reward_ = earned_ + 3 * health_;
    bank_ += reward_;
    earned_ = 0;
    if (wave_ == waveCount - 1) phase_ = Phase::won;
    else {
        ++wave_;
        spawned_ = 0;
        health_ = initialHealth;
        phase_ = Phase::ready;
    }
}

void Game::advanceLeap(Player player) {
    auto& jump = *leap_;
    ++jump.ticks;
    jump.onTarget = jump.targetLane >= 0 ? player.lane == jump.targetLane :
        std::abs(dot(player.head - jump.target, jump.sideways)) < .30f;
    if (jump.ticks <= Leap::chargeTicks) {
        // Scuttle into view, then brace before launching at the locked point.
        const float u = jump.warning() / 3.f;
        jump.position = entrances_[jump.lane] * (u*u) + jump.launch * (1.f-u*u);
        return;
    }
    const float u = jump.flight();
    jump.position = jump.launch + (jump.target - jump.launch) * u + Vec3{0, 3.2f*u*(1.f-u), 0};
    if (!jump.landed()) return;
    if (jump.onTarget) {
        phase_ = Phase::lost;
        return;
    }
    // A dodge counts as clearing one of the twenty enemies for the checkpoint.
    ++defeated_;
    ++earned_;
    leap_.reset();
}

void Game::step(float seconds, Player player) {
    const auto settings = level();
    if (leap_) {
        advanceLeap(player);
        if (phase_ == Phase::lost) return;
    }
    shot_.remaining = std::max(0.f, shot_.remaining - seconds);
    spawnTimer_ -= seconds;
    if (spawned_ < waveSize() && spawnTimer_ <= 0) {
        const int lane = incomingLane();
        if (!leap_ && (spawned_ == 4 || (wave() >= 11 && spawned_ == 18))) {
            const auto launch = routePoint(lane, .56f * lengths_[lane]);
            const auto delta = player.head - launch;
            const Vec3 lateral{delta.z, 0, -delta.x};
            const float distance = length(lateral);
            const auto side = distance > .01f ? lateral * (1.f / distance) : Vec3{1, 0, 0};
            const Vec3 target{player.head.x, std::max(.22f, player.head.y - .46f), player.head.z};
            leap_ = Leap{entrances_[lane], launch, target, side, lane, player.lane};
        } else {
            const int roll = (spawned_ * 37 + wave_ * 17) % 100;
            const auto species = roll < settings.weaverPercent ? Species::weaver :
                roll < settings.weaverPercent + settings.runnerPercent ? Species::runner : Species::crawler;
            const auto color = (spawned_ + wave_) % 2 ? Pistol::cyan : Pistol::gold;
            spiders_.push_back({entrances_[lane], 0, lane, species, false, spawned_ * 2.4f, color});
        }
        ++spawned_;
        // Every fifth room has alternating surges and breathing space.
        const float burst = lanes_ == laneLimit ? (spawned_ % 3 == 0 ? 1.72f : .64f) : 1.f;
        spawnTimer_ += settings.interval * burst * (settings.rush ? (spawned_ % 10 < 5 ? .62f : 1.38f) : 1.f);
    }
    for (auto it = spiders_.begin(); it != spiders_.end();) {
        auto& spider = *it;
        const float scale = std::clamp(lengths_[spider.lane] / 5.f, .62f, 1.f);
        float speed = settings.speed * scale * (spider.species == Species::runner ? 1.75f : 1.f);
        if (hasTrap_ && length(spider.position - trap_) <= trapRange) speed *= .38f;
        spider.distance += speed * seconds;
        const int lane = spider.lane;
        if (spider.distance >= lengths_[lane]) {
            it = spiders_.erase(it);
            if (--health_ == 0) {
                phase_ = Phase::lost;
                return;
            }
            continue;
        }
        // Each spider scuttles across its own narrow strip of floor. Taper
        // toward both endpoints and use less space on short tracked routes.
        const float fraction = spider.distance / lengths_[lane];
        const Vec3 route = lantern_ - entrances_[lane];
        const float width = std::min(lengths_[lane] * .06f, .12f + wave_ * .006f);
        const float sway = width * std::sin(3.14159265f * fraction) *
                           std::sin(spider.distance * 2.8f + spider.stride);
        spider.position = routePoint(lane, spider.distance) +
                          Vec3{route.z, 0, -route.x} * (sway / lengths_[lane]);
        if (spider.species == Species::weaver && !spider.spunWeb) {
            for (auto& tower : towers_) {
                if (tower.placed && !tower.webbed && length(spider.position - tower.position) <= towerRange + .25f) {
                    spider.spunWeb = tower.webbed = true;
                    break;
                }
            }
        }
        ++it;
    }

    for (auto& tower : towers_) {
        if (!tower.placed) continue;
        tower.pulse.remaining = std::max(0.f, tower.pulse.remaining - seconds);
        tower.timer = std::max(0.f, tower.timer - seconds);
        if (tower.webbed || tower.timer > 0) continue;
        auto target = spiders_.end();
        float closest = INFINITY;
        for (auto it = spiders_.begin(); it != spiders_.end(); ++it) {
            const float remaining = lengths_[it->lane] - it->distance;
            if (remaining < closest && length(it->position - tower.position) <= towerRange) {
                closest = remaining;
                target = it;
            }
        }
        if (target != spiders_.end()) {
            tower.pulse = {target->position + Vec3{0, .08f, 0}, .16f, Hit::spider};
            spiders_.erase(target);
            ++defeated_;
            ++earned_;
            tower.timer = cooldown[tower.rank - 1];
        }
    }
    checkWave();
}

Hit Game::shoot(Vec3 origin, Vec3 direction, Pistol pistol) {
    const float magnitude = length(direction);
    if (phase_ != Phase::wave || !std::isfinite(length(origin)) ||
        !std::isfinite(magnitude) || magnitude < .0001f) return Hit::miss;
    direction = direction * (1.f / magnitude);
    float nearest = INFINITY;
    const auto intersects = [&](Vec3 center, float radius) {
        const Vec3 offset = center - origin;
        const float along = dot(offset, direction);
        if (along < 0 || along >= nearest) return false;
        const Vec3 perpendicular = offset - direction * along;
        if (dot(perpendicular, perpendicular) > radius * radius) return false;
        nearest = along;
        return true;
    };
    Tower* clear = nullptr;
    for (auto& tower : towers_)
        if (tower.webbed && intersects(tower.position + Vec3{0, .26f, 0}, .17f)) clear = &tower;
    auto target = spiders_.end();
    for (auto it = spiders_.begin(); it != spiders_.end(); ++it) {
        if (intersects(it->position + Vec3{0, .085f, 0}, .16f)) target = it;
    }
    if (target != spiders_.end()) {
        if (target->color != pistol) {
            shot_ = {target->position + Vec3{0, .085f, 0}, .12f, Hit::blocked};
            return Hit::blocked;
        }
        shot_ = {target->position + Vec3{0, .085f, 0}, .16f, Hit::spider};
        spiders_.erase(target);
        ++defeated_;
        ++earned_;
        checkWave();
        return Hit::spider;
    }
    if (clear) {
        clear->webbed = false;
        shot_ = {clear->position + Vec3{0, .26f, 0}, .16f, Hit::web};
        return Hit::web;
    }
    shot_ = {origin + direction * 3.f, .06f, Hit::miss};
    return Hit::miss;
}

}  // namespace questxhr::spider_defense
