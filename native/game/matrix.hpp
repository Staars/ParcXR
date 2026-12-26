#pragma once

#include "game.hpp"

#include <cmath>

namespace questxhr {

struct Matrix {
    float a[4][4]{};
    constexpr float* operator[](size_t column) { return a[column]; }
    constexpr const float* operator[](size_t column) const { return a[column]; }

    static constexpr Matrix identity() {
        Matrix m;
        for (size_t i = 0; i < 4; ++i) m[i][i] = 1;
        return m;
    }

    Matrix operator*(const Matrix& rhs) const {
        Matrix result;
        for (size_t c = 0; c < 4; ++c) {
            for (size_t r = 0; r < 4; ++r) {
                for (size_t k = 0; k < 4; ++k) result[c][r] += a[k][r] * rhs[c][k];
            }
        }
        return result;
    }
};
static_assert(sizeof(Matrix) == 64);

inline Matrix yaw(float radians) {
    auto rotation = Matrix::identity();
    rotation[0][0] = rotation[2][2] = std::cos(radians);
    rotation[2][0] = std::sin(radians);
    rotation[0][2] = -rotation[2][0];
    return rotation;
}

inline Matrix translation(Vec3 p) {
    auto m = Matrix::identity();
    m[3][0] = p.x;
    m[3][1] = p.y;
    m[3][2] = p.z;
    return m;
}

inline Vec3 transform(const Matrix& m, Vec3 p, float w = 1) {
    return {m[0][0]*p.x + m[1][0]*p.y + m[2][0]*p.z + m[3][0]*w,
            m[0][1]*p.x + m[1][1]*p.y + m[2][1]*p.z + m[3][1]*w,
            m[0][2]*p.x + m[1][2]*p.y + m[2][2]*p.z + m[3][2]*w};
}

}  // namespace questxhr
