#pragma once

#include "actors.hpp"

#include <random>

namespace questxhr::sharks {

enum Model { white, bull, hammer, scuba, armored, dpv, shell, lid, acrylic, disc,
             quad = disc+10, kelp, amphora, guide, modelCount };
enum Motion { swim, dash, bite };
constexpr int capacity = 20;
constexpr int maxBones = 4096;
using Quaternion = std::array<float,4>;
using Color = std::array<float,4>;
constexpr Color whiteInk{1,1,1,1};

struct SkinVertex {
    Vec3 position, normal;
    float u{}, v{};
    std::array<uint8_t,4> color{255,255,255,255};
    uint16_t joint[2]{};
    float weight{1};
};
static_assert(sizeof(SkinVertex) == 44);
struct Range { uint32_t first{}, count{}; };
struct Geometry {
    std::vector<SkinVertex> vertices;
    std::vector<uint32_t> indices;
    std::array<Range,modelCount> ranges{};
    std::array<std::vector<uint8_t>,3> jpeg;
};
struct Joint { int parent; uint32_t spine; Vec3 offset; Matrix bind; };
struct Clip { float duration{}; uint32_t frames{}; std::vector<Quaternion> rotations; };
struct Rig {
    Vec3 bitePoint;
    std::vector<Joint> joints;
    std::array<Clip,3> clips;
    void sample(std::span<Matrix> pose, Motion motion, float t, float bend, float swimTime = 0) const;
};
struct Assets {
    float contact{};
    std::array<Rig,6> rigs;
    std::array<Vec3,modelCount> offset{};
    Vec3 muzzle;
    std::array<std::vector<int16_t>,3> sounds;
    Geometry load(std::span<const uint8_t> data);
    Anatomy anatomy(int shark) const;
};

// One palette per swimmer. Rigid models and instanced particles use one entry each.
struct Bone { Matrix world; Color tint; };
struct Draw { int model; uint32_t first, instances; };
struct Frame {
    std::vector<Bone> palette;
    std::vector<Draw> draws;
    Vec3 eye;
    float time{};
};
struct Diver {
    int model{}, hp{}, hits{};
    float radius{}, angle{}, speed{}, height{}, phase{}, age{}, flash{};
    Vec3 center;
    Vec3 position(float after = 0) const;
    Vec3 heading() const;
};
struct Wisp { Vec3 at; float age{}, life{}; bool cloud{}; };

class Sandbox {
public:
    explicit Sandbox(const Assets& assets, uint32_t seed);
    void advance(double dt, const Controls& input);
    void suspend();
    void reset();
    Hud hud() const;
    void draw(Frame& frame) const;
    const auto& sharks() const { return sharks_; }
    const auto& divers() const { return divers_; }
    const Pistol& pistol() const { return pistol_; }
    int selected() const { return selected_; }
    int caught() const { return caught_; }
    enum Cue { rush = 1, snap = 2, chomp = 4 };
    unsigned cues() const { return cues_; }
private:
    void spawn();
    void tick(float dt);
    void steer(int index, Aim aim, bool attack);
    void contact(Vec3 jaw);
    void fly(Shot& shot, float dt);
    std::array<Body,capacity> bodies() const;
    void emit(Vec3 at, bool cloud);
    const Assets& assets_;
    std::array<Anatomy,3> anatomy_{};
    std::mt19937 random_;
    Vec3 head_, forward_, floor_;
    std::array<Shark,3> sharks_{};
    std::array<Diver,capacity> divers_{};
    std::array<Wisp,2304> wisps_{};
    size_t nextWisp_{};
    Pistol pistol_;
    int selected_{}, caught_{};
    bool started_{};
    double spawnTime_{}, elapsed_{};
    float traceTime_{};
    Aim leftAim_;
    Clicks clicks_;
    Trigger fire_, reload_;
    unsigned cues_{};
};

}  // namespace questxhr::sharks
