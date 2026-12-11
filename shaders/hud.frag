#version 450

layout(location = 0) in vec4 ink;
layout(location = 0) out vec4 pixel;
void main() {
    pixel = ink;
}
