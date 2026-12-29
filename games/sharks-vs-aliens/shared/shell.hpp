#pragma once

#include "actors.hpp"

// The house a level is placed in. Browser levels use the constant home in course.hpp.
// On Quest a room scan has to fill the same structure.
namespace questxhr::sharks {

// Floor corners run so that cross(up, next-corner) points into the room.
struct Room { const char* name; std::span<const Vec3> floor; float height; };

// A hole in the wall of a room. a and b lie on that room's wall plane at floor level.
// It leads through depth metres of wall into another room, or outside if beyond is -1.
struct Opening {
    enum Kind { door, window, entrance } kind;
    int room, beyond;
    Vec3 a, b;
    float bottom, top, depth;
    bool walkable;
};

struct Wall { Vec3 from, along, in; float length; };

struct Shell {
    std::span<const Room> rooms;
    std::span<const Opening> openings;

    Wall wall(int room, int edge) const;
    Wall face(const Opening& o) const;
    // The room at a point, or -1 in a wall, in an opening and outside.
    int room(Vec3 p) const;
    int opening(Vec3 p) const;
    // Distance to the nearest wall, floor or ceiling. Negative inside solid walls.
    float clearance(Vec3 p) const;
    // Free distance along a unit ray, at most limit. Rays that leave through a window stay free.
    float reach(Vec3 from, Vec3 ray, float limit) const;
    bool sees(Vec3 from, Vec3 to) const;
    // Moves a standing person, who slides along walls and obstacles.
    Vec3 walk(Vec3 from, Vec3 step, float radius, std::span<const Body> obstacles = {}) const;
private:
    bool spans(const Opening& o, Vec3 p, float* rim = nullptr) const;
};

}  // namespace questxhr::sharks
