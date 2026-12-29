#include "pilot.hpp"

namespace questxhr::sharks {
namespace {
constexpr float step = .05f;
constexpr float turn = 3.6f;    // radians per second in the tightest curve
struct Word { float length[3]; int kind[3]; float radius, total; int goal; };

float positive(float a) {
    a = std::fmod(a,2*pi);
    return a<0 ? a+2*pi : a;
}

// The six Dubins words between two poses. x and -z span the plane, so yaw turns counterclockwise.
template<typename Use> void words(Pose from, Pose to, float radius, Use use) {
    const float dx = (to.at.x-from.at.x)/radius, dy = -(to.at.z-from.at.z)/radius;
    const float d = std::hypot(dx,dy), theta = d>1e-6f ? std::atan2(dy,dx) : 0;
    const float a = positive(from.yaw-theta), b = positive(to.yaw-theta);
    const float sa = std::sin(a), sb = std::sin(b), ca = std::cos(a), cb = std::cos(b), cab = std::cos(a-b);
    const auto add = [&](float t, float p, float q, int i, int j, int k) {
        use(Word{{positive(t)*radius,p*radius,positive(q)*radius},{i,j,k},radius,(positive(t)+p+positive(q))*radius,0});
    };
    if (const float s = 2+d*d-2*cab+2*d*(sa-sb); s>=0) {
        const float m = std::atan2(cb-ca,d+sa-sb);
        add(m-a,std::sqrt(s),b-m,1,0,1);
    }
    if (const float s = 2+d*d-2*cab+2*d*(sb-sa); s>=0) {
        const float m = std::atan2(ca-cb,d-sa+sb);
        add(a-m,std::sqrt(s),m-b,-1,0,-1);
    }
    if (const float s = -2+d*d+2*cab+2*d*(sa+sb); s>=0) {
        const float p = std::sqrt(s), m = std::atan2(-ca-cb,d+sa+sb)-std::atan2(-2.f,p);
        add(m-a,p,m-b,1,0,-1);
    }
    if (const float s = -2+d*d+2*cab-2*d*(sa+sb); s>=0) {
        const float p = std::sqrt(s), m = std::atan2(ca+cb,d-sa-sb)-std::atan2(2.f,p);
        add(a-m,p,b-m,-1,0,1);
    }
    if (const float c = (6-d*d+2*cab+2*d*(sa-sb))/8; std::abs(c)<=1) {
        const float p = positive(2*pi-std::acos(c)), t = a-std::atan2(ca-cb,d-sa+sb)+p/2;
        add(t,p,a-b-t+p,-1,1,-1);
    }
    if (const float c = (6-d*d+2*cab+2*d*(sb-sa))/8; std::abs(c)<=1) {
        const float p = positive(2*pi-std::acos(c)), t = -a-std::atan2(ca-cb,d+sa-sb)+p/2;
        add(t,p,b-a-t+p,1,-1,1);
    }
}

// Whether the body fits at a pose. ease above zero relaxes the margins for tight spots.
bool fits(const Shell& shell, Vec3 at, float yaw, Vec3 head, Vec3 post, int ease) {
    const Vec3 x = direction(yaw), z = cross(x,up);
    const float slack = ease*.03f;
    for (float along : {.5f,.27f,0.f,-.28f,-.48f,-.63f}) {
        const Vec3 p = at+x*along;
        if (shell.clearance(p)<(along==0 ? .17f : along<-.4f ? .08f : .11f)-slack) return false;
        if (ease<2 && length(p-head)<Hunter::personal) return false;
        if (ease<2 && length(flat(p-post))<.2f && p.y<1.35f) return false;
    }
    for (float side : {-.31f,.31f})
        if (shell.clearance(at+x*.02f+z*side)<.05f-slack) return false;
    return true;
}
}  // namespace

Pose Track::sample(float t) const {
    const int i = std::clamp(int(std::upper_bound(time.begin(),time.begin()+count,t)-time.begin()),1,count-1);
    const float u = std::clamp((t-time[i-1])/std::max(1e-6f,time[i]-time[i-1]),0.f,1.f);
    return {mix(at[i-1],at[i],u),yaw[i-1]+(yaw[i]-yaw[i-1])*u};
}

Matrix Hunter::world() const {
    return translation(at)*questxhr::yaw(yaw)*pitch(tilt)*roll(bank)*scale(size);
}

bool Hunter::route(const Shell& shell, std::span<const Pose> goals, float pace, Vec3 head, Vec3 post, Track& out) const {
    std::array<Word,512> options;
    // Appends the quickest clear path from one pose to any of the goals.
    const auto leg = [&](Pose from, std::span<const Pose> to, int ease) {
        size_t n = 0;
        for (int g=0; g<int(to.size()); ++g) for (float radius : {.75f,.5f,.33f,.2f}) words(from,to[g],radius,[&](Word w) {
            w.goal = g;
            // Compare travel times. Tight curves are slower.
            const float curve = std::min(pace,turn*radius);
            w.total = w.length[1]/(w.kind[1] ? curve : pace)+(w.length[0]+w.length[2])/curve;
            if (n<options.size() && w.total<9) options[n++] = w;
        });
        std::sort(options.begin(),options.begin()+n,[](const Word& a, const Word& b) { return a.total<b.total; });
        const int start = out.count;
        // Tight spots relax the margins sooner instead of trying long detours.
        n = std::min(n,size_t(110));
        for (size_t o=0; o<n; ++o) {
            const Word& w = options[o];
            const Pose goal = to[w.goal];
            const float length = w.length[0]+w.length[1]+w.length[2];
            if (length<1e-3f) continue;
            out.count = start;
            Vec3 p = from.at;
            float yaw = from.yaw, walked = 0;
            bool clear = true;
            const auto put = [&](float speed) {
                const float u = walked/length;
                p.y = from.at.y+(goal.at.y-from.at.y)*u*u*(3-2*u);
                // Leave the start alone, because the shark is already there.
                if (walked>.12f && out.count%2 && !fits(shell,p,yaw,head,post,ease)) clear = false;
                if (out.count>=Track::capacity) { clear = false; return; }
                out.at[out.count] = p;
                out.yaw[out.count] = yaw;
                out.time[out.count++] = speed;
            };
            if (!start) put(speed);
            for (int k=0; k<3 && clear; ++k) {
                const int parts = int(std::ceil(w.length[k]/step));
                const float d = parts ? w.length[k]/parts : 0;
                for (int i=0; i<parts && clear; ++i) {
                    const float change = w.kind[k]*d/w.radius;
                    // Exact chord of the arc.
                    const float chord = w.kind[k] ? 2*w.radius*std::sin(std::abs(change)/2) : d;
                    p = p+direction(yaw+change/2)*chord;
                    yaw += change;
                    walked += d;
                    put(w.kind[k] ? std::min(pace,turn*w.radius) : pace);
                }
            }
            if (!clear || sharks::length(p-goal.at)>.02f || !fits(shell,goal.at,goal.yaw,head,post,ease)) continue;
            out.at[out.count-1] = goal.at;
            return w.goal;
        }
        out.count = start;
        return -1;
    };
    for (int ease=0; ease<4; ++ease) {
        out.count = 0;
        const Pose here{at,yaw};
        const int from = shell.room(at), to = goals.empty() ? -1 : shell.room(goals.front().at);
        if (from==to || from<0) {
            if (leg(here,goals,ease)>=0) break;
            if (from>=0) continue;
        }
        // Rooms connect through one doorway in this version.
        for (const auto& o : shell.openings) {
            if (!o.walkable || out.count) continue;
            const Vec3 in = shell.face(o).in;
            const bool enter = o.room==to || o.beyond==from;
            Pose gate{(o.a+o.b)*.5f-in*(o.depth*.5f)};
            gate.at.y = std::clamp((at.y+goals.front().at.y)*.5f,.8f,1.3f);
            gate.yaw = angle(enter ? in : in*-1.f);
            // Straighten out before the frame if there is room for it, and turn once the tail is through.
            for (float run : {.36f,.18f,0.f}) {
                const Vec3 ahead = direction(gate.yaw)*run;
                Pose before{gate.at-ahead,gate.yaw}, after{gate.at+ahead,gate.yaw};
                out.count = 0;
                if (leg(here,{&before,1},ease)<0) continue;
                if (run>0 && leg(before,{&after,1},ease)<0) continue;
                if (leg(after,goals,ease)>=0) break;
                out.count = 0;
            }
        }
        if (out.count) break;
    }
    if (out.count<2) { out.count = 0; return false; }
    // Turn speed limits into times with gentle acceleration.
    auto& v = out.time;
    v[0] = std::clamp(speed,.2f,pace);
    const auto gap = [&](int i) { return std::max(1e-4f,length(out.at[i]-out.at[i-1])); };
    for (int i=1; i<out.count; ++i) v[i] = std::min(v[i],std::sqrt(v[i-1]*v[i-1]+2*3.2f*gap(i)));
    for (int i=out.count-1; i>0; --i) v[i-1] = std::min(v[i-1],std::sqrt(v[i]*v[i]+2*3.2f*gap(i)));
    float last = v[0], total = 0;
    v[0] = 0;
    for (int i=1; i<out.count; ++i) {
        const float now = v[i];
        total += 2*gap(i)/(last+now);
        v[i] = total;
        last = now;
    }
    return true;
}

void Hunter::follow(const Track& next, Task what, float seconds, float recovery) {
    track = next;
    task = what;
    age = 0;
    duration = std::max(seconds,track.duration());
    end = duration+recovery;
    shift = {};
}

bool Hunter::advance(float dt, Vec3 head) {
    const float before = age;
    age += dt;
    const float pace = track.duration()/std::max(1e-4f,duration);
    const Pose now = track.sample(std::min(age,duration)*pace);
    // Late in an attack the pose settles on the exact line of the bite.
    const float settle = task==attack ? smooth(duration-.55f,duration-.05f,age) : 0;
    Vec3 next = now.at+shift*smooth(0,duration,age);
    // Dive under the player's face if they stepped into the path.
    const Vec3 x = direction(now.yaw), rel = flat(head-next);
    const float along = std::clamp(dot(rel,x),-.5f,.5f);
    const float beside = std::max(0.f,length(rel-x*along)-.12f);
    if (beside<personal && settle<1) {
        const float under = head.y-std::sqrt(personal*personal-beside*beside);
        if (next.y>under) next.y += (std::max(.35f,under)-next.y)*(1-settle);
    }
    if (task==attack && age>duration) next = next+x*(.07f*smooth(duration,duration+.5f,age));
    const Vec3 move = next-at;
    const float rate = std::clamp(wrap(now.yaw-yaw)/dt,-4.f,4.f);
    const float run = length(flat(move));
    speed = length(move)/dt;
    if (task!=attack && speed>3) speed = 3;
    const float climb = run>1e-5f ? std::clamp(std::atan2(move.y,run),-.45f,.45f) : 0;
    tilt += (climb*(1-settle)-tilt)*std::min(1.f,dt*(5+40*settle));
    bend += (std::clamp(rate,-3.f,3.f)-bend)*dt*6;
    bank += (-.1f*bend*(1-settle)-bank)*std::min(1.f,dt*(4+40*settle));
    if (settle>=1) tilt = bank = 0;
    at = next;
    yaw = wrap(now.yaw);
    clock += dt*(task==patrol ? 1.f : 1.6f);
    return before<duration && age>=duration;
}

}  // namespace questxhr::sharks
