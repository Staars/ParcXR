#include "renderer.hpp"

#include <android/imagedecoder.h>
#include <cstring>

namespace questxhr::xr {
namespace {
constexpr uint32_t width = 2048, height = 512, layers = 3;
constexpr size_t layerBytes = width*height*4;
constexpr VkFormat format = VK_FORMAT_R8G8B8A8_SRGB;
constexpr VkImageSubresourceRange allSkins{VK_IMAGE_ASPECT_COLOR_BIT,0,1,0,layers};
constexpr auto coherent = VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT | VK_MEMORY_PROPERTY_HOST_COHERENT_BIT;

void decode(const std::vector<uint8_t>& jpeg, void* pixels) {
    AImageDecoder* decoder{};
    if (AImageDecoder_createFromBuffer(jpeg.data(),jpeg.size(),&decoder)!=ANDROID_IMAGE_DECODER_SUCCESS)
        throw std::runtime_error("Cannot open embedded shark JPEG");
    std::unique_ptr<AImageDecoder,decltype(&AImageDecoder_delete)> hold(decoder,AImageDecoder_delete);
    const auto* header = AImageDecoder_getHeaderInfo(decoder);
    if (AImageDecoderHeaderInfo_getWidth(header)!=width || AImageDecoderHeaderInfo_getHeight(header)!=height ||
        AImageDecoder_decodeImage(decoder,pixels,width*4,layerBytes)!=ANDROID_IMAGE_DECODER_SUCCESS)
        throw std::runtime_error("Cannot decode 2048x512 shark skin");
}
}  // namespace

void Renderer::uploadSharks(AAssetManager* assets, const sharks::Geometry& g) {
    ranges_ = g.ranges;
    uploadGeometry(atlas_,g.vertices.data(),g.vertices.size()*sizeof(sharks::SkinVertex),g.indices);
    swimPipeline_ = makePipeline(assets,"ocean",true,true,false,false);
    translucentPipeline_ = makePipeline(assets,"ocean",true,false,false,true);

    const VkImageCreateInfo image{
        .sType = VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, .imageType = VK_IMAGE_TYPE_2D,
        .format = format, .extent = {width,height,1}, .mipLevels = 1, .arrayLayers = layers,
        .samples = VK_SAMPLE_COUNT_1_BIT, .tiling = VK_IMAGE_TILING_OPTIMAL,
        .usage = VK_IMAGE_USAGE_TRANSFER_DST_BIT | VK_IMAGE_USAGE_SAMPLED_BIT,
        .sharingMode = VK_SHARING_MODE_EXCLUSIVE,
    };
    checkVk(vkCreateImage(device_,&image,nullptr,&skins_),"vkCreateImage (skins)");
    VkMemoryRequirements needs{};
    vkGetImageMemoryRequirements(device_,skins_,&needs);
    auto type = memoryType(needs.memoryTypeBits,VK_MEMORY_PROPERTY_DEVICE_LOCAL_BIT);
    if (type==UINT32_MAX) throw std::runtime_error("No memory for shark skins");
    const VkMemoryAllocateInfo alloc{VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,nullptr,needs.size,type};
    checkVk(vkAllocateMemory(device_,&alloc,nullptr,&skinMemory_),"vkAllocateMemory (skins)");
    checkVk(vkBindImageMemory(device_,skins_,skinMemory_,0),"vkBindImageMemory (skins)");
    Buffer staging;
    try {
        makeBuffer(staging,layerBytes*layers,VK_BUFFER_USAGE_TRANSFER_SRC_BIT,coherent);
        for (size_t i=0; i<layers; ++i)
            decode(g.jpeg[i],static_cast<uint8_t*>(staging.mapped)+layerBytes*i);
        const auto cmd = frames_[0].command;
        checkVk(vkResetCommandBuffer(cmd,0),"reset skin upload");
        const VkCommandBufferBeginInfo begin{
            .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO, .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT,
        };
        checkVk(vkBeginCommandBuffer(cmd,&begin),"begin skin upload");
        VkImageMemoryBarrier barrier{
            .sType = VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER,
            .dstAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT, .oldLayout = VK_IMAGE_LAYOUT_UNDEFINED,
            .newLayout = VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, .srcQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED,
            .dstQueueFamilyIndex = VK_QUEUE_FAMILY_IGNORED, .image = skins_, .subresourceRange = allSkins,
        };
        vkCmdPipelineBarrier(cmd,VK_PIPELINE_STAGE_TOP_OF_PIPE_BIT,VK_PIPELINE_STAGE_TRANSFER_BIT,
                             0,0,nullptr,0,nullptr,1,&barrier);
        const VkBufferImageCopy copy{
            .imageSubresource = {VK_IMAGE_ASPECT_COLOR_BIT,0,0,layers}, .imageExtent = {width,height,1},
        };
        vkCmdCopyBufferToImage(cmd,staging.handle,skins_,barrier.newLayout,1,&copy);
        barrier.oldLayout = barrier.newLayout;
        barrier.newLayout = VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL;
        barrier.srcAccessMask = VK_ACCESS_TRANSFER_WRITE_BIT;
        barrier.dstAccessMask = VK_ACCESS_SHADER_READ_BIT;
        vkCmdPipelineBarrier(cmd,VK_PIPELINE_STAGE_TRANSFER_BIT,VK_PIPELINE_STAGE_FRAGMENT_SHADER_BIT,
                             0,0,nullptr,0,nullptr,1,&barrier);
        checkVk(vkEndCommandBuffer(cmd),"end skin upload");
        const VkSubmitInfo submit{.sType=VK_STRUCTURE_TYPE_SUBMIT_INFO,.commandBufferCount=1,.pCommandBuffers=&cmd};
        checkVk(vkQueueSubmit(queue_,1,&submit,VK_NULL_HANDLE),"submit skin upload");
        checkVk(vkQueueWaitIdle(queue_),"wait for skin upload");
    } catch (...) {
        freeBuffer(staging);
        throw;
    }
    freeBuffer(staging);
    const VkImageViewCreateInfo view{
        .sType = VK_STRUCTURE_TYPE_IMAGE_VIEW_CREATE_INFO, .image = skins_, .viewType = VK_IMAGE_VIEW_TYPE_2D_ARRAY,
        .format = format, .subresourceRange = allSkins,
    };
    checkVk(vkCreateImageView(device_,&view,nullptr,&skinView_),"create skin view");
    const VkSamplerCreateInfo sampler{
        .sType = VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO, .magFilter = VK_FILTER_LINEAR, .minFilter = VK_FILTER_LINEAR,
        .addressModeU = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE, .addressModeV = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
        .addressModeW = VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
    };
    checkVk(vkCreateSampler(device_,&sampler,nullptr,&sampler_),"create skin sampler");
    static_assert(sizeof(sharks::Bone)==80);
    for (auto& f : frames_) {
        makeBuffer(f.bones,sharks::maxBones*sizeof(sharks::Bone),VK_BUFFER_USAGE_STORAGE_BUFFER_BIT,coherent);
        const VkDescriptorBufferInfo bones{f.bones.handle,0,VK_WHOLE_SIZE};
        const VkDescriptorImageInfo texture{sampler_,skinView_,VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL};
        const VkWriteDescriptorSet writes[]{
            {.sType=VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,.dstSet=f.descriptor,.dstBinding=1,.descriptorCount=1,
             .descriptorType=VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,.pBufferInfo=&bones},
            {.sType=VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,.dstSet=f.descriptor,.dstBinding=2,.descriptorCount=1,
             .descriptorType=VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER,.pImageInfo=&texture},
        };
        vkUpdateDescriptorSets(device_,2,writes,0,nullptr);
    }
}

void Renderer::drawSharks(Frame& frame, const std::array<Frustum,eyeCount>& planes) {
    if (ocean.palette.empty()) return;
    if (ocean.palette.size()>sharks::maxBones) throw std::runtime_error("Shark palette overflow");
    std::memcpy(frame.bones.mapped,ocean.palette.data(),ocean.palette.size()*sizeof(sharks::Bone));
    auto cmd = frame.command;
    bindMesh(cmd,atlas_);
    VkPipeline bound{};
    for (auto draw : ocean.draws) {
        using namespace sharks;
        if (draw.model<=dpv) {
            Vec3 center = transform(ocean.palette[draw.first].world,{});
            float r = draw.model<scuba ? 1.4f : .91f;
            Vec3 extent{r,r,r};
            Chunk box{0,0,center-extent,center+extent};
            if (!intersects(planes[0],box) && !intersects(planes[1],box)) continue;
        }
        int mode = draw.model<scuba ? draw.model : draw.model==acrylic ? 4 :
                   draw.model==guide ? 7 : draw.model==quad ? 5 : draw.model==kelp ? 6 : 3;
        auto pipeline = mode==4 || mode==5 || mode==7 ? translucentPipeline_ : swimPipeline_;
        if (pipeline!=bound) vkCmdBindPipeline(cmd,VK_PIPELINE_BIND_POINT_GRAPHICS,bound=pipeline);
        vkCmdPushConstants(cmd,layout_,VK_SHADER_STAGE_VERTEX_BIT,0,sizeof(mode),&mode);
        const auto range = ranges_[draw.model];
        vkCmdDrawIndexed(cmd,range.count,draw.instances,range.first,0,draw.first);
    }
}
}  // namespace questxhr::xr
