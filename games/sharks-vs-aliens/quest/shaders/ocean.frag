#version 450
layout(set=0,binding=2) uniform sampler2DArray skin;
layout(location=0) in vec4 ink;
layout(location=1) in vec3 tex;
layout(location=2) in vec3 norm;
layout(location=3) in vec3 view;
layout(location=0) out vec4 pixel;

void main() {
    int mode = int(round(tex.z));
    if (mode==7) {
        float edge = 1.-smoothstep(.15,.5,abs(tex.x-.5));
        pixel = vec4(ink.rgb,ink.a*edge*(1.-smoothstep(.72,1.,tex.y)));
        return;
    }
    if (mode==5) {
        float falloff = ink.a>=1. ? 1. : 1.-smoothstep(.05,.5,length(tex.xy-.5));
        pixel = vec4(ink.rgb,ink.a*falloff);
        return;
    }
    vec3 n = normalize(norm), v = normalize(view);
    vec3 light = normalize(vec3(-.32,.93,.33));
    float rim = pow(1.-clamp(abs(dot(n,v)),0.,1.),3.);
    vec3 color = ink.rgb;
    if (mode<3) color *= texture(skin,tex).rgb;
    float diffuse = .56+.64*max(0.,dot(n,light));
    float gloss = pow(max(0.,dot(n,normalize(light+v))),32.);
    color = color*diffuse + vec3(.52,.84,1.)*(.105*gloss+.052*rim);
    if (mode==4) pixel = vec4(color+rim*.45, ink.a*.6+.32*rim);
    else pixel = vec4(color,1.);
}
