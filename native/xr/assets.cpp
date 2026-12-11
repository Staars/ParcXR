#include "assets.hpp"

#include <memory>
#include <stdexcept>
#include <string>

namespace questxhr::xr {

std::vector<uint8_t> readAsset(AAssetManager* assets, const char* name) {
    const std::unique_ptr<AAsset, decltype(&AAsset_close)> asset{
        AAssetManager_open(assets, name, AASSET_MODE_STREAMING), AAsset_close,
    };
    if (!asset) throw std::runtime_error(std::string("APK asset unavailable: ") + name);
    const auto size = AAsset_getLength64(asset.get());
    if (size <= 0 || size > 100 * 1024 * 1024) {
        throw std::runtime_error(std::string("APK asset length invalid: ") + name);
    }
    std::vector<uint8_t> bytes(static_cast<size_t>(size));
    for (size_t read = 0; read < bytes.size();) {
        const int count = AAsset_read(asset.get(), bytes.data() + read, bytes.size() - read);
        if (count <= 0) throw std::runtime_error(std::string("APK asset truncated: ") + name);
        read += static_cast<size_t>(count);
    }
    return bytes;
}

}  // namespace questxhr::xr
