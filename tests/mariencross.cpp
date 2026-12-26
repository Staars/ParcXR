#include "ride.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <fstream>
#include <iostream>
#include <iterator>
#include <numbers>
#include <stdexcept>

namespace {

using namespace questxhr;
using namespace questxhr::mariencross;
constexpr double frameTime = 1.0 / 90;

void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

Input steer(const Course& course, const Ride& ride) {
    const auto now = course.at(ride.station);
    const auto soon = course.at(ride.station + std::clamp(ride.speed * .51f, 1.2f, 4.f));
    const auto bend = course.at(ride.station + 8);
    constexpr float tau = 2 * std::numbers::pi_v<float>;
    const float relative = std::remainder(soon.heading - ride.heading, tau);
    const float direction = relative + std::atan2(ride.lateral, 3.2f);
    const float turn = std::abs(std::remainder(bend.heading - now.heading, tau));
    const float targetSpeed = std::lerp(6.7f, 2.8f, std::clamp(turn / 1.2f, 0.f, 1.f));
    return {
        .steer = -std::clamp(2.7f * direction, -1.f, 1.f),
        .pedal = std::clamp((targetSpeed - ride.speed) * 2.5f, 0.f, 1.f),
        .brake = std::clamp((ride.speed - targetSpeed) * .5f, 0.f, .65f),
    };
}

void start(Ride& ride) {
    ride.advance(0, {.menu = true});
    require(ride.mode == Mode::countdown, "B starts the countdown");
    for (int i = 0; i < 280; ++i) ride.advance(frameTime, {});
    require(ride.mode == Mode::racing, "Countdown enters the race");
}

void race(const Course& course, Ride& ride, bool clearHurdles) {
    for (int frame = 0; frame < 900 * 90; ++frame) {
        if (ride.mode == Mode::finished || (!clearHurdles && ride.recovery > 0)) return;
        auto input = steer(course, ride);
        const auto hurdle = std::ranges::upper_bound(course.hurdles, ride.station);
        if (clearHurdles && hurdle != course.hurdles.end()) input.run = *hurdle - ride.station < 8.f;
        ride.advance(frameTime, input);
    }
    std::cerr << "Station " << ride.station << ", time " << ride.time << ", falls " << ride.falls << '\n';
    throw std::runtime_error("Run did not reach its target");
}

void verifyGrabPost(float side) {
    Course course;
    course.length = 120.f;
    course.samples = {{0, 0, 0, 1, 0, {}}, {0, -course.length, 0, 1, 0, {}}};
    course.sections = {{0, Surface::hardpack}};
    course.posts = {{2.75f * side, -2, 2, side}};
    Ride ride(course);
    start(ride);
    for (int i = 0; i < 100; ++i) ride.advance(frameTime, {.pedal = 1});
    require(ride.speed > .8f && ride.speed < 7.5f, "Rider reaches the post at a suitable speed");
    ride.advance(frameTime, {.steer = side});
    ride.advance(frameTime, {});
    ride.advance(frameTime, {.steer = side});
    require(ride.notification() == "POST GRAB", "Double flick grabs a post on the steered side");
}

}  // namespace

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    try {
        std::ifstream input(argv[1], std::ios::binary);
        const std::vector<uint8_t> bytes((std::istreambuf_iterator<char>(input)), {});
        auto course = Course::read(bytes);
        require(course.length > 1769 && course.length < 1770, "Original lap length");
        require(course.hurdles.size() == 4 && course.posts.size() == 25, "Original obstacles and grab posts");
        require(course.world.indices.size() / 3 == 189509, "Original baked geometry");
        require(course.surfaceAt(0) == Surface::hardpack, "Start surface");
        const auto startPoint = course.at(0).position;
        const auto finishPoint = course.at(course.length).position;
        require(std::hypot(startPoint.x - finishPoint.x, startPoint.z - finishPoint.z) < .001f, "Closed lap");
        try {
            Course::read(std::span(bytes).first(bytes.size() - 1));
            throw std::logic_error("Short course asset accepted");
        } catch (const std::runtime_error&) {}

        auto game = loadMarienCross(bytes, 45000);
        require(game->scene().hud.title == "MARIEN-CROSS" && game->best() == 45000, "Game loads saved best");
        require(game->takeWorld().indices.size() == course.world.indices.size(), "Game exposes baked mesh");
        require(!game->cockpit().indices.empty(), "Game exposes bicycle mesh");
        game->advance(0, {.menu = true});
        game->suspend();
        require(game->scene().hud.title == "PAUSED", "Focus loss pauses through the game interface");

        Ride lap(course);
        start(lap);
        lap.suspend();
        const auto time = lap.time;
        lap.advance(frameTime, {.pedal = 1});
        require(lap.mode == Mode::paused && lap.time == time && lap.station == 0, "Pause freezes ride");
        lap.advance(0, {.menu = true});
        race(course, lap, true);
        require(lap.mode == Mode::finished && lap.station == course.length, "Full lap completes");
        require(std::popcount(lap.cleared) == 4 && lap.split > 0 && lap.bestMs > 0, "Hurdles and lap clocks update");
        require(lap.falls == 0, "Ride reaches the finish cleanly");
        const auto best = lap.bestMs;
        lap.advance(0, {.changeCourse = true});
        require(lap.practice && lap.station < course.westStart, "Practice starts before the split");
        start(lap);
        race(course, lap, true);
        require(lap.station == course.westFinish && lap.split > 0 && lap.bestMs == best, "Practice finishes its own split");

        Ride crash(course);
        start(crash);
        race(course, crash, false);
        require(crash.notification() == "CRASH AT HURDLE" && crash.falls == 1, "Uncleared hurdle causes a crash");
        for (int i = 0; i < 280; ++i) crash.advance(frameTime, {});
        require(crash.recovery == 0 && crash.station < course.hurdles.front() && crash.speed == 0,
                "Hurdle recovery places the rider behind it");
        crash.advance(frameTime, {.hop = true});
        for (int i = 0; i < 30; ++i) crash.advance(frameTime, {});
        require(crash.airHeight() > .5f, "Hop raises the bike");
        verifyGrabPost(-1.f);
        verifyGrabPost(1.f);
        std::cout << "Full lap " << best / 1000.0 << " s, west split " << lap.split
                  << " s, four hurdles and recovery verified\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
