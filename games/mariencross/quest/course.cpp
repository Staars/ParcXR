#include "course.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <cstring>
#include <stdexcept>

namespace questxhr::mariencross {
namespace {

struct Header {
    uint32_t magic, version, bytes, vertices, indices, chunks, samples, sections, hurdles, sectors, posts;
    float length, westStart, westFinish;
};
static_assert(sizeof(Header) == 56 && sizeof(Section) == 8 && sizeof(Post) == 16);
static_assert(std::endian::native == std::endian::little);

void require(bool valid, const char* message) {
    if (!valid) throw std::runtime_error(message);
}

template<typename Item>
std::vector<Item> readItems(std::span<const uint8_t>& bytes, size_t count) {
    require(count <= bytes.size() / sizeof(Item), "Truncated course asset");
    std::vector<Item> items(count);
    if (!items.empty()) std::memcpy(items.data(), bytes.data(), items.size() * sizeof(Item));
    bytes = bytes.subspan(count * sizeof(Item));
    return items;
}

bool finite(Vec3 p) {
    return std::isfinite(p.x) && std::isfinite(p.y) && std::isfinite(p.z);
}

}  // namespace

Course Course::read(std::span<const uint8_t> data) {
    const auto size = data.size();
    const auto header = readItems<Header>(data, 1).front();
    require(header.magic == 0x3158434d && header.version == 1 && header.bytes == size,
            "Unsupported course asset");
    require(header.vertices && header.indices && header.chunks && header.samples > 1 &&
                header.sections && header.hurdles && header.hurdles <= 32 && header.sectors == 6 &&
                std::isfinite(header.length) && header.length > 10 &&
                header.westStart > 3 && header.westFinish > header.westStart &&
                header.westFinish < header.length,
            "Invalid course header");

    Course course;
    course.length = header.length;
    course.westStart = header.westStart;
    course.westFinish = header.westFinish;
    course.world.vertices = readItems<Vertex>(data, header.vertices);
    course.world.indices = readItems<uint32_t>(data, header.indices);
    course.world.chunks = readItems<Chunk>(data, header.chunks);
    course.samples = readItems<RoadSample>(data, header.samples);
    course.sections = readItems<Section>(data, header.sections);
    course.hurdles = readItems<float>(data, header.hurdles);
    course.sectors = readItems<float>(data, header.sectors);
    course.posts = readItems<Post>(data, header.posts);
    require(data.empty(), "Unexpected bytes in course asset");

    require(std::ranges::all_of(course.world.vertices, [](const Vertex& v) { return finite(v.position); }),
            "Invalid vertex in course asset");
    require(std::ranges::all_of(course.world.indices, [&](uint32_t i) { return i < header.vertices; }),
            "Invalid index in course asset");
    uint32_t nextIndex = 0;
    for (const auto& chunk : course.world.chunks) {
        require(chunk.firstIndex == nextIndex && chunk.indexCount && chunk.indexCount % 3 == 0 &&
                    chunk.indexCount <= header.indices - nextIndex && finite(chunk.minimum) &&
                    finite(chunk.maximum) && chunk.minimum.x <= chunk.maximum.x &&
                    chunk.minimum.y <= chunk.maximum.y && chunk.minimum.z <= chunk.maximum.z,
                "Invalid mesh chunk in course asset");
        nextIndex += chunk.indexCount;
    }
    require(nextIndex == header.indices, "Course mesh chunks do not cover the index buffer");

    for (const RoadSample& sample : course.samples) {
        const float tangent = std::hypot(sample.fx, sample.fz);
        require(std::isfinite(sample.x) && std::isfinite(sample.z) && std::isfinite(sample.gradient) &&
                    tangent > .5f && tangent < 1.5f &&
                    std::ranges::all_of(sample.heights, [](float y) { return std::isfinite(y); }),
                "Invalid road sample in course asset");
    }
    float previous = -1;
    for (const auto& section : course.sections) {
        require(section.station >= 0 && section.station > previous && section.station < header.length &&
                    section.surface <= Surface::sand,
                "Invalid surface section in course asset");
        previous = section.station;
    }
    for (const auto& distances : {&course.hurdles, &course.sectors}) {
        previous = -1;
        for (const float distance : *distances) {
            require(distance >= 0 && distance > previous && distance < header.length,
                    "Invalid station in course asset");
            previous = distance;
        }
    }
    for (const Post& post : course.posts) {
        require(std::isfinite(post.x) && std::isfinite(post.z) && post.station >= 0 &&
                    post.station <= header.length && (post.side == -1 || post.side == 1),
                "Invalid grip post in course asset");
    }
    return course;
}

RoadFrame Course::at(float station, float lateral) const {
    const float sample = std::clamp(station / length, 0.f, 1.f) * (samples.size() - 1);
    const auto i = std::min(static_cast<size_t>(sample), samples.size() - 2);
    const float t = sample - i;
    const auto& a = samples[i];
    const auto& b = samples[i + 1];
    const float heading = std::atan2(std::lerp(a.fx, b.fx, t), std::lerp(a.fz, b.fz, t));
    const float heightSample = std::clamp(lateral + 3.f, 0.f, 6.f);
    const auto offset = std::min(static_cast<size_t>(heightSample), size_t{5});
    const float s = heightSample - offset;
    const float y = std::lerp(std::lerp(a.heights[offset], a.heights[offset + 1], s),
                              std::lerp(b.heights[offset], b.heights[offset + 1], s), t);
    return {{std::lerp(a.x, b.x, t) + lateral * std::cos(heading), y,
             std::lerp(a.z, b.z, t) - lateral * std::sin(heading)},
            heading, std::lerp(a.gradient, b.gradient, t)};
}

Surface Course::surfaceAt(float station) const {
    const auto next = std::ranges::upper_bound(sections, station, {}, &Section::station);
    return next == sections.begin() ? next->surface : (next - 1)->surface;
}

}  // namespace questxhr::mariencross
