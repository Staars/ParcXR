#include "ride.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>

namespace questxhr::mariencross {
namespace {

constexpr float tickSeconds = 1.f / 180.f;
constexpr float hopDuration = .84f;
constexpr float poleDuration = 1.35f;
constexpr float laneContact = 2.2f;
constexpr float tau = 2 * std::numbers::pi_v<float>;

struct Ground {
    float grip, roll, drag, run;
};
constexpr Ground grounds[]{
    {9.3f, .25f, .012f, .64f},
    {6.6f, .62f, .019f, .77f},
    {4.3f, 1.52f, .04f, .97f},
    {4.9f, 1.9f, .055f, 1.05f},
};
struct Pressure {
    float grip[4], roll[4], support;
};
constexpr Pressure pressures[]{
    {{.88f, 1.14f, 1.19f, 1.12f}, {1.4f, .95f, .91f, .86f}, .85f},
    {{1.f, 1.f, 1.f, 1.f}, {1.f, 1.f, 1.f, 1.f}, 1.f},
    {{1.06f, .85f, .78f, .90f}, {.85f, 1.13f, 1.16f, 1.15f}, 1.1f},
};

float approach(float current, float target, float dt, float rate) {
    return std::lerp(current, target, -std::expm1(-dt * rate));
}

}  // namespace

Ride::Ride(const Course& course, uint32_t record) : bestMs(record), course_(course) {
    reset();
}

void Ride::setStation(float next) {
    station = next;
    heading = course_.at(station).heading;
    obstacle_ = static_cast<size_t>(std::ranges::upper_bound(course_.hurdles, station) - course_.hurdles.begin());
}

void Ride::reset() {
    setStation(start());
    lateral = speed = steer = recovery = edgeTime = power = 0;
    time = split = 0;
    countdown = 3;
    accumulator_ = brake_ = air_ = slip_ = slideTime_ = impulse_ = cadence_ = 0;
    runStep_ = poleTime_ = poleCooldown_ = lastFlickSide_ = 0;
    lastFlickTime_ = -10;
    splitStart_ = -1;
    falls = 0;
    cleared = 0;
    tornTape = {};
    hopQueued_ = stickFlicked_ = running = false;
    notice_ = {};
}

void Ride::suspend() {
    if (mode == Mode::racing || mode == Mode::countdown) mode = Mode::paused;
    accumulator_ = 0;
    hopQueued_ = false;
    running = stickFlicked_ = false;
    brake_ = impulse_ = cadence_ = power = 0;
}

void Ride::advance(double elapsed, const Input& input) {
    if (mode == Mode::ready || mode == Mode::finished) {
        if (input.changeTyres) tyres = static_cast<Tyres>((static_cast<size_t>(tyres) + 1) % 3);
        if (input.changeCourse) {
            practice = !practice;
            mode = Mode::ready;
            reset();
        }
    }
    if (input.menu) {
        if (mode == Mode::ready || mode == Mode::finished) {
            reset();
            mode = Mode::countdown;
            return;
        }
        if (mode == Mode::paused) {
            mode = countdown > 0 ? Mode::countdown : Mode::racing;
            return;
        }
        suspend();
        return;
    }
    if (mode != Mode::racing && mode != Mode::countdown) return;

    hopQueued_ |= input.hop && mode == Mode::racing;
    accumulator_ += static_cast<float>(std::clamp(elapsed, 0.0, .1));
    while (accumulator_ >= tickSeconds) {
        accumulator_ -= tickSeconds;
        if (mode == Mode::countdown) {
            countdown = std::max(0.f, countdown - tickSeconds);
            if (countdown == 0) mode = Mode::racing;
        } else if (mode == Mode::racing) {
            tick(tickSeconds, input, hopQueued_);
            hopQueued_ = false;
        }
    }
}

float Ride::airHeight() const {
    const float t = air_ / hopDuration;
    return 3.4f * t * (1 - t);
}

std::string_view Ride::notification() const {
    return recovery > 0 || time < noticeUntil_ ? notice_ : std::string_view{};
}

void Ride::notify(std::string_view text, float duration) {
    notice_ = text;
    noticeUntil_ = time + duration;
}

void Ride::fall(std::string_view reason, float restart) {
    if (reason == "TAPE TORN") {
        tornTape = course_.at(station, std::copysign(2.75f, lateral)).position;
    }
    ++falls;
    notify(reason, 3.f);
    recovery = 3.f;
    restart_ = std::max(start(), restart);
    speed = air_ = brake_ = impulse_ = poleTime_ = edgeTime = 0;
}

void Ride::tick(float dt, const Input& input, bool hop) {
    time += dt;
    if (recovery > 0) {
        recovery = std::max(0.f, recovery - dt);
        if (recovery == 0) {
            setStation(restart_);
            lateral = steer = slip_ = slideTime_ = edgeTime = poleTime_ = 0;
            tornTape = {};
            notify("BACK ON COURSE", 1.3f);
        }
        return;
    }

    const float stick = std::clamp(input.steer, -1.f, 1.f);
    const float turning = -stick;
    steer = approach(steer, turning, dt, 7.f);
    const auto road = course_.at(station);
    const bool flick = std::abs(turning) > .72f;
    if (flick && !stickFlicked_) {
        const float side = std::copysign(1.f, stick);
        if (side == lastFlickSide_ && time - lastFlickTime_ <= .6f && time >= poleCooldown_ &&
            speed > .8f && speed < 7.5f && air_ == 0 && !running && poleTime_ == 0) {
            const auto position = course_.at(station, lateral).position;
            for (const auto& post : course_.posts) {
                const float gap = std::abs(post.station - station);
                if (post.side != side || std::min(gap, course_.length - gap) >= 10.f ||
                    std::hypot(position.x - post.x, position.z - post.z) >= 5.25f) continue;
                poleTime_ = poleDuration;
                poleSide_ = side;
                poleCooldown_ = time + 2.5f;
                speed = std::min(speed, 4.5f);
                impulse_ = slip_ = slideTime_ = 0;
                notify("POST GRAB", 1.35f);
                break;
            }
        }
        lastFlickTime_ = time;
        lastFlickSide_ = side;
    }
    stickFlicked_ = flick;

    if (hop && air_ == 0 && poleTime_ == 0) {
        air_ = hopDuration;
        notify("BUNNY HOP", .7f);
    }
    const bool airborne = air_ > 0;
    running = input.run && !airborne && poleTime_ == 0;
    if (running) {
        runStep_ -= dt;
        if (runStep_ <= 0) {
            speed = std::min(4.3f, speed + .62f);
            runStep_ = .35f;
        }
    } else {
        runStep_ = 0;
    }

    const float pedal = running || poleTime_ > 0 ? 0.f : std::clamp(input.pedal, 0.f, 1.f) * 5.8f;
    cadence_ = approach(cadence_, pedal / tau, dt, 4);
    power = approach(power, 340 * -std::expm1(-cadence_ / .93f), dt, 3);
    if (!airborne) impulse_ = std::min(1.5f, impulse_ + dt * pedal * .37f);
    const float engaged = impulse_ * -std::expm1(-dt * 8);
    impulse_ -= engaged;
    brake_ = approach(brake_, std::clamp(input.brake, 0.f, 1.f), dt, 20.f);
    const float brakeForce = airborne ? 0 : brake_ * 9;
    const auto surface = static_cast<size_t>(course_.surfaceAt(station));
    const auto& ground = grounds[surface];
    const auto& pressure = pressures[static_cast<size_t>(tyres)];
    const float brakeTurn = 1 + brake_ * 1.8f * std::max(0.f, 1 - speed / 5);
    const float yaw = turning * 1.05f * std::min(1.f, speed / 2) * brakeTurn;

    const bool holdingPost = poleTime_ > 0;
    float acceleration = 0;
    if (holdingPost) {
        heading = road.heading;
        const float phase = (1 - poleTime_ / poleDuration) * std::numbers::pi_v<float>;
        lateral = approach(lateral, poleSide_ * 1.4f * std::sin(phase), dt, 5);
        poleTime_ = std::max(0.f, poleTime_ - dt);
        acceleration = -brakeForce;
    } else if (running) {
        heading += yaw * dt;
        slip_ = slideTime_ = 0;
        acceleration = -brakeForce;
    } else if (!airborne) {
        const float drive = engaged / dt;
        const float capacity = ground.grip * pressure.grip[surface];
        const float demand = std::hypot(drive + brakeForce, speed * yaw);
        const float traction = demand > capacity ? capacity / demand : 1;
        const float longitudinal = (drive + brakeForce) * traction;
        const float available = std::sqrt(std::max(0.f, capacity * capacity - longitudinal * longitudinal));
        const float yawLimit = available / std::max(.3f, speed);
        const float groundYaw = std::clamp(yaw + slip_ * 5, -yawLimit, yawLimit);
        const float nextSlip = std::clamp(slip_ + (yaw - groundYaw) * dt, -.64f, .64f);
        heading += groundYaw * dt + nextSlip - slip_;
        slip_ = nextSlip;
        if (std::abs(slip_) > .37f * pressure.support && speed > 5.8f && std::abs(yaw) > .4f) {
            slideTime_ += dt;
        } else {
            slideTime_ = std::max(0.f, slideTime_ - 2 * dt);
        }
        acceleration = (drive - brakeForce) * traction;
    }

    const float downhill = speed > .15f ? std::min(1.f, -road.gradient * 3.3f) : 0;
    const float rolling = running ? ground.run + .1f * speed
                                  : (ground.roll + ground.drag * speed * speed) * pressure.roll[surface];
    speed = std::clamp(speed + (acceleration + downhill - (airborne ? 0 : rolling)) * dt,
                       0.f, running ? 4.3f : 12.f);
    if (slideTime_ > 1.15f) {
        fall("WHEEL SLIPPED", station - 5);
        return;
    }

    air_ = std::max(0.f, air_ - dt);
    const float relative = heading - slip_ - road.heading;
    lateral = std::clamp(lateral - std::sin(relative) * speed * dt, -15.f, 15.f);
    const float previous = station;
    const float forward = std::max(0.f, std::cos(relative)) * speed * dt;
    station = std::min(goal(), station + forward);

    if (!holdingPost && std::abs(lateral) > laneContact - (edgeTime > 0 ? .2f : 0.f)) {
        const float side = std::copysign(1.f, lateral);
        const float penetration = std::max(0.f, std::abs(lateral) - laneContact);
        lateral = side * (std::min(3.35f, std::abs(lateral)) + penetration * std::expm1(-dt * 2.8f));
        heading += side * .38f * dt;
        if (turning * side > 0) lateral -= side * .9f * dt;
        edgeTime += dt;
        if (edgeTime >= 2.f) {
            fall("TAPE TORN", previous - 5);
            return;
        }
        station = std::min(station, goal() - .01f);
    } else {
        edgeTime = 0;
    }

    if (obstacle_ < course_.hurdles.size() && station >= course_.hurdles[obstacle_]) {
        const size_t hurdle = obstacle_++;
        if (running || airHeight() > .27f) {
            cleared |= uint32_t{1} << hurdle;
            notify(running ? "HURDLE RUN" : "HURDLE CLEARED", 1.6f);
        } else {
            fall("CRASH AT HURDLE", course_.hurdles[hurdle] - 7);
            return;
        }
    }

    const auto crossedAt = [&](float distance) {
        return forward > 0 ? time - dt * (1 - std::clamp((distance - previous) / forward, 0.f, 1.f))
                           : time;
    };
    if (previous < course_.westStart && station >= course_.westStart && splitStart_ < 0) {
        splitStart_ = crossedAt(course_.westStart);
    }
    if (station >= course_.westFinish && splitStart_ >= 0 && split == 0) {
        split = crossedAt(course_.westFinish) - splitStart_;
    }
    if (station >= goal()) {
        time = crossedAt(goal());
        speed = air_ = power = 0;
        running = false;
        mode = Mode::finished;
        if (!practice) {
            const auto milliseconds = static_cast<uint32_t>(std::lround(time * 1000));
            if (bestMs == 0 || milliseconds < bestMs) bestMs = milliseconds;
        }
    }
    heading = std::remainder(heading, tau);
}

}  // namespace questxhr::mariencross
