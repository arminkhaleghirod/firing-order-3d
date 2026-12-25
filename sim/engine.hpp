// The engine simulation. Started as section 4 of Firing Order by Meenic (MIT): the gas exchange,
// exhaust acoustics, gearbox and starter are its work. New here: real boost hardware, charge
// temperature, ram air, knock, fuelling, ECU features, heat, wear, failures and a road car.
//
//   step()  runs 96,000 times a second and makes the sound
//   slow()  runs every 32 steps: turbo shaft, temperatures, oil, wear
#pragma once
#include "dsp.hpp"
#include "spec.hpp"

enum Blow { BlowNone, BlowTurbo, BlowRoots, BlowScrew, BlowCentrifugal };
enum Bov  { BovNone, BovRecirc, BovOpen };

// Why something broke. Keep in step with FAILURES in web/js/failures.js.
enum class Fail {
    None, RodSnap, RodBuckle, PistonCrack, PistonMelt, Gasket, ValveBent, ValveBurnt, Bearing,
    Crank, Block, Turbo, Manifold, ExManifold, Overheat, Clutch, Gearbox
};
struct Event { Fail what; int cyl; double value, limit, rpm; };

// Wear is 0 (new) to 1 (broken). Per cylinder, then for the whole engine.
enum CylWear { WRod, WPiston, WGasket, WValve, CYL_WEAR };
enum AllWear { WBearing, WCrank, WBlock, WTurbo, WManifold, WExMan, WClutch, WGearbox, ALL_WEAR };

class Engine {
public:
    EngineSpec spec;
    explicit Engine(const EngineSpec& s) : spec(s) { build(); }

    // ---- controls ------------------------------------------------------------
    void setThrottle(double t) { gasTarget = clampd(t, 0, 1); }
    void setBrake(double b)    { brakeTarget = clampd(b, 0, 1); }
    void setClutch(double c)   { clutchTarget = clampd(c, 0, 1); }              // 1 = pedal pushed down
    void setAutomatic(bool on) { automatic = on; }
    void setTraction(bool on)  { tcOn = on; }
    void setNitrous(bool on)   { n2oOn = on; }
    void setTwoStep(bool on)   { twoStepHeld = on; }
    void setFan(double ms)     { fan = ms; }
    void refillNitrous()       { n2oLeft = 1; }
    void stop()                { ignition = false; }
    void start() {
        if (seized) { clunk = 14; return; }                                     // the starter only clicks
        ignition = true; starter = 5.0; startT = 0;
        catchT = 0.35 + motor.wait * cold + 0.30 * grit.uni();
    }
    void warmStart() { ignition = true; catchT = cold = 0; startT = -1; omega = spec.idle * RADS; coolT = 363; oilT = 368; }
    void stopCar()   { vel = wheel = accel = slip = distance = 0; if (gear) { gear = shiftTo = 0; shifting = false; locked = false; } }

    // Dyno: the brake holds the crank at a speed, or drags it towards one at `rate` rpm per second.
    void dyno(bool on, double rpm = 0, double rate = 0) {
        if (on && !holdRpm) stopCar();
        holdRpm = on && !seized; dynoTo = rpm * RADS; dynoRate = rate * RADS;
        if (holdRpm && rate <= 0) omega = dynoTo;
    }
    // Takes over speed and temperature from the engine this one replaces.
    void inherit(const Engine& o) {
        omega = lastOmega = o.omega; lastRpm = o.rpm(); thetaDeg = o.thetaDeg; ignition = o.ignition; cold = o.cold;
        vel = o.vel; wheel = o.wheel; gear = std::min(o.gear, top()); shiftTo = gear; automatic = o.automatic; tcOn = o.tcOn;
        coolT = o.coolT; oilT = o.oilT; headerT = o.headerT; fan = o.fan; heat = o.heat;
        gasTarget = o.gasTarget; pedal = o.pedal; brakeTarget = o.brakeTarget; idleTrim = o.idleTrim;
        catchT = 0; startT = -1;
    }

    bool shift(int dir) {
        const int from = shifting ? shiftTo : gear;
        int to = std::max(0, std::min(top(), from + dir));
        if (to == from || (gearboxGone && to > 0)) return false;
        if (from == 0) while (to < top() && gearRpm(to) > spec.revLimit * 0.85) ++to;      // rolling in neutral
        if (dir < 0 && to > 0 && automatic && gearRpm(to) > spec.revLimit * 1.02) return false;
        if (shifting && swapped) { queued = dir; return true; }                       // finish this one first
        if (shifting) { shiftTo = to; return true; }
        beginShift(to);
        return true;
    }
    bool userShift(int dir) { userHold = 2.5; return shift(dir); }     // the automatic leaves the driver's choice alone for a bit
    void neutral() { if (gear || shifting) { queued = 0; beginShift(0); } }
    int    top() const { return static_cast<int>(spec.gears.size()); }
    double rpm() const { return omega / RADS; }
    double gearRpm(int g) const { return wheel * ratio(g) / RADS; }                 // rpm the wheels would ask for

    double road = 0;             // tyres and wind, a fifth microphone signal written by step()
    bool   inCabin = false;      // set by the microphone: inside a car the hiss stays steady at any load
    bool   muteExtras = false;   // while levels are measured

    // ---- things worth showing -------------------------------------------------
    struct Cylinder {
        CylSpec s{};
        double V = 0, P = PATM, T = 400, m = 0, mf = 0;    // volume, pressure, temp, mass, fresh mass
        double back = 0;                                   // burnt gas pushed back into the intake
        double Q = 0, xb = 0, burnStart = 0, burnDur = 50; // heat release
        bool   burning = false;
        double Ux = 0;                                     // last exhaust flow
        double trim = 1;                                   // each cylinder is a little different
        double lastPh = 0, cosF = 1, sinF = 0;
        double peakP = PATM, showP = PATM, usualP = PATM;  // this cycle's peak, last cycle's, and the running average
        double Pivc = PATM, Tivc = 330, ki = 0, knock = 0; // end gas: state at valve closing, knock integral
        double fired = 0;                                  // heat released last cycle, J
        double crownT = 450, hang = 0;                     // piston crown; degrees the valves hang open past the cam
        double leak = 0;                                   // m2 of hole
        bool   gone = false, bent = false;                 // rod out; valve held open
        double wear[CYL_WEAR]{}, strong[CYL_WEAR]{1, 1, 1, 1};
        Pipe   runner;
    };
    std::vector<Cylinder> cyls;
    double wear[ALL_WEAR]{};
    std::vector<Event> events;

    double pPlenum = PATM, boost = 0, pIn = PATM, ram = 0, chargeT = 305, inletT = 293, airKgs = 0;
    double egt = 700, headerT = 330, coolT = 350, oilT = 345, oilBar = 0, lambdaNow = 1, sparkNow = 0, retard = 0;
    double turboW = 0.05, wg = 0, fuelUse = 0, n2oLeft = 1, clutchT = 330;
    double thetaDeg = 0, omega = 0, thr = 0, pedal = 0, brake = 0, vel = 0, wheel = 0, accel = 0, slip = 0, showT = 0, distance = 0;
    double knockLevel = 0, load = 0, popFlash = 0, igniteK = 0;     // igniteK: extra heat from fuel burning in the exhaust
    int    gear = 0;
    bool   limiting = false, twoStepNow = false, alsNow = false, n2oNow = false, ignition = false, shifting = false,
           automatic = false, tcOn = true, seized = false, turboGone = false, manifoldGone = false, exManGone = false,
           clutchGone = false, gearboxGone = false, blockGone = false, camHigh = false, holdRpm = false;
    double tcCut = 0, starter = 0;
    // Worst load on each kind of part as a share of what it can take, for the gauges. Decays slowly.
    enum Stress { SRodPull, SRodPush, SPistonP, SPistonT, SGasket, SBlock, SCrank, SBearing, SValve, STurbo, SManifold, SExMan, SFuel, STRESS };
    double stress[STRESS]{};

    // One simulation step. Fills the exhaust (stereo), intake and mechanical signals.
    void step(double& exL, double& exR, double& in, double& mech) {
        if (--slowIn <= 0) { slowIn = SLOW; slow(SLOW * DT); }
        pedals();
        gearbox();
        controls();
        const double dTheta = omega * DT;                               // crank radians this step
        thetaDeg += dTheta * (180 / PI);
        if (thetaDeg >= 720) thetaDeg -= 720;
        cosT = std::cos(thetaDeg * PI / 180); sinT = std::sin(thetaDeg * PI / 180);

        const double gasSpeed = 0.86 + 0.18 * heat;
        for (auto& h : headers) { h.pipe.arrive(gasSpeed); h.U = 0; }
        for (auto& b : banks) for (auto& p : b.pipes) p.arrive(gasSpeed);

        double torque = 0, knock = 0, runnerFlow = 0;
        for (size_t i = 0; i < cyls.size(); ++i) stepCylinder(cyls[i], static_cast<int>(i), dTheta, torque, knock, runnerFlow);

        stepIntake(runnerFlow, in);
        stepExhaust(exL, exR);
        stepCrank(torque);
        stepMechanical(knock, mech);
        road = roadSound();

        huff += catchT > 0 && cranking() ? (1 - huff) * DT * 5 : -huff * DT * 60;      // huffing through the pipes before it fires
        exL *= 1 + 1.5 * huff; exR *= 1 + 1.5 * huff;
        hush += ((overrun ? 0.3 : 1) - hush) * DT * (thrLP > 0.05 ? 30 : 2);       // an engine coasting with the gas shut is quiet
        exL *= hush * spec.gEx * spec.exLevel; exR *= hush * spec.gEx * spec.exLevel;
        in = in * spec.gIn * spec.inLevel + blowerSound();
        // Switched off and stopped: leftover pressure waves and the wind of a rolling car fade out.
        still = clampd(still + DT * (ignition || omega > 1 || clunk > 0.01 ? 10 : -1), 0, 1);
        exL *= still; exR *= still; in *= still; mech *= still; road *= still;
    }

private:
    static constexpr double RADS = 2 * PI / 60;
    static constexpr int SLOW = 32;
    struct Header { Pipe pipe; double U = 0, Ulast = 0; };
    struct Bank {
        std::vector<Pipe> pipes;
        std::vector<int>  heads;
        OnePole tip, n1, n2, air;
        double flow = 0, fuel = 0, popEnv = 0, popTail = 0, popAmp = 0, popRise = 0, popTau = 0.002, panL = 0.7, panR = 0.7;
        double pj = 0, fIn = 0;
    };
    std::vector<Header> headers;
    std::vector<Bank>   banks;
    Pipe duct;
    OnePole ductTip, inNoise;
    Rng rng, grit;

    double Vd = 0, Vc = 0, crankR = 0, pistonA = 0, Aex = 0, Ain = 0, Athr = 0, Vpl = 0, litres = 2;
    double cosT = 1, sinT = 0;
    int    slowIn = 1;

    double thrLP = 0, idleTrim = 0.02, idleAir = 0, idleSpark = 1, rateLP = 0, lastRpm = 0, alsAir = 0;
    double gasTarget = 0, brakeTarget = 0, clutchTarget = 0, clutchPedal = 0, want = 0, alpha = 0, lastOmega = 0;
    double exFlow = 0, exFlowRef = 1, airFlow = 0, airRef = 0.1, pBack = 0, wgI = 0, icT = 300, fan = 0;
    double loose = 0, ease = 1, fresh = 0, still = 1, air = 1, hush = 1, warm = 1, calm = 0.2, rush = 0, rushRef = 1;
    double exDull = 1, exBright = 1, inDull = 1, inBright = 1;     // flow noise, see stepExhaust()
    double heat = 0.4, torqueLP = 0, peakTorque = 100;
    double plate = 1;                             // eases the throttle open after a restart, 0 while switched off
    double cold = 1, startT = -1, catching = 1, goal = 1;              // see warmUp()
    double catchT = 0, coasting = 0, fuelCut = 0, limitHold = 0;
    bool   settling = false, overrun = false, cutSpark = false, twoStepHeld = false, n2oOn = false, spark = false, firstFuel = false;
    double dynoTo = 0, dynoRate = 0;
    double cEvo = 0, cEvc = 0, cIvo = 0, cIvc = 0;
    // gearbox and clutch
    int    shiftFrom = 0, shiftTo = 0, queued = 0;
    bool   swapped = false, quick = false, locked = false;
    double shiftT = 0, bite = 1, twist = 0, shaftT = 0, autoWait = 0, userHold = 0, matchedT = 0, flatT = 0, clutchSlipW = 0;
    double tyreF = 0, tcHeld = 0;
    double bovPhase = 0, bovT = 0, bovAmp = 0, lastThr = 0, surge = 0;
    double phTurbo = 0, phBlower = 0, phGear = 0, phTooth = 0;
    OnePole bovLp, bovHp, whLp, roadLp, windLp, windHp, scrubLp, hissHp;
    Biquad sq1, sq2, ping;
    double sqEnv = 0, clunk = 0, wob = 0, pingEnv = 0, hissP = 0;
    double seizeTq = 0, clatter = 0;
    Biquad res[3], cog[3];
    double grind = 0, pullAvg = 8, tooth = 0, thud = 0, huff = 0; OnePole cogLp;     // see starterSound()
    double tick = 0, ringing = 0; OnePole tickLp, knockHp, mechLp, ringLp1, ringLp2;
    double kOpen = 0, kClose = 0;                                       // throttle plate speed

    // ---- construction --------------------------------------------------------
    void build() {
        const int n = static_cast<int>(spec.cyl.size());
        Vd = spec.sweptEach(); litres = spec.litres();
        Vc = Vd / (spec.compression - 1);
        pistonA = PI * spec.bore * spec.bore / 4;
        crankR = spec.stroke / 2;
        Vpl = spec.plenum * 1e-3;

        const double cEx = 575, rhoEx = 0.40, cIn = 345, rhoIn = 1.19;
        int nb = 0;
        for (auto& c : spec.cyl) nb = std::max(nb, c.bank + 1);
        banks.resize(nb);
        const double Sh = PI * spec.headerDia * spec.headerDia / 4;

        cyls.resize(n); headers.resize(n);
        for (int i = 0; i < n; ++i) {
            Cylinder& c = cyls[i];
            c.s = spec.cyl[i];
            c.cosF = std::cos(c.s.fireDeg * PI / 180); c.sinF = std::sin(c.s.fireDeg * PI / 180);
            c.trim = 1 + 0.012 * rng.bi();
            for (double& s : c.strong) s = 1 + 0.05 * rng.bi();                       // one of them always goes first
            c.V = volume(std::cos((720 - c.s.fireDeg) * PI / 180), std::sin((720 - c.s.fireDeg) * PI / 180));
            c.m = PATM * c.V / (RGAS * 400);
            const double Sr = 0.28 * pistonA * std::min(spec.breath, 1.5);
            c.runner.init(spec.runnerLen * (1 + 0.008 * rng.bi()), Sr, cIn, rhoIn, 6500, 1.0, 0);   // no broadband loss: it would act as an air leak
            headers[i].pipe.init(c.s.headerLen * (1 + 0.004 * rng.bi()), Sh, cEx * 1.06, rhoEx, 14000, 0.985, spec.steep);
            banks[c.s.bank].heads.push_back(i);
        }
        for (int b = 0; b < nb; ++b) {
            Bank& bk = banks[b];
            for (auto& p : spec.exhaust) {
                bk.pipes.emplace_back();
                // small left/right length differences keep the two tips from sounding cloned
                bk.pipes.back().init(p.len * (1 + 0.035 * b / std::max(1, nb)), PI * p.dia * p.dia / 4,
                                     cEx * 0.95, rhoEx, p.lossHz, p.gain, spec.steep);
            }
            bk.tip.set(clampd(0.18 * cEx / (spec.exhaust.back().dia / 2), 800, 9000));
            bk.n2.set(260); bk.air.set(spec.airHz);
            const double pan = nb == 1 ? 0 : (2.0 * b / (nb - 1) - 1) * 0.55;
            bk.panL = std::cos((pan + 1) * PI / 4); bk.panR = std::sin((pan + 1) * PI / 4);
        }
        const double ductS = 0.085 * pistonA * n * std::pow(std::max(1.0, 4.0 / n), 0.7) * 1.7;
        duct.init(spec.ductLen, ductS, cIn, rhoIn, 7000, 0.97, 0);
        ductTip.set(clampd(0.18 * cIn / std::sqrt(ductS / PI), 500, 6000));
        exDull = inDull = lpCoef(1200); exBright = lpCoef(3200); inBright = lpCoef(3500);

        const double blk[3] = {spec.block1, spec.block2, spec.block3};
        for (int i = 0; i < 3; ++i) res[i].bandpass(blk[i], i == 0 ? 2.2 : 3.0, SR);
        ping.bandpass(clampd(572 / spec.bore, 4500, 9500), 9, SR);           // Draper: first ring mode of the hot chamber
        grit.s ^= static_cast<uint32_t>(spec.redline * 977 + litres * 1e5);       // no two starters share their noise
        rng.s ^= static_cast<uint32_t>(litres * 7e5);
        motor = pickStarter();
        const double mp = motor.pitch;
        cog[0].bandpass(620 * mp, 0.9, SR); cog[1].bandpass(1350 * mp, 0.8, SR); cog[2].bandpass(2800 * mp, 0.8, SR); cogLp.set(2200 * mp);
        tickLp.set(5500); knockHp.set(700); mechLp.set(9000); ringLp1.set(1000); ringLp2.set(1000);
        bovLp.set(5200); bovHp.set(900); whLp.set(9000); hissHp.set(1800);
        roadLp.set(260); windLp.set(900); windHp.set(250); scrubLp.set(2600);
        sq1.bandpass(815, 14, SR); sq2.bandpass(1240, 11, SR);
        kOpen = lpCoef(25); kClose = lpCoef(spec.shiftTime < 0.1 ? 18 : 11);

        peakTorque = 95 * litres * (1 + 0.8 * std::max(spec.boostBar, spec.blow > 1 ? spec.blowerBar : 0));
        exFlowRef = litres * 1e-3 * 1.1 * spec.redline / 120 * 0.42;
        rushRef = exFlowRef / 0.42 * 0.7 * (1 + spec.boostBar);
        airRef = litres * 1e-3 * 1.18 * spec.redline / 120;
        coolT = std::max(coolT, spec.ambT); oilT = std::max(oilT, spec.ambT);
        pickCam(false);
    }
    void pickCam(bool high) {
        camHigh = high;
        cEvo = high ? spec.evo2 : spec.evo; cEvc = high ? spec.evc2 : spec.evc;
        cIvo = high ? spec.ivo2 : spec.ivo; cIvc = high ? spec.ivc2 : spec.ivc;
        const double b = high ? spec.breath2 : spec.breath;
        const double n = static_cast<double>(cyls.size());
        Aex = 0.120 * pistonA * b;
        Ain = 0.155 * pistonA * b;
        // Few cylinders share a throttle poorly (their intake strokes do not overlap), so it must be larger.
        Athr = 0.085 * pistonA * n * std::max(spec.breath, spec.breath2) * std::pow(std::max(1.0, 4.0 / n), 0.7) * spec.throttleArea;
    }

    // ---- geometry ------------------------------------------------------------
    double volume(double cosA, double sinA) const {
        const double s = crankR * sinA;
        return Vc + pistonA * (crankR + spec.rodLen - crankR * cosA - std::sqrt(spec.rodLen * spec.rodLen - s * s));
    }
    static double opening(double ph, double open, double close) {
        const double u = (ph - open) / (close - open);
        if (u <= 0 || u >= 1) return 0;
        const double s = std::sin(PI * u);
        return s * s * (1.35 - 0.35 * s * s);
    }

    // ---- the driver's feet ----------------------------------------------------------
    static double travel(double now, double to, double secondsUp, double secondsDown) {
        return now + clampd(to - now, -DT / secondsDown, DT / secondsUp);
    }
    void pedals() {
        pedal       = travel(pedal, gasTarget, spec.pedalTime, spec.pedalTime * 0.55);
        brake       = travel(brake, brakeTarget, 0.25, 0.12);
        clutchPedal = travel(clutchPedal, clutchTarget, 0.09, 0.11);
    }

    // ---- gearbox: what the driver's hand, foot and the gearbox do during a shift ----------
    void beginShift(int to) {
        shiftFrom = gear; shiftTo = to; shifting = true; swapped = false; shiftT = matchedT = 0;
        quick = spec.shiftTime < 0.1 && gear > 0 && to > gear;
        if (gear == 0) { bite = 0; locked = false; }
    }
    void swapGear() {
        gear = shiftTo; swapped = true; twist = 0;
        clunk = std::max(clunk, 6.0 + 9.0 * clampd(std::fabs(shaftT) / peakTorque, 0, 1));              // dogs / synchros engaging
    }
    void finishShift() {
        shifting = false; autoWait = std::max(0.30, userHold); userHold = 0;
        if (queued) { const int q = queued; queued = 0; shift(q); }
    }
    void gearbox() {
        alpha += ((omega - lastOmega) / DT - alpha) * DT * 70; lastOmega = omega;          // crank acceleration
        want = pedal; cutSpark = false;
        double biteTo = 1, open = 0.045, close = 0.12;
        // Two-step: the button, the clutch pedal, or brake and gas together at a standstill.
        twoStepNow = spec.twoStep > 0 && ignition && !holdRpm && pedal > 0.3
                     && (twoStepHeld || (vel < 1.5 && gear <= 1 && (brake > 0.35 || (gear == 1 && clutchPedal > 0.5))));

        if (shifting) {
            shiftT += DT;
            const double S = spec.shiftTime, idleW = spec.idle * RADS, redW = spec.redline * RADS;
            const double wt = std::max(wheel * ratio(shiftTo), idleW);                     // crank speed the new gear needs
            const bool flat = spec.flatShift > 0 && pedal > 0.6;                           // foot stays down, the ECU cuts the spark
            if (shiftTo == 0) {                                                            // out of gear
                biteTo = 0; open = 0.025;
                if (bite < 0.05 || gear == 0) { swapGear(); bite = 1; locked = false; finishShift(); }
            } else if (quick) {                                                            // sequential / dual clutch
                cutSpark = !(swapped && omega < wt * 1.05) && shiftT < S * 1.2 + 0.15;
                open = S * 0.3; close = S * 0.6;
                biteTo = swapped ? 1 : 0;
                if (!swapped && bite < 0.1 && shiftT > S * 0.5) { swapGear(); locked = true; }
                if (swapped && bite > 0.99 && !cutSpark) finishShift();
            } else if (shiftTo > shiftFrom && shiftFrom > 0) {                              // foot lifts, clutch, lever, clutch, foot down
                if (flat) cutSpark = !(swapped && omega < wt * 1.04);
                else      want = swapped ? pedal * smooth01((bite - 0.25) / 0.6) : 0;
                biteTo = swapped || shiftT < 0.03 ? 1 : 0;
                close = S * 0.8;
                if (!swapped && bite < 0.05 && shiftT > S * 0.6) { swapGear(); locked = wt > idleW * 1.1; }
                if (swapped && bite > 0.99) finishShift();
            } else {                                                                       // down: blip the gas to match revs
                if (!swapped && bite < 0.05 && shiftT > S * 0.5) { swapGear(); locked = wt > idleW * 1.1; bite = 0; }
                const double ahead = omega + alpha * 0.050;                                 // where the revs are heading
                if (std::fabs(omega - wt) < 0.030 * redW) matchedT += DT;
                const bool ready = swapped && (matchedT > 0.012 || shiftT > S + 0.50);
                biteTo = ready ? 1 : 0; close = 0.10;
                const double blip = clampd(9.0 * (wt * 1.01 - ahead) / redW + 0.05, 0, 0.95);
                want = ready ? std::max(pedal * smooth01((bite - 0.2) / 0.6), blip * (1 - bite) * 0.4) : blip;
                if (ready && bite > 0.99) finishShift();
            }
        } else if (automatic && !holdRpm) automaticShifts();
        bite = travel(bite, biteTo, close, open);

        // Traction control: closes the throttle a little and drops the odd spark.
        if (tcOn && gear > 0 && !twoStepNow && pedal > 0.03) {
            const double over = slip - 0.17;                                            // aim for the peak of the tyre's grip
            tcHeld = clampd(tcHeld + over * DT * (over > 0 ? 9 : 14), 0, 0.85);
            tcCut = clampd(tcHeld + 0.6 * over, 0, 0.95) * (tcHeld > 0 ? 1 : 0);
        } else tcHeld = tcCut = 0;
        want *= 1 - 0.8 * tcCut;
    }
    void automaticShifts() {
        if (autoWait > 0) { autoWait -= DT; flatT = 0; return; }
        const double red = std::min(spec.revLimit, spec.redline * 1.1), r = rpm();
        if (!ignition || seized || r < spec.idle * 0.7) return;
        if (gear == 0) { if (pedal > 0.03 && !twoStepHeld) shift(+1); return; }
        const double up = std::max(spec.idle * 1.8, red * (0.29 + 0.685 * pedal));
        const double down = red * std::max(0.17 + 0.55 * pedal, brake > 0.1 ? 0.32 + 0.34 * brake : 0.0);
        // Some cars run out of pull before they reach `up`.
        flatT = pedal > 0.02 && brake < 0.05 && r > red * 0.8 && accel < 0.1 ? flatT + DT : 0;
        if (gear < top() && locked && pedal > 0.02 && (std::min(r, gearRpm(gear) * 1.06) > up || flatT > 0.5) && std::fabs(slip) < 0.25) shift(+1);
        else if (gear > 1 && gearRpm(gear - 1) < down) shift(-1);
    }

    // ---- the ECU: idle, limiter, two-step, anti-lag --------------------------------------
    // A cold engine catches a few cylinders at a time, flares up, then falls to a fast idle that
    // eases down as it warms. Engines with little room above idle flare less.
    void warmUp() {
        cold += ignition && catchT <= 0 ? -cold * DT / 3.5 : (1 - cold) * DT / 60;
        const double room = clampd((spec.redline / spec.idle - 2) / 7, 0.2, 1);
        catching = goal = 1;
        if (holdRpm) return;
        goal += 0.25 * room * cold;                                     // fast idle
        if (startT < 0) return;
        if (catchT <= 0) startT += DT;
        const double rise = 0.20, t = startT - rise - 0.25;
        catching = smooth01(startT / rise);
        goal += (0.45 + 0.95 * cold) * room * (t > 0 ? std::exp(-t / 0.80) : 1);
        goal = 0.8 + (goal - 0.8) * catching;
        if (startT > 5) startT = -1;
    }
    void controls() {
        warmUp();
        const double r = rpm(), red = spec.revLimit;
        const bool diesel = spec.diesel > 0;
        thrLP += (want > thrLP ? kOpen : kClose) * (want - thrLP);

        // Idle governor: bleeds in just enough air (diesel: fuel) to keep the engine turning.
        const double err = clampd((spec.idle * goal - r) / spec.idle, -1, 1);
        rateLP += ((r - lastRpm) / (DT * spec.idle) - rateLP) * DT * 12;    // idle speeds gained per second
        lastRpm = r;
        if (ignition && !holdRpm && r < spec.idle * 2.2 && thrLP < 0.03 && catchT <= 0 && !(gear > 0 && locked))
            idleTrim = clampd(idleTrim + clampd(err, -0.3, 0.4) * DT * (startT >= 0 ? 3 : 1) * (diesel ? 0.35 : 0.014), 0.0005, diesel ? 0.45 : 0.10);
        // A cold diesel gets a rich shot of fuel until it first reaches idle.
        if (starter > 0) firstFuel = diesel;
        if (firstFuel && r > spec.idle * 0.97) { firstFuel = false; idleTrim = std::max(idleTrim, 0.16); }
        if (diesel) { thr = clampd(std::max(thrLP, clampd(idleTrim + 0.30 * err, 0, 0.5)), 0, 1); idleAir = 0; }
        else        { thr = clampd(thrLP, 0, 1); idleAir = clampd(idleTrim + 0.012 * err - 0.002 * rateLP, 0, 0.14); }
        if (firstFuel) thr = std::max(thr, clampd(1.3 - 1.17 * r / spec.idle, 0.16, 0.7));      // full fuel first, eased down on the way to idle
        idleSpark = (r < spec.idle * 1.5 || settling) && thr < 0.05 ? clampd(1 + 2.5 * err, startT >= 0 ? 0.15 : 0.45, 1.25) : 1;

        // Anti-lag: with the foot off, the throttle stays cracked open and the spark comes far too late,
        // so the charge is still burning when it reaches the turbine.
        alsNow = spec.antiLag > 0 && spec.blow == BlowTurbo && ignition && !diesel && !holdRpm && want < 0.05
                 && r > std::max(spec.idle * 2.2, 0.34 * spec.redline) && gear > 0 && catchT <= 0;
        alsAir += ((alsNow ? 0.10 + 0.16 * spec.antiLag : 0) - alsAir) * DT * 30;
        plate = ignition ? std::min(1.0, plate + DT / 0.15) : 0;        // opening it in one step clicks
        thr *= plate; idleAir = (idleAir + alsAir) * plate;

        // Rev limiter: cuts spark (loud) or fuel (soft) until the revs have dropped a little.
        const double lim = twoStepNow ? std::min(spec.twoStepRpm, red) : red;
        if (limiting) { limitHold -= DT; if (!holdRpm && limitHold <= 0 && r < lim * (spec.softCut > 0 ? 0.97 : 0.982)) limiting = false; }
        else if (r > lim && !holdRpm) { limiting = true; limitHold = 0.012; }

        // Overrun: injected engines stop fuelling when you lift off, and ease it back in near idle.
        settling = starter > 0 || catchT > 0 || (settling && want < 0.02 && (warm < 1 || r > spec.idle * 1.5));
        overrun = !settling && !alsNow && want < 0.02 && thrLP < 0.08 && !diesel && r > spec.idle * (overrun ? 1.5 : 2.0);
        fuelCut = clampd(fuelCut + DT * (overrun ? 7.0 : (want > 0.02 || alsNow ? -40.0 : -4.0)), 0, 1);
        coasting = overrun || fuelCut > 0 ? coasting + DT : 0;
        if (catchT > 0) catchT -= DT;                                   // still cranking, not caught yet
        spark = ignition && !cutSpark && !limiting && catchT <= 0 && !seized;

        if (starter > 0) { starter -= DT; if (r > spec.idle * 0.7) starter = 0; }
        else if (ignition && !seized && !holdRpm && r < spec.idle * 0.35) {              // stalled: try twice, then give up
            if (stalls < 2) { starter = 2.0; ++stalls; } else ignition = false;
        }
        if (r > spec.idle * 0.9) stallOk += DT; else stallOk = 0;
        if (stallOk > 3) stalls = 0;

        const double hi = spec.camRpm;
        if (hi > 0 && camHigh != (r > hi * (camHigh ? 0.96 : 1.0))) pickCam(!camHigh);

        const double pull = clampd(exFlow / exFlowRef, 0, 1);
        heat += (pull - heat) * DT * 1.2;
        lastThr += (thrLP - lastThr) * DT * 9;
    }
    int stalls = 0; double stallOk = 0;

    // ---- every 32 steps: boost, heat, oil, wear ---------------------------------------------
    static double lerp(double a, double b, double t) { return a + (b - a) * t; }
    void raise(Stress s, double v) { stress[s] = std::max(stress[s], v); }

    void slow(double dt) {
        for (double& s : stress) s *= 1 - dt * 1.2;
        const double wind = std::max(vel, holdRpm ? fan : 0.0), n = rpm();
        airKgs += (std::max(0.0, airFlow) - airKgs) * dt * 25;
        load = clampd(airKgs / airRef, 0, 3);

        // Inlet: ram pressure from road speed, losses in the filter, heat soaked up under the hood.
        const double rho = spec.ambP / (RGAS * spec.ambT);
        ram = spec.ramEff * 0.5 * rho * vel * vel;
        const double x = airKgs / airRef;
        const double inlet = spec.ambP + ram - std::min(0.35 * spec.ambP, spec.inletLoss * x * x);
        const double under = spec.ambT + (12 + 0.45 * std::max(0.0, coolT - spec.ambT)) / (1 + wind / 9);
        inletT += (lerp(spec.ambT, under, spec.hotInlet) - inletT) * dt * 2;

        double pr = 1, hot = inletT;
        if (spec.blow == BlowTurbo) stepTurbo(dt, inlet, pr, hot);
        else if (spec.blow > 1)     stepBlower(inlet, pr, hot);
        else pBack = 0;
        if (manifoldGone) pr = std::min(pr, 1.08);

        // Intercooler: air cooled ones need airflow, water cooled ones slowly soak up heat.
        double eff = spec.icEff, sink = spec.ambT;
        if (spec.icWater > 0) { icT += ((hot - icT) * load * 0.035 - (icT - spec.ambT) * 0.05) * dt; sink = icT; }
        else eff *= 0.5 + 0.5 * std::min(1.0, wind / 22);
        chargeT += (hot - eff * (hot - sink) - chargeT) * dt * 12;

        const double tau = spec.blow == BlowTurbo ? 0.035 : 0.015;
        pIn += (inlet * pr - pIn) * std::min(1.0, dt / tau);
        boost = pIn - inlet;
        // Muffler and turbine hold the exhaust back.
        const double mex = airKgs * (1 + 1 / spec.afr);
        pBackAll = pBack + spec.backPressure * x * x;

        fuelling(dt);
        temperatures(dt, mex, wind);
        wearAndTear(dt, n);

        if (n2oNow) n2oLeft = std::max(0.0, n2oLeft - dt * spec.nitrousW / 74600 / 55);     // a bottle runs 55 s at 100 hp
        n2oNow = n2oOn && spec.nitrousW > 0 && n2oLeft > 0 && pedal > 0.9 && n > 2200 && spark && !shifting;
        knockLevel -= knockLevel * dt * 2.5;
        retard = std::max(0.0, retard - dt * 1.0);
        popFlash -= popFlash * dt * 14;
        igniteK -= igniteK * dt * 7;
    }
    double pBackAll = 0;

    // Turbo: the exhaust drives a turbine, the turbine drives a compressor, and the shaft between them
    // has to be spun up first. That is all turbo lag is. The wastegate lets exhaust past to hold boost.
    void stepTurbo(double dt, double inlet, double& pr, double& hot) {
        const double cnt = spec.turboCount, wMax = spec.turboRpm * RADS, W = turboW * wMax;
        const double m = airKgs / cnt / std::max(0.4, inlet / PATM), u = m / spec.turboFlow;
        const double T3 = std::min(1450.0, egt + igniteK);
        const double mt = std::max(0.0, airKgs) / cnt * (1 + 1 / spec.afr) * (1 - 0.92 * wg) + 1e-5;
        const double q = mt * std::sqrt(T3 / 1000) / spec.turbineK;
        const double prT = std::min(4.5, 1 + 0.9 * q * q + 0.35 * q);
        pBack = turboGone ? 0.4 * spec.ambP * load : (spec.ambP) * (prT - 1);
        if (turboGone) { turboW *= 1 - dt * 6; pr = 1 - 0.12 * std::min(1.5, load); return; }
        const double Pt = mt * 1150 * T3 * 0.68 * (1 - std::pow(prT, -0.25));
        // Past its choke flow a compressor stops making pressure, however fast it spins.
        const double rel = u / std::max(0.15, turboW), choke = clampd(1 - (rel - 1.0) * 2.2, 0.05, 1);
        pr = 1 + (spec.turboPR - 1) * turboW * turboW * choke;
        const double eta = std::max(0.42, spec.compEff * (1 - 1.1 * (rel - 0.58) * (rel - 0.58)));
        hot = inletT * (1 + (std::pow(pr, 0.286) - 1) / eta);
        const double Pc = std::max(0.004, m) * 1005 * (hot - inletT) * (surge > 0.01 ? 2.5 : 1);
        const double Pf = 0.012 * spec.turboFlow * 1.0e5 * turboW * turboW * (1 + 3 * wear[WTurbo]);
        turboW = clampd(turboW + (Pt * 0.96 - Pc - Pf) / (spec.turboJ * std::max(W, 0.05 * wMax) * wMax) * dt, 0.03, 1.6);

        const double target = twoStepNow ? spec.boostBar * 0.8 : spec.boostBar, e = (boost * 1e-5 - target);
        wgI = clampd(wgI + e * 6 * dt, 0, 1);
        wg = clampd(wgI + e * 5, 0, 1);

        // The throttle slams shut while the compressor still pushes: a valve lets the air out, or it surges.
        if (lastThr - thrLP > 0.35 && boost > 0.22e5 && bovT <= 0 && !alsNow) {
            const bool vent = spec.bov > 0;
            bovT = vent ? 0.55 : 0.95; bovPhase = 0;
            bovAmp = clampd(boost / 0.9e5, 0, 1.4) * (spec.bov == BovRecirc ? 0.35 : 1);
            if (vent) turboW *= 0.93;
            else { surge = 1; if (!muteExtras) wear[WTurbo] += 0.004 * bovAmp; }
        }
        surge -= surge * dt * 4;
    }
    // Belt driven: always on, never late, and paid for in crankshaft torque.
    void stepBlower(double inlet, double& pr, double& hot) {
        const double r = clampd(rpm() / spec.redline, 0, 1.3), open = smooth01(thr * 1.3);
        double b = spec.blowerBar;
        double eta = 0.74;
        if (spec.blow == BlowRoots)      { b *= clampd(0.55 + 1.6 * r, 0, 1) * (r > 0.8 ? 1 - 0.25 * (r - 0.8) : 1); eta = 0.56; }
        else if (spec.blow == BlowScrew) { b *= clampd(0.68 + 1.5 * r, 0, 1); eta = 0.72; }
        else                               b *= r * r;
        pr = 1 + b * 1e5 * open / inlet;
        hot = inletT * (1 + (std::pow(pr, 0.286) - 1) / eta);
        const double P = std::max(0.0, airKgs) * 1005 * (hot - inletT) + 900 * litres * r * r * r;
        beltTq += (P / std::max(omega, 60.0) / 0.94 - beltTq) * 0.05;
        pBack = 0;
    }
    double beltTq = 0;

    // The injectors and pump have a limit. Ask for more and the mixture goes lean, whatever the map says.
    void fuelling(double) {
        if (spec.diesel > 0) { lambdaNow = clampd(1.35 / std::max(0.25, thr), 1.35, 6); fuelUse = std::max(0.0, airKgs) / (spec.afr * lambdaNow); }
        else {
            const double rich = std::max(smooth01((pPlenum / spec.ambP - 0.72) / 0.22), smooth01((thr - 0.6) / 0.3));
            const double ask = lerp(1.0, spec.lambda, rich);
            const double need = airKgs / (spec.afr * ask) + (n2oNow ? spec.nitrousW / 0.42 / spec.lhv : 0);
            raise(SFuel, need / spec.fuelMax);
            lambdaNow = ask * std::max(1.0, need / spec.fuelMax);
            fuelUse = std::min(need, spec.fuelMax);
        }
    }

    void temperatures(double dt, double mex, double wind) {
        double Q = 0;
        for (auto& c : cyls) Q += c.fired;
        Q *= rpm() / 120;                                                   // watts of fuel burnt
        // Radiator: a fan at rest, the wind at speed. The thermostat opens at 82 C.
        const double airOn = 0.22 + std::min(1.2, wind / 28), stat = 0.03 + 0.97 * smooth01((coolT - 353) / 12);
        const double leak = gasketLeak ? 0.25 : 1;
        coolT += (0.27 * Q - spec.radiator * airOn * stat * leak * (coolT - spec.ambT)) / spec.heatCap * dt;
        const double r = rpm() / 1000;
        const double oilTo = coolT + (6 + 22 * load + 0.38 * r * r / std::max(1.0, litres / 3)) * (1 - 0.6 * spec.oilCool * std::min(1.0, 0.3 + wind / 25));
        oilT += (oilTo - oilT) * dt / 18;
        const double thin = clampd(1.12 - (oilT - 373) / 130, 0.25, 1.4);
        const double oilTarget = omega < 5 ? 0 : std::min(5.8, (0.5 + 1.25 * r) * spec.oilPump * thin) * (1 - 0.55 * wear[WBearing]);
        oilBar += (oilTarget - oilBar) * dt * 5;

        // Exhaust manifold: glows when a lot of hot gas goes through it.
        const double f = clampd(mex / airRef, 0, 1.8), gas = egt + 0.6 * igniteK;
        headerT += (0.30 * f * (gas - headerT) - 0.055 * (1 + wind / 22) * (headerT - spec.ambT)) * dt * (gas > headerT ? 1.6 : 1);
        clutchT += (std::fabs(clutchSlipW) / 2600 - (clutchT - spec.ambT) * 0.035) * dt;
    }

    // ---- wear and failure ------------------------------------------------------------------
    // A part held at exactly its limit lasts about a minute, at 120% a few seconds, and never less than two.
    // Below 88% it lasts for ever.
    double wearRate(double s) const { return s < 0.88 || muteExtras ? 0 : std::min(0.6, (std::exp((s - 1) * 12) - 0.237) / 45); }

    void broke(Fail f, int cyl, double value, double limit) { if (events.size() < 64) events.push_back({f, cyl, value, limit, rpm()}); }

    void wearAndTear(double dt, double n) {
        if (seized) { clatter -= clatter * dt * 1.6; return; }
        const double wSq = omega * omega, lam = crankR / spec.rodLen;
        const double inertiaF = spec.recipKg * crankR * wSq * (1 + lam);        // N, pulls the rod apart at the top of the exhaust stroke
        const double pull = inertiaF / spec.rodTension;
        raise(SRodPull, pull);
        const double hotHead = 1 + clampd((coolT - 385) / 45, 0, 2);
        double worstLoad = inertiaF, worstTq = 0;

        for (size_t i = 0; i < cyls.size(); ++i) {
            Cylinder& c = cyls[i];
            if (c.gone) continue;
            const int id = static_cast<int>(i);
            const double p = c.usualP - spec.ambP, push = std::max(0.0, p * pistonA - 0.85 * inertiaF);
            const double sPush = push / spec.rodBuckle, sPull = pull;
            worstLoad = std::max(worstLoad, push); worstTq = std::max(worstTq, 0.5 * p * pistonA * crankR);
            raise(SRodPush, sPush);
            c.wear[WRod] += dt * (wearRate(sPush / c.strong[WRod]) + wearRate(sPull / c.strong[WRod]));
            if (c.wear[WRod] >= 1) {
                const bool snap = sPull > sPush;
                broke(snap ? Fail::RodSnap : Fail::RodBuckle, id, snap ? inertiaF : push, snap ? spec.rodTension : spec.rodBuckle);
                throwRod(c); return;
            }

            // Piston crown: heat goes up with fuel burnt per area, more when lean, much more when knocking.
            const double q = c.fired * n / 120 / pistonA;
            const double mix = spec.diesel > 0 ? 0.85 : 1.42 - 3.3 * clampd(1 - lambdaNow, 0, 0.3) + clampd((lambdaNow - 1.12) * -2, -0.5, 0);
            const double to = coolT + 0.0415 * std::sqrt(q) * mix * (1 + 0.7 * c.knock);
            c.crownT += (to - c.crownT) * dt / 1.6;
            const double sT = (c.crownT - 360) / (spec.pistonT - 360), sP = p * (1 + 0.2 * c.knock) / spec.pistonP;
            raise(SPistonT, sT); raise(SPistonP, sP);
            const double a = wearRate(sT / c.strong[WPiston]), b = wearRate(sP / c.strong[WPiston]);
            c.wear[WPiston] += dt * (a + b);
            if (c.wear[WPiston] >= 1 && c.leak < 1e-5) {
                const bool melt = sT > sP;
                broke(melt ? Fail::PistonMelt : Fail::PistonCrack, id, melt ? c.crownT : p, melt ? spec.pistonT : spec.pistonP);
                c.leak += melt ? 1.6e-4 : 0.5e-4; clunk = 20; clatter = std::max(clatter, 0.35);
            }

            const double sG = p * (1 + 0.35 * c.knock) * hotHead / spec.gasketP;
            raise(SGasket, sG);
            c.wear[WGasket] += dt * wearRate(sG / c.strong[WGasket]);
            if (c.wear[WGasket] >= 1 && !gasketLeak) {
                broke(Fail::Gasket, id, p * hotHead, spec.gasketP);
                gasketLeak = true; c.leak += 0.22e-4;
                if (i + 1 < cyls.size() && cyls[i + 1].s.bank == c.s.bank) cyls[i + 1].leak += 0.18e-4;
            }
            raise(SBlock, p / spec.blockP);

            // Float: the spring can't push the valve shut in time. Bounce hurts it, meeting the piston bends it.
            const double over = n / spec.floatRpm, sV = std::max(over, 0.94 * egt / spec.valveT);
            raise(SValve, sV);
            c.hang = clampd((over - 1) * 6, 0, 1) * 85 * (0.4 + 0.6 * rng.uni());
            if (over > 1 && !muteExtras) c.wear[WValve] += dt * (over - 1) * (spec.interference > 0 && over > 1.05 ? 9 : 0.5);
            c.wear[WValve] += dt * wearRate(egt / spec.valveT);
            if (c.wear[WValve] >= 1 && !c.bent) {
                const bool hit = over > 1;
                broke(hit ? Fail::ValveBent : Fail::ValveBurnt, id, hit ? n : egt, hit ? spec.floatRpm : spec.valveT);
                c.bent = true; clunk = 26; clatter = std::max(clatter, hit ? 0.5 : 0.1);
            }
            c.knock -= c.knock * dt * 3;
        }

        auto wearAll = [&](AllWear w, Fail f, double s, double value, double limit) {
            if (wear[w] >= 1) return false;
            wear[w] += dt * wearRate(s);
            if (wear[w] < 1) return false;
            wear[w] = 1; broke(f, -1, value, limit);
            return true;
        };
        // Oil film: needs about 0.65 bar per 1000 rpm to carry its rated load.
        const double film = clampd(oilBar / (0.65 * n / 1000 + 0.1), 0.15, 1.15);
        const double sB = omega < 20 ? 0 : worstLoad / (spec.bearingN * film);
        raise(SBearing, sB);
        if (wearAll(WBearing, Fail::Bearing, sB, worstLoad, spec.bearingN * film)) seize(1.2);
        const double sC = worstTq / spec.crankTq + 2.5 * std::max(0.0, n / spec.crankRpm - 1);
        raise(SCrank, sC);
        if (wearAll(WCrank, Fail::Crank, sC, worstTq, spec.crankTq)) { seize(6); clunk = 60; }
        if (wearAll(WBlock, Fail::Block, stress[SBlock], stress[SBlock] * spec.blockP, spec.blockP)) { blockGone = true; seize(4); clunk = 60; }

        if (spec.blow == BlowTurbo) {
            const double sT = std::max(turboW, egt + 0.5 * igniteK > 1330 ? 0.9 + (egt + 0.5 * igniteK - 1330) / 700 : 0);
            raise(STurbo, sT / 1.04);
            if (wearAll(WTurbo, Fail::Turbo, sT / 1.04, turboW * spec.turboRpm, spec.turboRpm)) { turboGone = true; clunk = 30; bovT = 0; }
        }
        if (spec.blow > 0) {
            const double g = std::max(0.0, pPlenum - spec.ambP); raise(SManifold, g / spec.manifoldP);
            if (wearAll(WManifold, Fail::Manifold, g / spec.manifoldP, g, spec.manifoldP)) { manifoldGone = true; clunk = 40; }
        }
        const double sE = (headerT - 300) / (spec.exManT - 300) + (alsNow ? 0.05 * spec.antiLag : 0);
        raise(SExMan, sE);
        if (wearAll(WExMan, Fail::ExManifold, sE, headerT, spec.exManT)) { exManGone = true; clunk = 12; }
        if (coolT > 408 && !muteExtras) { wear[WBearing] = std::min(1.0, wear[WBearing] + dt * (coolT - 408) / 250); if (wear[WBearing] >= 1 && !seized) { broke(Fail::Overheat, -1, coolT, 408); seize(1.5); } }
        if (clutchT > 620 && !muteExtras && wear[WClutch] < 1) {
            wear[WClutch] = std::min(1.0, wear[WClutch] + dt * (clutchT - 620) / 900);
            if (wear[WClutch] >= 1) { clutchGone = true; broke(Fail::Clutch, -1, clutchT, 620); }
        }
        if (wearAll(WGearbox, Fail::Gearbox, std::fabs(shaftT) * (gear > 0 ? 1 : 0) / spec.gearboxTq, std::fabs(shaftT), spec.gearboxTq)) {
            gearboxGone = true; gear = shiftTo = 0; shifting = false; locked = false; clunk = 45;
        }
        clatter -= clatter * dt * 0.02;
    }
    bool gasketLeak = false;
    void seize(double hard) { seized = true; seizeTq = hard; holdRpm = false; ignition = false; starter = 0; }
    void throwRod(Cylinder& c) {
        c.wear[WRod] = 1; c.gone = true; blockGone = true;
        clunk = 80; clatter = 1.6;
        seize(1.4);
    }

    // ---- combustion ------------------------------------------------------------
    // Power from a mixture: best a little rich, falling fast on the lean side.
    static double mixPower(double l) {
        const double r = 1 - l;
        return l < 1 ? 1 + 0.35 * r - 1.9 * r * r : clampd(1 / l - 0.35 * (l - 1), 0.2, 1);
    }

    // Called once per cycle: decides how much heat this charge will release and when.
    void armCombustion(Cylinder& c) {
        c.showP = c.peakP; c.usualP += 0.15 * (c.peakP - c.usualP); c.peakP = c.P; c.fired = c.Q * c.xb; c.ki = 0;
        const double n = clampd(rpm() / spec.redline, 0, 1.2);
        const double share = clampd(c.mf / std::max(c.m, 1e-9), 0, 1), residual = 1 - share;
        double eff = 1, late = 0;
        c.burning = false; c.Q = 0; c.xb = 0;

        if (spec.diesel > 0) {
            const double tdcT = portT * std::pow(spec.compression, 0.34) + (startT >= 0 ? 45 : 0);   // squeezing heats it, glow plugs help
            if (!ignition || limiting || cutSpark || catchT > 0 || tdcT < 720) return;    // too cold to light itself
            const double full = c.mf * spec.lhv / (spec.afr * 1.35) * 0.92;
            c.Q = std::min(full * std::min(1.0, thr), spec.fuelMax * 120 / std::max(rpm(), 300.0) / cyls.size() * spec.lhv * 0.9)
                  * (1 + spec.burnVar * rng.gauss()) * c.trim;
            c.burnStart = -3 - 7 * n - spec.spark; c.burnDur = 62 + 25 * std::max(0.0, rpm() / 4500 - 1);
            c.burning = c.Q > 0;
            c.mf *= 1 - 0.9 * clampd(c.Q / std::max(full, 1e-9), 0, 1);      // oxygen used up
            return;
        }
        // Exhaust gas left in the cylinder slows and sometimes kills the burn -> lumpy idle.
        const double dil = clampd((residual - 0.16) / 0.40, 0, 1);
        // Combustion is steadier at full load than at idle, but no two burns are alike.
        const double steady = 1 - 0.65 * clampd(pPlenum / PATM, 0, 1), luck = clampd(rng.gauss(), -2.5, 2.5), least = 1 - 0.7 * loose;
        const double lean = clampd((lambdaNow - 1.22) * 3, 0, 1) + clampd((0.66 - lambdaNow) * 5, 0, 1);
        eff = 1 - 0.45 * dil + (std::max(0.09 * least * (0.3 + 0.7 * steady), spec.burnVar * steady * 1.4) + 0.16 * dil + 0.10 * cold) * luck;
        bool cough = false;                                              // a cold misfire, too weak to pop
        const bool fire = spark && !(rng.uni() < (dil - 0.62) * 0.9) && !(rng.uni() < tcCut * 0.5) && !(rng.uni() < lean)
                          && !(cough = startT >= 0 && rng.uni() < 0.55 * (1 - catching) + 0.05 * cold);
        Bank& bank = banks[c.s.bank];

        if (alsNow || (twoStepNow && rpm() > spec.twoStepRpm * 0.9)) {
            // Some charges go out unlit, the rest are lit so late that they burn in the manifold.
            const double lvl = alsNow ? spec.antiLag / 2 : 0.35;
            if (rng.uni() < 0.10 + 0.25 * lvl) { bank.fuel += c.mf * 0.9; return; }
            late = 40 + 18 * lvl + 10 * rng.uni(); eff *= 0.9;
        } else if (fire && fuelCut > 0) {
            // For a second after lifting, a crackle tune fires a few cylinders very late, straight into the exhaust.
            const double crackle = spec.crackle * std::max(0.0, 1 - coasting);
            if (rng.uni() < crackle * 0.45 * fuelCut) { late = 48 + 25 * rng.uni(); eff *= 0.95; }
            else if (rng.uni() < fuelCut) { bank.fuel += c.mf * crackle * 0.6; return; }
        }
        if (!fire) {                                                     // unburnt mixture leaves, unless the fuel was cut as well
            const bool dry = limiting && spec.softCut > 0 && !twoStepNow;
            if (!dry && ignition && (startT < 0 || (startT > 0 && thrLP > 0.05 && !cough))) bank.fuel += c.mf * (0.25 + 0.6 * spec.crackle);
            return;
        }
        c.Q = c.mf * spec.lhv / (spec.afr + 1) * 0.83 * mixPower(lambdaNow) * clampd(eff, 0.1, 1.25) * c.trim * idleSpark;
        if (n2oNow) c.Q += spec.nitrousW / 0.42 / (cyls.size() * rpm() / 120);
        double adv = 9 + 17 * std::min(1.0, n) + 6 * (1 - clampd(pPlenum / PATM, 0, 1)) - 6 * dil
                     - 6 * clampd(boost * 1e-5, 0, 2.5) + spec.spark - retard;
        // Dense, tightly squeezed charges burn faster, so any sane map starts them later.
        sparkNow += (adv - late - sparkNow) * 0.1;
        c.burnStart = -adv + late - 7 * least * luck * steady;                          // a weak burn is also a late one
        c.burnDur = spec.burnDur * (1 + 0.55 * dil) * (1 + 0.08 * steady * rng.gauss()) * (n2oNow ? 0.88 : 1);
        c.burning = true;
        c.mf *= 0.02;                                                    // burnt: no longer fresh mixture
    }

    double burnHeat(Cylinder& c, double ph) {                            // ph: -360..360 around TDC
        if (!c.burning || ph < c.burnStart) return 0;
        const double u = (ph - c.burnStart) / c.burnDur;
        double x;
        if (u >= 1) { x = 1; c.burning = false; }
        else {
            x = 1 - std::exp(-6 * u * u * u);
            if (spec.diesel > 0) {                                       // premixed "clack", then the slow burn
                const double p = clampd(u / 0.085, 0, 1), part = 0.34 - 0.20 * thr;
                x = part * p * p * (3 - 2 * p) + (1 - part) * (1 - std::exp(-4.6 * u));
            }
        }
        const double dq = c.Q * std::max(0.0, x - c.xb);
        c.xb = std::max(c.xb, x);
        return dq;
    }

    // Knock: the last of the charge, squeezed and heated by the part already burning, can light itself.
    // Douaud and Eyzat's ignition delay, summed up from valve closing (the Livengood-Wu integral).
    void endGas(Cylinder& c, double ph, double dt) {
        if (c.ki >= 1 || c.xb > 0.94) return;
        const double p = c.P / PATM, Tu = c.Tivc * std::pow(std::max(1.0, c.P / c.Pivc), 0.248);
        const double tau = 0.0310 * octaneK * std::pow(p, -1.7) * std::exp(3800 / Tu) * (1 + 1.6 * clampd(1 - lambdaNow, 0, 0.3));
        c.ki += dt / tau;
        if (c.ki < 1 || ph > 45) return;
        const double hit = clampd((1 - c.xb) * (0.35 + p / 90), 0, 1.5) * clampd((c.xb < 0.02 ? 1.4 : 1), 0, 2);
        if (hit < 0.06) return;
        c.knock = std::min(1.6, c.knock + 0.45 * hit); knockLevel = std::min(1.5, knockLevel + 0.25 * hit);
        pingEnv = std::min(3.0, pingEnv + 2.2 * hit);
        // Shock waves chip at the ring lands.
        if (!muteExtras) c.wear[WPiston] += 0.0011 * hit * hit / spec.pistonTough;
        if (spec.knockCtl > 0) retard = std::min(12.0, retard + 2.2 * hit + 0.4);
    }
    double octaneK = 1;

    // Compression, expansion, heat release, wall losses, crank torque.
    void compress(Cylinder& c, double Vn, double ph, double dTheta, double& torque, double& knock) {
        const double P0 = c.P, r = (Vn - c.V) / Vn;
        c.P *= 1 - GAM * r + 0.5 * GAM * (GAM - 1) * r * r;
        double dq = burnHeat(c, ph);
        c.T = c.P * Vn / (c.m * RGAS);
        const double hA = 1500 * pistonA * (0.25 + c.P * 4e-7) * (0.5 + omega * 1.1e-3);
        dq -= hA * (c.T - 460) * DT * 2.2;
        c.P += (GAM - 1) * dq / Vn;
        if (c.P < 3000) c.P = 3000;
        if (c.P > c.peakP) c.peakP = c.P;
        if (dTheta > 1e-7) torque += (0.5 * (P0 + c.P) - spec.ambP) * (Vn - c.V) / dTheta;
        knock += c.P - P0;
        c.V = Vn;
    }

    void exhaustFlow(Cylinder& c, Header& h, double A) {
        if (A <= 1e-9) { c.Ux = 0; return; }
        double Up;
        const double Pp = spec.ambP + pBackAll + 2 * h.pipe.outB + h.pipe.Z * (h.Ulast - c.Ux);
        const double md = valveFlow(c.P, c.T, c.V, Pp, 850, h.pipe.Z, A, Up);
        moveMass(c, md, 850, 0);
        Up *= (1 + 0.04 * rush * spec.exNoise * rng.bi());        // turbulent jet at the valve
        c.Ux = Up; h.U += Up;
        exFlow += std::max(0.0, md) * DT * 6;
    }

    // Move mass across a cylinder boundary (md > 0 leaves). share: how much of the incoming gas can burn.
    void moveMass(Cylinder& c, double md, double Tin, double share) {
        const double dm = md * DT;
        if (dm >= 0) {
            const double f = std::min(0.5, dm / c.m);
            c.P -= GAM * RGAS * c.T * dm / c.V;
            c.m *= 1 - f; c.mf = std::min(c.mf * (1 - f), c.m * 0.97);
        } else {
            c.P -= GAM * RGAS * Tin * dm / c.V;
            c.m -= dm; c.mf -= dm * share;
        }
        c.P = std::max(c.P, 3000.0);
        c.T = c.P * c.V / (c.m * RGAS);
    }

    void stepCylinder(Cylinder& c, int i, double dTheta, double& torque, double& knock, double& runnerFlow) {
        double a = thetaDeg - c.s.fireDeg;                               // 0..720, 0 = firing TDC
        if (a < 0) a += 720;
        const double ph = a > 360 ? a - 720 : a;
        if (c.gone) {                                                    // a hole where a piston was
            c.runner.arrive(1.0); finishRunner(c, 0, runnerFlow); c.Ux = 0; c.fired = 0;
            c.lastPh = ph; return;
        }
        if (c.lastPh < -75 && ph >= -75) armCombustion(c);
        const double hang = c.hang, ivc = cIvc + hang, evc = cEvc + hang * 0.5;
        if (c.lastPh < ivc - 720 && ph >= ivc - 720) {
            c.Pivc = c.P; c.Tivc = c.T;
            octaneK = std::pow(spec.octane / 100, 3.402);
        }
        if (spec.diesel <= 0 && ph > -45 && ph < 50 && c.Q > 0 && (++kiSkip & 3) == 0) endGas(c, ph, DT * 4);
        valveTicks(c, a);
        if (wear[WBearing] > 0.35 && c.lastPh < 12 && ph >= 12) clunk = std::max(clunk, 5 * (wear[WBearing] - 0.3) * (0.5 + thr) * (0.7 + 0.5 * rng.uni()));   // rod knock
        c.lastPh = ph;

        const double cosA = cosT * c.cosF + sinT * c.sinF, sinA = sinT * c.cosF - cosT * c.sinF;
        compress(c, volume(cosA, sinA), ph, dTheta, torque, knock);
        const double Ae = Aex * std::max(opening(a, cEvo, evc), c.bent ? 0.16 : 0.0);
        if (a >= cEvo && a < cEvo + 25 && !c.bent) {                     // blowdown: what the exhaust gets to feel
            const double out = c.T * std::pow(std::max(1.0, c.P / (spec.ambP + pBackAll)), -0.20);
            egt += (std::min(1500.0, out) - egt) * DT * 40 * clampd(omega / 100, 0.1, 3) / std::sqrt(static_cast<double>(cyls.size()));
        }
        exhaustFlow(c, headers[i], Ae);
        if (c.leak > 0) {                                                // past the rings, or through the gasket
            const double d = c.P - spec.ambP, f = std::min(1.0, std::fabs(d) / spec.ambP);
            const double md = 0.65 * c.leak * std::max(c.P, spec.ambP) / std::sqrt(RGAS * c.T) * std::sqrt(f) * (d > 0 ? 1 : -0.4);
            moveMass(c, md, 320, 0); hissP += std::max(0.0, md);
        }

        c.runner.arrive(1.0);
        double Up = 0;
        const double Aiv = Ain * opening(a, cIvo, ivc);
        if (Aiv > 1e-9) {
            const double Pp = PATM + 2 * c.runner.outB;
            const double md = valveFlow(c.P, c.T, c.V, Pp, portT, c.runner.Z, Aiv, Up);
            intakeMass(c, md);
        }
        finishRunner(c, Up, runnerFlow);
    }
    int kiSkip = 0;
    double portT = 315;                                                  // charge temperature at the valve, see stepIntake()

    void intakeMass(Cylinder& c, double md) {
        if (md >= 0) { c.back += md * DT * (1 - c.mf / c.m); moveMass(c, md, portT, 1); }
        else {
            const double in = -md * DT, burnt = std::min(c.back, in), share = burnt / std::max(1e-12, in);    // re-breathes its own exhaust first
            c.back -= burnt;
            moveMass(c, md, portT + 250 * share, 1 - share);
        }
    }
    void finishRunner(Cylinder& c, double Up, double& runnerFlow) {
        const double plen = pPlenum - PATM;
        const double inF = c.runner.outB + c.runner.Z * Up, inB = plen - c.runner.outF;
        runnerFlow += (c.runner.outF - inB) * c.runner.Y;
        c.runner.send(inF, inB);
    }

    // ---- intake manifold, throttle and air inlet -------------------------------------
    void stepIntake(double runnerFlow, double& in) {
        duct.arrive(1.0);
        // The port warms the charge, and evaporating fuel cools it.
        portT = chargeT + 0.12 * std::max(0.0, coolT - chargeT) - spec.latent * std::min(1.4, 1 / std::max(0.6, lambdaNow)) - (n2oNow ? 14 : 0);
        // The duct's engine end is at the throttle, its far end is the open inlet.
        const double open = spec.diesel > 0 ? 1.0 : std::min(1.0, 0.0004 + idleAir + std::pow(thr, 1.7));
        double Ud = 0;
        const double Po = pIn + 2 * duct.outB;
        const double md = valveFlow(pPlenum, portT, Vpl, Po, portT, duct.Z, Athr * open, Ud);
        const double Pup = std::max(1e-3, md >= 0 ? pPlenum : Po);
        pPlenum += 1.4 * DT / Vpl * (runnerFlow * pPlenum - md * RGAS * portT);
        if (omega < 5) pPlenum += (spec.ambP - pPlenum) * DT * 3;
        pPlenum = clampd(pPlenum, 0.10 * PATM, 7 * PATM);
        airFlow += 0.02 * (-md - airFlow);
        (void)Pup;

        inNoise.a = inDull + (inBright - inDull) * rush;
        const double hiss = inNoise.lp(rng.bi()) * std::fabs(Ud) * duct.Z * 0.05 * rush;
        const double back = -ductTip.lp(duct.outF) * 0.96;
        const double inside = muteExtras ? 0 : ease * (1 - loose);          // levels are set with the plain hiss
        in = duct.outF + back + hiss * (1 - inside);
        duct.send(duct.outB + duct.Z * Ud + hiss * inside, back);
    }

    // ---- exhaust system ----------------------------------------------------------------
    void stepExhaust(double& exL, double& exR) {
        exL = exR = 0;
        exFlow -= exFlow * DT * 6;
        const bool diesel = spec.diesel > 0;
        // 0 with no flow, 1 from about 70% of the redline at full load.
        fresh = diesel ? 0 : starter > 0 || catchT > 0 ? 1 : std::max(0.0, fresh - DT / 1.5);
        const double pull = clampd(exFlow / rushRef, 0, 1), ld = inCabin ? 1 : std::max(pull, fresh);
        loose += (spec.bare * clampd(2 * pull - 1, 0, 1) - loose) * DT / 0.4;
        // A diesel knocks and hisses in full, except rolling along with little gas.
        ease = !diesel ? 1 - fresh : inCabin ? 0 : clampd(vel / 5, 0, 1) * clampd(2 - 2 * ld, 0, 1);
        // Turbulence grows faster than the flow and gets brighter with it. Some is always left,
        // but it takes 2 s to build up after a start.
        warm = starter > 0 || catchT > 0 ? 0 : std::min(1.0, warm + DT / 2);
        const double least = 0.20 + 0.24 * warm;
        calm += (least + (1 - least) * ld * ld - calm) * DT / 0.15;
        rush = ld + ease * (calm - ld);
        air += ((catchT > 0 ? 0.3 : 1) - air) * DT * 20;                         // only a little air moves before the first burn
        rush *= air;
        const double bright = exDull + (exBright - exDull) * rush;
        // An open pipe end sends the lowest notes back in. The faster the gas, the more of them escape.
        const double held = (0.12 - 0.064 * ease) * (1 - ld), burble = 1 + ease * (1 - ld) * (1 - ld);      // burble: the pulses stand out more at low load
        for (auto& b : banks) {                                            // headers meet at the collector
            Pipe& p0 = b.pipes[0];
            double num = p0.Y * p0.outB, den = p0.Y;
            for (int h : b.heads) { num += headers[h].pipe.Y * headers[h].pipe.outF; den += headers[h].pipe.Y; }
            b.pj = (2 * num + afterfire(b)) / den;
        }
        const size_t np = banks[0].pipes.size();
        for (auto& b : banks) for (int h : b.heads) {
            Header& H = headers[h];
            H.pipe.send(H.pipe.outB + H.pipe.Z * H.U, b.pj - H.pipe.outF);
            H.Ulast = H.U;
        }
        for (auto& b : banks) b.fIn = b.pj - b.pipes[0].outB;

        for (size_t k = 0; k < np; ++k) {
            if (k + 1 < np) {
                double avg = 0;
                for (auto& b : banks) {
                    Pipe &p = b.pipes[k], &q = b.pipes[k + 1];
                    b.pj = 2 * (p.Y * p.outF + q.Y * q.outB) / (p.Y + q.Y);
                    avg += b.pj;
                }
                avg /= static_cast<double>(banks.size());
                const double mix = static_cast<int>(k) == static_cast<int>(spec.crossAfter) ? spec.crossMix : 0;
                for (auto& b : banks) {
                    Pipe &p = b.pipes[k], &q = b.pipes[k + 1];
                    const double pj = b.pj + mix * (avg - b.pj);
                    const double nextIn = pj - q.outB;
                    p.send(b.fIn, pj - p.outF);
                    b.fIn = nextIn;
                }
            } else {
                for (auto& b : banks) {                                    // the tailpipe tip
                    Pipe& p = b.pipes[k];
                    const double low = b.tip.lp(p.outF), back = -low * 0.88;
                    double rad = (p.outF - low) * burble + (0.12 - held) * low;
                    const double flow = std::fabs(p.outF - back);
                    b.flow += (flow - b.flow) * DT * 6;
                    const double gust = 0.8 * ease * (1 - ld), puff = 1 - gust + gust * std::min(flow / (b.flow + 1e-9), 4.0);   // at low load it hisses in puffs
                    b.n1.a = bright;
                    double nz = b.n1.lp(rng.bi()); nz -= b.n2.lp(nz);
                    nz *= flow * puff * 0.022 * rush * spec.exNoise;
                    const double inside = muteExtras ? 0 : ease * (1 - loose);
                    rad += nz * (1 - inside); b.fIn += nz * inside / burble;      // hiss from inside the tailpipe takes on its sound
                    p.send(b.fIn, back);
                    rad = b.air.lp(rad);
                    exL += rad * b.panL; exR += rad * b.panR;
                }
            }
        }
    }

    // Unburnt mixture lighting up in the hot exhaust: the pops and bangs.
    double afterfire(Bank& b) {
        const bool wild = alsNow || twoStepNow;                              // the ECU is doing it on purpose
        b.fuel -= b.fuel * DT * (1.6 + 40 * spec.catalyst * (wild ? 0.2 : 1));
        if (b.popEnv < 0.02 && !muteExtras) {
            const double unit = Vd * 1.2;
            const double f = b.fuel / unit;
            if (f > 0.15 && heat > (wild ? 0.03 : 0.12) && rng.uni() < DT * std::min(f, 6.0) * 7.0 * (0.15 + spec.crackle + (wild ? 1.2 : 0))) {
                b.popAmp = std::min(f, 4.0) * (0.25 + rng.uni()) * unit * 55000;
                b.popEnv = b.popTail = 1; b.popRise = 0; b.popTau = 0.0010 + 0.0022 * rng.uni();
                igniteK = std::min(420.0, igniteK + 120 * std::min(f, 2.0));     // it pushes the turbine along, and heats it
                popFlash = std::min(1.5, popFlash + 0.35 * std::min(f, 3.0));
                b.fuel *= 0.35;
            }
        }
        if (b.popTail <= 1e-4) return 0;
        b.popEnv  -= b.popEnv * DT / b.popTau;
        b.popTail -= b.popTail * DT / (b.popTau * 4);
        b.popRise += (1 - b.popRise) * DT / 0.00012;
        // The burning pocket swells, then shrinks again as it cools: a crack, not a thud.
        // Limited so it never exceeds a strong blowdown pulse.
        const double swell = (b.popEnv - 0.25 * b.popTail) * b.popRise;
        return clampd(b.popAmp * 1.25 * swell, -0.25, wild ? 0.85 : 0.60) * (1 + 0.5 * rng.bi()) * (0.25 + 0.75 * warm) * clampd(rpm() / spec.idle - 1, 0.3, 1);     // softer right after a start and near idle
    }

    // ---- crankshaft, clutch, gearbox, car -----------------------------------------------
    double ratio(int g) const { return g <= 0 || g > top() ? 0 : spec.gears[g - 1] * spec.finalDrive / spec.tyreR; }   // rad of crank per metre
    void stepCrank(double gasTorque) {
        const double n = rpm() / 6500, vol = litres * 1e-3;
        const double speed = 2 * spec.stroke * rpm() / 60 / 18;                       // piston speed against 18 m/s
        const double fmep = (0.55 + 0.30 * n + 0.62 * speed * speed) * 1e5 * spec.friction * (1 + 0.5 * cold + 2.5 * std::max(0.0, wear[WBearing] - 0.5));
        const double drag = fmep * vol / (4 * PI) + (spec.blow > 1 ? beltTq : 0);
        double T = gasTorque - (omega > 0.5 ? drag : drag * omega * 2);
        if (seized) T -= seizeTq * peakTorque * (1 + 0.8 * rng.uni());

        if (cranking()) T += std::max(0.0, starterFree() - omega) * peakTorque * (0.09 - 0.022 * cold) / motor.turn;
        torqueLP += (T - torqueLP) * DT * 14;
        showT += (T - showT) * DT * 5;

        const double pull = clutchTorque();
        stepCar(pull * ratio(gear) * 0.92);
        if (holdRpm) { if (dynoRate > 0) omega = omega < dynoTo ? std::min(dynoTo, omega + dynoRate * DT) : std::max(dynoTo, omega - dynoRate * DT); }
        else omega = std::max(0.0, omega + (T - pull) / spec.inertia * DT);
    }

    // The clutch is a friction plate in series with a springy driveline. It locks once both
    // sides turn together, and slips when asked for more torque than it is clamped for.
    double clutchTorque() {
        clutchSlipW = 0;
        if (gear == 0) { twist = shaftT = 0; locked = false; return 0; }
        const double idleW = spec.idle * RADS, redW = spec.redline * RADS;
        const double wg = wheel * ratio(gear), d = omega - wg;
        double engage = bite * (1 - smooth01(clutchPedal * 1.15));
        if (locked && !shifting && (wg < idleW * 0.90 || (pedal < 0.03 && wg < idleW * 1.12)) && !seized) locked = false;
        if (!locked) {                                                    // pulling away: hold the revs up and let it slip
            const double lift = std::pow(pedal, 1.3);
            const double bitePoint = idleW * 1.42 * (1 - lift) + (idleW + 0.34 * (redW - idleW)) * lift;
            engage *= twoStepNow ? 0 : smooth01((omega - 0.82 * bitePoint) / (0.55 * bitePoint));
            if (std::fabs(d) < 0.012 * redW && wg > idleW * 1.15 && bite > 0.9 && clutchPedal < 0.1) locked = true;
        }
        const double fade = clutchGone ? 0.08 : 1 - 0.5 * clampd((clutchT - 520) / 250, 0, 1);
        const double cap = spec.clutchTq * fade * engage * std::sqrt(engage);
        if (cap < 1e-6) { twist = shaftT = 0; return 0; }
        const double wn = 2 * PI * (3.6 + 0.9 * gear), K = spec.inertia * wn * wn, C = 2 * 0.24 * spec.inertia * wn;
        twist += d * DT;
        double Ts = K * twist + C * d;
        if (std::fabs(Ts) > cap) { Ts = Ts > 0 ? cap : -cap; twist = (Ts - C * d) / K; clutchSlipW = Ts * d; }
        shaftT = Ts;
        return Ts;
    }

    // Driven wheels and car are separate, joined by tyre grip, so the wheels can spin or lock.
    void stepCar(double drive) {
        const double m = spec.mass, mw = m * 0.05;
        slip = (wheel - vel) / std::max(1.5, std::max(wheel, vel));
        // Weight moves to the back under power: good for rear drive, bad for front drive.
        const double lean = clampd(accel / 9.81, -1, 2) * 0.20;
        const double share = spec.drive > 1.5 ? 1.0 : spec.drive > 0.5 ? clampd(0.52 + lean, 0.3, 1) : clampd(0.61 - lean, 0.2, 0.9);
        tyreF = m * 9.81 * spec.grip * share * std::sin(1.5 * std::atan(8.5 * slip));
        const double stop = brake * std::min(11.0, spec.grip * 10.5) * m;
        const double rho = spec.ambP / (RGAS * spec.ambT);
        const double before = vel;
        wheel += DT / mw * (drive - tyreF - 0.35 * stop * clampd(wheel * 8, 0, 1));
        vel   += DT / m * (tyreF - 0.65 * stop * clampd(vel * 8, 0, 1) - 0.013 * 9.81 * m * clampd(vel * 4, 0, 1) - 0.5 * rho * spec.cda * vel * vel);
        if (wheel < 0) wheel = 0;
        if (vel < 0) vel = 0;
        distance += vel * DT;
        accel += ((vel - before) / DT - accel) * DT * 12;                  // smoothed for the g-meter
    }

    // ---- valve train, block, starter, gears -----------------------------------------------
    void valveTicks(Cylinder& c, double a) {
        const double prev = c.lastPh < 0 ? c.lastPh + 720 : c.lastPh;
        const double n = 0.25 + rpm() / spec.redline, loud = (spec.diesel > 0 ? n * n : n * (1 + 0.2 * n)) * (1 + 0.05 * c.hang + (c.bent ? 2.5 : 0));
        if (prev < cIvc && a >= cIvc) tick += loud * (0.7 + 0.5 * rng.uni());
        if (prev < cEvc && a >= cEvc && prev > 90) tick += loud * (0.5 + 0.5 * rng.uni());
        // Forged pistons need room to grow, so they rock in the bore until they are warm.
        if (spec.slap > 0 && prev > 700 && a < 40) tick += spec.slap * clampd((c.crownT < 480 ? 480 - c.crownT : 0) / 90, 0, 1.4) * (0.8 + 0.6 * rng.uni());
    }
    void stepMechanical(double knock, double& mech) {
        const double k = knockHp.hp(knock) * 2.2e-4;
        clunk -= clunk * DT * 420;
        if (clatter > 0.02 && omega > 2 && rng.uni() < DT * omega * (0.4 + clatter)) clunk = std::max(clunk, clatter * (8 + 30 * rng.uni()));   // loose metal
        // A diesel knocks almost as hard at idle as under load, and the whole block rings with it.
        double low = 1, knocks = k, ring = 0;
        if (spec.diesel > 0) {
            const double topR = 0.7 * spec.redline;
            low = 1 + (std::max(1.0, topR / std::max(rpm(), 0.9 * spec.idle)) - 1) * (1 - ease * (0.2 + 0.8 * thrLP));
            const double f = inCabin ? 0 : clampd((low - 1) / (topR / spec.idle - 1), 0, 1);      // 1 at idle, 0 at high revs
            knocks *= 1 + 3 * f;
            ringing = std::max(ringing * (1 - DT / 0.014), std::fabs(k));
            ring = ringLp2.lp(ringLp1.lp(rng.bi())) * ringing * 3 * f * (1 + 3 * f) * low;
        }
        const double ex = (knocks + tickLp.lp(tick * (0.6 + rng.bi())) * 2.0) * low + clunk * (0.7 + 0.6 * rng.bi());
        tick -= tick * DT * 2600;
        const double y = ring + res[0].run(ex) * 1.2 + res[1].run(ex) + res[2].run(ex) * 0.8;
        mech = mechLp.lp(y) * spec.gMech * spec.mechLevel;
        if (muteExtras) return;

        pingEnv -= pingEnv * DT * 900;
        const double pinged = ping.run(pingEnv * rng.bi());
        mech += 1.1 * pinged;                                                       // marbles in a tin
        // Leaking compression chuffs, a cracked manifold ticks, a split intake hose roars.
        hissP -= hissP * DT * 900;
        double gas = 9 * hissP / (0.02 * litres);
        if (exManGone) gas += 0.30 * clampd(std::fabs(headers[0].pipe.outF + headers[0].pipe.outB) / 30000, 0, 2);
        if (manifoldGone) gas += 0.35 * load;
        if (gas > 1e-4) mech += hissHp.hp(rng.bi()) * std::min(gas, 1.5) * 0.5;

        mech += starterSound();
        if (spec.gearWhine > 0 && gear > 0) {                                        // straight-cut gears
            phGear += wheel / spec.tyreR * spec.finalDrive * (1.6 + 0.12 * gear) * 7.0 * DT;
            phGear -= 2 * PI * std::floor(phGear / (2 * PI));
            const double l = 0.3 + clampd(std::fabs(shaftT) / peakTorque, 0, 1);
            mech += (std::sin(phGear) + 0.4 * std::sin(2 * phGear)) * spec.gearWhine * l * 0.05 * clampd(vel / 25, 0, 1);
        }
    }
    // The starter, fitted to the engine. Wait: extra seconds of cold cranking. Pitch: how bright the
    // gears are. Lug: how much each compression slows it.
    struct Starter { double turn = 1, wait = 0.35, pitch = 1, lug = 0.6; double teeth = 130, tone = 0.4; };
    Starter motor;
    Starter pickStarter() const {
        Starter m;
        const double each = litres / static_cast<double>(spec.cyl.size());
        if (spec.diesel > 0 && litres > 6) m = {0.72, 0.55, 1.20, 0.3};                    // big geared starter
        else {
            if (spec.mass < 450) m = {1.20, 0.05, 1.20};                                   // motorbike
            m.turn *= clampd(1 - 0.022 * (spec.compression - 10) - 0.25 * (each - 0.55), 0.78, 1.15);
        }
        m.teeth = clampd(110 + 9.5 * litres, 110, 176);
        m.pitch = clampd(m.pitch * std::pow(3 / litres, 0.30) * std::sqrt(spec.block1 / 850)
                         * clampd(std::pow(0.05 * litres / spec.inertia, 0.35), 0.8, 1.25), 0.60, 1.75);
        m.tone = clampd(2.4 / (each * spec.compression), 0.2, 0.9);
        return m;
    }
    bool cranking() const { return starter > 0; }
    // The starter pinion grinds on the flywheel teeth. Each tooth hits a little differently, and
    // the motor strains into every compression, then runs on until the next one.
    double starterSound() {
        const bool on = cranking();
        if (on && grind < 1e-3) { thud = 1; pullAvg = 45 * motor.turn; }                                 // the pinion slams into mesh
        grind += ((on ? 1 : 0) - grind) * DT * (on ? 40 : 25);
        if (grind < 1e-3) return 0;
        const double pull = std::max(0.0, starterFree() - omega);
        pullAvg += (pull - pullAvg) * DT * 5;
        const double strain = clampd(1 - motor.lug + motor.lug * pull / (pullAvg + 0.3), 0.3, 1.6) * (1 + 0.22 * cosT);     // the flywheel never runs quite true
        phTooth += omega * motor.teeth / (2 * PI) * DT;
        if (phTooth >= 1) { phTooth -= 1; tooth = 0.45 + 0.8 * grit.uni(); }
        tooth -= tooth * DT * 1100;
        thud -= thud * DT * 45;
        const double x = cogLp.lp((tooth * (motor.tone + grit.bi()) + 0.55 * grit.bi()) * strain + 0.15 * thud * grit.bi());
        return grind * 0.46 * (cog[0].run(x) + cog[1].run(x) * 0.9 + cog[2].run(x) * 0.7);
    }
    double starterFree() const { return motor.turn * (33.75 - 10.5 * cold); }           // rad/s, slower when cold
    double roadSound() {
        if (muteExtras) return 0;
        const double n = rng.bi(), sp = vel / 40;
        double y = roadLp.lp(n) * (0.6 + 2.4 * loose) * std::min(1.5, sp) + windHp.hp(windLp.lp(n)) * (0.2 + 0.75 * loose) * sp * sp;
        // Tyres past their grip: scrub plus a wavering squeal.
        const double over = clampd((std::fabs(slip) - 0.16) * 4, 0, 1) * clampd(std::fabs(wheel - vel) / 2.0, 0, 1);
        sqEnv += (over - sqEnv) * DT * (over > sqEnv ? 25 : 12);
        if (sqEnv > 0.002) y += sqEnv * ((sq1.run(n) * 17.0 + sq2.run(n) * 9.0) * spec.squeal + scrubLp.lp(n) * 1.3);
        return y;
    }

    // ---- turbo, blow-off valve, supercharger ----------------------------------------
    double blowerSound() {
        if (muteExtras || spec.blow == BlowNone) return 0;
        wob += 0.0006 * (rng.bi() - wob);
        double y = 0;
        if (spec.blow == BlowTurbo) {
            // The whistle is the shaft itself. A worn bearing lets it wander and scrape.
            const double w = std::min(1.3, turboW), worn = wear[WTurbo];
            const double rps = spec.turboRpm / 60 * turboW * (1 + (0.05 + 0.6 * worn) * wob);
            phTurbo += rps * DT; phTurbo -= std::floor(phTurbo);
            const double lvl = std::pow(w, 2.2) * (0.35 + 0.65 * thr) * (turboGone ? 0.2 : 1);
            y += (std::sin(2 * PI * phTurbo) * 0.55 + 0.30 * std::sin(4 * PI * phTurbo)) * lvl * 0.075 * spec.whistle * (1 + 2 * worn);
            y += whLp.lp(rng.bi()) * lvl * w * (0.045 + 0.10 * worn) * spec.whistle;            // compressor rush
            if (bovT > 0) {
                bovT -= DT;
                double nz = bovLp.lp(rng.bi()); nz = bovHp.hp(nz);
                if (spec.bov > 0) {
                    const double t = 0.55 - bovT;
                    y += nz * bovAmp * std::exp(-t * 8.5) * (1 - std::exp(-t * 220)) * 0.95;
                } else {                                                            // compressor surge: "stu-tu-tu"
                    const double t = 0.95 - bovT;
                    bovPhase += (27 - 15 * t) * DT; bovPhase -= std::floor(bovPhase);
                    const double chop = std::exp(-bovPhase * 5.5) * (1 - std::exp(-bovPhase * 60));
                    y += nz * bovAmp * chop * std::exp(-t * 2.6) * 1.5;
                    y += std::sin(2 * PI * phTurbo * 0.5) * chop * bovAmp * std::exp(-t * 3) * 0.10;
                }
            }
        } else {
            // Meshing rotors, or a small fast impeller: pitch locked to the crank, loudness follows boost.
            const double mesh = spec.blow == BlowRoots ? 2.15 * 6 : spec.blow == BlowScrew ? 2.6 * 10 : 7.5 * 3.2;
            phBlower += omega / (2 * PI) * mesh * (1 + 0.004 * wob) * DT; phBlower -= std::floor(phBlower);
            const double p = 2 * PI * phBlower;
            const double lvl = (0.10 + 0.9 * clampd(boost / (spec.blowerBar * 1e5), 0, 1.2)) * clampd(rpm() / spec.redline * 1.5, 0, 1);
            const double rich = spec.blow == BlowRoots ? 1 : spec.blow == BlowScrew ? 0.55 : 0.2;
            y += (std::sin(p) + rich * (0.55 * std::sin(2 * p + 0.7) + 0.32 * std::sin(3 * p + 1.9) + 0.15 * std::sin(4 * p))) * lvl * 0.13 * spec.whistle;
        }
        return y;
    }
};
