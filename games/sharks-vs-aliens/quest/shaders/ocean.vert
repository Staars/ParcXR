#version 450
#extension GL_EXT_multiview : require
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 color;
layout(location=4) in uvec2 joints;
layout(location=5) in float weight;

layout(set=0,binding=0) uniform Frame {
    mat4 world[2];
    mat4 hud[2];
    mat4 sky[2];
    vec4 eyeTime;
} frame;
struct Bone { mat4 transform; vec4 tint; };
layout(std430,set=0,binding=1) readonly buffer Palette { Bone bones[]; };
layout(push_constant) uniform Object { int mode; };
layout(location=0) out vec4 ink;
layout(location=1) out vec3 tex;
layout(location=2) out vec3 norm;
layout(location=3) out vec3 view;

void main() {
    Bone a = bones[gl_InstanceIndex+joints.x];
    mat4 m = a.transform;
    if (weight < 1.) m = m*weight + bones[gl_InstanceIndex+joints.y].transform*(1.-weight);
    vec3 p = (m * vec4(position,1)).xyz;
    if (mode==6) p.xz += uv.y*uv.y*vec2(.036,.019)*sin(frame.eyeTime.w*1.43+p.x*4.+p.y*6.);
    gl_Position = frame.world[gl_ViewIndex]*vec4(p,1);
    ink = color*a.tint;
    tex = vec3(uv,mode);
    norm = mat3(m)*normal;
    view = frame.eyeTime.xyz-p;
}
