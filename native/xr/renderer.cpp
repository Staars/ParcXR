#include "renderer.hpp"

#include "assets.hpp"

#include <android/log.h>

#include <algorithm>
#include <cstring>
#include <limits>
#include <string>
#include <utility>

namespace questxhr::xr {
namespace {

struct FrameUniforms {
    std::array<Matrix, eyeCount> world, hud, sky;
    std::array<float, 4> tape, pull;
};
static_assert(sizeof(FrameUniforms) == 416);

constexpr VkMemoryPropertyFlags coherent =
    VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;

VkShaderModule shader(VkDevice device, AAssetManager* assets, const std::string& path) {
    const auto bytes = readAsset(assets, path.c_str());
    if (bytes.size() % 4 != 0) throw std::runtime_error("Shader bytecode has an invalid length: " + path);
    std::vector<uint32_t> words(bytes.size() / sizeof(uint32_t));
    std::memcpy(words.data(), bytes.data(), bytes.size());
    const VkShaderModuleCreateInfo info{
        .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
        .codeSize = bytes.size(),
        .pCode = words.data(),
    };
    VkShaderModule module{};
    checkVk(vkCreateShaderModule(device, &info, nullptr, &module), "vkCreateShaderModule");
    return module;
}

}  // namespace

Renderer::~Renderer() {
    if (device_) {
        destroyTargets();
        freeBuffer(world_.buffer);
        freeBuffer(cockpit_.buffer);
        freeBuffer(atlas_.buffer);
        for (auto& frame : frames_) {
            freeBuffer(frame.uniforms);
            freeBuffer(frame.hud);
            freeBuffer(frame.bones);
            if (frame.finished) vkDestroyFence(device_, frame.finished, nullptr);
        }
        if (sampler_) vkDestroySampler(device_, sampler_, nullptr);
        if (skinView_) vkDestroyImageView(device_, skinView_, nullptr);
        if (skins_) vkDestroyImage(device_, skins_, nullptr);
        if (skinMemory_) vkFreeMemory(device_, skinMemory_, nullptr);
        if (layout_) vkDestroyPipelineLayout(device_, layout_, nullptr);
        if (descriptorPool_) vkDestroyDescriptorPool(device_, descriptorPool_, nullptr);
        if (descriptors_) vkDestroyDescriptorSetLayout(device_, descriptors_, nullptr);
        if (commands_) vkDestroyCommandPool(device_, commands_, nullptr);
        vkDestroyDevice(device_, nullptr);
    }
    if (instance_) vkDestroyInstance(instance_, nullptr);
}

void Renderer::destroyTargets() noexcept {
    if (!device_) return;
    vkDeviceWaitIdle(device_);
    for (const auto& target : targets_) {
        if (target.framebuffer) vkDestroyFramebuffer(device_, target.framebuffer, nullptr);
        if (target.color) vkDestroyImageView(device_, target.color, nullptr);
    }
    targets_.clear();
    if (depthView_) vkDestroyImageView(device_, std::exchange(depthView_, {}), nullptr);
    if (depth_) vkDestroyImage(device_, std::exchange(depth_, {}), nullptr);
    if (depthMemory_) vkFreeMemory(device_, std::exchange(depthMemory_, {}), nullptr);
    for (auto* pipeline : {&coursePipeline_, &skyPipeline_, &hudPipeline_, &swimPipeline_, &translucentPipeline_}) {
        if (*pipeline) vkDestroyPipeline(device_, std::exchange(*pipeline, {}), nullptr);
    }
    if (pass_) vkDestroyRenderPass(device_, std::exchange(pass_, {}), nullptr);
}

uint32_t Renderer::memoryType(uint32_t allowed, VkMemoryPropertyFlags properties) const {
    for (uint32_t i = 0; i < memory_.memoryTypeCount; ++i) {
        if ((allowed & (1u << i)) && (memory_.memoryTypes[i].propertyFlags & properties) == properties) return i;
    }
    return UINT32_MAX;
}

void Renderer::makeBuffer(Buffer& buffer, VkDeviceSize bytes, VkBufferUsageFlags usage,
                          VkMemoryPropertyFlags properties) {
    const VkBufferCreateInfo info{
        .sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO, .size = bytes,
        .usage = usage, .sharingMode = VK_SHARING_MODE_EXCLUSIVE,
    };
    checkVk(vkCreateBuffer(device_, &info, nullptr, &buffer.handle), "vkCreateBuffer");
    VkMemoryRequirements needs{};
    vkGetBufferMemoryRequirements(device_, buffer.handle, &needs);
    const auto type = memoryType(needs.memoryTypeBits, properties);
    if (type == UINT32_MAX) throw std::runtime_error("Required Vulkan buffer memory type unavailable");
    const VkMemoryAllocateInfo allocation{
        .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, .allocationSize = needs.size, .memoryTypeIndex = type,
    };
    checkVk(vkAllocateMemory(device_, &allocation, nullptr, &buffer.memory), "vkAllocateMemory (buffer)");
    checkVk(vkBindBufferMemory(device_, buffer.handle, buffer.memory, 0), "vkBindBufferMemory");
    if (properties & VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT) {
        checkVk(vkMapMemory(device_, buffer.memory, 0, VK_WHOLE_SIZE, 0, &buffer.mapped), "vkMapMemory");
    }
}

void Renderer::freeBuffer(Buffer& buffer) noexcept {
    if (buffer.mapped) vkUnmapMemory(device_, buffer.memory);
    if (buffer.handle) vkDestroyBuffer(device_, buffer.handle, nullptr);
    if (buffer.memory) vkFreeMemory(device_, buffer.memory, nullptr);
    buffer = {};
}

void Renderer::makeFrames() {
    const VkCommandPoolCreateInfo pool{
        .sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO,
        .flags = VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT,
        .queueFamilyIndex = queueFamily_,
    };
    checkVk(vkCreateCommandPool(device_, &pool, nullptr, &commands_), "vkCreateCommandPool");
    const VkDescriptorSetLayoutBinding bindings[]{{
        .binding = 0, .descriptorType = VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, .descriptorCount = 1,
        .stageFlags = VK_SHADER_STAGE_VERTEX_BIT | VK_SHADER_STAGE_FRAGMENT_BIT,
    },
#ifdef QUESTXHR_SHARKS
        {1, VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, 1, VK_SHADER_STAGE_VERTEX_BIT, nullptr},
        {2, VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, 1, VK_SHADER_STAGE_FRAGMENT_BIT, nullptr},
#endif
    };
    const VkDescriptorSetLayoutCreateInfo descriptors{
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = std::size(bindings), .pBindings = bindings,
    };
    checkVk(vkCreateDescriptorSetLayout(device_, &descriptors, nullptr, &descriptors_),
            "vkCreateDescriptorSetLayout");
    const VkPushConstantRange object{.stageFlags = VK_SHADER_STAGE_VERTEX_BIT, .size = sizeof(Matrix)};
    const VkPipelineLayoutCreateInfo layout{
        .sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
        .setLayoutCount = 1, .pSetLayouts = &descriptors_, .pushConstantRangeCount = 1, .pPushConstantRanges = &object,
    };
    checkVk(vkCreatePipelineLayout(device_, &layout, nullptr, &layout_), "vkCreatePipelineLayout");
    std::array<VkDescriptorPoolSize, std::size(bindings)> sizes{};
    for (size_t i=0; i<sizes.size(); ++i)
        sizes[i] = {bindings[i].descriptorType, static_cast<uint32_t>(frames_.size())};
    const VkDescriptorPoolCreateInfo poolInfo{
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
        .maxSets = static_cast<uint32_t>(frames_.size()), .poolSizeCount = static_cast<uint32_t>(sizes.size()), .pPoolSizes = sizes.data(),
    };
    checkVk(vkCreateDescriptorPool(device_, &poolInfo, nullptr, &descriptorPool_), "vkCreateDescriptorPool");
    const VkDescriptorSetAllocateInfo descriptorAllocation{
        .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO, .descriptorPool = descriptorPool_,
        .descriptorSetCount = 1, .pSetLayouts = &descriptors_,
    };
    const VkCommandBufferAllocateInfo commands{
        .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
        .commandPool = commands_, .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY, .commandBufferCount = 1,
    };
    const VkFenceCreateInfo fence{.sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO, .flags = VK_FENCE_CREATE_SIGNALED_BIT};
    for (auto& frame : frames_) {
        checkVk(vkAllocateCommandBuffers(device_, &commands, &frame.command), "vkAllocateCommandBuffers");
        checkVk(vkCreateFence(device_, &fence, nullptr, &frame.finished), "vkCreateFence");
        makeBuffer(frame.uniforms, sizeof(FrameUniforms), VK_BUFFER_USAGE_UNIFORM_BUFFER_BIT, coherent);
        makeBuffer(frame.hud, hudCapacity * sizeof(Vertex), VK_BUFFER_USAGE_VERTEX_BUFFER_BIT, coherent);
        checkVk(vkAllocateDescriptorSets(device_, &descriptorAllocation, &frame.descriptor),
                "vkAllocateDescriptorSets");
        const VkDescriptorBufferInfo uniformBuffer{.buffer = frame.uniforms.handle, .range = sizeof(FrameUniforms)};
        const VkWriteDescriptorSet write{
            .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
            .dstSet = frame.descriptor, .descriptorCount = 1,
            .descriptorType = VK_DESCRIPTOR_TYPE_UNIFORM_BUFFER, .pBufferInfo = &uniformBuffer,
        };
        vkUpdateDescriptorSets(device_, 1, &write, 0, nullptr);
    }
    hudVertices_.reserve(hudCapacity);
}

void Renderer::makePass(VkFormat colorFormat) {
    const VkAttachmentDescription attachments[]{
        {
            .format = colorFormat, .samples = VK_SAMPLE_COUNT_1_BIT,
            .loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR, .storeOp = VK_ATTACHMENT_STORE_OP_STORE,
            .stencilLoadOp = VK_ATTACHMENT_LOAD_OP_DONT_CARE, .stencilStoreOp = VK_ATTACHMENT_STORE_OP_DONT_CARE,
            .initialLayout = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
            .finalLayout = VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
        },
        {
            .format = depthFormat_, .samples = VK_SAMPLE_COUNT_1_BIT,
            .loadOp = VK_ATTACHMENT_LOAD_OP_CLEAR, .storeOp = VK_ATTACHMENT_STORE_OP_DONT_CARE,
            .stencilLoadOp = VK_ATTACHMENT_LOAD_OP_DONT_CARE, .stencilStoreOp = VK_ATTACHMENT_STORE_OP_DONT_CARE,
            .initialLayout = VK_IMAGE_LAYOUT_UNDEFINED, .finalLayout = VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL,
        },
    };
    const VkAttachmentReference color{0, VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL};
    const VkAttachmentReference depth{1, VK_IMAGE_LAYOUT_DEPTH_STENCIL_ATTACHMENT_OPTIMAL};
    const VkSubpassDescription subpass{
        .pipelineBindPoint = VK_PIPELINE_BIND_POINT_GRAPHICS,
        .colorAttachmentCount = 1, .pColorAttachments = &color, .pDepthStencilAttachment = &depth,
    };
    constexpr VkPipelineStageFlags stages = VK_PIPELINE_STAGE_COLOR_ATTACHMENT_OUTPUT_BIT |
        VK_PIPELINE_STAGE_EARLY_FRAGMENT_TESTS_BIT | VK_PIPELINE_STAGE_LATE_FRAGMENT_TESTS_BIT;
    const VkSubpassDependency dependency{
        .srcSubpass = VK_SUBPASS_EXTERNAL, .dstSubpass = 0, .srcStageMask = stages, .dstStageMask = stages,
        .srcAccessMask = VK_ACCESS_DEPTH_STENCIL_ATTACHMENT_WRITE_BIT | VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT,
        .dstAccessMask = VK_ACCESS_DEPTH_STENCIL_ATTACHMENT_WRITE_BIT | VK_ACCESS_COLOR_ATTACHMENT_WRITE_BIT,
        .dependencyFlags = VK_DEPENDENCY_BY_REGION_BIT,
    };
    constexpr uint32_t views = 0b11;
    const VkRenderPassMultiviewCreateInfo multiview{
        .sType = VK_STRUCTURE_TYPE_RENDER_PASS_MULTIVIEW_CREATE_INFO,
        .subpassCount = 1, .pViewMasks = &views, .correlationMaskCount = 1, .pCorrelationMasks = &views,
    };
    const VkRenderPassCreateInfo info{
        .sType = VK_STRUCTURE_TYPE_RENDER_PASS_CREATE_INFO, .pNext = &multiview,
        .attachmentCount = static_cast<uint32_t>(std::size(attachments)), .pAttachments = attachments,
        .subpassCount = 1, .pSubpasses = &subpass, .dependencyCount = 1, .pDependencies = &dependency,
    };
    checkVk(vkCreateRenderPass(device_, &info, nullptr, &pass_), "vkCreateRenderPass");
}

VkImageView Renderer::makeView(VkImage image, VkFormat format, VkImageAspectFlags aspect) {
    const VkImageViewCreateInfo info{
        .sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO,
        .image = image, .viewType = VK_IMAGE_VIEW_TYPE_2D_ARRAY, .format = format,
        .subresourceRange = {.aspectMask = aspect, .levelCount = 1, .layerCount = eyeCount},
    };
    VkImageView view{};
    checkVk(vkCreateImageView(device_, &info, nullptr, &view), "vkCreateImageView");
    return view;
}

void Renderer::makeDepth() {
    for (const auto format : {VK_FORMAT_D32_SFLOAT, VK_FORMAT_D24_UNORM_S8_UINT, VK_FORMAT_D16_UNORM}) {
        VkFormatProperties properties{};
        vkGetPhysicalDeviceFormatProperties(physical_, format, &properties);
        if (properties.optimalTilingFeatures & VK_FORMAT_FEATURE_DEPTH_STENCIL_ATTACHMENT_BIT) {
            depthFormat_ = format;
            break;
        }
    }
    if (depthFormat_ == VK_FORMAT_UNDEFINED) throw std::runtime_error("No Vulkan depth attachment format");
    const VkImageCreateInfo image{
        .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
        .imageType = VK_IMAGE_TYPE_2D, .format = depthFormat_, .extent = {extent_.width, extent_.height, 1},
        .mipLevels = 1, .arrayLayers = eyeCount, .samples = VK_SAMPLE_COUNT_1_BIT, .tiling = VK_IMAGE_TILING_OPTIMAL,
        .usage = VK_IMAGE_USAGE_DEPTH_STENCIL_ATTACHMENT_BIT | VK_IMAGE_USAGE_TRANSIENT_ATTACHMENT_BIT,
        .sharingMode = VK_SHARING_MODE_EXCLUSIVE,
    };
    checkVk(vkCreateImage(device_, &image, nullptr, &depth_), "vkCreateImage (depth)");
    VkMemoryRequirements needs{};
    vkGetImageMemoryRequirements(device_, depth_, &needs);
    const auto lazy = memoryType(needs.memoryTypeBits, VK_MEMORY_PROPERTY_LAZILY_ALLOCATED_BIT);
    const auto local = lazy != UINT32_MAX ? lazy : memoryType(needs.memoryTypeBits, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (local == UINT32_MAX) throw std::runtime_error("No Vulkan depth attachment memory type");
    const VkMemoryAllocateInfo allocation{
        .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, .allocationSize = needs.size, .memoryTypeIndex = local,
    };
    checkVk(vkAllocateMemory(device_, &allocation, nullptr, &depthMemory_), "vkAllocateMemory (depth)");
    checkVk(vkBindImageMemory(device_, depth_, depthMemory_, 0), "vkBindImageMemory (depth)");
    depthView_ = makeView(depth_, depthFormat_, VK_IMAGE_ASPECT_DEPTH_BIT);
}

VkPipeline Renderer::makePipeline(AAssetManager* assets, const char* name, bool vertexInput,
                                  bool depthWrite, bool sky, bool blend) {
    const std::string prefix = std::string("shaders/") + name;
    const auto vert = shader(device_, assets, prefix + ".vert.spv");
    VkShaderModule frag{};
    VkPipeline result{};
    try {
        frag = shader(device_, assets, prefix + ".frag.spv");
        const VkPipelineShaderStageCreateInfo stages[]{
            {.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage = VK_SHADER_STAGE_VERTEX_BIT,
             .module = vert, .pName = "main"},
            {.sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO, .stage = VK_SHADER_STAGE_FRAGMENT_BIT,
             .module = frag, .pName = "main"},
        };
        const VkVertexInputBindingDescription binding{0, sizeof(Vertex), VK_VERTEX_INPUT_RATE_VERTEX};
        const VkVertexInputAttributeDescription attributes[]{
            {0, 0, VK_FORMAT_R32G32B32_SFLOAT, offsetof(Vertex, position)},
            {1, 0, VK_FORMAT_R8G8B8A8_UNORM, offsetof(Vertex, color)},
        };
        using V = sharks::SkinVertex;
        const bool skinned = prefix == "shaders/ocean";
        const VkVertexInputBindingDescription skinBinding{0, sizeof(V), VK_VERTEX_INPUT_RATE_VERTEX};
        const VkVertexInputAttributeDescription skinAttributes[]{
            {0, 0, VK_FORMAT_R32G32B32_SFLOAT, offsetof(V,position)},
            {1, 0, VK_FORMAT_R32G32B32_SFLOAT, offsetof(V,normal)},
            {2, 0, VK_FORMAT_R32G32_SFLOAT, offsetof(V,u)},
            {3, 0, VK_FORMAT_R8G8B8A8_UNORM, offsetof(V,color)},
            {4, 0, VK_FORMAT_R16G16_UINT, offsetof(V,joint)},
            {5, 0, VK_FORMAT_R32_SFLOAT, offsetof(V,weight)},
        };
        VkPipelineVertexInputStateCreateInfo inputs{.sType = VK_STRUCTURE_TYPE_PIPELINE_VERTEX_INPUT_STATE_CREATE_INFO};
        if (vertexInput) {
            inputs.vertexBindingDescriptionCount = 1;
            inputs.pVertexBindingDescriptions = skinned ? &skinBinding : &binding;
            inputs.vertexAttributeDescriptionCount = skinned ? std::size(skinAttributes) : std::size(attributes);
            inputs.pVertexAttributeDescriptions = skinned ? skinAttributes : attributes;
        }
        const VkPipelineInputAssemblyStateCreateInfo assembly{
            .sType = VK_STRUCTURE_TYPE_PIPELINE_INPUT_ASSEMBLY_STATE_CREATE_INFO,
            .topology = VK_PRIMITIVE_TOPOLOGY_TRIANGLE_LIST,
        };
        const VkViewport viewport{
            .width = static_cast<float>(extent_.width), .height = static_cast<float>(extent_.height), .maxDepth = 1,
        };
        const VkRect2D scissor{{0, 0}, extent_};
        const VkPipelineViewportStateCreateInfo viewports{
            .sType = VK_STRUCTURE_TYPE_PIPELINE_VIEWPORT_STATE_CREATE_INFO,
            .viewportCount = 1, .pViewports = &viewport, .scissorCount = 1, .pScissors = &scissor,
        };
        const VkPipelineRasterizationStateCreateInfo raster{
            .sType = VK_STRUCTURE_TYPE_PIPELINE_RASTERIZATION_STATE_CREATE_INFO,
            .polygonMode = VK_POLYGON_MODE_FILL, .cullMode = VK_CULL_MODE_NONE,
            .frontFace = VK_FRONT_FACE_COUNTER_CLOCKWISE, .lineWidth = 1,
        };
        const VkPipelineMultisampleStateCreateInfo samples{
            .sType = VK_STRUCTURE_TYPE_PIPELINE_MULTISAMPLE_STATE_CREATE_INFO,
            .rasterizationSamples = VK_SAMPLE_COUNT_1_BIT,
        };
        const VkPipelineDepthStencilStateCreateInfo depth{
            .sType = VK_STRUCTURE_TYPE_PIPELINE_DEPTH_STENCIL_STATE_CREATE_INFO,
            .depthTestEnable = static_cast<VkBool32>(depthWrite || sky || skinned),
            .depthWriteEnable = static_cast<VkBool32>(depthWrite),
            .depthCompareOp = sky ? VK_COMPARE_OP_LESS_OR_EQUAL : VK_COMPARE_OP_LESS,
        };
        const VkPipelineColorBlendAttachmentState color{
            .blendEnable = static_cast<VkBool32>(blend),
            .srcColorBlendFactor = VK_BLEND_FACTOR_SRC_ALPHA, .dstColorBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA,
            .colorBlendOp = VK_BLEND_OP_ADD,
            .srcAlphaBlendFactor = VK_BLEND_FACTOR_ONE, .dstAlphaBlendFactor = VK_BLEND_FACTOR_ONE_MINUS_SRC_ALPHA,
            .alphaBlendOp = VK_BLEND_OP_ADD,
            .colorWriteMask = VK_COLOR_COMPONENT_R_BIT | VK_COLOR_COMPONENT_G_BIT |
                              VK_COLOR_COMPONENT_B_BIT | VK_COLOR_COMPONENT_A_BIT,
        };
        const VkPipelineColorBlendStateCreateInfo colors{
            .sType = VK_STRUCTURE_TYPE_PIPELINE_COLOR_BLEND_STATE_CREATE_INFO, .attachmentCount = 1, .pAttachments = &color,
        };
        const VkGraphicsPipelineCreateInfo pipeline{
            .sType = VK_STRUCTURE_TYPE_GRAPHICS_PIPELINE_CREATE_INFO,
            .stageCount = static_cast<uint32_t>(std::size(stages)), .pStages = stages,
            .pVertexInputState = &inputs, .pInputAssemblyState = &assembly, .pViewportState = &viewports,
            .pRasterizationState = &raster, .pMultisampleState = &samples, .pDepthStencilState = &depth,
            .pColorBlendState = &colors, .layout = layout_, .renderPass = pass_,
        };
        checkVk(vkCreateGraphicsPipelines(device_, VK_NULL_HANDLE, 1, &pipeline, nullptr, &result),
                "vkCreateGraphicsPipelines");
    } catch (...) {
        if (result) vkDestroyPipeline(device_, result, nullptr);
        if (frag) vkDestroyShaderModule(device_, frag, nullptr);
        vkDestroyShaderModule(device_, vert, nullptr);
        throw;
    }
    vkDestroyShaderModule(device_, frag, nullptr);
    vkDestroyShaderModule(device_, vert, nullptr);
    return result;
}

void Renderer::createTargets(AAssetManager* assets, std::span<const XrSwapchainImageVulkan2KHR> images,
                             VkFormat colorFormat, VkExtent2D extent) {
    extent_ = extent;
    makeFrames();
    makeDepth();
    makePass(colorFormat);
    targets_.resize(images.size());
    for (size_t i = 0; i < images.size(); ++i) {
        auto& target = targets_[i];
        target.color = makeView(images[i].image, colorFormat, VK_IMAGE_ASPECT_COLOR_BIT);
        const VkImageView attachments[]{target.color, depthView_};
        const VkFramebufferCreateInfo info{
            .sType = VK_STRUCTURE_TYPE_FRAMEBUFFER_CREATE_INFO, .renderPass = pass_,
            .attachmentCount = static_cast<uint32_t>(std::size(attachments)), .pAttachments = attachments,
            .width = extent.width, .height = extent.height, .layers = 1,
        };
        checkVk(vkCreateFramebuffer(device_, &info, nullptr, &target.framebuffer), "vkCreateFramebuffer");
    }
    coursePipeline_ = makePipeline(assets, "course", true, true, false, false);
    skyPipeline_ = makePipeline(assets, "sky", false, false, true, false);
    hudPipeline_ = makePipeline(assets, "hud", true, false, false, true);
}

void Renderer::uploadMesh(DrawMesh& target, const Mesh& mesh) {
    uploadGeometry(target, mesh.vertices.data(), mesh.vertices.size()*sizeof(Vertex), mesh.indices);
}

void Renderer::uploadGeometry(DrawMesh& target, const void* data, VkDeviceSize vertices,
                              std::span<const uint32_t> elements) {
    if (!vertices || elements.empty()) return;
    const VkDeviceSize indices = elements.size_bytes();
    target.indexOffset = vertices;
    target.indexCount = static_cast<uint32_t>(elements.size());
    makeBuffer(target.buffer, vertices + indices, VK_BUFFER_USAGE_TRANSFER_DST_BIT |
               VK_BUFFER_USAGE_VERTEX_BUFFER_BIT | VK_BUFFER_USAGE_INDEX_BUFFER_BIT, VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    Buffer staging;
    try {
        makeBuffer(staging, vertices + indices, VK_BUFFER_USAGE_TRANSFER_SRC_BIT, coherent);
        std::memcpy(staging.mapped, data, vertices);
        std::memcpy(static_cast<uint8_t*>(staging.mapped) + vertices, elements.data(), indices);
        const auto cmd = frames_[0].command;
        checkVk(vkResetCommandBuffer(cmd, 0), "vkResetCommandBuffer (upload)");
        const VkCommandBufferBeginInfo begin{
            .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO, .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT,
        };
        checkVk(vkBeginCommandBuffer(cmd, &begin), "vkBeginCommandBuffer (upload)");
        const VkBufferCopy copy{.size = vertices + indices};
        vkCmdCopyBuffer(cmd, staging.handle, target.buffer.handle, 1, &copy);
        const VkBufferMemoryBarrier barrier{
            .sType = VK_STRUCTURE_TYPE_BUFFER_MEMORY_BARRIER,
            .srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT,
            .dstAccessMask = VK_ACCESS_VERTEX_ATTRIBUTE_READ_BIT | VK_ACCESS_INDEX_READ_BIT,
            .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED, .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
            .buffer = target.buffer.handle, .size = VK_WHOLE_SIZE,
        };
        vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_TRANSFER_BIT, VK_PIPELINE_STAGE_VERTEX_INPUT_BIT,
                             0, 0, nullptr, 1, &barrier, 0, nullptr);
        checkVk(vkEndCommandBuffer(cmd), "vkEndCommandBuffer (upload)");
        const VkSubmitInfo submit{
            .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .commandBufferCount = 1, .pCommandBuffers = &cmd,
        };
        checkVk(vkQueueSubmit(queue_, 1, &submit, VK_NULL_HANDLE), "vkQueueSubmit (upload)");
        checkVk(vkQueueWaitIdle(queue_), "vkQueueWaitIdle (upload)");
    } catch (...) {
        freeBuffer(staging);
        throw;
    }
    freeBuffer(staging);
}

void Renderer::uploadDefense(Mesh&& atlas) {
    uploadMesh(atlas_, atlas);
    models_ = std::move(atlas.chunks);
}

void Renderer::uploadRace(Mesh&& world, Mesh&& cockpit) {
    uploadMesh(world_, world);
    uploadMesh(cockpit_, cockpit);
    chunks_ = std::move(world.chunks);
    for (auto& chunk : chunks_) {
        chunk.minimum = chunk.minimum - Vec3{1.3f, 0, 1.3f};
        chunk.maximum = chunk.maximum + Vec3{1.3f, 0, 1.3f};
    }
    __android_log_print(ANDROID_LOG_INFO, logTag, "Uploaded %zu chunks with %u triangles",
                        chunks_.size(), world_.indexCount / 3);
}

void Renderer::bindMesh(VkCommandBuffer command, const DrawMesh& mesh) const {
    constexpr VkDeviceSize offset = 0;
    vkCmdBindVertexBuffers(command, 0, 1, &mesh.buffer.handle, &offset);
    vkCmdBindIndexBuffer(command, mesh.buffer.handle, mesh.indexOffset, VK_INDEX_TYPE_UINT32);
}

void Renderer::render(uint32_t image, const Camera& camera, const Scene& scene, View view,
                      std::span<const spider_defense::Instance> objects) {
    auto& frame = frames_[cursor_++ % frames_.size()];
    checkVk(vkWaitForFences(device_, 1, &frame.finished, VK_TRUE, UINT64_MAX), "vkWaitForFences");
    const bool room = view != View::race;
    const auto worldFromLocal = room ? Matrix::identity() :
        translation(scene.eye) * yaw(scene.heading - camera.originYaw) * translation(camera.origin * -1.f);
    const auto headFromLocal = inversePose(poseMatrix(camera.head));
    FrameUniforms uniforms{};
    std::array<Frustum, eyeCount> planes;
    for (size_t i = 0; i < eyeCount; ++i) {
        const auto localEye = poseMatrix(camera.eyes[i].pose);
        const auto worldEye = worldFromLocal * localEye;
        const auto project = projection(camera.eyes[i].fov);
        uniforms.world[i] = project * inversePose(worldEye);
        uniforms.hud[i] = project * inversePose(headFromLocal * localEye);
        uniforms.sky[i] = skyRays(worldEye, project);
        planes[i] = frustum(uniforms.world[i]);
    }
    uniforms.tape = {scene.tapePoint.x, scene.tapePoint.y, scene.tapePoint.z, scene.tapeTorn};
    uniforms.pull = {scene.tapePull.x, scene.tapePull.y, scene.tapePull.z, 0};
    if (view == View::sharks) uniforms.tape = {ocean.eye.x, ocean.eye.y, ocean.eye.z, ocean.time};
    std::memcpy(frame.uniforms.mapped, &uniforms, sizeof(uniforms));
    buildHud(scene.hud, hudVertices_);
    if (hudVertices_.size() > hudCapacity) throw std::runtime_error("HUD vertex limit exceeded");
    std::memcpy(frame.hud.mapped, hudVertices_.data(), hudVertices_.size() * sizeof(Vertex));

    const auto cmd = frame.command;
    checkVk(vkResetCommandBuffer(cmd, 0), "vkResetCommandBuffer");
    const VkCommandBufferBeginInfo begin{
        .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO, .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT,
    };
    checkVk(vkBeginCommandBuffer(cmd, &begin), "vkBeginCommandBuffer");
    const VkClearValue clear[]{ {.color = {{0, 0, 0, room ? 0.f : 1.f}}}, {.depthStencil = {1, 0}} };
    const VkRenderPassBeginInfo pass{
        .sType = VK_STRUCTURE_TYPE_RENDER_PASS_BEGIN_INFO,
        .renderPass = pass_, .framebuffer = targets_.at(image).framebuffer, .renderArea = {{0, 0}, extent_},
        .clearValueCount = static_cast<uint32_t>(std::size(clear)), .pClearValues = clear,
    };
    vkCmdBeginRenderPass(cmd, &pass, VK_SUBPASS_CONTENTS_INLINE);
    vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, layout_, 0, 1, &frame.descriptor, 0, nullptr);
    vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, coursePipeline_);
    if (view == View::sharks) {
#ifdef QUESTXHR_SHARKS
        drawSharks(frame, planes);
#endif
    } else if (room) {
        bindMesh(cmd, atlas_);
        for (const auto& object : objects) {
            const auto& range = models_.at(static_cast<size_t>(object.model));
            const Matrix model{{
                {object.x.x, object.x.y, object.x.z, 0},
                {object.y.x, object.y.y, object.y.z, 0},
                {object.z.x, object.z.y, object.z.z, 0},
                {object.at.x, object.at.y, object.at.z, 1},
            }};
            vkCmdPushConstants(cmd, layout_, VK_SHADER_STAGE_VERTEX_BIT, 0, sizeof(model), &model);
            vkCmdDrawIndexed(cmd, range.indexCount, 1, range.firstIndex, 0, 0);
        }
    } else {
        const auto identity = Matrix::identity();
        vkCmdPushConstants(cmd, layout_, VK_SHADER_STAGE_VERTEX_BIT, 0, sizeof(identity), &identity);
        bindMesh(cmd, world_);
        uint32_t first = 0;
        uint32_t count = 0;
        for (const Chunk& chunk : chunks_) {
            if (intersects(planes[0], chunk) || intersects(planes[1], chunk)) {
                if (count == 0) first = chunk.firstIndex;
                count += chunk.indexCount;
            } else if (count != 0) {
                vkCmdDrawIndexed(cmd, count, 1, first, 0, 0);
                count = 0;
            }
        }
        if (count != 0) vkCmdDrawIndexed(cmd, count, 1, first, 0, 0);
        if (scene.showCockpit && cockpit_.indexCount > 0) {
            const auto model = translation(scene.cockpit) * yaw(scene.heading + scene.steering);
            vkCmdPushConstants(cmd, layout_, VK_SHADER_STAGE_VERTEX_BIT, 0, sizeof(model), &model);
            bindMesh(cmd, cockpit_);
            vkCmdDrawIndexed(cmd, cockpit_.indexCount, 1, 0, 0, 0);
        }
        vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, skyPipeline_);
        vkCmdDraw(cmd, 3, 1, 0, 0);
    }
    vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_GRAPHICS, hudPipeline_);
    constexpr VkDeviceSize offset = 0;
    vkCmdBindVertexBuffers(cmd, 0, 1, &frame.hud.handle, &offset);
    vkCmdDraw(cmd, static_cast<uint32_t>(hudVertices_.size()), 1, 0, 0);
    vkCmdEndRenderPass(cmd);
    checkVk(vkEndCommandBuffer(cmd), "vkEndCommandBuffer");
    const VkSubmitInfo submit{
        .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .commandBufferCount = 1, .pCommandBuffers = &cmd,
    };
    checkVk(vkResetFences(device_, 1, &frame.finished), "vkResetFences");
    checkVk(vkQueueSubmit(queue_, 1, &submit, frame.finished), "vkQueueSubmit");
    // OpenXR consumes the image on this queue. The fence protects this frame slot on reuse.
}

}  // namespace questxhr::xr
