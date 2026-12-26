#include "ride.hpp"

#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdio>
#include <numbers>
#include <utility>

namespace questxhr {
namespace {

using namespace mariencross;

std::string lapTime(double seconds) {
    const auto hundredths = static_cast<unsigned>(std::round(std::max(0.0, seconds) * 100));
    char text[24];
    std::snprintf(text, sizeof(text), "%u:%02u.%02u", hundredths / 6000, hundredths / 100 % 60,
                  hundredths % 100);
    return text;
}

constexpr std::array tyreNames{"SOFT", "BALANCED", "FIRM"};
constexpr std::array surfaces{"HARDPACK", "WET GRASS", "MUD", "DEEP SAND"};
constexpr std::array sectorNames{
    "TRIGLAFWEG", "VINEYARD", "EAST LOOP", "WEST HAIRPINS", "NORTH SLOPE", "FINISH APPROACH",
};

void tube(Mesh& mesh, Vec3 from, Vec3 to, float radius, std::array<uint8_t, 4> color) {
    constexpr uint32_t sides = 8;
    const Vec3 delta = to - from;
    const float length = std::sqrt(delta.x * delta.x + delta.y * delta.y + delta.z * delta.z);
    const Vec3 axis = delta * (1 / length);
    const Vec3 tangent = std::abs(axis.y) < .85f ? Vec3{-axis.z, 0, axis.x} : Vec3{0, axis.z, -axis.y};
    const float tangentLength = std::sqrt(tangent.x * tangent.x + tangent.y * tangent.y + tangent.z * tangent.z);
    const Vec3 u = tangent * (1 / tangentLength);
    const Vec3 v{axis.y * u.z - axis.z * u.y, axis.z * u.x - axis.x * u.z, axis.x * u.y - axis.y * u.x};
    const auto base = static_cast<uint32_t>(mesh.vertices.size());
    for (uint32_t i = 0; i < sides; ++i) {
        const float angle = 2 * std::numbers::pi_v<float> * i / sides;
        const Vec3 radial = (u * std::cos(angle) + v * std::sin(angle)) * radius;
        const float light = .72f + .27f * std::max(0.f, radial.y / radius);
        auto shade = color;
        for (size_t component = 0; component < 3; ++component) {
            shade[component] = static_cast<uint8_t>(color[component] * light);
        }
        mesh.vertices.push_back({from + radial, shade});
        mesh.vertices.push_back({to + radial, shade});
        const uint32_t a = base + 2 * i;
        const uint32_t b = base + 2 * ((i + 1) % sides);
        mesh.indices.insert(mesh.indices.end(), {a, b, b + 1, a, b + 1, a + 1});
    }
    for (uint32_t i = 1; i < sides - 1; ++i) {
        mesh.indices.insert(mesh.indices.end(), {base, base + 2 * i, base + 2 * (i + 1),
                                                base + 1, base + 2 * i + 1, base + 2 * (i + 1) + 1});
    }
}

class MarienCross final : public Game {
public:
    MarienCross(std::span<const uint8_t> data, uint32_t bestMs)
        : course_(Course::read(data)), ride_(course_, bestMs), seat_(course_.at(0).position) {}

    Mesh takeWorld() override { return std::move(course_.world); }
    Mesh cockpit() const override {
        Mesh mesh;
        constexpr std::array<uint8_t, 4> metal{114, 126, 118, 0};
        constexpr std::array<uint8_t, 4> pink{223, 73, 121, 0};
        constexpr std::array<uint8_t, 4> tape{36, 44, 41, 0};
        tube(mesh, {0, -.54f, -.39f}, {0, -.05f, -.43f}, .043f, pink);
        tube(mesh, {0, -.05f, -.43f}, {0, 0, -.60f}, .026f, metal);
        tube(mesh, {-.23f, -.015f, -.60f}, {.23f, -.015f, -.60f}, .016f, metal);
        for (float side : {-1.f, 1.f}) {
            const Vec3 shoulder{side * .23f, -.015f, -.60f};
            const Vec3 hood{side * .29f, .014f, -.69f};
            const Vec3 drop{side * .30f, -.090f, -.72f};
            const Vec3 end{side * .31f, -.147f, -.57f};
            tube(mesh, shoulder, hood, .024f, tape);
            tube(mesh, hood, drop, .022f, tape);
            tube(mesh, drop, end, .019f, tape);
            tube(mesh, hood, {side * .29f, -.079f, -.75f}, .009f, metal);
        }
        return mesh;
    }

    void advance(double seconds, const Input& input) override {
        const auto previous = ride_.station;
        ride_.advance(seconds, input);
        const auto road = course_.at(ride_.station, ride_.lateral).position;
        if (std::abs(ride_.station - previous) > 2.f || ride_.mode == Mode::ready) {
            seat_ = road;
        } else {
            const float smooth = static_cast<float>(-std::expm1(-std::clamp(seconds, 0.0, .1) * 14));
            seat_ = seat_ + (road - seat_) * smooth;
        }
    }

    void suspend() override { ride_.suspend(); }
    uint32_t best() const override { return ride_.bestMs; }

    Scene scene(bool hands) const override {
        const float lift = ride_.airHeight() * .52f;
        Scene scene;
        scene.eye = seat_ + Vec3{0, 1.65f + lift, 0};
        scene.heading = ride_.heading;
        scene.cockpit = seat_ + Vec3{0, 1.04f + lift, 0};
        scene.showCockpit = !ride_.running;
        scene.steering = ride_.steer * .23f;
        if (ride_.edgeTime > 0) {
            const auto road = course_.at(ride_.station);
            const float side = std::copysign(1.f, ride_.lateral);
            const Vec3 right{std::cos(road.heading), 0, -std::sin(road.heading)};
            scene.tapePoint = course_.at(ride_.station, side * 2.75f).position;
            scene.tapePull = right * (side * std::max(0.f, std::abs(ride_.lateral) - 2.2f));
        }
        if (ride_.recovery > 0 && ride_.notification() == "TAPE TORN") {
            scene.tapePoint = ride_.tornTape;
            scene.tapeTorn = 1;
        }
        scene.hud = hud(hands);
        return scene;
    }

private:
    Hud hud(bool hands) const {
        Hud result;
        const std::string tyres = std::string("TYRES: ") + tyreNames[static_cast<size_t>(ride_.tyres)];
        const char* courseName = ride_.practice ? "WEST HAIRPINS" : "FULL LAP";
        bool showControls = false;
        switch (ride_.mode) {
        case Mode::ready:
            result.title = "MARIEN-CROSS";
            result.status = std::string(hands ? "R MIDDLE START / " : "B START  /  ") + courseName;
            showControls = true;
            break;
        case Mode::countdown:
            result.title = std::to_string(static_cast<int>(std::ceil(ride_.countdown)));
            result.status = courseName;
            break;
        case Mode::paused:
            result.title = "PAUSED";
            result.time = lapTime(ride_.time);
            result.status = hands ? "PINCH RIGHT MIDDLE TO RESUME" : "B RESUME";
            showControls = true;
            break;
        case Mode::finished:
            result.title = ride_.practice ? "WEST SPLIT COMPLETE" : "LAP COMPLETE";
            result.time = lapTime(ride_.practice ? ride_.split : ride_.time);
            result.status = hands ? "R MIDDLE RIDE AGAIN" : "B RIDE AGAIN";
            showControls = true;
            break;
        case Mode::racing: {
            const auto sector = std::ranges::upper_bound(course_.sectors, ride_.station);
            const auto index = std::max<std::ptrdiff_t>(1, sector - course_.sectors.begin()) - 1;
            const auto surface = static_cast<size_t>(course_.surfaceAt(ride_.station));
            result.title = sectorNames[static_cast<size_t>(index)];
            result.time = lapTime(ride_.time);
            char stats[72];
            std::snprintf(stats, sizeof(stats), "%u KM/H  %u W  %s%s",
                          static_cast<unsigned>(std::round(ride_.speed * 3.6f)),
                          static_cast<unsigned>(std::round(ride_.power)), surfaces[surface],
                          ride_.running ? "  RUN" : "");
            result.status = stats;
            result.progress = (ride_.station - ride_.start()) / (ride_.goal() - ride_.start());
            result.details[0] = ride_.notification();
            if (ride_.split > 0) result.details[1] = "WEST " + lapTime(ride_.split);
            break;
        }
        }

        if (showControls) {
            result.details[0] = hands ? "TILT HANDS / R INDEX PEDAL / L INDEX BRAKE" :
                                        "LEFT STICK STEER  /  R PEDAL  /  L BRAKE";
            result.details[1] = hands ? "L RING HOP / L MIDDLE RUN / R LITTLE RECENTER" :
                                        "A HOP  /  HOLD X RUN  /  RIGHT STICK RECENTER";
            if (ride_.mode != Mode::paused) {
                result.details[2] = (hands ? "L LITTLE COURSE / L RING " : "LEFT STICK CLICK COURSE  /  Y ") + tyres;
                if (ride_.bestMs > 0) result.details[3] = "BEST LAP " + lapTime(ride_.bestMs / 1000.f);
                result.details[4] = "GEOBASIS-DE/LGB  /  OPENSTREETMAP.ORG/COPYRIGHT";
            }
        }
        return result;
    }

    Course course_;
    Ride ride_;
    Vec3 seat_;
};

}  // namespace

std::unique_ptr<Game> loadMarienCross(std::span<const uint8_t> data, uint32_t bestMs) {
    return std::make_unique<MarienCross>(data, bestMs);
}

}  // namespace questxhr
