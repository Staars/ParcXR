#version 450
#extension GL_EXT_multiview : require

layout(location = 0) in vec3 position;
layout(location = 1) in vec4 color;
layout(location = 0) out vec3 ink;
layout(location = 1) out vec3 worldPosition;
layout(location = 2) flat out int material;

layout(set = 0, binding = 0) uniform Frame {
    mat4 world[2];
    mat4 hud[2];
    mat4 sky[2];
    vec4 tape;
    vec4 pull;
} frame;
layout(push_constant) uniform Object { mat4 model; } object;

void main() {
    material = int(round(255.0 * color.a));
    worldPosition = (object.model * vec4(position, 1.0)).xyz;
    if (material == 3) {
        float bend = 1.0 - smoothstep(0.0, 6.0, distance(worldPosition.xz, frame.tape.xz));
        worldPosition.xz += frame.pull.xz * bend;
    }
    ink = pow(color.rgb, vec3(2.2));
    gl_Position = frame.world[gl_ViewIndex] * vec4(worldPosition, 1.0);
    // Keep the floor pattern fixed to the hall when its anchor rotates.
    if (material == 10 || material == 11) worldPosition = position;
}
