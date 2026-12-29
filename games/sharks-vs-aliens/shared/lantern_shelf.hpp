#pragma once

#include "course.hpp"
#include "pilot.hpp"

// Level 1. Divers follow two routes through the home to a lantern and steal its lights.
// course.hpp holds the rooms and every position. Nothing here swims, sees or shoots through walls.
namespace questxhr::sharks {

enum class Kind { scuba, armored, dpv };
enum class Phase { setup, wave, between, won, lost };
enum class Event { rush, snap, armor, caught, stolen, discHit, stripped, strike, eelCaught, waveClear, won, lost };

struct Moment { Event type; Vec3 at; };

struct Route {
    static constexpr int points = 97;
    std::array<Vec3,points> at;
    std::array<float,points> distance;
    explicit Route(std::span<const Vec3> corners);
    float length() const { return distance.back(); }
    Vec3 position(float along) const;
    Vec3 heading(float along) const;
private:
    std::pair<int,float> locate(float along) const;
};

struct Swimmer {
    Kind kind{};
    int route{}, hp{}, hits{};
    unsigned id{};
    float along{}, age{}, flash{}, slowed{};
    float speed() const { return kind==Kind::dpv ? .36f : .18f; }
    // Distance covered after a delay if no further disc hits.
    float ahead(float delay) const;
};

struct Eel {
    static constexpr float contact = .65f, recovered = 1.25f, cooldown = 7, range = .62f;
    int den{};
    float clock{-1}, rest{};
    Vec3 target;
    float lunge() const;
};

class LanternShelf {
public:
    static constexpr int initialLights = 5, waves = 3, capacity = 12, dens = std::size(home::dens);
    static constexpr float slowTime = 1.5f, slowFactor = .5f, size = Hunter::size;
    static constexpr float aimRadius = .19f, biteRadius = .13f, discRadius = .1f;
    static constexpr const Shell& shell = home::shell;
    static constexpr Vec3 lantern = home::lantern;

    LanternShelf();
    // Starts the next wave, or returns to the first setup after a win or loss.
    void start();
    bool moveEel(int den);
    void pause(bool on);
    void advance(double seconds, const Controls& input);

    Phase phase() const { return phase_; }
    bool paused() const { return paused_; }
    int wave() const { return wave_; }
    int waveSize() const;
    int spawned() const { return spawned_; }
    int lights() const { return lights_; }
    int stars() const { return phase_!=Phase::won ? 0 : lights_==initialLights ? 3 : lights_>=3 ? 2 : 1; }
    int bites() const { return bites_; }
    int eelCatches() const { return eelCatches_; }
    // The entrance the next diver comes through and the seconds until then, or -1.
    int nextRoute() const;
    float nextSpawn() const { return phase_==Phase::wave ? spawnTime_ : 0; }
    // One bit for every route the current or coming wave still uses.
    unsigned remainingRoutes() const;
    const Hunter& shark() const { return shark_; }
    // Seconds since the dash began, negative while the shark is still swimming closer.
    float strikeAge() const { return shark_.age-shark_.duration+greatWhite.strike(); }
    const Pistol& pistol() const { return pistol_; }
    const Eel& eel() const { return eel_; }
    const auto& swimmers() const { return swimmers_; }
    const Route& route(int side) const { return routes_[side]; }
    Vec3 position(const Swimmer& s) const { return routes_[s.route].position(s.along); }
    Vec3 heading(const Swimmer& s) const { return routes_[s.route].heading(s.along); }
    std::array<Body,capacity> bodies() const;
    int aimed(Aim aim, float* distance = nullptr) const;
    // Presentation consumes these after one or more calls to advance().
    std::span<const Moment> events() const { return {events_.data(),eventCount_}; }
    void clearEvents() { eventCount_ = 0; }

private:
    void tick(float dt);
    void steer(Aim aim);
    bool intercept(Aim aim);
    void prowl(float dt);
    void bite(Vec3 jaw, bool eel);
    void hunt(float dt);
    void emit(Event type, Vec3 at);
    std::array<Route,2> routes_;
    std::array<Swimmer,capacity> swimmers_{};
    std::array<Moment,64> events_{};
    size_t eventCount_{};
    Hunter shark_;
    unsigned prey_{}, serial_{};
    float retry_{};
    Pistol pistol_;
    std::array<float,10> range_{};
    Eel eel_;
    Clicks clicks_;
    Trigger fire_, reload_;
    Vec3 head_{0,1.65f,0};
    Phase phase_{};
    bool paused_{};
    int wave_{}, spawned_{}, lights_{initialLights}, bites_{}, eelCatches_{};
    float spawnTime_{};
};

}  // namespace questxhr::sharks
