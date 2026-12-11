#version 450

layout(location = 0) in vec4 ink;
layout(location = 0) out vec4 pixel;
layout(set = 0, binding = 0) uniform Frame {
    mat4 world[2];
    mat4 hud[2];
    mat4 sky[2];
    vec4 tape;
    vec4 pull;
    vec4 outputSettings;
} frame;

void main() {
    vec3 color = frame.outputSettings.x > .5 ? pow(ink.rgb, vec3(1.0 / 2.2)) : ink.rgb;
    pixel = vec4(color, ink.a);
}
