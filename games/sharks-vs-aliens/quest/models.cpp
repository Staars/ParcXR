#include "sharks.hpp"

#include <cstring>
#include <stdexcept>

namespace questxhr::sharks {
namespace {

void require(bool ok) {
    if (!ok) throw std::runtime_error("Invalid Sharks vs Aliens asset pack");
}

struct Reader {
    std::span<const uint8_t> data;
    template<class T> void read(T* dst, size_t count) {
        require(count <= data.size()/sizeof(T));
        std::memcpy(dst, data.data(), count*sizeof(T));
        data = data.subspan(count*sizeof(T));
    }
    template<class T> T get() { T v; read(&v,1); return v; }
    template<class T> std::vector<T> array(size_t count) {
        require(count && count <= data.size()/sizeof(T));
        std::vector<T> v(count);
        read(v.data(),count);
        return v;
    }
    void mesh(Geometry& g, int id, unsigned joints) {
        auto n = get<uint32_t>(), count = get<uint32_t>();
        auto vertices = array<SkinVertex>(n);
        auto indices = array<uint32_t>(count);
        require(count%3 == 0);
        g.ranges[id] = {uint32_t(g.indices.size()), count};
        for (const auto& v : vertices) require(v.joint[0] < joints && v.joint[1] < joints);
        for (auto i : indices) {
            require(i < n);
            g.indices.push_back(i + g.vertices.size());
        }
        g.vertices.insert(g.vertices.end(),vertices.begin(),vertices.end());
    }
};

Quaternion interpolate(Quaternion q, Quaternion b, float t) {
    // Shortest-arc normalized interpolation at the source's dense key spacing.
    float d = 0, norm = 0;
    for (int i=0; i<4; ++i) d += q[i]*b[i];
    for (int i=0; i<4; ++i) {
        q[i] = q[i]*(1-t) + b[i]*(d<0 ? -t : t);
        norm += q[i]*q[i];
    }
    const float inv = 1/std::sqrt(norm);
    for (auto& component : q) component *= inv;
    return q;
}

Matrix rotation(Quaternion q) {
    auto [x,y,z,w] = q;
    constexpr float k = 2;
    return basis({}, {1-k*(y*y+z*z), k*(x*y+w*z), k*(x*z-w*y)},
                     {k*(x*y-w*z), 1-k*(x*x+z*z), k*(y*z+w*x)},
                     {k*(x*z+w*y), k*(y*z-w*x), 1-k*(x*x+y*y)});
}

void scenery(Geometry& g) {
    auto add = [&](SkinVertex a, SkinVertex b, SkinVertex c, SkinVertex d) {
        auto i = uint32_t(g.vertices.size());
        g.vertices.insert(g.vertices.end(), {a,b,c,d});
        g.indices.insert(g.indices.end(), {i,i+1,i+2,i,i+2,i+3});
    };
    auto finish = [&](int id) {
        auto previous = g.ranges[id-1];
        auto start = previous.first + previous.count;
        g.ranges[id] = {start, uint32_t(g.indices.size())-start};
    };
    add({{-1,-1,0},{0,0,1},0,0}, {{1,-1,0},{0,0,1},1,0},
        {{1,1,0},{0,0,1},1,1}, {{-1,1,0},{0,0,1},0,1});
    finish(quad);
    g.ranges[guide] = g.ranges[quad];
    for (int leaf=0; leaf<9; ++leaf) {
        float a = leaf*2.4f;
        Vec3 out{std::cos(a),0,std::sin(a)}, side = cross(out,up);
        auto blade = [&](float t, float edge) {
            Vec3 p = out*(.025f + .13f*t*t) + up*(t*(.19f+.038f*(leaf%5))) +
                     side*(.024f*std::sin(7*t+leaf) + edge*.021f*std::sin(.1f+3*t));
            return SkinVertex{p,out,0,t,{uint8_t(5+35*t),uint8_t(36+105*t),uint8_t(27+38*t),255}};
        };
        for (int i=0; i<9; ++i) {
            float t=i/9.f, u=(i+1)/9.f;
            add(blade(t,-1),blade(t,1),blade(u,1),blade(u,-1));
        }
    }
    finish(kelp);
    // Turned terracotta with a recessed opening, rolled lip and ochre bands.
    constexpr float profile[][2]{{.07f,0},{.08f,.025f},{.119f,.13f},{.113f,.19f},{.104f,.2f},
        {.091f,.213f},{.056f,.24f},{.05f,.28f},{.065f,.29f},{.065f,.305f},{.043f,.305f},
        {.04f,.25f},{0,.23f}};
    for (size_t j=1; j<std::size(profile); ++j) {
        auto point = [j, &profile](size_t k, int step) {
            float a = 2*pi*step/24;
            Vec3 r{std::cos(a),0,std::sin(a)};
            Vec3 n = unit(r*(profile[j][1]-profile[j-1][1]) - up*(profile[j][0]-profile[j-1][0]));
            using Ink = std::array<uint8_t,4>;
            auto color = j>=11 ? Ink{39,11,6,255} : j==4 || j==9 ? Ink{209,112,42,255} : Ink{137,43,18,255};
            return SkinVertex{r*profile[k][0]+up*profile[k][1],n,0,0,color};
        };
        for (int i=0; i<24; ++i) add(point(j-1,i),point(j-1,i+1),point(j,i+1),point(j,i));
    }
    finish(amphora);
}
}  // namespace

Geometry Assets::load(std::span<const uint8_t> data) {
    static_assert(sizeof(Joint)==84);
    Reader r{data};
    require(r.get<uint32_t>() == 0x31415653);
    contact = r.get<float>();
    Geometry g;
    for (int id=white; id<=dpv; ++id) {
        Rig& rig = rigs[id];
        const unsigned n = id<scuba ? 10 : id==dpv ? 15 : 14;
        r.mesh(g,id,n);
        rig.bitePoint = r.get<Vec3>();
        require(r.get<uint32_t>() == n);
        rig.joints = r.array<Joint>(n);
        for (int i=0; i<int(n); ++i) require(rig.joints[i].parent >= -1 && rig.joints[i].parent < i);
        for (int c=swim; c<=(id<scuba ? bite : swim); ++c) {
            auto& clip = rig.clips[c];
            clip.duration = r.get<float>();
            clip.frames = r.get<uint32_t>();
            require(clip.duration>0 && clip.duration<60 && clip.frames>=2 && clip.frames<10000);
            clip.rotations = r.array<Quaternion>(n*clip.frames);
        }
        if (id<scuba) {
            require(contact>0 && contact<rig.clips[bite].duration);
            g.jpeg[id] = r.array<uint8_t>(r.get<uint32_t>());
        }
    }
    muzzle = r.get<Vec3>();
    for (int id=shell; id<quad; ++id) {
        offset[id] = r.get<Vec3>();
        r.mesh(g,id,1);
    }
    for (auto& sound : sounds) sound = r.array<int16_t>(r.get<uint32_t>());
    require(r.data.empty());
    scenery(g);
    return g;
}

Anatomy Assets::anatomy(int shark) const {
    const auto& rig = rigs[shark];
    std::array<Matrix,16> pose;
    rig.sample(pose,bite,contact,0);
    return {transform(pose[0],rig.bitePoint),rig.clips[dash].duration,rig.clips[bite].duration,contact};
}

void Rig::sample(std::span<Matrix> pose, Motion motion, float t, float bend, float swimTime) const {
    const auto n = joints.size();
    auto sample = [n](const Clip& c, float time, size_t j) {
        const float frame = std::clamp(time/c.duration,0.f,1.f)*(c.frames-1);
        const unsigned i = std::min(unsigned(frame),c.frames-2);
        return interpolate(c.rotations[i*n+j], c.rotations[(i+1)*n+j], frame-i);
    };
    float loop = std::fmod(motion==swim ? t : swimTime,clips[swim].duration);
    // Ease in from the current tail beat and ease out during bite recovery.
    // The full authored Bite pose is used throughout jaw closure.
    float blend = motion==dash ? smooth(0,.18f,t) :
                  motion==bite ? 1-smooth(.79f,clips[bite].duration,t) : 0;
    for (size_t j=0; j<n; ++j) {
        const auto& joint = joints[j];
        auto q = sample(clips[swim],loop,j);
        if (blend>0) q = interpolate(q,sample(clips[motion],t,j),blend);
        Matrix local = translation(joint.offset)*rotation(q);
        if (joint.spine) local = local*yaw(-.066f*bend);
        pose[j] = joint.parent<0 ? local : pose[joint.parent]*local;
    }
    for (size_t j=0; j<n; ++j) pose[j] = pose[j]*joints[j].bind;
}

}  // namespace questxhr::sharks
