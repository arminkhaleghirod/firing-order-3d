// The functions JavaScript calls. See web/js/sim.js for the other side.
#include <memory>
#include <string>
#include "studio.hpp"

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

static EngineSpec staged;                       // filled in by set_*(), used by create()
static std::unique_ptr<Engine> engine;
static Studio studio;
static float audio[2 * 1024];
static int fadeIn = 0;

// ---- the spec -------------------------------------------------------------------------
EXPORT(param_count) int param_count() { return PARAM_COUNT; }
EXPORT(param_name)  const char* param_name(int i) { return PARAMS[i].name; }
EXPORT(set_param)   void set_param(int i, double v) { staged.*(PARAMS[i].at) = v; }
EXPORT(set_live)    void set_live(int i, double v) { staged.*(PARAMS[i].at) = v; if (engine) engine->spec.*(PARAMS[i].at) = v; }
EXPORT(clear_lists) void clear_lists() { staged.cyl.clear(); staged.exhaust.clear(); staged.gears.clear(); }
EXPORT(add_cyl)     void add_cyl(double fire, int bank, double header) { staged.cyl.push_back({fire, bank, header}); }
EXPORT(add_pipe)    void add_pipe(double len, double dia, double hz, double gain) { staged.exhaust.push_back({len, dia, hz, gain}); }
EXPORT(add_gear)    void add_gear(double r) { staged.gears.push_back(r); }
EXPORT(create) void create(int inherit) {
    auto next = std::make_unique<Engine>(staged);
    if (inherit && engine) next->inherit(*engine);
    engine = std::move(next); fadeIn = 2400;
}

// ---- controls ---------------------------------------------------------------------------
enum Ctl { Throttle, Brake, Clutch, Start, Stop, WarmStart, ShiftUp, ShiftDown, Neutral, Automatic, Traction,
           Nitrous, TwoStep, Mic, Volume, DynoOff, DynoHold, DynoRamp, Fan, Refill, StopCar };
EXPORT(ctl) void ctl(int what, double a, double b) {
    Engine& e = *engine;
    switch (what) {
        case Throttle:  e.setThrottle(a); break;
        case Brake:     e.setBrake(a); break;
        case Clutch:    e.setClutch(a); break;
        case Start:     e.start(); break;
        case Stop:      e.stop(); break;
        case WarmStart: e.warmStart(); break;
        case ShiftUp:   e.userShift(+1); break;
        case ShiftDown: e.userShift(-1); break;
        case Neutral:   e.neutral(); break;
        case Automatic: e.setAutomatic(a > 0); break;
        case Traction:  e.setTraction(a > 0); break;
        case Nitrous:   e.setNitrous(a > 0); break;
        case TwoStep:   e.setTwoStep(a > 0); break;
        case Mic:       studio.mic = static_cast<int>(a); break;
        case Volume:    studio.volume = a; break;
        case DynoOff:   e.dyno(false); break;
        case DynoHold:  e.dyno(true, a); break;
        case DynoRamp:  e.dyno(true, a, b); break;
        case Fan:       e.setFan(a); break;
        case Refill:    e.refillNitrous(); break;
        case StopCar:   e.stopCar(); break;
    }
}

// ---- running it ---------------------------------------------------------------------------
EXPORT(render) float* render(int frames) {
    if (!engine) return audio;
    const double f0 = 1 - fadeIn / 2400.0;
    fadeIn = std::max(0, fadeIn - frames);
    studio.render(*engine, audio, frames, f0, 1 - fadeIn / 2400.0);
    return audio;
}
// Without the microphones: for tests and for predicting a dyno curve. Returns the average torque.
EXPORT(run) double run(double seconds) {
    double a, b, c, d, t = 0;
    const int n = static_cast<int>(seconds * SR);
    for (int i = 0; i < n; ++i) { engine->step(a, b, c, d); if (i >= n / 2) t += engine->showT; }
    return t / std::max(1, n - n / 2);
}
EXPORT(quiet) void quiet(int on) { engine->muteExtras = on; }        // no wear, pops or extra noise: for predictions
static double rms[3];
// Raw loudness of exhaust, intake and block at 70% of the redline and full gas.
EXPORT(levels) double* levels() {
    Engine e(staged);
    e.spec.gEx = e.spec.gIn = e.spec.gMech = e.spec.exLevel = e.spec.inLevel = e.spec.mechLevel = 1;
    e.spec.boostBar = std::min(e.spec.boostBar, 0.6);
    e.muteExtras = true; e.warmStart(); e.setThrottle(1); e.pedal = 1; e.dyno(true, staged.redline * 0.7);
    OnePole hL, hR, hI; hL.set(35); hR.set(35); hI.set(35);
    const int from = static_cast<int>(SR * 0.45), total = static_cast<int>(SR * 0.85);
    double x = 0, i = 0, m = 0;
    for (int s = 0; s < total; ++s) {
        double a, b, c, d; e.step(a, b, c, d);
        a = hL.hp(a); b = hR.hp(b); c = hI.hp(c);
        if (s > from) { x += a * a + b * b; i += c * c; m += d * d; }
    }
    const double k = total - from;
    rms[0] = std::sqrt(x / k + 1e-12); rms[1] = std::sqrt(i / k + 1e-12); rms[2] = std::sqrt(m / k + 1e-12);
    return rms;
}

// ---- telemetry ------------------------------------------------------------------------------
#define TELEMETRY(X)                                                                                              \
    X(rpm, e.rpm()) X(theta, e.thetaDeg) X(throttle, e.thr) X(pedal, e.pedal) X(brake, e.brake) X(gear, e.gear)      \
    X(kmh, e.vel * 3.6) X(wheelKmh, e.wheel * 3.6) X(g, e.accel / 9.81) X(slip, e.slip) X(distance, e.distance)      \
    X(nm, e.showT) X(kw, e.showT * e.omega / 1000) X(boost, e.boost / 1e5) X(map, e.pPlenum / 1e5) X(ram, e.ram / 1000) \
    X(inletC, e.inletT - 273.15) X(chargeC, e.chargeT - 273.15) X(airGs, e.airKgs * 1000) X(lambda, e.lambdaNow)     \
    X(spark, e.sparkNow) X(retard, e.retard) X(knock, e.knockLevel) X(egtC, e.egt + e.igniteK - 273.15) X(headerC, e.headerT - 273.15) \
    X(coolC, e.coolT - 273.15) X(oilC, e.oilT - 273.15) X(oilBar, e.oilBar) X(clutchC, e.clutchT - 273.15)           \
    X(turboRpm, e.turboW * e.spec.turboRpm) X(wastegate, e.wg) X(fuelGs, e.fuelUse * 1000) X(n2o, e.n2oLeft)         \
    X(load, e.load) X(pop, e.popFlash) X(running, e.ignition && e.starter <= 0 && e.rpm() > e.spec.idle * 0.5)       \
    X(cranking, e.starter > 0) X(limiter, e.limiting) X(twoStep, e.twoStepNow) X(antiLag, e.alsNow) X(nitrous, e.n2oNow) \
    X(shifting, e.shifting) X(automatic, e.automatic) X(traction, e.tcCut > 0.08) X(tcOn, e.tcOn) X(camHigh, e.camHigh) \
    X(dyno, e.holdRpm) X(seized, e.seized) X(blockGone, e.blockGone) X(turboGone, e.turboGone)                       \
    X(manifoldGone, e.manifoldGone) X(exManGone, e.exManGone) X(clutchGone, e.clutchGone) X(gearboxGone, e.gearboxGone) \
    X(sRodPull, e.stress[Engine::SRodPull]) X(sRodPush, e.stress[Engine::SRodPush]) X(sPistonP, e.stress[Engine::SPistonP]) \
    X(sPistonT, e.stress[Engine::SPistonT]) X(sGasket, e.stress[Engine::SGasket]) X(sBlock, e.stress[Engine::SBlock]) \
    X(sCrank, e.stress[Engine::SCrank]) X(sBearing, e.stress[Engine::SBearing]) X(sValve, e.stress[Engine::SValve])   \
    X(sTurbo, e.stress[Engine::STurbo]) X(sManifold, e.stress[Engine::SManifold]) X(sExMan, e.stress[Engine::SExMan]) \
    X(sFuel, e.stress[Engine::SFuel])

static const char* const TELE_NAMES[] = {
#define X(name, value) #name,
    TELEMETRY(X)
#undef X
};
constexpr int TELE = sizeof(TELE_NAMES) / sizeof(TELE_NAMES[0]);
constexpr int PER_CYL = 7, MAX_CYL = 16;
static float tele[TELE + ALL_WEAR + PER_CYL * MAX_CYL];

EXPORT(tele_count) int tele_count() { return TELE; }
EXPORT(tele_size)  int tele_size()  { return TELE + ALL_WEAR + PER_CYL * MAX_CYL; }
EXPORT(tele_name)  const char* tele_name(int i) { return TELE_NAMES[i]; }
EXPORT(telemetry) float* telemetry() {
    const Engine& e = *engine;
    int k = 0;
#define X(name, value) tele[k++] = static_cast<float>(value);
    TELEMETRY(X)
#undef X
    for (double w : e.wear) tele[k++] = static_cast<float>(w);
    for (size_t i = 0; i < e.cyls.size() && i < MAX_CYL; ++i) {          // pressure bar, crown C, four kinds of wear, flags
        const auto& c = e.cyls[i];
        float* t = tele + TELE + ALL_WEAR + PER_CYL * i;
        t[0] = static_cast<float>(c.showP / 1e5); t[1] = static_cast<float>(c.crownT - 273.15);
        for (int w = 0; w < CYL_WEAR; ++w) t[2 + w] = static_cast<float>(c.wear[w]);
        t[6] = static_cast<float>((c.gone ? 1 : 0) | (c.bent ? 2 : 0) | (c.leak > 0 ? 4 : 0) | (c.fired > 0 ? 8 : 0));
    }
    return tele;
}
// Carry wear over when only some parts were replaced.
EXPORT(set_wear)     void set_wear(int i, double v) { engine->wear[i] = v; }
EXPORT(set_cyl_wear) void set_cyl_wear(int c, int i, double v) { if (c < static_cast<int>(engine->cyls.size())) engine->cyls[c].wear[i] = v; }

static double event[5];
EXPORT(next_event) double* next_event() {        // null when there is nothing to report
    if (!engine || engine->events.empty()) return nullptr;
    const Event ev = engine->events.front(); engine->events.erase(engine->events.begin());
    event[0] = static_cast<double>(ev.what); event[1] = ev.cyl; event[2] = ev.value; event[3] = ev.limit; event[4] = ev.rpm;
    return event;
}
