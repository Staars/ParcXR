#pragma once

#include "hud.hpp"
#include "fadenwache.hpp"
#include "math.hpp"
#include "sharks.hpp"

#include <android/asset_manager.h>

namespace questxhr::xr {

inline constexpr size_t eyeCount = 2;
enum class View { race, defense, sharks };

struct Camera {
    std::array<XrView, eyeCount> eyes;
    XrPosef head;
    Vec3 origin;
    float originYaw;
};

class Renderer {
public:
    Renderer() = default;
    Renderer(const Renderer&) = delete;
    Renderer& operator=(const Renderer&) = delete;
    ~Renderer();

    void createDevice(XrInstance instance, XrSystemId system);
    XrGraphicsBindingVulkan2KHR binding() const;
    void createTargets(AAssetManager* assets, std::span<const XrSwapchainImageVulkan2KHR> images,
                       VkFormat colorFormat, VkExtent2D extent);
    void uploadSharks(AAssetManager* assets, const sharks::Geometry& geometry);
    sharks::Frame ocean;
    void uploadRace(Mesh&& world, Mesh&& cockpit);
    void uploadDefense(Mesh&& atlas);
    void render(uint32_t image, const Camera& camera, const Scene& scene, View view,
                std::span<const spider_defense::Instance> objects);
    void destroyTargets() noexcept;

private:
    struct Buffer {
        VkBuffer handle{};
        VkDeviceMemory memory{};
        void* mapped{};
    };
    struct DrawMesh {
        Buffer buffer;
        VkDeviceSize indexOffset{};
        uint32_t indexCount{};
    };
    struct Frame {
        Buffer uniforms, hud, bones;
        VkDescriptorSet descriptor{};
        VkCommandBuffer command{};
        VkFence finished{};
    };
    struct Target {
        VkImageView color{};
        VkFramebuffer framebuffer{};
    };

    void makeFrames();
    void makePass(VkFormat colorFormat);
    void makeDepth();
    VkImageView makeView(VkImage image, VkFormat format, VkImageAspectFlags aspect);
    VkPipeline makePipeline(AAssetManager* assets, const char* name, bool vertexInput,
                            bool depthWrite, bool sky, bool blend);
    void freeBuffer(Buffer& buffer) noexcept;
    void makeBuffer(Buffer& buffer, VkDeviceSize bytes, VkBufferUsageFlags usage,
                    VkMemoryPropertyFlags properties);
    void drawSharks(Frame& frame, const std::array<Frustum,eyeCount>& planes);
    void uploadGeometry(DrawMesh& target, const void* data, VkDeviceSize vertices,
                        std::span<const uint32_t> indices);
    void uploadMesh(DrawMesh& target, const Mesh& mesh);
    void bindMesh(VkCommandBuffer command, const DrawMesh& mesh) const;
    uint32_t memoryType(uint32_t allowed, VkMemoryPropertyFlags properties) const;

    VkInstance instance_{};
    VkPhysicalDevice physical_{};
    VkDevice device_{};
    VkQueue queue_{};
    uint32_t queueFamily_{};
    VkPhysicalDeviceMemoryProperties memory_{};

    VkCommandPool commands_{};
    VkRenderPass pass_{};
    VkImage depth_{};
    VkImageView depthView_{};
    VkDeviceMemory depthMemory_{};
    VkFormat depthFormat_{};
    VkExtent2D extent_{};
    VkPipelineLayout layout_{};
    VkDescriptorSetLayout descriptors_{};
    VkDescriptorPool descriptorPool_{};
    VkPipeline coursePipeline_{}, skyPipeline_{}, hudPipeline_{};
    VkPipeline swimPipeline_{}, translucentPipeline_{};
    VkImage skins_{};
    VkDeviceMemory skinMemory_{};
    VkImageView skinView_{};
    VkSampler sampler_{};
    std::array<sharks::Range,sharks::modelCount> ranges_{};
    std::array<Frame, 3> frames_{};
    std::vector<Target> targets_;
    std::vector<Chunk> chunks_;
    DrawMesh world_, cockpit_, atlas_;
    std::vector<Chunk> models_;
    std::vector<Vertex> hudVertices_;
    size_t cursor_{};
};

}  // namespace questxhr::xr
