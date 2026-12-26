#pragma once

#include "fadenwache.hpp"

#include <algorithm>
#include <cmath>

namespace questxhr::xr {

enum class Pinch { open, index, middle, ring, little, ambiguous };

struct HandSample {
    spider_defense::Ray aim{};
    Pinch pinch{};
    float wristHeight{};
};

struct HandInput {
    Input bike{};
    spider_defense::Controls defense{};
    float quitProgress{};
};

inline void showHandQuit(Hud& hud, float progress) {
    if (progress > 0) {
        hud = {.title = "QUIT GAME", .status = "RELEASE TO CANCEL",
               .progress = progress, .style = hud.style};
    } else {
        hud.details.back() = "QUIT / HOLD R RING PINCH 2S";
    }
}

// Keep the recognizer independent of OpenXR so tests can feed it tracking traces.
class Gestures {
    struct Finger {
        Pinch held{};
        bool armed{};
        float previous{}, duration{};

        void update(const HandSample& hand, float dt) {
            previous = duration;
            if (!hand.aim.tracked || hand.pinch == Pinch::ambiguous) {
                *this = {};
            } else if (hand.pinch == Pinch::open) {
                *this = {.armed = true};
            } else if (armed) {
                held = hand.pinch;
                armed = false;
                duration = dt;
            } else if (held == hand.pinch) {
                duration += dt;
            } else {
                // Changing fingers or regaining tracking requires opening first.
                *this = {};
            }
        }

        bool press(Pinch finger, float delay) const {
            return held == finger && duration >= delay && previous < delay;
        }
    };

    Finger left_, right_;

public:
    void reset() { *this = {}; }

    HandInput sample(double seconds, const std::array<HandSample, 2>& hands,
                     spider_defense::Phase phase) {
        using enum Pinch;
        using spider_defense::Phase;
        if (seconds > .25) reset(); // Never finish a hold across a tracking gap.
        const auto dt = static_cast<float>(std::clamp(seconds, 0., .1));
        left_.update(hands[0], dt);
        right_.update(hands[1], dt);
        HandInput result;
        // The right ring finger is reserved in both games. Ignore brief touches
        // and require a fresh left-hand command after cancelling the hold.
        if (right_.held == ring && right_.duration >= .2f) {
            left_ = {};
            result.quitProgress = std::min(right_.duration / 2.f, 1.f);
            return result;
        }
        auto& controls = result.defense;
        controls.left = hands[0].aim;
        controls.right = hands[1].aim;
        const bool building = phase == Phase::setup || phase == Phase::ready;
        controls.leftTrigger = left_.held == index;
        controls.rightTrigger = right_.held == index;
        controls.a = right_.press(index, .09f);
        controls.b = right_.press(middle, building ? .7f : .12f);
        controls.x = left_.press(middle, building ? .09f : .7f);
        controls.y = left_.press(ring, .15f);

        if (controls.left.tracked && controls.right.tracked) {
            // Tilt the imaginary handlebars. Allow three cm of resting asymmetry.
            const auto height = hands[0].wristHeight - hands[1].wristHeight;
            result.bike.steer = std::copysign(std::clamp((std::abs(height) - .03f) / .16f, 0.f, 1.f), height);
            result.bike.pedal = controls.rightTrigger;
            result.bike.brake = controls.leftTrigger;
            result.bike.menu = right_.press(middle, .12f);
            result.bike.run = left_.held == middle;
            result.bike.hop = result.bike.changeTyres = left_.press(ring, .06f);
            result.bike.changeCourse = left_.press(little, .12f);
            result.bike.recenter = right_.press(little, .12f);
        }
        return result;
    }
};

}  // namespace questxhr::xr
