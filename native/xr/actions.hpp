#pragma once

#include "checks.hpp"
#include "game.hpp"

#include <array>

namespace questxhr::xr {

class Actions {
public:
    void initialize(XrInstance instance, XrSession session, bool touchPlus);
    void destroy() noexcept;
    XrResult poll(XrInstance instance, XrSession session, Input& input);
    void disarm() { armed_.fill(false); }

private:
    enum Action { steer, pedal, brake, run, hop, menu, tyres, course, recenter, count };
    XrActionSet set_{XR_NULL_HANDLE};
    std::array<XrAction, count> actions_{};
    std::array<bool, count> armed_{};
};

}  // namespace questxhr::xr
