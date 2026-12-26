#pragma once

#include "checks.hpp"
#include "sharks.hpp"
#include "fadenwache.hpp"

#include <array>

namespace questxhr::xr {

class Actions {
public:
    void initialize(XrInstance instance, XrSession session, bool touchPlus);
    void destroy() noexcept;
    XrResult poll(XrInstance instance, XrSession session, XrSpace room, XrTime displayTime,
                  Input& input, spider_defense::Controls& controls);
    sharks::Controls hunt;
    void disarm() { armed_.fill(false); }

private:
    enum Action { steer, pedal, brake, run, hop, menu, tyres, course, recenter, leftAim, rightAim, rightGrip, squeeze, count };
    XrActionSet set_{XR_NULL_HANDLE};
    std::array<XrAction, count> actions_{};
    std::array<bool, count> armed_{};
    std::array<XrSpace, 3> aim_{};
};

}  // namespace questxhr::xr
