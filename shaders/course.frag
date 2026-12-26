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
} frame;

void main() {
    if (material == 3 && frame.tape.w > .5 && distance(worldPosition.xz, frame.tape.xz) < 1.7)
        discard;
    float depth = 1.0 / gl_FragCoord.w;
    float haze = .65 * smoothstep(60.0, 355.0, depth);
    vec3 color = mix(ink, vec3(.602, .602, .388), haze);
    if (material == 10 || material == 11) {
        vec2 p = worldPosition.xz;
        if (material == 11) {
            // Gilt borders and repeated lozenges on the brocade runner.
            vec2 tile = abs(vec2(p.x, mod(p.y, 2.64) - 1.32));
            float diamond = tile.x + tile.y * .79;
            float trim = min(abs(tile.x - .86), abs(tile.x - 1.02));
            float motif = min(abs(diamond - .71), abs(diamond - .61));
            motif = min(motif, abs(length(tile) - .23));
            color = mix(vec3(.084,.009,.038), vec3(.022,.011,.033), step(.86,tile.x));
            float edge = min(trim, tile.x < .86 ? motif : 1.);
            color = mix(color, vec3(.46,.19,.085), 1. - smoothstep(.005,.019,edge));
        }
        // Cool bands of moonlight from the leaded windows.
        float beam = mod(p.y + p.x*.53 + 1.05, 3.3);
        float shaft = smoothstep(.02,.17,beam)*(1.-smoothstep(1.88,2.1,beam));
        shaft *= smoothstep(.01,.08,abs(mod(beam+.33,.66)-.33));
        color += vec3(.019,.046,.128)*shaft*(1.-smoothstep(-2.6,1.8,p.x));
        vec2 d = p - vec2(0.,10.1);
        color += vec3(.29,.094,.018) / (1. + 4.*dot(d,d));
    }
    pixel = vec4(color, 1.0);
}
