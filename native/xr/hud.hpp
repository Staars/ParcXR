#pragma once

#include "game.hpp"

namespace questxhr::xr {

inline constexpr size_t hudCapacity = 40000;
void buildHud(const Hud& hud, std::vector<Vertex>& vertices);

}  // namespace questxhr::xr
