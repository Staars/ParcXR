#include "actions.hpp"
#include "assets.hpp"
#include "renderer.hpp"

#include <android/log.h>
#include <android_native_app_glue.h>

#include <algorithm>
#include <array>
#include <cstdio>
#include <optional>
#include <string_view>

namespace questxhr::xr {
namespace {

constexpr auto stereo = XR_VIEW_CONFIGURATION_TYPE_PRIMARY_STEREO;
constexpr auto opaque = XR_ENVIRONMENT_BLEND_MODE_OPAQUE;

template<typename T, typename Call>
std::vector<T> enumerate(XrInstance instance, const char* what, Call call, const T& initial = {}) {
    uint32_t count = 0;
    checkXr(instance, call(0, &count, static_cast<T*>(nullptr)), what);
    if (count == 0) return {};
    std::vector<T> found(count, initial);
    checkXr(instance, call(count, &count, found.data()), what);
    found.resize(count);
    return found;
}

struct AndroidState { bool resumed{}; };

enum class RenderResult { skipped, submitted, sessionLost };

void onCommand(android_app* app, int32_t command) {
    auto& state = *static_cast<AndroidState*>(app->userData);
    switch (command) {
    case APP_CMD_RESUME:
        state.resumed = true;
        break;
    case APP_CMD_PAUSE:
    case APP_CMD_STOP:
        state.resumed = false;
        break;
    default:
        break;
    }
}

void pollAndroid(android_app* app, int timeout) {
    while (!app->destroyRequested) {
        void* data = nullptr;
        const int result = ALooper_pollOnce(timeout, nullptr, nullptr, &data);
        if (result == ALOOPER_POLL_ERROR) throw std::runtime_error("Android looper failed");
        if (data) {
            auto* source = static_cast<android_poll_source*>(data);
            source->process(app, source);
        }
        if (result < 0 && result != ALOOPER_POLL_WAKE && result != ALOOPER_POLL_CALLBACK) return;
        timeout = 0;
    }
}

class XrApp {
public:
    explicit XrApp(ANativeActivity* activity) : activity_(activity) {}
    ~XrApp();
    void initialize();
    bool events();
    bool running() const { return running_; }
    bool frame(bool resumed);

private:
    void instance();
    void setupSwapchain();
    XrSpace createSpace(XrReferenceSpaceType kind) const;
    RenderResult render(const XrFrameState& frame, bool canPlay,
                        std::array<XrCompositionLayerProjectionView, eyeCount>& projectionViews);
    void pause();
    uint32_t readRecord();
    void saveRecord();

    ANativeActivity* activity_;
    Renderer graphics_;
    Actions actions_;
    std::unique_ptr<Game> game_;
    XrInstance instance_{XR_NULL_HANDLE};
    XrSystemId system_{XR_NULL_SYSTEM_ID};
    XrSession session_{XR_NULL_HANDLE};
    XrSpace local_{XR_NULL_HANDLE}, head_{XR_NULL_HANDLE};
    XrSwapchain swapchain_{XR_NULL_HANDLE};
    VkExtent2D extent_{};
    bool touchPlus_{}, userPresence_{}, present_{true};
    bool running_{}, visible_{}, focused_{};
    XrTime lastFrame_{};
    std::vector<XrTime> recenterTimes_;
    std::optional<Vec3> origin_;
    float originYaw_{};
    uint32_t savedRecord_{};
    std::string recordPath_;
};

XrApp::~XrApp() {
    graphics_.destroyTargets();
    if (swapchain_ != XR_NULL_HANDLE) xrDestroySwapchain(swapchain_);
    if (head_ != XR_NULL_HANDLE) xrDestroySpace(head_);
    if (local_ != XR_NULL_HANDLE) xrDestroySpace(local_);
    if (session_ != XR_NULL_HANDLE) xrDestroySession(session_);
    actions_.destroy();
    if (instance_ != XR_NULL_HANDLE) xrDestroyInstance(instance_);
}

void XrApp::instance() {
    const auto initLoader = xrFunction<PFN_xrInitializeLoaderKHR>(XR_NULL_HANDLE, "xrInitializeLoaderKHR");
    const XrLoaderInitInfoAndroidKHR loader{
        .type = XR_TYPE_LOADER_INIT_INFO_ANDROID_KHR,
        .applicationVM = activity_->vm, .applicationContext = activity_->clazz,
    };
    checkXr(XR_NULL_HANDLE, initLoader(reinterpret_cast<const XrLoaderInitInfoBaseHeaderKHR*>(&loader)),
            "xrInitializeLoaderKHR");
    const auto available = enumerate<XrExtensionProperties>(XR_NULL_HANDLE, "xrEnumerateInstanceExtensionProperties",
        [](auto capacity, auto* count, auto* data) {
            return xrEnumerateInstanceExtensionProperties(nullptr, capacity, count, data);
        }, XrExtensionProperties{.type = XR_TYPE_EXTENSION_PROPERTIES});
    const auto has = [&](std::string_view name) {
        return std::ranges::any_of(available, [&](const auto& extension) { return name == extension.extensionName; });
    };
    std::vector<const char*> enabled{XR_KHR_ANDROID_CREATE_INSTANCE_EXTENSION_NAME, XR_KHR_VULKAN_ENABLE2_EXTENSION_NAME};
    for (const auto name : enabled) {
        if (!has(name)) throw std::runtime_error(std::string("Required OpenXR extension missing: ") + name);
    }
    touchPlus_ = has(XR_META_TOUCH_CONTROLLER_PLUS_EXTENSION_NAME);
    if (touchPlus_) enabled.push_back(XR_META_TOUCH_CONTROLLER_PLUS_EXTENSION_NAME);
    userPresence_ = has(XR_EXT_USER_PRESENCE_EXTENSION_NAME);
    if (userPresence_) enabled.push_back(XR_EXT_USER_PRESENCE_EXTENSION_NAME);
    const XrInstanceCreateInfoAndroidKHR android{
        .type = XR_TYPE_INSTANCE_CREATE_INFO_ANDROID_KHR,
        .applicationVM = activity_->vm, .applicationActivity = activity_->clazz,
    };
    const XrInstanceCreateInfo info{
        .type = XR_TYPE_INSTANCE_CREATE_INFO,
        .next = &android,
        .applicationInfo = {.applicationName = "QuestXHR", .applicationVersion = 1, .apiVersion = XR_MAKE_VERSION(1, 0, 0)},
        .enabledExtensionCount = static_cast<uint32_t>(enabled.size()), .enabledExtensionNames = enabled.data(),
    };
    checkXr(XR_NULL_HANDLE, xrCreateInstance(&info, &instance_), "xrCreateInstance");
}

XrSpace XrApp::createSpace(XrReferenceSpaceType kind) const {
    const XrReferenceSpaceCreateInfo info{
        .type = XR_TYPE_REFERENCE_SPACE_CREATE_INFO, .referenceSpaceType = kind,
        .poseInReferenceSpace = {.orientation = {.w = 1}},
    };
    XrSpace space = XR_NULL_HANDLE;
    checkXr(instance_, xrCreateReferenceSpace(session_, &info, &space), "xrCreateReferenceSpace");
    return space;
}

void XrApp::initialize() {
    instance();
    const XrSystemGetInfo info{.type = XR_TYPE_SYSTEM_GET_INFO, .formFactor = XR_FORM_FACTOR_HEAD_MOUNTED_DISPLAY};
    checkXr(instance_, xrGetSystem(instance_, &info, &system_), "xrGetSystem");
    if (userPresence_) {
        XrSystemUserPresencePropertiesEXT presence{.type = XR_TYPE_SYSTEM_USER_PRESENCE_PROPERTIES_EXT};
        XrSystemProperties props{.type = XR_TYPE_SYSTEM_PROPERTIES, .next = &presence};
        checkXr(instance_, xrGetSystemProperties(instance_, system_, &props), "xrGetSystemProperties");
        userPresence_ = presence.supportsUserPresence;
    }
    const auto blends = enumerate<XrEnvironmentBlendMode>(instance_, "xrEnumerateEnvironmentBlendModes",
        [&](auto capacity, auto* count, auto* data) {
            return xrEnumerateEnvironmentBlendModes(instance_, system_, stereo, capacity, count, data);
        });
    if (std::ranges::find(blends, opaque) == blends.end()) throw std::runtime_error("Opaque stereo OpenXR unavailable");

    graphics_.createDevice(instance_, system_);
    const auto binding = graphics_.binding();
    const XrSessionCreateInfo session{.type = XR_TYPE_SESSION_CREATE_INFO, .next = &binding, .systemId = system_};
    checkXr(instance_, xrCreateSession(instance_, &session, &session_), "xrCreateSession");
    local_ = createSpace(XR_REFERENCE_SPACE_TYPE_LOCAL);
    head_ = createSpace(XR_REFERENCE_SPACE_TYPE_VIEW);
    actions_.initialize(instance_, session_, touchPlus_);
    setupSwapchain();

    savedRecord_ = readRecord();
    game_ = loadFirstGame(readAsset(activity_->assetManager, firstGameAsset), savedRecord_);
    graphics_.upload(game_->takeWorld(), game_->cockpit());
}

void XrApp::setupSwapchain() {
    const auto views = enumerate<XrViewConfigurationView>(instance_, "xrEnumerateViewConfigurationViews",
        [&](auto capacity, auto* count, auto* data) {
            return xrEnumerateViewConfigurationViews(instance_, system_, stereo, capacity, count, data);
        }, XrViewConfigurationView{.type = XR_TYPE_VIEW_CONFIGURATION_VIEW});
    if (views.size() != eyeCount) throw std::runtime_error("Expected two OpenXR projection views");
    extent_ = {
        std::min(std::max(views[0].recommendedImageRectWidth, views[1].recommendedImageRectWidth),
                 std::min(views[0].maxImageRectWidth, views[1].maxImageRectWidth)),
        std::min(std::max(views[0].recommendedImageRectHeight, views[1].recommendedImageRectHeight),
                 std::min(views[0].maxImageRectHeight, views[1].maxImageRectHeight)),
    };
    if (extent_.width == 0 || extent_.height == 0) throw std::runtime_error("Invalid OpenXR stereo extent");
    const auto formats = enumerate<int64_t>(instance_, "xrEnumerateSwapchainFormats",
        [&](auto capacity, auto* count, auto* data) {
            return xrEnumerateSwapchainFormats(session_, capacity, count, data);
        });
    VkFormat format = VK_FORMAT_UNDEFINED;
    // Shaders output linear color. Vulkan encodes sRGB attachments, while UNORM stays linear.
    for (const auto candidate : {VK_FORMAT_R8G8B8A8_SRGB, VK_FORMAT_B8G8R8A8_SRGB,
                                 VK_FORMAT_R8G8B8A8_UNORM, VK_FORMAT_B8G8R8A8_UNORM}) {
        if (std::ranges::find(formats, candidate) != formats.end()) {
            format = candidate;
            break;
        }
    }
    if (format == VK_FORMAT_UNDEFINED) throw std::runtime_error("OpenXR runtime has no supported color format");
    const XrSwapchainCreateInfo swapchain{
        .type = XR_TYPE_SWAPCHAIN_CREATE_INFO, .usageFlags = XR_SWAPCHAIN_USAGE_COLOR_ATTACHMENT_BIT,
        .format = format, .sampleCount = 1, .width = extent_.width, .height = extent_.height,
        .faceCount = 1, .arraySize = eyeCount, .mipCount = 1,
    };
    checkXr(instance_, xrCreateSwapchain(session_, &swapchain, &swapchain_), "xrCreateSwapchain");
    const auto images = enumerate<XrSwapchainImageVulkan2KHR>(instance_, "xrEnumerateSwapchainImages",
        [&](auto capacity, auto* count, auto* data) {
            return xrEnumerateSwapchainImages(swapchain_, capacity, count,
                                              reinterpret_cast<XrSwapchainImageBaseHeader*>(data));
        }, XrSwapchainImageVulkan2KHR{.type = XR_TYPE_SWAPCHAIN_IMAGE_VULKAN2_KHR});
    if (images.empty()) throw std::runtime_error("OpenXR swapchain has no images");
    graphics_.createTargets(activity_->assetManager, images, format, extent_);
    __android_log_print(ANDROID_LOG_INFO, logTag, "Stereo swapchain %ux%u x 2, %zu images",
                        extent_.width, extent_.height, images.size());
}

void XrApp::pause() {
    if (game_) game_->suspend();
    actions_.disarm();
    lastFrame_ = 0;
}

bool XrApp::events() {
    for (;;) {
        XrEventDataBuffer event{.type = XR_TYPE_EVENT_DATA_BUFFER};
        const auto result = xrPollEvent(instance_, &event);
        if (result == XR_EVENT_UNAVAILABLE) return true;
        if (result == XR_SESSION_LOSS_PENDING) return false;
        checkXr(instance_, result, "xrPollEvent");
        switch (event.type) {
        case XR_TYPE_EVENT_DATA_INSTANCE_LOSS_PENDING:
            return false;
        case XR_TYPE_EVENT_DATA_SESSION_STATE_CHANGED: {
            const auto& update = reinterpret_cast<const XrEventDataSessionStateChanged&>(event);
            if (update.session != session_) break;
            __android_log_print(ANDROID_LOG_INFO, logTag, "OpenXR session state %d", update.state);
            focused_ = update.state == XR_SESSION_STATE_FOCUSED;
            visible_ = focused_ || update.state == XR_SESSION_STATE_VISIBLE;
            if (!focused_) pause();
            if (update.state == XR_SESSION_STATE_READY && !running_) {
                const XrSessionBeginInfo begin{
                    .type = XR_TYPE_SESSION_BEGIN_INFO, .primaryViewConfigurationType = stereo,
                };
                const auto started = xrBeginSession(session_, &begin);
                if (started == XR_SESSION_LOSS_PENDING) return false;
                checkXr(instance_, started, "xrBeginSession");
                running_ = true;
            }
            if (update.state == XR_SESSION_STATE_STOPPING && running_) {
                const auto stopped = xrEndSession(session_);
                if (stopped == XR_SESSION_LOSS_PENDING) return false;
                checkXr(instance_, stopped, "xrEndSession");
                running_ = false;
            }
            if (update.state == XR_SESSION_STATE_EXITING || update.state == XR_SESSION_STATE_LOSS_PENDING) {
                return false;
            }
            break;
        }
        case XR_TYPE_EVENT_DATA_REFERENCE_SPACE_CHANGE_PENDING: {
            const auto& update = reinterpret_cast<const XrEventDataReferenceSpaceChangePending&>(event);
            if (update.session == session_ && update.referenceSpaceType == XR_REFERENCE_SPACE_TYPE_LOCAL) {
                recenterTimes_.push_back(update.changeTime);
            }
            break;
        }
        case XR_TYPE_EVENT_DATA_USER_PRESENCE_CHANGED_EXT: {
            const auto& update = reinterpret_cast<const XrEventDataUserPresenceChangedEXT&>(event);
            if (userPresence_ && update.session == session_) {
                present_ = update.isUserPresent;
                if (!present_) pause();
            }
            break;
        }
        case XR_TYPE_EVENT_DATA_INTERACTION_PROFILE_CHANGED:
            actions_.disarm();
            break;
        default:
            break;
        }
    }
}

RenderResult XrApp::render(const XrFrameState& frame, bool canPlay,
                          std::array<XrCompositionLayerProjectionView, eyeCount>& projectionViews) {
    const XrViewLocateInfo locate{
        .type = XR_TYPE_VIEW_LOCATE_INFO, .viewConfigurationType = stereo,
        .displayTime = frame.predictedDisplayTime, .space = local_,
    };
    Camera camera{};
    for (auto& view : camera.eyes) view.type = XR_TYPE_VIEW;
    uint32_t count = 0;
    XrViewState viewState{.type = XR_TYPE_VIEW_STATE};
    const auto located = xrLocateViews(session_, &locate, &viewState, eyeCount, &count, camera.eyes.data());
    checkXr(instance_, located, "xrLocateViews");
    if (located == XR_SESSION_LOSS_PENDING) return RenderResult::sessionLost;
    XrSpaceLocation head{.type = XR_TYPE_SPACE_LOCATION};
    const auto headLocated = xrLocateSpace(head_, local_, frame.predictedDisplayTime, &head);
    checkXr(instance_, headLocated, "xrLocateSpace (head)");
    if (headLocated == XR_SESSION_LOSS_PENDING) return RenderResult::sessionLost;
    constexpr auto validView = XR_VIEW_STATE_ORIENTATION_VALID_BIT | XR_VIEW_STATE_POSITION_VALID_BIT;
    constexpr auto validHead = XR_SPACE_LOCATION_ORIENTATION_VALID_BIT | XR_SPACE_LOCATION_POSITION_VALID_BIT;
    if (count != eyeCount || (viewState.viewStateFlags & validView) != validView ||
        (head.locationFlags & validHead) != validHead) {
        pause();
        return RenderResult::skipped;
    }

    Input input{};
    if (canPlay) {
        const auto sampled = actions_.poll(instance_, session_, input);
        if (sampled == XR_SESSION_LOSS_PENDING) return RenderResult::sessionLost;
        // Focus may change between polling session events and syncing actions.
        if (sampled == XR_SESSION_NOT_FOCUSED) {
            canPlay = false;
            pause();
        }
    }

    const bool spaceChanged = std::erase_if(recenterTimes_, [&](XrTime time) {
        return frame.predictedDisplayTime >= time;
    }) > 0;
    if (!origin_ || input.recenter || spaceChanged) {
        const auto& p = head.pose.position;
        origin_ = Vec3{p.x, p.y, p.z};
        const auto orientation = poseMatrix(head.pose);
        originYaw_ = std::atan2(orientation[2][0], orientation[2][2]);
    }
    camera.head = head.pose;
    camera.origin = *origin_;
    camera.originYaw = originYaw_;
    if (canPlay) {
        const double seconds = lastFrame_ > 0 ? (frame.predictedDisplayTime - lastFrame_) * 1e-9 : 0.0;
        lastFrame_ = frame.predictedDisplayTime;
        game_->advance(seconds, input);
        saveRecord();
    }

    const XrSwapchainImageAcquireInfo acquire{.type = XR_TYPE_SWAPCHAIN_IMAGE_ACQUIRE_INFO};
    const XrSwapchainImageWaitInfo wait{.type = XR_TYPE_SWAPCHAIN_IMAGE_WAIT_INFO, .timeout = XR_INFINITE_DURATION};
    const XrSwapchainImageReleaseInfo release{.type = XR_TYPE_SWAPCHAIN_IMAGE_RELEASE_INFO};
    uint32_t image = 0;
    const auto acquired = xrAcquireSwapchainImage(swapchain_, &acquire, &image);
    checkXr(instance_, acquired, "xrAcquireSwapchainImage");
    XrResult waited;
    do {
        waited = xrWaitSwapchainImage(swapchain_, &wait);
    } while (waited == XR_TIMEOUT_EXPIRED);
    checkXr(instance_, waited, "xrWaitSwapchainImage");
    if (acquired == XR_SESSION_LOSS_PENDING || waited == XR_SESSION_LOSS_PENDING) {
        xrReleaseSwapchainImage(swapchain_, &release);
        return RenderResult::sessionLost;
    }
    try {
        graphics_.render(image, camera, game_->scene());
    } catch (...) {
        xrReleaseSwapchainImage(swapchain_, &release);
        throw;
    }
    const auto released = xrReleaseSwapchainImage(swapchain_, &release);
    checkXr(instance_, released, "xrReleaseSwapchainImage");
    if (released == XR_SESSION_LOSS_PENDING) return RenderResult::sessionLost;
    for (uint32_t i = 0; i < eyeCount; ++i) {
        projectionViews[i] = {
            .type = XR_TYPE_COMPOSITION_LAYER_PROJECTION_VIEW,
            .pose = camera.eyes[i].pose, .fov = camera.eyes[i].fov,
            .subImage = {.swapchain = swapchain_, .imageRect = {{0, 0}, {
                static_cast<int32_t>(extent_.width), static_cast<int32_t>(extent_.height)}}, .imageArrayIndex = i},
        };
    }
    return RenderResult::submitted;
}

bool XrApp::frame(bool resumed) {
    const bool canPlay = resumed && focused_ && present_;
    if (!canPlay) pause();
    const XrFrameWaitInfo wait{.type = XR_TYPE_FRAME_WAIT_INFO};
    XrFrameState timing{.type = XR_TYPE_FRAME_STATE};
    const auto waited = xrWaitFrame(session_, &wait, &timing);
    checkXr(instance_, waited, "xrWaitFrame");
    const XrFrameBeginInfo begin{.type = XR_TYPE_FRAME_BEGIN_INFO};
    const auto begun = xrBeginFrame(session_, &begin);
    checkXr(instance_, begun, "xrBeginFrame");

    std::array<XrCompositionLayerProjectionView, eyeCount> views{};
    const XrCompositionLayerProjection projection{
        .type = XR_TYPE_COMPOSITION_LAYER_PROJECTION,
        .space = local_, .viewCount = eyeCount, .views = views.data(),
    };
    const auto* layer = reinterpret_cast<const XrCompositionLayerBaseHeader*>(&projection);
    XrFrameEndInfo end{
        .type = XR_TYPE_FRAME_END_INFO, .displayTime = timing.predictedDisplayTime, .environmentBlendMode = opaque,
    };
    auto rendered = RenderResult::skipped;
    try {
        if (waited != XR_SESSION_LOSS_PENDING && begun != XR_SESSION_LOSS_PENDING &&
            resumed && visible_ && present_ && timing.shouldRender) {
            rendered = render(timing, canPlay, views);
        }
        if (rendered == RenderResult::submitted) {
            end.layerCount = 1;
            end.layers = &layer;
        } else {
            lastFrame_ = 0;
        }
    } catch (...) {
        xrEndFrame(session_, &end);
        throw;
    }
    const auto ended = xrEndFrame(session_, &end);
    checkXr(instance_, ended, "xrEndFrame");
    return waited != XR_SESSION_LOSS_PENDING && begun != XR_SESSION_LOSS_PENDING &&
           rendered != RenderResult::sessionLost && ended != XR_SESSION_LOSS_PENDING;
}

uint32_t XrApp::readRecord() {
    if (!activity_->internalDataPath) return 0;
    recordPath_ = std::string(activity_->internalDataPath) + "/mariencross-best-v1.txt";
    const auto file = std::fopen(recordPath_.c_str(), "r");
    if (!file) return 0;
    unsigned milliseconds = 0;
    if (std::fscanf(file, "%u", &milliseconds) != 1) milliseconds = 0;
    std::fclose(file);
    return milliseconds;
}

void XrApp::saveRecord() {
    const auto milliseconds = game_->best();
    if (recordPath_.empty() || milliseconds == savedRecord_) return;
    savedRecord_ = milliseconds;
    const std::string temporary = recordPath_ + ".tmp";
    const auto file = std::fopen(temporary.c_str(), "w");
    if (file) {
        const bool wrote = std::fprintf(file, "%u\n", milliseconds) > 0;
        const bool closed = std::fclose(file) == 0;
        if (wrote && closed && std::rename(temporary.c_str(), recordPath_.c_str()) == 0) return;
        std::remove(temporary.c_str());
    }
    __android_log_print(ANDROID_LOG_WARN, logTag, "Could not save the Marien-Cross best lap");
}

}  // namespace
}  // namespace questxhr::xr

extern "C" void android_main(android_app* app) {
    using namespace questxhr::xr;
    AndroidState state;
    app->userData = &state;
    app->onAppCmd = onCommand;
    JNIEnv* env = nullptr;
    auto* vm = app->activity->vm;
    const bool attached = vm->AttachCurrentThread(&env, nullptr) == JNI_OK;
    try {
        if (!attached) throw std::runtime_error("Could not attach the NativeActivity thread to Android");
        while ((!state.resumed || !app->window) && !app->destroyRequested) pollAndroid(app, -1);
        if (!app->destroyRequested) {
            XrApp xr(app->activity);
            xr.initialize();
            while (!app->destroyRequested) {
                pollAndroid(app, xr.running() ? 0 : 50);
                if (app->destroyRequested || !xr.events()) break;
                if (xr.running() && !xr.frame(state.resumed && app->window)) break;
            }
        }
    } catch (const std::exception& error) {
        __android_log_print(ANDROID_LOG_ERROR, logTag, "%s", error.what());
    }
    if (!app->destroyRequested) {
        ANativeActivity_finish(app->activity);
        try {
            while (!app->destroyRequested) pollAndroid(app, -1);
        } catch (const std::exception& error) {
            __android_log_print(ANDROID_LOG_ERROR, logTag, "%s", error.what());
        }
    }
    app->onAppCmd = nullptr;
    app->userData = nullptr;
    if (attached) vm->DetachCurrentThread();
}
