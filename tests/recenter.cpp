#include "recenter.hpp"

#include <iostream>

int main() {
    questxhr::xr::Recenter recenter;
    recenter.schedule(140);
    recenter.schedule(160);

    constexpr struct Frame {
        int time;
        bool manual;
        bool capture;
    } frames[]{
        {100, false, true},  // Initial riding pose.
        {110, true, true},  // Manual recenter with both changes pending.
        {139, false, false},
        {140, false, true},
        {150, false, false},
        {160, false, true},
        {161, false, false},
    };
    for (const auto& frame : frames) {
        if (recenter.update(frame.time, frame.manual) != frame.capture) {
            std::cerr << "Expected origin capture " << std::boolalpha << frame.capture
                      << " at display time " << frame.time << '\n';
            return 1;
        }
    }
}
