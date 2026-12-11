#pragma once

#include <cstdint>
#include <vector>

namespace questxhr::xr {

class Recenter {
public:
    void schedule(std::int64_t time) { pending_.push_back(time); }

    bool update(std::int64_t displayTime, bool requested) {
        const bool spaceChanged = std::erase_if(pending_, [displayTime](std::int64_t time) {
            return displayTime >= time;
        }) > 0;
        const bool capture = !captured_ || requested || spaceChanged;
        captured_ = true;
        return capture;
    }

private:
    std::vector<std::int64_t> pending_;
    bool captured_{};
};

}  // namespace questxhr::xr
