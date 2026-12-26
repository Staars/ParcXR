#include "actions.hpp"
#include "math.hpp"

#include <android/log.h>

#include <cmath>
#include <cstdio>

namespace questxhr::xr {

void Actions::initialize(XrInstance instance, XrSession session, bool touchPlus) {
    const XrActionSetCreateInfo setInfo{
        .type = XR_TYPE_ACTION_SET_CREATE_INFO, .actionSetName = "play", .localizedActionSetName = QUESTXHR_APP_NAME,
    };
    checkXr(instance, xrCreateActionSet(instance, &setInfo, &set_), "xrCreateActionSet");
    struct Binding {
        XrActionType type;
        const char* name;
        const char* label;
        const char* path;
    };
    constexpr Binding definitions[]{
        {XR_ACTION_TYPE_VECTOR2F_INPUT, "steer", "Steer", "/user/hand/left/input/thumbstick"},
        {XR_ACTION_TYPE_FLOAT_INPUT, "pedal", "Pedal", "/user/hand/right/input/trigger/value"},
        {XR_ACTION_TYPE_FLOAT_INPUT, "brake", "Brake", "/user/hand/left/input/trigger/value"},
        {XR_ACTION_TYPE_BOOLEAN_INPUT, "run", "Run", "/user/hand/left/input/x/click"},
        {XR_ACTION_TYPE_BOOLEAN_INPUT, "hop", "Hop", "/user/hand/right/input/a/click"},
        {XR_ACTION_TYPE_BOOLEAN_INPUT, "menu", "Start or pause", "/user/hand/right/input/b/click"},
        {XR_ACTION_TYPE_BOOLEAN_INPUT, "tyres", "Change tyre pressure", "/user/hand/left/input/y/click"},
        {XR_ACTION_TYPE_BOOLEAN_INPUT, "course", "Change course", "/user/hand/left/input/thumbstick/click"},
        {XR_ACTION_TYPE_BOOLEAN_INPUT, "recenter", "Recenter riding pose", "/user/hand/right/input/thumbstick/click"},
        {XR_ACTION_TYPE_POSE_INPUT, "left_aim", "Place defenses", "/user/hand/left/input/aim/pose"},
        {XR_ACTION_TYPE_POSE_INPUT, "right_aim", "Aim pulse", "/user/hand/right/input/aim/pose"},
        {XR_ACTION_TYPE_POSE_INPUT, "right_grip", "Hold pistol", "/user/hand/right/input/grip/pose"},
        {XR_ACTION_TYPE_FLOAT_INPUT, "reload", "Reload", "/user/hand/right/input/squeeze/value"},
    };
    static_assert(std::size(definitions) == count);
    std::array<XrActionSuggestedBinding, count> bindings{};
    uint32_t used = 0;
    for (size_t i = 0; i < bindings.size(); ++i) {
        auto binding = definitions[i];
#ifdef QUESTXHR_SHARKS
        if (i==pedal) binding.label = "Fire disc";
        else if (i==brake) binding.label = "Direct shark";
        else if (i==tyres) binding.label = "Next shark";
        else if (i==leftAim) binding.label = "Aim shark";
        else if (i==rightAim) binding.label = "Aim pistol";
        else if (i!=rightGrip && i!=squeeze) continue;
#else
        if (i==rightGrip || i==squeeze) continue;
#endif
        XrActionCreateInfo action{.type = XR_TYPE_ACTION_CREATE_INFO, .actionType = binding.type};
        std::snprintf(action.actionName, sizeof(action.actionName), "%s", binding.name);
        std::snprintf(action.localizedActionName, sizeof(action.localizedActionName), "%s", binding.label);
        checkXr(instance, xrCreateAction(set_, &action, &actions_[i]), "xrCreateAction");
        bindings[used].action = actions_[i];
        checkXr(instance, xrStringToPath(instance, binding.path, &bindings[used++].binding), "xrStringToPath (input)");
    }
    const auto suggest = [&](const char* path) {
        XrInteractionProfileSuggestedBinding profile{
            .type = XR_TYPE_INTERACTION_PROFILE_SUGGESTED_BINDING,
            .countSuggestedBindings = used,
            .suggestedBindings = bindings.data(),
        };
        checkXr(instance, xrStringToPath(instance, path, &profile.interactionProfile), "xrStringToPath (profile)");
        return xrSuggestInteractionProfileBindings(instance, &profile);
    };
    const auto touch = suggest("/interaction_profiles/oculus/touch_controller");
    if (touch != XR_ERROR_PATH_UNSUPPORTED) checkXr(instance, touch, "xrSuggestInteractionProfileBindings (Touch)");
    const auto plus = touchPlus ? suggest("/interaction_profiles/meta/touch_controller_plus") : XR_ERROR_PATH_UNSUPPORTED;
    if (plus != XR_ERROR_PATH_UNSUPPORTED) checkXr(instance, plus, "xrSuggestInteractionProfileBindings (Touch Plus)");
    if (XR_FAILED(touch) && XR_FAILED(plus)) throw std::runtime_error("OpenXR Touch controller profile unavailable");

    const XrSessionActionSetsAttachInfo attach{
        .type = XR_TYPE_SESSION_ACTION_SETS_ATTACH_INFO, .countActionSets = 1, .actionSets = &set_,
    };
    checkXr(instance, xrAttachSessionActionSets(session, &attach), "xrAttachSessionActionSets");
    for (size_t i = 0; i < aim_.size(); ++i) {
        if (!actions_[leftAim+i]) continue;
        const XrActionSpaceCreateInfo space{
            .type = XR_TYPE_ACTION_SPACE_CREATE_INFO, .action = actions_[leftAim + i],
            .poseInActionSpace = {.orientation = {.w = 1}},
        };
        checkXr(instance, xrCreateActionSpace(session, &space, &aim_[i]), "xrCreateActionSpace");
    }
}

void Actions::destroy() noexcept {
    for (auto& space : aim_) {
        if (space != XR_NULL_HANDLE) xrDestroySpace(space);
        space = XR_NULL_HANDLE;
    }
    if (set_ != XR_NULL_HANDLE) xrDestroyActionSet(set_);
    set_ = XR_NULL_HANDLE;
}

XrResult Actions::poll(XrInstance instance, XrSession session, XrSpace room, XrTime displayTime,
                       Input& input, spider_defense::Controls& controls) {
    const XrActiveActionSet active{.actionSet = set_};
    const XrActionsSyncInfo sync{
        .type = XR_TYPE_ACTIONS_SYNC_INFO, .countActiveActionSets = 1, .activeActionSets = &active,
    };
    auto result = xrSyncActions(session, &sync);
    checkXr(instance, result, "xrSyncActions");
    if (result != XR_SUCCESS) {
        disarm();
        return result;
    }

    const auto get = [&](Action action, auto call, auto state, const char* operation) {
        if (result == XR_SUCCESS) {
            const XrActionStateGetInfo info{.type = XR_TYPE_ACTION_STATE_GET_INFO, .action = actions_[action]};
            result = call(session, &info, &state);
            checkXr(instance, result, operation);
        }
        return state;
    };
    const auto analog = [&](Action action) {
        const auto state = get(action, xrGetActionStateFloat,
                               XrActionStateFloat{.type = XR_TYPE_ACTION_STATE_FLOAT}, "xrGetActionStateFloat");
        return result == XR_SUCCESS && state.isActive ? state.currentState : 0.f;
    };
    std::array<bool, count> held{};
    const auto button = [&](Action action) {
        const auto state = get(action, xrGetActionStateBoolean,
                               XrActionStateBoolean{.type = XR_TYPE_ACTION_STATE_BOOLEAN}, "xrGetActionStateBoolean");
        if (result != XR_SUCCESS || !state.isActive) {
            armed_[action] = false;
            return false;
        }
        if (!state.currentState) armed_[action] = true;
        held[action] = armed_[action] && state.currentState;
        return held[action] && state.changedSinceLastSync;
    };
#ifdef QUESTXHR_SHARKS
    hunt = {};
    hunt.command = analog(brake);
    hunt.fire = analog(pedal);
    hunt.squeeze = analog(squeeze);
    hunt.cycle = button(tyres);
    Input sampled{};
    (void)controls;
#else
    const auto stick = get(steer, xrGetActionStateVector2f,
                           XrActionStateVector2f{.type = XR_TYPE_ACTION_STATE_VECTOR2F}, "xrGetActionStateVector2f");
    constexpr float deadZone = .15f;
    const float x = result == XR_SUCCESS && stick.isActive ? stick.currentState.x : 0;
    const float direction = std::abs(x) > deadZone ? (x - std::copysign(deadZone, x)) / (1 - deadZone) : 0;
    controls.x = button(run);
    const Input sampled{
        .steer = direction, .pedal = analog(pedal), .brake = analog(brake),
        .run = held[run], .hop = button(hop), .menu = button(menu),
        .changeTyres = button(tyres), .changeCourse = button(course), .recenter = button(recenter),
    };
    controls.a = sampled.hop;
    controls.b = sampled.menu;
    controls.y = sampled.changeTyres;
    controls.leftTrigger = sampled.brake;
    controls.rightTrigger = sampled.pedal;
#endif
    if (room != XR_NULL_HANDLE) {
        for (size_t i = 0; i < aim_.size(); ++i) {
            if (!aim_[i]) continue;
            const auto pose = get(static_cast<Action>(leftAim + i), xrGetActionStatePose,
                XrActionStatePose{.type = XR_TYPE_ACTION_STATE_POSE}, "xrGetActionStatePose");
            if (result != XR_SUCCESS || !pose.isActive) continue;
            XrSpaceLocation location{.type = XR_TYPE_SPACE_LOCATION};
            result = xrLocateSpace(aim_[i], room, displayTime, &location);
            checkXr(instance, result, "xrLocateSpace (aim)");
            constexpr auto valid = XR_SPACE_LOCATION_ORIENTATION_VALID_BIT | XR_SPACE_LOCATION_POSITION_VALID_BIT;
            if (result != XR_SUCCESS || (location.locationFlags & valid) != valid) continue;
            const auto m = poseMatrix(location.pose);
#ifdef QUESTXHR_SHARKS
            constexpr auto tracked = XR_SPACE_LOCATION_POSITION_TRACKED_BIT | XR_SPACE_LOCATION_ORIENTATION_TRACKED_BIT;
            if ((location.locationFlags & tracked)!=tracked) continue;
            if (i==2) {
                // Use the physical grip for the handle and the Touch aim axis for the barrel.
                hunt.right.origin = {m[3][0],m[3][1],m[3][2]};
                continue;
            }
            auto& ray = i==0 ? hunt.left : hunt.right;
            ray = {{m[3][0],m[3][1],m[3][2]}, {-m[2][0],-m[2][1],-m[2][2]},
                   {m[1][0],m[1][1],m[1][2]}, true};
#else
            auto& ray = i == 0 ? controls.left : controls.right;
            ray = {{m[3][0], m[3][1], m[3][2]}, {-m[2][0], -m[2][1], -m[2][2]}, true};
#endif
        }
    }
    if (result == XR_SUCCESS) input = sampled;
    else disarm();
    return result;
}

}  // namespace questxhr::xr
