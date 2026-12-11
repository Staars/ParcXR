#version 450

layout(location = 0) in vec3 ink;
layout(location = 1) in vec3 worldPosition;
layout(location = 2) flat in int material;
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
    if (material == 3 && frame.tape.w > .5 && distance(worldPosition.xz, frame.tape.xz) < 1.7)
        discard;
    float depth = 1.0 / gl_FragCoord.w;
    float haze = .65 * smoothstep(60.0, 355.0, depth);
    vec3 color = mix(ink, vec3(.602, .602, .388), haze);
    if (frame.outputSettings.x > .5) color = pow(color, vec3(1.0 / 2.2));
    pixel = vec4(color, 1.0);
}
