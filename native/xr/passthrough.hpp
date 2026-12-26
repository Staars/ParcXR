#pragma once

#include "checks.hpp"

#include <android/log.h>

namespace questxhr::xr {

// The passthrough layer exists while the Fadenwache session is running.
class Passthrough {
public:
    bool start(XrInstance instance, XrSession session) {
        stop();
        try {
            const auto create = xrFunction<PFN_xrCreatePassthroughFB>(instance, "xrCreatePassthroughFB");
            const auto createLayer = xrFunction<PFN_xrCreatePassthroughLayerFB>(instance, "xrCreatePassthroughLayerFB");
            destroy_ = xrFunction<PFN_xrDestroyPassthroughFB>(instance, "xrDestroyPassthroughFB");
            destroyLayer_ = xrFunction<PFN_xrDestroyPassthroughLayerFB>(instance, "xrDestroyPassthroughLayerFB");
            const XrPassthroughCreateInfoFB info{
                .type = XR_TYPE_PASSTHROUGH_CREATE_INFO_FB, .flags = XR_PASSTHROUGH_IS_RUNNING_AT_CREATION_BIT_FB,
            };
            checkXr(instance, create(session, &info, &handle_), "xrCreatePassthroughFB");
            const XrPassthroughLayerCreateInfoFB layer{
                .type = XR_TYPE_PASSTHROUGH_LAYER_CREATE_INFO_FB, .passthrough = handle_,
                .flags = XR_PASSTHROUGH_IS_RUNNING_AT_CREATION_BIT_FB,
                .purpose = XR_PASSTHROUGH_LAYER_PURPOSE_RECONSTRUCTION_FB,
            };
            checkXr(instance, createLayer(session, &layer, &composition_.layerHandle), "xrCreatePassthroughLayerFB");
            return true;
        } catch (const std::exception& e) {
            __android_log_print(ANDROID_LOG_WARN, logTag, "Passthrough unavailable: %s", e.what());
            stop();
            return false;
        }
    }

    void stop() noexcept {
        if (composition_.layerHandle) destroyLayer_(composition_.layerHandle);
        if (handle_) destroy_(handle_);
        composition_.layerHandle = XR_NULL_HANDLE;
        handle_ = XR_NULL_HANDLE;
    }

    bool active() const { return composition_.layerHandle != XR_NULL_HANDLE; }

    const XrCompositionLayerBaseHeader* layer() const {
        return reinterpret_cast<const XrCompositionLayerBaseHeader*>(&composition_);
    }

private:
    XrPassthroughFB handle_{XR_NULL_HANDLE};
    XrCompositionLayerPassthroughFB composition_{.type = XR_TYPE_COMPOSITION_LAYER_PASSTHROUGH_FB};
    PFN_xrDestroyPassthroughFB destroy_{};
    PFN_xrDestroyPassthroughLayerFB destroyLayer_{};
};

}  // namespace questxhr::xr
