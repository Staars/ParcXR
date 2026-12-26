#pragma once

#include "spider_defense.hpp"

#include <optional>

namespace questxhr::spider_defense {

inline constexpr char hallAsset[] = "fadenwache.fwa";
inline constexpr int stridePoses = 6;
enum class Model {
    // The first ranges are exported by tools/bake-fadenwache.mjs.
    hall, lantern, entrance, tower, tower2, tower3, trap,
    cyanSpider, goldSpider = cyanSpider + stridePoses, redSpider = goldSpider + stridePoses,
    cyanPistol = redSpider + stridePoses, goldPistol,
    lamp, web, runnerFins, weaverCrown,
    goldRing, cyanRing, dangerRing, foamRing, whiteRing,
    goldBeam, cyanBeam, whiteBeam, dangerBeam, spark, count
};

// The atlas uses one indexed range per model. The axes include local scale.
struct Instance {
    Model model;
    Vec3 at;
    Vec3 x{1, 0, 0}, y{0, 1, 0}, z{0, 0, 1};
};

Mesh makeAtlas(std::span<const uint8_t> asset);

struct Controls {
    Ray left, right;
    float leftTrigger{}, rightTrigger{};
    bool a{}, b{}, x{}, y{};
    Vec3 head{}, forward{};
};

class Fadenwache {
public:
    void advance(double seconds, const Controls& controls);
    void suspend();
    void reset();
    Hud hud(bool hands = false) const;
    void draw(std::vector<Instance>& objects) const;
    const Game& game() const { return game_; }

private:
    enum class Tool { tower, trap, entrance };
    static std::optional<Vec3> floorPoint(const Ray& pointer);
    bool valid(Vec3 point) const;
    void place(Vec3 point);

    void enterHall(Vec3 head, Vec3 forward);
    std::optional<Instance> hall_;
    bool customRoom_{};
    Vec3 head_{};
    Game game_;
    Tool tool_{Tool::tower};
    int slot_{};
    Ray pointer_{};
    bool placementArmed_{};
    struct Hand {
        Ray aim{};
        bool armed{}, firing{};
        float cooldown{};
        Vec3 origin{};
        Impact impact{};
    };
    std::array<Hand, 2> hands_{};
    float animation_{}, damage_{};
};

}  // namespace questxhr::spider_defense
