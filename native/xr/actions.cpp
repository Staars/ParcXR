#include "actions.hpp"

#include <android/log.h>

#include <cmath>
#include <cstdio>

namespace questxhr::xr {

void Actions::initialize(XrInstance instance, XrSession session, bool touchPlus) {
    const XrActionSetCreateInfo setInfo{
        .type = XR_TYPE_ACTION_SET_CREATE_INFO, .actionSetName = "riding", .localizedActionSetName = "Riding",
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
    };
    static_assert(std::size(definitions) == count);
    std::array<XrActionSuggestedBinding, count> bindings{};
    for (size_t i = 0; i < bindings.size(); ++i) {
        const auto& binding = definitions[i];
        XrActionCreateInfo action{.type = XR_TYPE_ACTION_CREATE_INFO, .actionType = binding.type};
        std::snprintf(action.actionName, sizeof(action.actionName), "%s", binding.name);
        std::snprintf(action.localizedActionName, sizeof(action.localizedActionName), "%s", binding.label);
        checkXr(instance, xrCreateAction(set_, &action, &actions_[i]), "xrCreateAction");
        bindings[i].action = actions_[i];
        checkXr(instance, xrStringToPath(instance, binding.path, &bindings[i].binding), "xrStringToPath (input)");
    }
    const auto suggest = [&](const char* path) {
        XrInteractionProfileSuggestedBinding profile{
            .type = XR_TYPE_INTERACTION_PROFILE_SUGGESTED_BINDING,
            .countSuggestedBindings = static_cast<uint32_t>(bindings.size()),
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
}

void Actions::destroy() noexcept {
    if (set_ != XR_NULL_HANDLE) xrDestroyActionSet(set_);
    set_ = XR_NULL_HANDLE;
}

Input Actions::poll(XrInstance instance, XrSession session) {
    const XrActiveActionSet active{.actionSet = set_};
    const XrActionsSyncInfo sync{
        .type = XR_TYPE_ACTIONS_SYNC_INFO, .countActiveActionSets = 1, .activeActionSets = &active,
    };
    const auto synced = xrSyncActions(session, &sync);
    checkXr(instance, synced, "xrSyncActions");
    if (synced != XR_SUCCESS) {
        disarm();
        return {};
    }

    const auto get = [&](Action action) {
        return XrActionStateGetInfo{.type = XR_TYPE_ACTION_STATE_GET_INFO, .action = actions_[action]};
    };
    const auto analog = [&](Action action) {
        const auto info = get(action);
        XrActionStateFloat state{.type = XR_TYPE_ACTION_STATE_FLOAT};
        checkXr(instance, xrGetActionStateFloat(session, &info, &state), "xrGetActionStateFloat");
        return state.isActive ? state.currentState : 0.f;
    };
    const auto button = [&](Action action, bool edge = true) {
        const auto info = get(action);
        XrActionStateBoolean state{.type = XR_TYPE_ACTION_STATE_BOOLEAN};
        checkXr(instance, xrGetActionStateBoolean(session, &info, &state), "xrGetActionStateBoolean");
        if (!state.isActive) {
            armed_[action] = false;
            return false;
        }
        if (!state.currentState) armed_[action] = true;
        return armed_[action] && state.currentState && (!edge || state.changedSinceLastSync);
    };
    const auto steerInfo = get(steer);
    XrActionStateVector2f stick{.type = XR_TYPE_ACTION_STATE_VECTOR2F};
    checkXr(instance, xrGetActionStateVector2f(session, &steerInfo, &stick), "xrGetActionStateVector2f");
    constexpr float deadZone = .15f;
    const float x = stick.isActive ? stick.currentState.x : 0;
    const float direction = std::abs(x) > deadZone ? (x - std::copysign(deadZone, x)) / (1 - deadZone) : 0;
    return {
        .steer = direction, .pedal = analog(pedal), .brake = analog(brake),
        .run = button(run, false), .hop = button(hop), .menu = button(menu),
        .changeTyres = button(tyres), .changeCourse = button(course), .recenter = button(recenter),
    };
}

}  // namespace questxhr::xr
