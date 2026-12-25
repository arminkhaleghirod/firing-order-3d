// Microphones, space and mastering.
// From Firing Order by Meenic (MIT), section 6. Only the atomics are gone: everything runs on one thread here.
#pragma once
#include "engine.hpp"

enum class Mic { Outside = 0, EngineBay = 1, Cabin = 2 };
class Studio {
public:
    int mic = 0;
    double volume = 0.8;

    Studio() {
        const double len[4] = {0.0297, 0.0371, 0.0411, 0.0437};
        for (int i = 0; i < 4; ++i) { fdn[i].init(len[i] * RATE); fl[i] = len[i] * RATE; fdLp[i].set(2600, RATE); }
        ground[0].init(400); ground[1].init(400);
        for (int c = 0; c < 2; ++c) {
            dcOut[c].set(30, RATE); boom[c].bandpass(95, 0.9, RATE); wall[c].lowpass(620, 0.6, RATE); exLp[c].lowpass(1500, 0.6, RATE);
        }
        inLp.lowpass(1500, 0.6, RATE); meLp.lowpass(1400, 0.6, RATE);
        // half-band low-pass that takes the 96 kHz simulation down to 48 kHz
        double sum = 0;
        for (int i = 0; i < TAPS; ++i) {
            double x = i - (TAPS - 1) / 2.0;
            double h = x == 0 ? 0.46 : std::sin(PI * 0.46 * x) / (PI * x);
            h *= 0.42 - 0.5 * std::cos(2 * PI * i / (TAPS - 1)) + 0.08 * std::cos(4 * PI * i / (TAPS - 1));
            fir[i] = h; sum += h;
        }
        for (double& h : fir) h /= sum;
    }

    void render(Engine& e, float* out, int frames, double fade0 = 1, double fade1 = 1) {
        const int m = mic;
        const double vol = volume;
        e.inCabin = m == static_cast<int>(Mic::Cabin);
        for (int n = 0; n < frames; ++n) {
            for (int k = 0; k < 2; ++k) {
                double a, b, c, d; e.step(a, b, c, d);
                hist[0][pos] = a; hist[1][pos] = b; hist[2][pos] = c; hist[3][pos] = d; hist[4][pos] = e.road;
                pos = (pos + 1) % TAPS;
            }
            double s[5] = {0, 0, 0, 0, 0};
            for (int i = 0; i < TAPS; ++i) {
                int j = pos + i; if (j >= TAPS) j -= TAPS;
                for (int q = 0; q < 5; ++q) s[q] += fir[i] * hist[q][j];
            }
            double L, R, wet;
            if (m == 0)      { L = s[0] + 0.55 * s[2] + 0.8 * s[3]; R = s[1] + 0.55 * s[2] + 0.8 * s[3]; L += 0.6 * s[4]; R += 0.6 * s[4]; wet = 0.16; }
            else if (m == 1) { double x = 1.5 * s[2] + 2.6 * s[3] + 0.3 * s[4]; L = 0.45 * exLp[0].run(s[0]) + x; R = 0.45 * exLp[1].run(s[1]) + x; wet = 0.10; }
            else {
                double x = 1.2 * inLp.run(s[2]) + 1.2 * meLp.run(s[3]) + 0.10 * s[2] + 0.8 * s[4];
                L = wall[0].run(s[0]) * 0.85 + 0.05 * s[0] + x; R = wall[1].run(s[1]) * 0.85 + 0.05 * s[1] + x;
                L += 0.9 * boom[0].run(L); R += 0.9 * boom[1].run(R); wet = 0.05;
            }
            // reflection off the ground, then a small diffuse space
            ground[0].write(L); ground[1].write(R);
            if (m == 0) { L += 0.30 * ground[0].read(173); R += 0.30 * ground[1].read(191); }
            double f[4], sum = 0;
            for (int i = 0; i < 4; ++i) { f[i] = fdLp[i].lp(fdn[i].read(fl[i])) * 0.80; sum += f[i]; }
            for (int i = 0; i < 4; ++i) fdn[i].write((i & 1 ? R : L) * 0.5 + f[i] - 0.5 * sum);
            L += wet * (f[0] + f[2] - f[3]) * 1.4; R += wet * (f[1] + f[3] - f[2]) * 1.4;
            L = dcOut[0].hp(L); R = dcOut[1].hp(R);

            // A recorder's level control: idle stays audible, full throttle does not clip.
            const double pk = 0.5 * (L * L + R * R);
            env += (pk > env ? 0.0009 : 0.00010) * (pk - env);
            const double lvl = std::sqrt(env) + 1e-4;
            const double g = std::pow(lvl / 0.9, -0.32) * 0.21;
            gain += 0.002 * (std::min(g, 1.6) - gain);
            const double fade = fade0 + (fade1 - fade0) * n / frames;
            L *= gain * vol * fade * 1.15; R *= gain * vol * fade * 1.15;
            out[2 * n]     = static_cast<float>(limit(L));
            out[2 * n + 1] = static_cast<float>(limit(R));
        }
    }

private:
    static constexpr int TAPS = 47;
    double fir[TAPS]{}, hist[5][TAPS]{};
    int pos = 0;
    Delay fdn[4], ground[2];
    double fl[4]{};
    OnePole fdLp[4], dcOut[2];
    Biquad boom[2], wall[2], exLp[2], inLp, meLp;
    double env = 0.0, gain = 0.3;
    static double limit(double x) {                                           // clean to 0.6, then rounds off
        const double a = std::fabs(x);
        if (a <= 0.6) return x;
        const double y = 0.6 + 0.38 * std::tanh((a - 0.6) / 0.38);
        return x < 0 ? -y : y;
    }
};
