#pragma once

#include "checks.hpp"
#include "game.hpp"

#include <array>
#include <cmath>

namespace questxhr::xr {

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

inline Matrix poseMatrix(const XrPosef& pose) {
    const auto [x, y, z, w] = pose.orientation;
    auto m = translation({pose.position.x, pose.position.y, pose.position.z});
    m[0][0] = 1 - 2 * (y * y + z * z);
    m[0][1] = 2 * (x * y + w * z);
    m[0][2] = 2 * (x * z - w * y);
    m[1][0] = 2 * (x * y - w * z);
    m[1][1] = 1 - 2 * (x * x + z * z);
    m[1][2] = 2 * (y * z + w * x);
    m[2][0] = 2 * (x * z + w * y);
    m[2][1] = 2 * (y * z - w * x);
    m[2][2] = 1 - 2 * (x * x + y * y);
    return m;
}

inline Matrix inversePose(const Matrix& pose) {
    auto m = Matrix::identity();
    for (size_t c = 0; c < 3; ++c) {
        for (size_t r = 0; r < 3; ++r) {
            m[c][r] = pose[r][c];
            m[3][r] -= m[c][r] * pose[3][c];
        }
    }
    return m;
}

inline Matrix projection(const XrFovf& fov) {
    const float left = std::tan(fov.angleLeft);
    const float right = std::tan(fov.angleRight);
    const float down = std::tan(fov.angleDown);
    const float up = std::tan(fov.angleUp);
    constexpr float near = .09f, far = 390.f;
    Matrix m;
    m[0][0] = 2 / (right - left);
    m[1][1] = -2 / (up - down);
    m[2][0] = (right + left) / (right - left);
    m[2][1] = -(up + down) / (up - down);
    m[2][2] = -far / (far - near);
    m[2][3] = -1;
    m[3][2] = -far * near / (far - near);
    return m;
}

inline Matrix skyRays(const Matrix& eye, const Matrix& projection) {
    Matrix inverse;
    inverse[0][0] = 1 / projection[0][0];
    inverse[1][1] = 1 / projection[1][1];
    inverse[2][0] = projection[2][0] / projection[0][0];
    inverse[2][1] = projection[2][1] / projection[1][1];
    inverse[2][2] = -1;
    return eye * inverse;
}

using Frustum = std::array<std::array<float, 4>, 6>;

inline Frustum frustum(const Matrix& m) {
    Frustum planes;
    for (size_t c = 0; c < 4; ++c) {
        planes[0][c] = m[c][3] + m[c][0];
        planes[1][c] = m[c][3] - m[c][0];
        planes[2][c] = m[c][3] + m[c][1];
        planes[3][c] = m[c][3] - m[c][1];
        planes[4][c] = m[c][2];
        planes[5][c] = m[c][3] - m[c][2];
    }
    return planes;
}

inline bool intersects(const Frustum& planes, const Chunk& box) {
    for (const auto& p : planes) {
        const float x = p[0] >= 0 ? box.maximum.x : box.minimum.x;
        const float y = p[1] >= 0 ? box.maximum.y : box.minimum.y;
        const float z = p[2] >= 0 ? box.maximum.z : box.minimum.z;
        if (p[0] * x + p[1] * y + p[2] * z + p[3] < 0) return false;
    }
    return true;
}

}  // namespace questxhr::xr
