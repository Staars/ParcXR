#pragma once

#include "game.hpp"

namespace questxhr::mariencross {

enum class Surface : uint32_t { hardpack, grass, mud, sand };

struct RoadSample {
    float x, z, fx, fz, gradient;
    std::array<float, 7> heights;
};
static_assert(sizeof(RoadSample) == 48);

struct Section { float station; Surface surface; };
struct Post { float x, z, station, side; };
struct RoadFrame {
    Vec3 position;
    float heading, gradient;
};

struct Course {
    static Course read(std::span<const uint8_t> data);
    RoadFrame at(float station, float lateral = 0) const;
    Surface surfaceAt(float station) const;

    Mesh world;
    float length{}, westStart{}, westFinish{};
    std::vector<RoadSample> samples;
    std::vector<Section> sections;
    std::vector<float> hurdles;
    std::vector<float> sectors;
    std::vector<Post> posts;
};

}  // namespace questxhr::mariencross
