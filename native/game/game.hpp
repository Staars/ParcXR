#pragma once

#include <array>
#include <cstdint>
#include <memory>
#include <span>
#include <string>
#include <vector>

namespace questxhr {

struct Vec3 {
    float x{}, y{}, z{};
    constexpr Vec3 operator+(Vec3 b) const { return {x + b.x, y + b.y, z + b.z}; }
    constexpr Vec3 operator-(Vec3 b) const { return {x - b.x, y - b.y, z - b.z}; }
    constexpr Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
};

struct Vertex {
    Vec3 position;
    std::array<uint8_t, 4> color;
};
static_assert(sizeof(Vertex) == 16);

struct Chunk {
    uint32_t firstIndex, indexCount;
    Vec3 minimum, maximum;
};
static_assert(sizeof(Chunk) == 32);

struct Mesh {
    std::vector<Vertex> vertices;
    std::vector<uint32_t> indices;
    std::vector<Chunk> chunks;
};

struct Input {
    float steer{}, pedal{}, brake{};
    bool run{}, hop{}, menu{}, changeTyres{}, changeCourse{}, recenter{};
};

struct Hud {
    std::string title;
    std::string time;
    std::string status;
    std::array<std::string, 6> details{};
    float progress{-1.f};
    enum class Style { race, manor, danger, clear, ocean } style{Style::race};
};

struct Scene {
    Vec3 eye;
    float heading{};
    Vec3 cockpit;
    bool showCockpit{};
    float steering{};
    Vec3 tapePoint;
    Vec3 tapePull;
    float tapeTorn{};
    Hud hud;
};

class Game {
public:
    virtual ~Game() = default;
    virtual Mesh takeWorld() = 0;
    virtual Mesh cockpit() const = 0;
    virtual void advance(double seconds, const Input& input) = 0;
    virtual void suspend() = 0;
    virtual Scene scene(bool hands = false) const = 0;
    virtual uint32_t best() const = 0;
};

inline constexpr char marienCrossAsset[] = "mariencross.mcx";
std::unique_ptr<Game> loadMarienCross(std::span<const uint8_t> data, uint32_t bestMs = 0);

}  // namespace questxhr
