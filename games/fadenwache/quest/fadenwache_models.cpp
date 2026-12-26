#include "fadenwache.hpp"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <stdexcept>
#include <numbers>
#include <utility>

namespace questxhr::spider_defense {
namespace {
using Color = std::array<uint8_t, 4>;
constexpr Color coral{255, 96, 75}, gold{255, 188, 58},
    pearl{255, 248, 219}, cyan{49, 225, 251}, aqua{66, 255, 170};
constexpr float tau = 2 * std::numbers::pi_v<float>;
Vec3 radial(float a) { return {std::cos(a), 0, std::sin(a)}; }
Vec3 unit(Vec3 v) { return v * (1.f / std::sqrt(v.x*v.x + v.y*v.y + v.z*v.z)); }
Vec3 cross(Vec3 a, Vec3 b) { return {a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x}; }

struct Builder {
    Mesh mesh;

    void end(Model model) {
        const auto first = mesh.chunks.empty() ? 0u : mesh.chunks.back().firstIndex + mesh.chunks.back().indexCount;
        const auto count = static_cast<uint32_t>(mesh.indices.size()) - first;
        mesh.chunks.push_back({first, count, {}, {}});
        // Atlas order is part of the interface between models and the renderer.
        if (mesh.chunks.size() != static_cast<size_t>(model) + 1) throw std::logic_error("Model atlas order mismatch");
    }

    void tube(Vec3 from, Vec3 to, float base, float tip, Color color, int sides = 8) {
        const auto axis = unit(to - from);
        const auto u = unit(cross(axis, std::abs(axis.y) < .9f ? Vec3{0,1,0} : Vec3{1,0,0}));
        const auto v = cross(axis, u);
        const auto first = static_cast<uint32_t>(mesh.vertices.size());
        for (int i = 0; i < sides; ++i) {
            const float a = tau * i / sides;
            const auto dir = u * std::cos(a) + v * std::sin(a);
            auto shade = color;
            const float light = std::clamp(.83f + .2f*dir.y + .12f*dir.x, .58f, 1.f);
            for (int j = 0; j < 3; ++j) shade[j] = static_cast<uint8_t>(shade[j] * light);
            mesh.vertices.push_back({from + dir * base, shade});
            mesh.vertices.push_back({to + dir * tip, shade});
            const auto j = first + 2*i, k = first + 2*((i+1)%sides);
            mesh.indices.insert(mesh.indices.end(), {j, k, j+1, k, k+1, j+1});
            if (i > 0 && i < sides-1)
                mesh.indices.insert(mesh.indices.end(), {first, j, k, first+1, j+1, k+1});
        }
    }

    void gem(Vec3 p, float r, Color color) {
        tube(p - Vec3{0,r,0}, p, .001f, r, color);
        tube(p, p + Vec3{0,r,0}, r, .001f, color);
    }

};

template<class T>
std::vector<T> read(std::span<const uint8_t>& bytes, size_t count) {
    if (!count || count > bytes.size() / sizeof(T)) throw std::runtime_error("Truncated Fadenwache atlas");
    std::vector<T> items(count);
    std::memcpy(items.data(), bytes.data(), count * sizeof(T));
    bytes = bytes.subspan(count * sizeof(T));
    return items;
}
}

Mesh makeAtlas(std::span<const uint8_t> bytes) {
    Builder b;
    const auto header = read<uint32_t>(bytes, 4);
    if (header[0] != 0x31415746 || header[3] != static_cast<uint32_t>(Model::lamp))
        throw std::runtime_error("Unsupported Fadenwache atlas");
    const auto counts = read<uint32_t>(bytes, header[3]);
    b.mesh.vertices = read<Vertex>(bytes, header[1]);
    b.mesh.indices = read<uint32_t>(bytes, header[2]);
    uint32_t first = 0;
    for (const auto count : counts) {
        if (!count || count % 3 || count > header[2] - first)
            throw std::runtime_error("Invalid Fadenwache model");
        b.mesh.chunks.push_back({first, count, {}, {}});
        first += count;
    }
    if (!bytes.empty() || first != header[2] ||
        std::ranges::any_of(b.mesh.indices, [&](uint32_t i) { return i >= header[1]; }) ||
        std::ranges::any_of(b.mesh.vertices, [](const auto& v) {
            return !std::isfinite(v.position.x + v.position.y + v.position.z);
        }))
        throw std::runtime_error("Invalid Fadenwache mesh");

    b.gem({}, .039f, gold);
    b.gem({0,.026f,0}, .022f, pearl);
    b.end(Model::lamp);

    for (int i = 0; i < 8; ++i) {
        const auto r = radial(tau*i/8) * .142f;
        const auto s = radial(tau*(i+1)/8) * .142f;
        b.tube(r + Vec3{0,.08f,0}, Vec3{0,.43f,0} - r*.35f,.007f,.007f,pearl);
        for (float h : {.14f,.23f,.32f}) {
            const Vec3 y{0,h,0};
            b.tube(y+r,y+s,.009f,.009f,pearl);
            b.tube(y+r,y+s+Vec3{0,.09f,0},.005f,.005f,pearl);
        }
    }
    b.end(Model::web);
    for (float f : {-1.f,1.f})
        b.tube({f*.042f,.116f,-.055f}, {f*.09f,.178f,-.164f}, .025f,.001f,pearl,5);
    b.end(Model::runnerFins);
    for (int i = 0; i < 10; ++i) {
        const Vec3 p{0,.193f,-.044f};
        b.tube(p+radial(tau*i/10)*.055f, p+radial(tau*(i+1)/10)*.055f,.008f,.008f,pearl,4);
    }
    b.end(Model::weaverCrown);
    for (const auto& [model, color] : {std::pair{Model::goldRing,gold}, {Model::cyanRing,cyan},
                                      {Model::dangerRing,coral}, {Model::foamRing,aqua}, {Model::whiteRing,pearl}}) {
        for (int i = 0; i < 40; ++i) {
            const Vec3 lift{0,.012f,0};
            b.tube(radial(tau*i/40)+lift, radial(tau*(i+1)/40)+lift, .018f,.018f,color,4);
        }
        b.end(model);
    }
    for (const auto& [model, color] : {std::pair{Model::goldBeam,gold}, {Model::cyanBeam,cyan},
                                      {Model::whiteBeam,pearl}, {Model::dangerBeam,coral}}) {
        b.tube({}, {0,1,0},1,1,color,5);
        b.end(model);
    }
    b.gem({}, .019f, gold);
    b.end(Model::spark);
    return std::move(b.mesh);
}

}  // namespace questxhr::spider_defense
