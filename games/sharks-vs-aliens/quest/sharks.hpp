#pragma once

#include "matrix.hpp"

#include <algorithm>
#include <random>

namespace questxhr::sharks {

constexpr float pi = 3.14159265f;
constexpr Vec3 up{0,1,0};
inline float dot(Vec3 a, Vec3 b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
inline Vec3 cross(Vec3 a, Vec3 b) { return {a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x}; }
inline float length(Vec3 a) { return std::sqrt(dot(a,a)); }
inline Vec3 unit(Vec3 a, Vec3 fallback = {1,0,0}) { return length(a) > .00001f ? a*(1/length(a)) : fallback; }
inline Vec3 flat(Vec3 a) { return {a.x,0,a.z}; }
inline Vec3 mix(Vec3 a, Vec3 b, float t) { return a + (b-a)*t; }
inline float smooth(float a, float b, float x) {
    const float t = std::clamp((x-a)/(b-a), 0.f, 1.f);
    return t*t*(3-2*t);
}
inline Matrix basis(Vec3 at, Vec3 x, Vec3 y, Vec3 z) {
    return {{{x.x,x.y,x.z,0}, {y.x,y.y,y.z,0}, {z.x,z.y,z.z,0}, {at.x,at.y,at.z,1}}};
}
inline Matrix scale(float s) { return basis({}, {s,0,0}, {0,s,0}, {0,0,s}); }
inline Matrix pitch(float radians) {
    float c = std::cos(radians), s = std::sin(radians);
    return basis({}, {c,s,0}, {-s,c,0}, {0,0,1});
}
inline Matrix roll(float radians) {
    float c = std::cos(radians), s = std::sin(radians);
    return basis({}, {1,0,0}, {0,c,s}, {0,-s,c});
}
inline Matrix facing(Vec3 p, Vec3 direction, Vec3 vertical = up) {
    Vec3 x = unit(direction), z = unit(cross(x, vertical), {0,0,1});
    return basis(p, x, cross(z,x), z);
}

enum Model { white, bull, hammer, scuba, armored, dpv, shell, lid, acrylic, disc,
             quad = disc+10, kelp, amphora, guide, modelCount };
enum Motion { swim, dash, bite };
constexpr int capacity = 20;
constexpr int maxBones = 4096;
constexpr float shotSpeed = 9;
constexpr float animalScale = .44f;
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
struct Aim { Vec3 origin, direction, vertical{up}; bool tracked{}; };
struct Controls {
    Vec3 head, forward{0,0,-1};
    Aim left, right;
    float command{}, fire{}, squeeze{};
    bool cycle{};
};

struct Diver {
    int model{}, hp{}, hits{};
    float radius{}, angle{}, speed{}, height{}, phase{}, age{}, flash{};
    Vec3 center;
    Vec3 position(float after = 0) const;
    Vec3 heading() const;
};
struct Path {
    Vec3 a,b,c,d;
    float age{}, duration{}, yaw{}, turn{}, initialPitch{}, initialBank{};
    bool attack{};
};
struct Shark {
    Vec3 at;
    float yaw{}, tilt{}, bend{}, bank{}, clock{};
    Path path;
    Matrix world() const;
};
struct Shot {
    Matrix start;
    int model{};
    float age{};
    bool live{};
    Vec3 position() const;
};
struct Pistol {
    int count{10}, bottom{}, firstEmpty{};
    float drop{}, reload{-1};
    Matrix grip;
    bool visible{};
    std::array<Shot,10> shots{};
    float lastDrop() const { return .38f + .072f*(9-firstEmpty) + .23f; }
    Matrix held() const;
};
struct Wisp { Vec3 at; float age{}, life{}; bool cloud{}; };

class Sandbox {
public:
    explicit Sandbox(const Assets& assets, uint32_t seed) : assets_(assets), random_(seed) {}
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
    struct Trigger {
        bool ready{};
        bool pressed(float value, bool tracked);
    };
    void spawn();
    void tick(float dt);
    float moveDepth(Aim aim) const;
    void steer(int index, Aim aim, bool attack);
    void contact(int index);
    void fly(Shot& shot, float dt);
    void emit(Vec3 at, bool cloud);
    const Assets& assets_;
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
    float traceTime_{}, pending_{};
    Aim firstAim_, leftAim_;
    Trigger command_, fire_, reload_;
    unsigned cues_{};
};

}  // namespace questxhr::sharks
