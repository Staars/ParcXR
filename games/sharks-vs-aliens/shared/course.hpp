#pragma once

#include "shell.hpp"

// Home and course of Level 1 as data. Metres, floor y=0, Y up.
// The hallway runs along Z behind the doorway. The room lies beyond it towards -Z.
namespace questxhr::sharks::home {

inline constexpr float ceiling = 2.5f, wallDepth = .12f;
inline constexpr Vec3 hallway[]{{.75f,0,.12f},{-.75f,0,.12f},{-.75f,0,3.12f},{.75f,0,3.12f}};
inline constexpr Vec3 living[]{{2.75f,0,-3},{-1.25f,0,-3},{-1.25f,0,0},{2.75f,0,0}};
inline constexpr Room rooms[]{{"Hallway",hallway,ceiling},{"Room",living,ceiling}};
inline constexpr Opening openings[]{
    {Opening::door,1,0,{-.45f,0,0},{.45f,0,0},0,2.05f,wallDepth,true},
    {Opening::entrance,0,-1,{-.45f,0,3.12f},{.45f,0,3.12f},0,2.05f,wallDepth,false},
    {Opening::window,1,-1,{2.55f,0,-3},{1.35f,0,-3},.85f,2.05f,wallDepth,false},
};
inline constexpr Shell shell{rooms,openings};

inline constexpr Vec3 start{0,0,.2f};
inline constexpr Vec3 lantern{-.55f,1,-1.9f};

// Rock growths on the walls. The mouth is where the eel looks out.
struct Den { Vec3 mouth, out; };
inline constexpr Den dens[]{
    {{-.58f,1,1.15f},{.86f,.3f,.41f}},
    {{.74f,1,-.17f},{-.42f,.3f,-.856f}},
    {{.72f,1,-2.83f},{.26f,.3f,.917f}},
};

// Routes begin outside, in front of an entrance.
struct Course { int entrance; std::span<const Vec3> points; };
inline constexpr Vec3 throughHall[]{{.25f,1.5f,4.5f},{0,1.35f,3.6f},{.05f,1.28f,2.6f},{-.05f,1.24f,1.75f},{-.12f,1.24f,1.1f},{0,1.22f,.45f},
                                    {.22f,1.2f,-.42f},{.14f,1.16f,-1.02f},{-.15f,1.08f,-1.6f},lantern};
inline constexpr Vec3 throughWindow[]{{2.5f,1.75f,-4.6f},{1.95f,1.45f,-3.5f},{1.8f,1.35f,-2.75f},{1.12f,1.22f,-2.45f},{1.1f,1.25f,-1.6f},
                                      {.68f,1.2f,-.74f},{.05f,1.1f,-1.12f},lantern};
inline constexpr Course routes[]{{1,throughHall},{2,throughWindow}};

// The shark circles through these poses while it waits. yaw 0 faces +X.
struct Stop { Vec3 at; float yaw; };
inline constexpr Stop roomLoop[]{{{2.05f,1.5f,-1.55f},pi/2},{{1.35f,1.62f,-2.25f},pi},{{.65f,1.5f,-1.55f},-pi/2},{{1.35f,1.4f,-.85f},0}};
inline constexpr Stop hallLoop[]{{{.31f,1.4f,1.9f},-pi/2},{{.31f,1.5f,2.4f},-pi/2},{{-.31f,1.4f,2.4f},pi/2},{{-.31f,1.5f,1.9f},pi/2}};
inline constexpr std::span<const Stop> loops[]{hallLoop,roomLoop};

}  // namespace questxhr::sharks::home
