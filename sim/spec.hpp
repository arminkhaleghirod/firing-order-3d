// Everything the simulation needs to know about one engine and car, as plain numbers.
// web/js/build.js fills these in from the parts you pick. The names are shared with
// JavaScript through param_name(), so a new line here is all a new parameter needs.
#pragma once
#include <vector>

#define SPEC_PARAMS(X)                                                                          \
    /* geometry, metres */                                                                      \
    X(bore, 0.086) X(stroke, 0.086) X(rodLen, 0.145) X(compression, 10.5)                       \
    X(redline, 6500) /* what the parts suit; the ECU's limit is revLimit */                     \
    X(inertia, 0.12) X(friction, 1.0)                                                           \
    /* breathing: valve area multiplier, timing in degrees after firing TDC */                  \
    X(breath, 1.0) X(evo, 128) X(evc, 374) X(ivo, 346) X(ivc, 588)                              \
    X(breath2, 1.0) X(evo2, 128) X(evc2, 374) X(ivo2, 346) X(ivc2, 588) X(camRpm, 0)            \
    X(runnerLen, 0.32) X(plenum, 3.0) X(ductLen, 0.45) X(throttleArea, 1.0)                     \
    X(burnVar, 0.03) X(burnDur, 52)                                                             \
    /* exhaust */                                                                               \
    X(headerDia, 0.042) X(crossAfter, -1) X(crossMix, 0) X(steep, 1) X(exNoise, 1)              \
    X(airHz, 11000) X(backPressure, 6000) X(catalyst, 0) X(bare, 0)                             \
    /* forced induction: 0 none, 1 turbo, 2 roots, 3 screw, 4 centrifugal */                    \
    X(blow, 0) X(turboCount, 1) X(turboFlow, 0.25) X(turboPR, 2.6) X(turboJ, 4e-5)              \
    X(turboRpm, 150000) X(turbineK, 0.2) X(compEff, 0.74) X(bov, 1) X(blowerBar, 0.6)           \
    X(icEff, 0) X(icWater, 0) X(whistle, 1) X(manifoldP, 2.0e5)                                 \
    /* inlet and weather */                                                                     \
    X(ramEff, 0) X(inletLoss, 2500) X(hotInlet, 0.5) X(ambT, 293) X(ambP, 101325)               \
    /* fuel */                                                                                  \
    X(diesel, 0) X(octane, 93) X(lhv, 44e6) X(afr, 14.7) X(latent, 12) X(fuelMax, 0.03)         \
    X(nitrousW, 0)                                                                              \
    /* ECU */                                                                                   \
    X(idle, 850) X(revLimit, 6500) X(softCut, 0) X(lambda, 0.87) X(spark, 0) X(knockCtl, 1)     \
    X(boostBar, 0) X(twoStep, 0) X(twoStepRpm, 4000) X(antiLag, 0) X(flatShift, 0)              \
    X(crackle, 0.2)                                                                             \
    /* what the parts can take */                                                               \
    X(recipKg, 0.9) X(rodTension, 40e3) X(rodBuckle, 90e3) X(pistonP, 100e5) X(pistonT, 640)    \
    X(pistonTough, 1) X(gasketP, 100e5) X(blockP, 130e5) X(crankTq, 900) X(crankRpm, 8000)      \
    X(floatRpm, 6800) X(interference, 1) X(valveT, 1150) X(bearingN, 60e3) X(exManT, 1150)      \
    /* cooling and oil */                                                                       \
    X(radiator, 3000) X(oilCool, 0) X(oilPump, 1) X(heatCap, 30e3)                              \
    /* sound levels */                                                                          \
    X(exLevel, 1) X(inLevel, 0.35) X(mechLevel, 0.18) X(gearWhine, 0)                           \
    X(block1, 850) X(block2, 1900) X(block3, 3600) X(slap, 0)                                   \
    X(gEx, 1) X(gIn, 1) X(gMech, 1)                                                             \
    /* car: drive 0 front, 1 rear, 2 all */                                                     \
    X(mass, 1400) X(cda, 0.68) X(finalDrive, 3.9) X(tyreR, 0.32) X(grip, 0.95) X(drive, 1)      \
    X(shiftTime, 0.22) X(clutchTq, 400) X(gearboxTq, 600) X(squeal, 1) X(pedalTime, 0.2)

struct CylSpec  { double fireDeg = 0; int bank = 0; double headerLen = 0.5; };
struct PipeSpec { double len = 1, dia = 0.06, lossHz = 8000, gain = 0.97; };    // metres, metres, Hz, 0..1

struct EngineSpec {
#define X(name, def) double name = def;
    SPEC_PARAMS(X)
#undef X
    std::vector<CylSpec>  cyl;
    std::vector<PipeSpec> exhaust;                // per bank, collector to tip
    std::vector<double>   gears;                  // ratios, first to top

    double sweptEach() const { return 3.14159265358979 / 4 * bore * bore * stroke; }      // m3
    double litres()    const { return sweptEach() * 1e3 * static_cast<double>(cyl.size()); }
};

struct ParamInfo { const char* name; double EngineSpec::*at; };
inline const ParamInfo PARAMS[] = {
#define X(name, def) {#name, &EngineSpec::name},
    SPEC_PARAMS(X)
#undef X
};
inline constexpr int PARAM_COUNT = sizeof(PARAMS) / sizeof(PARAMS[0]);
