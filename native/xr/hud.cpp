#include "hud.hpp"

#include <algorithm>
#include <cmath>
#include <string_view>

namespace questxhr::xr {
namespace {

using Color = std::array<uint8_t, 4>;

constexpr Color ivory{242, 238, 219, 255};

constexpr Color muted{182, 198, 180, 255};
constexpr float distance = -2.4f;

constexpr uint64_t alphabet[]{
    0x0e11111f111111, 0x1e11111e11111e, 0x0e11101010110e, 0x1e11111111111e, // A-D
    0x1f10101e10101f, 0x1f10101e101010, 0x0e11101711110f, 0x1111111f111111, // E-H
    0x0e04040404040e, 0x0702020212120c, 0x11121418141211, 0x1010101010101f, // I-L
    0x111b1515111111, 0x11191513111111, 0x0e11111111110e, 0x1e11111e101010, // M-P
    0x0e11111115120d, 0x1e11111e141211, 0x0f10100e01011e, 0x1f040404040404, // Q-T
    0x1111111111110e, 0x11111111110a04, 0x11111115151b11, 0x11110a040a1111, // U-X
    0x11110a04040404, 0x1f01020408101f, // Y-Z
};
constexpr uint64_t digits[]{
    0x0e11131519110e, 0x040c040404040e, 0x0e11010204081f, 0x1e01010601011e, 0x02060a121f0202,
    0x1f101e0101110e, 0x0608101e11110e, 0x1f010204080808, 0x0e11110e11110e, 0x0e11110f01020c,
};

uint64_t glyph(char ch) {
    if (ch >= 'A' && ch <= 'Z') return alphabet[ch - 'A'];
    if (ch >= '0' && ch <= '9') return digits[ch - '0'];
    switch (ch) {
    case '-': return 0x0000001f000000;
    case ':': return 0x00040400040400;
    case '.': return 0x00000000000c0c;
    case '/': return 0x01010204081010;
    default: return 0;
    }
}

void quad(std::vector<Vertex>& vertices, float left, float bottom, float right, float top, Color color) {
    const Vertex a{{left, bottom, distance}, color};
    const Vertex b{{right, bottom, distance}, color};
    const Vertex c{{right, top, distance}, color};
    const Vertex d{{left, top, distance}, color};
    vertices.insert(vertices.end(), {a, b, c, a, c, d});
}

void text(std::vector<Vertex>& vertices, std::string_view word, float top, float cell, Color color) {
    float x = -.5f * (6 * word.size() - 1) * cell;
    for (const char ch : word) {
        const auto shape = glyph(ch);
        for (int row = 0; row < 7; ++row) {
            const unsigned bits = (shape >> (8 * (6 - row))) & 0x1f;
            for (int column = 0; column < 5; ++column) {
                if ((bits & (0x10 >> column)) == 0) continue;
                const int start = column;
                while (column < 4 && (bits & (0x10 >> (column + 1))) != 0) ++column;
                quad(vertices, x + start * cell, top - (row + 1) * cell,
                     x + (column + 1) * cell, top - row * cell, color);
            }
        }
        x += 6 * cell;
    }
}

}  // namespace

void buildHud(const Hud& hud, std::vector<Vertex>& vertices) {
    vertices.clear();
    if (hud.style == Hud::Style::ocean) {
        const float width = .024f*float(hud.title.size())+.04f;
        quad(vertices, -width, .96f, width, 1.065f, {9,32,49,185});
        text(vertices, hud.title, 1.04f, .008f, {155,246,236,255});
        return;
    }
    const auto panel = hud.style == Hud::Style::race ? Color{21,33,28,228} : Color{27,18,40,227};
    const auto accent = hud.style == Hud::Style::danger ? Color{255,89,79,255} :
                        hud.style == Hud::Style::clear ? Color{87,255,170,255} :
                        hud.style == Hud::Style::manor ? Color{255,194,101,255} : Color{242,122,161,255};
    const bool racing = hud.progress >= 0;
    const float top = racing ? .94f : .45f;
    const float halfWidth = racing ? .72f : 1.09f;
    float line = top - .052f;
    float bottom = line - .101f;
    if (!hud.time.empty()) bottom -= .13f;
    if (!hud.status.empty()) bottom -= .093f;
    for (const auto& detail : hud.details) {
        if (!detail.empty()) bottom -= .083f;
    }
    if (racing) bottom -= .045f;

    quad(vertices, -halfWidth, bottom, halfWidth, top, panel);
    quad(vertices, -halfWidth, top - .012f, halfWidth, top, accent);
    text(vertices, hud.title, line, racing ? .010f : .014f, ivory);
    line -= .101f;
    if (!hud.time.empty()) {
        text(vertices, hud.time, line, .015f, ivory);
        line -= .13f;
    }
    if (!hud.status.empty()) {
        text(vertices, hud.status, line, .0076f, accent);
        line -= .093f;
    }
    for (const auto& detail : hud.details) {
        if (detail.empty()) continue;
        text(vertices, detail, line, .0076f, muted);
        line -= .083f;
    }
    if (racing) {
        const float left = -.56f;
        const float right = .56f;
        quad(vertices, left, line - .017f, right, line, muted);
        quad(vertices, left, line - .017f, std::lerp(left, right, std::clamp(hud.progress, 0.f, 1.f)), line, accent);
    }
}

}  // namespace questxhr::xr
