#include "renderer.hpp"

#include <android/log.h>

#include <algorithm>
#include <vector>

namespace questxhr::xr {

void Renderer::createDevice(XrInstance instance, XrSystemId system) {
    const auto getRequirements = xrFunction<PFN_xrGetVulkanGraphicsRequirements2KHR>(
        instance, "xrGetVulkanGraphicsRequirements2KHR");
    const auto createInstance = xrFunction<PFN_xrCreateVulkanInstanceKHR>(
        instance, "xrCreateVulkanInstanceKHR");
    const auto getDevice = xrFunction<PFN_xrGetVulkanGraphicsDevice2KHR>(
        instance, "xrGetVulkanGraphicsDevice2KHR");
    const auto createDevice = xrFunction<PFN_xrCreateVulkanDeviceKHR>(
        instance, "xrCreateVulkanDeviceKHR");

    XrGraphicsRequirementsVulkan2KHR requirements{.type = XR_TYPE_GRAPHICS_REQUIREMENTS_VULKAN2_KHR};
    checkXr(instance, getRequirements(instance, system, &requirements), "xrGetVulkanGraphicsRequirements2KHR");
    constexpr XrVersion baseline = XR_MAKE_VERSION(1, 1, 0);
    const XrVersion requested = std::max(baseline, requirements.minApiVersionSupported);
    if (requested > requirements.maxApiVersionSupported) {
        throw std::runtime_error("OpenXR runtime does not support Vulkan 1.1 multiview");
    }
    const uint32_t apiVersion = VK_MAKE_API_VERSION(0, XR_VERSION_MAJOR(requested),
                                                    XR_VERSION_MINOR(requested), 0);
    uint32_t availableVersion = VK_API_VERSION_1_0;
    const auto enumerateVersion = reinterpret_cast<PFN_vkEnumerateInstanceVersion>(
        vkGetInstanceProcAddr(VK_NULL_HANDLE, "vkEnumerateInstanceVersion"));
    if (enumerateVersion) checkVk(enumerateVersion(&availableVersion), "vkEnumerateInstanceVersion");
    if (apiVersion > availableVersion) throw std::runtime_error("Vulkan loader version is below app requirement");

    const VkApplicationInfo appInfo{
        .sType = VK_STRUCTURE_TYPE_APPLICATION_INFO,
        .pApplicationName = "QuestXHR",
        .applicationVersion = 1,
        .apiVersion = apiVersion,
    };
    const VkInstanceCreateInfo vkInstanceInfo{
        .sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO,
        .pApplicationInfo = &appInfo,
    };
    const XrVulkanInstanceCreateInfoKHR xrInstanceInfo{
        .type = XR_TYPE_VULKAN_INSTANCE_CREATE_INFO_KHR,
        .systemId = system,
        .pfnGetInstanceProcAddr = vkGetInstanceProcAddr,
        .vulkanCreateInfo = &vkInstanceInfo,
    };
    VkResult vulkanResult = VK_SUCCESS;
    checkXr(instance, createInstance(instance, &xrInstanceInfo, &instance_, &vulkanResult),
            "xrCreateVulkanInstanceKHR");
    checkVk(vulkanResult, "Vulkan instance creation via OpenXR");

    const XrVulkanGraphicsDeviceGetInfoKHR getDeviceInfo{
        .type = XR_TYPE_VULKAN_GRAPHICS_DEVICE_GET_INFO_KHR,
        .systemId = system,
        .vulkanInstance = instance_,
    };
    checkXr(instance, getDevice(instance, &getDeviceInfo, &physical_), "xrGetVulkanGraphicsDevice2KHR");
    VkPhysicalDeviceProperties properties{};
    vkGetPhysicalDeviceProperties(physical_, &properties);
    if (properties.apiVersion < apiVersion) throw std::runtime_error("Vulkan physical device version too old");

    VkPhysicalDeviceMultiviewFeatures multiview{.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MULTIVIEW_FEATURES};
    VkPhysicalDeviceFeatures2 features{.sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2, .pNext = &multiview};
    vkGetPhysicalDeviceFeatures2(physical_, &features);
    if (!multiview.multiview) throw std::runtime_error("Vulkan multiview feature unavailable");

    uint32_t queueCount = 0;
    vkGetPhysicalDeviceQueueFamilyProperties(physical_, &queueCount, nullptr);
    std::vector<VkQueueFamilyProperties> families(queueCount);
    vkGetPhysicalDeviceQueueFamilyProperties(physical_, &queueCount, families.data());
    const auto graphics = std::ranges::find_if(families, [](const auto& family) {
        return family.queueCount && (family.queueFlags & VK_QUEUE_GRAPHICS_BIT);
    });
    if (graphics == families.end()) throw std::runtime_error("No Vulkan graphics queue");
    queueFamily_ = static_cast<uint32_t>(graphics - families.begin());

    const float priority = 1.f;
    const VkDeviceQueueCreateInfo queueInfo{
        .sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
        .queueFamilyIndex = queueFamily_,
        .queueCount = 1,
        .pQueuePriorities = &priority,
    };
    const VkPhysicalDeviceMultiviewFeatures enabled{
        .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_MULTIVIEW_FEATURES,
        .multiview = VK_TRUE,
    };
    const VkDeviceCreateInfo deviceInfo{
        .sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
        .pNext = &enabled,
        .queueCreateInfoCount = 1,
        .pQueueCreateInfos = &queueInfo,
    };
    const XrVulkanDeviceCreateInfoKHR xrDeviceInfo{
        .type = XR_TYPE_VULKAN_DEVICE_CREATE_INFO_KHR,
        .systemId = system,
        .pfnGetInstanceProcAddr = vkGetInstanceProcAddr,
        .vulkanPhysicalDevice = physical_,
        .vulkanCreateInfo = &deviceInfo,
    };
    checkXr(instance, createDevice(instance, &xrDeviceInfo, &device_, &vulkanResult), "xrCreateVulkanDeviceKHR");
    checkVk(vulkanResult, "Vulkan device creation via OpenXR");
    vkGetDeviceQueue(device_, queueFamily_, 0, &queue_);
    vkGetPhysicalDeviceMemoryProperties(physical_, &memory_);
    __android_log_print(ANDROID_LOG_INFO, logTag, "Vulkan %u.%u multiview on %s",
                        VK_API_VERSION_MAJOR(apiVersion), VK_API_VERSION_MINOR(apiVersion),
                        properties.deviceName);
}

XrGraphicsBindingVulkan2KHR Renderer::binding() const {
    return {.type = XR_TYPE_GRAPHICS_BINDING_VULKAN2_KHR,
            .instance = instance_, .physicalDevice = physical_, .device = device_,
            .queueFamilyIndex = queueFamily_, .queueIndex = 0};
}

}  // namespace questxhr::xr
