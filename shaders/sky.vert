#version 450
#extension GL_EXT_multiview : require

layout(location = 0) out vec3 viewRay;
layout(set = 0, binding = 0) uniform Frame {
    mat4 world[2];
    mat4 hud[2];
    mat4 sky[2];
    vec4 tape;
    vec4 pull;
    vec4 outputSettings;
} frame;

void main() {
    vec2 p = vec2(float((gl_VertexIndex << 1) & 2), float(gl_VertexIndex & 2)) * 2.0 - 1.0;
    gl_Position = vec4(p, 1.0, 1.0);
    viewRay = (frame.sky[gl_ViewIndex] * vec4(p, 1.0, 0.0)).xyz;
}
