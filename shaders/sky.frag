#version 450

layout(location = 0) in vec3 viewRay;
layout(location = 0) out vec4 pixel;
layout(set = 0, binding = 0) uniform Frame {
    mat4 world[2];
    mat4 hud[2];
    mat4 sky[2];
    vec4 tape;
    vec4 pull;
    vec4 outputSettings;
} frame;

float hash(vec2 p) {
    vec3 n = fract(vec3(p.xyx) * .1031);
    n += dot(n, n.yzx + 33.33);
    return fract((n.x + n.y) * n.z);
}

float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

void main() {
    vec3 ray = normalize(viewRay);
    vec3 color = mix(vec3(.69, .65, .49), vec3(.265, .43, .56),
                     smoothstep(-.02, .75, ray.y));
    float glow = pow(max(0.0, dot(ray, vec3(.33, .28, -.9))), 12.0);
    color += glow * vec3(.20, .14, .035);
    vec2 cloudPoint = ray.xz * vec2(3.2, 6.1) / (.22 + max(0.0, ray.y));
    float clouds = .72 * noise(cloudPoint) + .28 * noise(2.5 * cloudPoint);
    color = mix(color, vec3(.84, .83, .78), .38 * smoothstep(.58, .86, clouds) * smoothstep(.015, .25, ray.y));
    if (frame.outputSettings.x > .5) color = pow(color, vec3(1.0 / 2.2));
    pixel = vec4(color, 1.0);
}
