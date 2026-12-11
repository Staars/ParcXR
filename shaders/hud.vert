#version 450
#extension GL_EXT_multiview : require

layout(location = 0) in vec3 position;
layout(location = 1) in vec4 color;
layout(location = 0) out vec4 ink;
layout(set = 0, binding = 0) uniform Frame {
    mat4 world[2];
    mat4 hud[2];
    mat4 sky[2];
    vec4 tape;
    vec4 pull;
    vec4 outputSettings;
} frame;

void main() {
    ink = vec4(pow(color.rgb, vec3(2.2)), color.a);
    gl_Position = frame.hud[gl_ViewIndex] * vec4(position, 1.0);
}
