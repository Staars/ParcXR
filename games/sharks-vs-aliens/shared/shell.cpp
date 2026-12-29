#include "shell.hpp"

namespace questxhr::sharks {

Wall Shell::wall(int room, int edge) const {
    const auto& floor = rooms[room].floor;
    const Vec3 a = floor[edge], b = floor[(edge+1)%floor.size()];
    const Vec3 along = unit(b-a);
    return {a,along,cross(up,along),sharks::length(b-a)};
}
Wall Shell::face(const Opening& o) const {
    const Vec3 along = unit(o.b-o.a);
    return {o.a,along,cross(up,along),sharks::length(o.b-o.a)};
}

int Shell::room(Vec3 p) const {
    for (int r=0; r<int(rooms.size()); ++r) {
        bool inside = p.y>=0 && p.y<=rooms[r].height;
        for (int e=0; inside && e<int(rooms[r].floor.size()); ++e) {
            const Wall w = wall(r,e);
            inside = dot(p-w.from,w.in)>=0;
        }
        if (inside) return r;
    }
    return -1;
}

// Whether a point lies in front of the hole, and how far its rim is.
bool Shell::spans(const Opening& o, Vec3 p, float* rim) const {
    const Wall w = face(o);
    const float x = dot(p-w.from,w.along);
    float edge = std::min({x,w.length-x,o.top-p.y});
    if (o.bottom>0) edge = std::min(edge,p.y-o.bottom);
    if (rim) *rim = edge;
    return edge>=0;
}
int Shell::opening(Vec3 p) const {
    for (int i=0; i<int(openings.size()); ++i) {
        const auto& o = openings[i];
        const float d = dot(p-o.a,face(o).in);
        if (d<=0 && d>=-o.depth && spans(o,p)) return i;
    }
    return -1;
}

float Shell::clearance(Vec3 p) const {
    const int r = room(p);
    float rim = 0;
    if (r<0) {
        if (const int i = opening(p); i>=0) {
            spans(openings[i],p,&rim);
            return openings[i].bottom>0 ? rim : std::min(rim,p.y);
        }
        for (const auto& o : openings) if (o.beyond<0) {
            const float out = -dot(p-o.a,face(o).in)-o.depth;
            if (out>0) return spans(o,p,&rim) ? std::hypot(out,rim) : out;
        }
        return -1;
    }
    float nearest = std::min(p.y,rooms[r].height-p.y);
    for (int e=0; e<int(rooms[r].floor.size()); ++e) {
        const Wall w = wall(r,e);
        float d = dot(p-w.from,w.in);
        for (const auto& o : openings) {
            if (o.room!=r && o.beyond!=r) continue;
            const Vec3 at = o.room==r ? o.a : o.a-face(o).in*o.depth;
            if (std::abs(dot(at-w.from,w.in))<.01f && spans(o,p,&rim)) d = std::hypot(d,rim);
        }
        nearest = std::min(nearest,d);
    }
    return nearest;
}

float Shell::reach(Vec3 from, Vec3 ray, float limit) const {
    float t = 0;
    int r = room(from);
    if (r<0) {
        const int i = opening(from);
        if (i<0) return 0;
        const auto& o = openings[i];
        const float d = dot(from-o.a,face(o).in), v = dot(ray,face(o).in);
        t = std::abs(v)<1e-6f ? limit : v>0 ? -d/v : -(d+o.depth)/v;
        if (t>=limit) t = limit;
        if (!spans(o,from+ray*t)) {
            // The ray ends on the frame. Find the near side of the rim by bisection.
            float a = 0, b = t;
            for (int k=0; k<18; ++k) (spans(o,from+ray*((a+b)/2)) ? a : b) = (a+b)/2;
            return a;
        }
        if (t>=limit) return limit;
        r = v>0 ? o.room : o.beyond;
        if (r<0) return limit;
    }
    for (int pass=0; pass<8; ++pass) {
        float exit = 1e9f;
        int edge = -1;
        if (ray.y>1e-6f) exit = (rooms[r].height-from.y)/ray.y;
        if (ray.y<-1e-6f) exit = -from.y/ray.y;
        for (int e=0; e<int(rooms[r].floor.size()); ++e) {
            const Wall w = wall(r,e);
            const float v = dot(ray,w.in);
            if (v>-1e-6f) continue;
            const float at = -dot(from-w.from,w.in)/v;
            if (at<exit) { exit = at; edge = e; }
        }
        exit = std::max(exit,t);
        if (exit>=limit) return limit;
        if (edge<0) return exit;
        const Wall w = wall(r,edge);
        int next = -2;
        for (const auto& o : openings) {
            if (o.room!=r && o.beyond!=r) continue;
            const Vec3 plane = o.room==r ? o.a : o.a-face(o).in*o.depth;
            if (std::abs(dot(plane-w.from,w.in))>.01f) continue;
            const float through = exit-o.depth/dot(ray,w.in);
            if (!spans(o,from+ray*exit) || !spans(o,from+ray*through)) continue;
            next = o.room==r ? o.beyond : o.room;
            t = through;
        }
        if (next==-2) return exit;
        if (next==-1) return limit;
        r = next;
    }
    return std::min(t,limit);
}
bool Shell::sees(Vec3 from, Vec3 to) const {
    const float distance = sharks::length(to-from);
    return distance<1e-4f || reach(from,unit(to-from),distance)>=distance-1e-3f;
}

Vec3 Shell::walk(Vec3 from, Vec3 step, float radius, std::span<const Body> obstacles) const {
    const int parts = std::clamp(int(std::ceil(sharks::length(flat(step))/.04f)),1,64);
    const float y = from.y;
    Vec3 at = flat(from);
    const auto push = [&](Vec3 near, float distance) {
        const Vec3 away = at-near;
        const float d = sharks::length(away);
        if (d<distance && d>1e-5f) at = near+away*(distance/d);
    };
    const auto segment = [&](Vec3 a, Vec3 b) {
        a = flat(a);
        const Vec3 line = flat(b)-a;
        const float t = std::clamp(dot(at-a,line)/std::max(1e-9f,dot(line,line)),0.f,1.f);
        push(a+line*t,radius);
    };
    for (int part=0; part<parts; ++part) {
        at = at+flat(step)*(1.f/parts);
        for (int pass=0; pass<4; ++pass) {
            for (const auto& o : obstacles) push(flat(o.at),o.nose+radius);
            for (int r=0; r<int(rooms.size()); ++r) for (int e=0; e<int(rooms[r].floor.size()); ++e) {
                const Wall w = wall(r,e);
                Vec3 start = w.from;
                // Walls in this version carry at most one doorway each.
                for (const auto& o : openings) {
                    if (!o.walkable || (o.room!=r && o.beyond!=r)) continue;
                    const Vec3 back = face(o).in*-o.depth;
                    const Vec3 plane = o.room==r ? o.a : o.a+back;
                    if (std::abs(dot(plane-w.from,w.in))>.01f) continue;
                    float a = dot(o.a-w.from,w.along), b = dot(o.b-w.from,w.along);
                    if (a>b) std::swap(a,b);
                    segment(start,w.from+w.along*a);
                    start = w.from+w.along*b;
                    segment(o.a,o.a+back);
                    segment(o.b,o.b+back);
                }
                segment(start,w.from+w.along*w.length);
            }
        }
    }
    return {at.x,y,at.z};
}

}  // namespace questxhr::sharks
