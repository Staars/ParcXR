#pragma once

#include "gestures.hpp"
#include "math.hpp"

#include <android/log.h>

namespace questxhr::xr {

// Quest supplies a stabilized pointing ray and recognizes thumb-to-finger
// pinches. Both are sampled in the same space and at the same time as the eyes.
class Hands {
public:
    bool available() const { return trackers_[0] && trackers_[1]; }

    void initialize(XrInstance instance, XrSystemId system, XrSession session, bool selectSource) {
        try {
            XrSystemHandTrackingPropertiesEXT support{.type = XR_TYPE_SYSTEM_HAND_TRACKING_PROPERTIES_EXT};
            XrSystemProperties props{.type = XR_TYPE_SYSTEM_PROPERTIES, .next = &support};
            checkXr(instance, xrGetSystemProperties(instance, system, &props), "xrGetSystemProperties (hands)");
            if (!support.supportsHandTracking) return;
            const auto create = xrFunction<PFN_xrCreateHandTrackerEXT>(instance, "xrCreateHandTrackerEXT");
            destroy_ = xrFunction<PFN_xrDestroyHandTrackerEXT>(instance, "xrDestroyHandTrackerEXT");
            locate_ = xrFunction<PFN_xrLocateHandJointsEXT>(instance, "xrLocateHandJointsEXT");
            // Exclude synthetic hand poses derived from Touch controllers.
            auto source = XR_HAND_TRACKING_DATA_SOURCE_UNOBSTRUCTED_EXT;
            const XrHandTrackingDataSourceInfoEXT sources{
                .type = XR_TYPE_HAND_TRACKING_DATA_SOURCE_INFO_EXT,
                .requestedDataSourceCount = 1, .requestedDataSources = &source,
            };
            for (size_t i = 0; i < trackers_.size(); ++i) {
                const XrHandTrackerCreateInfoEXT info{
                    .type = XR_TYPE_HAND_TRACKER_CREATE_INFO_EXT, .next = selectSource ? &sources : nullptr,
                    .hand = i ? XR_HAND_RIGHT_EXT : XR_HAND_LEFT_EXT, .handJointSet = XR_HAND_JOINT_SET_DEFAULT_EXT,
                };
                checkXr(instance, create(session, &info, &trackers_[i]), "xrCreateHandTrackerEXT");
            }
            __android_log_print(ANDROID_LOG_INFO, logTag, "Hand tracking and pinch input available");
        } catch (const std::exception& e) {
            __android_log_print(ANDROID_LOG_WARN, logTag, "Hand controls unavailable: %s", e.what());
            destroy();
        }
    }

    void destroy() noexcept {
        for (auto& tracker : trackers_) {
            if (tracker) destroy_(tracker);
            tracker = XR_NULL_HANDLE;
        }
    }

    XrResult poll(XrSpace space, XrTime time, std::array<HandSample, 2>& hands, bool& active) const {
        const XrHandJointsLocateInfoEXT info{
            .type = XR_TYPE_HAND_JOINTS_LOCATE_INFO_EXT, .baseSpace = space, .time = time,
        };
        for (size_t i = 0; i < trackers_.size(); ++i) {
            std::array<XrHandJointLocationEXT, XR_HAND_JOINT_COUNT_EXT> joints{};
            XrHandTrackingAimStateFB aim{.type = XR_TYPE_HAND_TRACKING_AIM_STATE_FB};
            XrHandJointLocationsEXT positions{
                .type = XR_TYPE_HAND_JOINT_LOCATIONS_EXT, .next = &aim,
                .jointCount = XR_HAND_JOINT_COUNT_EXT, .jointLocations = joints.data(),
            };
            const auto result = locate_(trackers_[i], &info, &positions);
            if (result != XR_SUCCESS) return result;
            if (!positions.isActive) continue;
            active = true;
            const auto& wrist = joints[XR_HAND_JOINT_WRIST_EXT];
            constexpr auto tracked = XR_SPACE_LOCATION_POSITION_VALID_BIT | XR_SPACE_LOCATION_POSITION_TRACKED_BIT;
            constexpr auto reserved = XR_HAND_TRACKING_AIM_SYSTEM_GESTURE_BIT_FB | XR_HAND_TRACKING_AIM_MENU_PRESSED_BIT_FB;
            if (aim.status & reserved) {
                hands = {};
                return XR_SUCCESS;
            }
            if (!(aim.status & XR_HAND_TRACKING_AIM_VALID_BIT_FB) || (wrist.locationFlags & tracked) != tracked)
                continue;

            auto& hand = hands[i];
            const auto m = poseMatrix(aim.aimPose);
            hand.aim = {{m[3][0], m[3][1], m[3][2]}, {-m[2][0], -m[2][1], -m[2][2]}, true};
            hand.wristHeight = wrist.pose.position.y;
            const auto pinch = [&](XrHandTrackingAimFlagsFB flag, Pinch finger) {
                if (aim.status & flag) hand.pinch = hand.pinch == Pinch::open ? finger : Pinch::ambiguous;
            };
            pinch(XR_HAND_TRACKING_AIM_INDEX_PINCHING_BIT_FB, Pinch::index);
            pinch(XR_HAND_TRACKING_AIM_MIDDLE_PINCHING_BIT_FB, Pinch::middle);
            pinch(XR_HAND_TRACKING_AIM_RING_PINCHING_BIT_FB, Pinch::ring);
            pinch(XR_HAND_TRACKING_AIM_LITTLE_PINCHING_BIT_FB, Pinch::little);
        }
        return XR_SUCCESS;
    }

private:
    std::array<XrHandTrackerEXT, 2> trackers_{};
    PFN_xrDestroyHandTrackerEXT destroy_{};
    PFN_xrLocateHandJointsEXT locate_{};
};

}  // namespace questxhr::xr
