#pragma once

#include "course.hpp"

#include <cstddef>
#include <string_view>

namespace questxhr::mariencross {

enum class Mode { ready, countdown, racing, paused, finished };
enum class Tyres : size_t { soft, balanced, firm };

class Ride {
public:
    explicit Ride(const Course& course, uint32_t bestMs = 0);
    void advance(double elapsed, const Input& input);
    void suspend();
    float airHeight() const;
    float goal() const { return practice ? course_.westFinish : course_.length; }
    float start() const { return practice ? course_.westStart - 24.f : 0.f; }
    std::string_view notification() const;

    Mode mode{Mode::ready};
    Tyres tyres{Tyres::balanced};
    bool practice{}, running{};
    float station{}, lateral{}, heading{}, speed{}, steer{}, power{}, countdown{};
    float recovery{}, edgeTime{};
    double time{}, split{};
    int falls{};
    uint32_t cleared{}, bestMs{};
    Vec3 tornTape{};

private:
    void reset();
    void tick(float dt, const Input& input, bool hop);
    void setStation(float next);
    void fall(std::string_view reason, float restart);
    void notify(std::string_view text, float duration);

    const Course& course_;
    float accumulator_{}, brake_{}, air_{}, slip_{}, slideTime_{};
    float runStep_{}, impulse_{}, cadence_{}, restart_{};
    float poleTime_{}, poleSide_{}, lastFlickSide_{};
    double splitStart_{-1}, poleCooldown_{}, lastFlickTime_{-10}, noticeUntil_{};
    size_t obstacle_{};
    bool hopQueued_{}, stickFlicked_{};
    std::string_view notice_;
};

}  // namespace questxhr::mariencross
