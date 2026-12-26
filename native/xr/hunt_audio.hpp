#pragma once

#include "sharks.hpp"

#include <aaudio/AAudio.h>
#include <android/log.h>
#include <atomic>

namespace questxhr::xr {

// Only the game thread posts cue bits. The audio thread owns all playback offsets.
class HuntAudio {
public:
    ~HuntAudio() { if (stream_) AAudioStream_close(stream_); }
    void start(const sharks::Assets& assets) {
        sounds_ = &assets.sounds;
        AAudioStreamBuilder* builder{};
        if (AAudio_createStreamBuilder(&builder)!=AAUDIO_OK) return;
        AAudioStreamBuilder_setFormat(builder,AAUDIO_FORMAT_PCM_FLOAT);
        AAudioStreamBuilder_setChannelCount(builder,2);
        AAudioStreamBuilder_setSampleRate(builder,48000);
        AAudioStreamBuilder_setDataCallback(builder,mix,this);
        auto result = AAudioStreamBuilder_openStream(builder,&stream_);
        AAudioStreamBuilder_delete(builder);
        if (result==AAUDIO_OK) result = AAudioStream_requestStart(stream_);
        if (result!=AAUDIO_OK) __android_log_print(ANDROID_LOG_WARN,"QuestXHR","Hunt audio unavailable: %d",result);
    }
    void play(unsigned cues) { pending_.fetch_or(cues); }
    void silence() { pending_.store(stop); }
private:
    static constexpr unsigned stop = 8;
    static aaudio_data_callback_result_t mix(AAudioStream*, void* context, void* data, int32_t frames) {
        auto& self = *static_cast<HuntAudio*>(context);
        auto* audio = static_cast<float*>(data);
        unsigned events = self.pending_.exchange(0);
        std::fill_n(audio,frames*2,0.f);
        for (int i=0; i<3; ++i) {
            const auto& sound = (*self.sounds_)[i];
            auto& offset = self.offset_[i];
            if (events&stop) offset = sound.size();
            if (events & (i==0 ? sharks::Sandbox::rush : i==1 ? sharks::Sandbox::snap|sharks::Sandbox::chomp :
                                                             sharks::Sandbox::chomp)) {
                offset = 0;
                self.gain_[i] = i==1 && !(events&sharks::Sandbox::chomp) ? .08f : .45f;
            }
            for (int j=0; j<frames*2 && offset<sound.size(); ++j)
                audio[j] = std::clamp(audio[j]+sound[offset++]*self.gain_[i]/32768.f,-1.f,1.f);
        }
        return AAUDIO_CALLBACK_RESULT_CONTINUE;
    }
    AAudioStream* stream_{};
    const std::array<std::vector<int16_t>,3>* sounds_{};
    std::atomic<unsigned> pending_{stop};
    size_t offset_[3]{};
    float gain_[3]{};
};
}  // namespace questxhr::xr
