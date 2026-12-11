#pragma once

#include <android/asset_manager.h>

#include <cstdint>
#include <vector>

namespace questxhr::xr {

std::vector<uint8_t> readAsset(AAssetManager* assets, const char* name);

}  // namespace questxhr::xr
