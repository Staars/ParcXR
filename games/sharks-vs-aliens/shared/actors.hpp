#pragma once

#include "matrix.hpp"

#include <algorithm>
#include <optional>

// Movement, aiming and weapons shared by the Quest sandbox and the levels.
// This code has no assets, rendering or random numbers, and also builds for WebAssembly.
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

constexpr float shotSpeed = 9;
constexpr float animalScale = .44f;

struct Aim { Vec3 origin, direction, vertical{up}; bool tracked{}; };
struct Controls {
    Vec3 head, forward{0,0,-1};
    Aim left, right;
    float command{}, fire{}, squeeze{};
    bool cycle{};
};

struct Trigger {
    bool ready{};
    bool pressed(float value, bool tracked);
};

// A single press waits out the double-click window before it becomes a swim order.
struct Clicks {
    static constexpr float window = .30f;
    enum Press { none, first, second };
    Trigger trigger;
    Aim aim;
    float pending{};
    Press press(float value, Aim at);
    bool settle(float dt) { return pending>0 && (pending-=dt)<=0; }
};

// Pose-dependent values of one shark, in model units and seconds.
struct Anatomy {
    Vec3 jaw;
    float dash{}, bite{}, contact{};
    float strike() const { return dash+contact; }
};

// A diver's capsule for hit tests. An inactive body is skipped.
struct Body {
    Vec3 at, axis;
    float nose{};
    bool active{};
    float tail{-1.38f*animalScale};
};
inline float noseLength(bool dpv) { return (dpv ? 1.18f : .45f)*animalScale; }
int nearest(std::span<const Body> bodies, Vec3 origin, Vec3 ray, float reach, float radius, float* distance = nullptr);

float angle(Vec3 v);
float wrap(float radians);
Vec3 direction(float radians);
float moveDepth(Aim aim);
Vec3 swimPoint(Aim aim);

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
    void order(const Anatomy& anatomy, Vec3 goal, bool attack, Vec3 head);
    // Both return through rate the turn speed that finish() needs.
    // follow() reports the jaw position once, at the moment of contact.
    std::optional<Vec3> follow(float dt, const Anatomy& anatomy, float& rate);
    void cruise(float dt, Vec3 desired, float height, float speed, float& rate);
    void finish(float dt, float rate);
};
struct Shot {
    Matrix start;
    int model{};
    float age{};
    bool live{};
    Vec3 position() const;
    int fly(std::span<const Body> bodies, float dt, float radius = .158f);
};
struct Pistol {
    int count{10}, bottom{}, firstEmpty{};
    float drop{}, reload{-1};
    Matrix grip;
    bool visible{};
    std::array<Shot,10> shots{};
    float lastDrop() const { return .38f + .072f*(9-firstEmpty) + .23f; }
    Matrix held() const;
    void hold(Aim aim);
    void advance(float dt);
    bool topUp();
    bool fire(Vec3 muzzle, int firstModel = 0);
};

}  // namespace questxhr::sharks
