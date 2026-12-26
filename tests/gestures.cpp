#include "gestures.hpp"

#include <cstdlib>
#include <iostream>

using namespace questxhr::xr;
using namespace questxhr::spider_defense;

void require(bool condition, const char* message) {
    if (!condition) {
        std::cerr << message << '\n';
        std::exit(1);
    }
}

int main() {
    using enum Pinch;
    Gestures gestures;
    std::array<HandSample, 2> hands{};
    hands[0].aim = {{0, 1, 0}, {0, -1, 0}, true};
    hands[1].aim = {{0, 1, 2}, {0, -1, 0}, true};
    Fadenwache room;
    const auto sample = [&](Pinch left, Pinch right) {
        hands[0].pinch = left;
        hands[1].pinch = right;
        return gestures.sample(.05, hands, room.game().phase());
    };
    const auto play = [&](Pinch left, Pinch right, int frames = 1) {
        for (int i = 0; i < frames; ++i) {
            const auto phase = room.game().phase();
            room.advance(.05, sample(left, right).defense);
            if (room.game().phase() != phase) gestures.reset();
        }
    };

    for (int i = 0; i < 10; ++i)
        require(!sample(open, index).defense.a, "Opening app with fingers already touching");
    sample(open, open);
    sample(open, index);
    require(sample(open, index).defense.a, "Right index starts Fadenwache combat");
    require(!sample(open, index).defense.a, "Held gesture repeated");
    gestures.reset();

    play(open, open);
    play(index, open);
    hands[0].aim.origin.z = 2;
    play(index, open, 5);
    require(room.game().hasLantern() && !room.game().lanes(), "Holding a pinch placed two items");
    play(open, open);
    play(index, open);
    require(room.game().lanes() == 1, "Place first entrance");
    play(open, open);
    play(ring, open, 6);
    hands[0].aim.origin.z = -2;
    play(open, open);
    play(index, open);
    require(room.game().lanes() == 2, "Add entrance");
    play(open, open);
    play(middle, open, 5);
    require(room.hud(true).status.find("FOAM") != std::string::npos, "Cycle tools once");
    play(open, open);
    play(open, middle, 5);
    require(room.game().lanes() == 2, "Quick pinch reset the room");
    play(open, open);
    play(open, index, 5);
    require(room.game().phase() == Phase::wave && room.game().defeated() == 0, "Start without auto-firing");
    play(open, open);
    play(open, index);
    require(room.game().defeated() == 1, "Gold hand shot");
    play(open, open, 11);
    play(index, open);
    require(room.game().defeated() == 2, "Cyan hand shot");
    hands[0].aim.tracked = false;
    play(open, open);
    require(room.game().phase() == Phase::paused, "Lost hand did not suspend combat");
    hands[0].aim.tracked = true;
    play(open, middle, 5);
    require(room.game().phase() == Phase::paused, "Reacquisition with a held pinch resumed play");
    play(open, open);
    play(open, middle, 8);
    require(room.game().phase() == Phase::wave, "Resume once");
    play(open, open);
    play(open, middle, 5);
    require(room.game().phase() == Phase::paused, "Pause by hand");
    play(open, open);
    play(open, index, 4);
    require(room.game().phase() == Phase::ready && !room.game().defeated(), "Retry by hand");

    gestures.reset();
    sample(open, open);
    sample(open, middle);
    sample(open, middle);
    require(sample(open, middle).bike.menu, "Right middle starts or pauses Marien-Cross");
    require(!sample(open, middle).bike.menu, "Held Marien-Cross gesture repeated");
    sample(open, open);
    hands[0].wristHeight = 1.25f;
    hands[1].wristHeight = 1.f;
    const auto bike = sample(open, index).bike;
    require(bike.steer == 1 && bike.pedal == 1 && bike.brake == 0, "Pedal while steering right");
    require(sample(ambiguous, ambiguous).bike.pedal == 0 && sample(index, index).bike.brake == 0,
            "Ambiguous pose needs release");

    gestures.reset();
    for (int i = 0; i < 50; ++i)
        require(sample(open, ring).quitProgress == 0, "Opening with a closed pinch must not quit");
    sample(open, open);
    for (int i = 0; i < 50; ++i)
        require(sample(ring, index).quitProgress == 0, "Normal gameplay must not quit");
    sample(open, open);
    require(sample(open, ring).quitProgress == 0, "Brief touch interrupted gameplay");
    for (int i = 0; i < 20; ++i) sample(open, ring);
    const auto holding = sample(index, ring);
    require(holding.quitProgress > .5f && holding.quitProgress < 1 &&
            !holding.defense.leftTrigger && !holding.bike.brake, "Quit hold leaked gameplay input");
    require(sample(index, open).quitProgress == 0, "Release must cancel quit");
    require(!sample(index, open).defense.leftTrigger, "Cancel reactivated a held command");

    for (int i = 0; i < 30; ++i) sample(open, ring);
    hands[1].aim.tracked = false;
    require(sample(open, ring).quitProgress == 0, "Lost tracking must cancel quit");
    hands[1].aim.tracked = true;
    for (int i = 0; i < 50; ++i)
        require(sample(open, ring).quitProgress == 0, "Reacquired pinch must not quit");
    sample(open, open);
    for (int i = 0; i < 30; ++i) sample(open, ring);
    require(sample(open, ambiguous).quitProgress == 0 && sample(open, ring).quitProgress == 0,
            "Ambiguous pinch must disarm quit");
    sample(open, open);
    for (int i = 0; i < 30; ++i) sample(open, ring);
    require(gestures.sample(1., hands, Phase::paused).quitProgress == 0, "Stale hold across a frame gap");

    // Exactly representable frame lengths exercise the two-second boundary.
    hands[0].aim.tracked = false;
    sample(open, open);
    hands[1].pinch = ring;
    for (int i = 1; i < 32; ++i)
        require(gestures.sample(.0625, hands, Phase::paused).quitProgress < 1, "Early quit");
    require(gestures.sample(.0625, hands, Phase::paused).quitProgress == 1, "Right hand alone must quit");

    auto hud = room.hud(true);
    showHandQuit(hud, 0);
    require(hud.details.back().find("R RING") != std::string::npos, "Missing hand quit instruction");
    showHandQuit(hud, .5f);
    require(hud.progress == .5f && hud.status == "RELEASE TO CANCEL" && hud.details[0].empty(),
            "Hold should replace gameplay instructions with progress and a cancel prompt");
}
