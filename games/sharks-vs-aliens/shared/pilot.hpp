#pragma once

#include "anatomy.hpp"
#include "shell.hpp"

// Steers one shark through the rooms of a shell. Every path is a chain of arcs and straight
// lines that leaves room for the whole body, with doorways as fixed waypoints.
namespace questxhr::sharks {

struct Pose { Vec3 at; float yaw{}; };

struct Track {
    static constexpr int capacity = 384;
    std::array<Vec3,capacity> at;
    std::array<float,capacity> yaw, time;
    int count{};
    float duration() const { return count ? time[count-1] : 0; }
    Pose sample(float t) const;
};

struct Hunter {
    // One size for every animal and diver of the level.
    static constexpr float size = .25f;
    static constexpr float personal = .5f;    // distance kept from the player's head
    enum Task { patrol, swim, attack };

    Vec3 at;
    float yaw{}, tilt{}, bank{}, bend{}, clock{}, speed{.45f};
    Task task{};
    Track track;
    float age{}, duration{}, end{};
    Vec3 goal, shift;

    Matrix world() const;
    Vec3 jaw(const Anatomy& anatomy) const { return transform(world(),anatomy.jaw); }
    // Shortest clear path to any of the poses. False if every path is blocked.
    bool route(const Shell& shell, std::span<const Pose> goals, float pace, Vec3 head, Vec3 post, Track& out) const;
    void follow(const Track& next, Task what, float seconds, float recovery = 0);
    // Follows the track. Returns true once, at the end of its duration.
    bool advance(float dt, Vec3 head);
    bool idle() const { return age>=end; }
};

}  // namespace questxhr::sharks
