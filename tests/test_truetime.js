#!/usr/bin/env node
// Test suite for contents/code/truetime.js
//
// Run:  node tests/test_truetime.js
//
// The widget's JS library starts with the QML-only ".pragma library" line, which
// isn't valid JavaScript, so this harness strips that line and evaluates the
// real file. What is tested is exactly what ships.

// The date-rollover tests need a fixed system time zone with DST.
process.env.TZ = "America/New_York";

const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "..", "local.truemidnightclock", "contents", "code", "truetime.js");
const source = fs.readFileSync(SRC, "utf8").replace(/^\.pragma library\s*$/m, "");
const T = new Function(
    source + "; return { solarDay, solarPosition, findCycle, midnightsAround, nextEvent, computeState, minuteIndex };"
)();

const DAY = 86400000;
const RAD = Math.PI / 180;
const BOSTON = { lat: 42.3601, lon: -71.0589 };

// ---- tiny test harness ------------------------------------------------------
let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        passed++;
        console.log("  ok    " + name);
    } catch (e) {
        failed++;
        console.log("  FAIL  " + name + "\n          " + e.message);
    }
}
function assert(cond, msg) {
    if (!cond) throw new Error(msg || "assertion failed");
}
function near(actual, expected, tol, what) {
    assert(Math.abs(actual - expected) <= tol, `${what}: got ${actual}, expected ${expected} +/- ${tol}`);
}
const localDate = (ms) => new Date(ms).toLocaleDateString("en-CA"); // YYYY-MM-DD in TZ above
const dayNumber = (ymd) => Math.round(Date.parse(ymd + "T00:00:00Z") / DAY);
const hhmm = (ms, tz) =>
    new Date(ms).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });

// Solar day whose noon falls on local calendar date y-m-d in time zone tz.
function solarDayOn(lat, lon, tz, y, m, d) {
    const want = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const k0 = Math.floor(Date.UTC(y, m - 1, d, 12) / DAY);
    for (let k = k0 - 1; k <= k0 + 1; k++) {
        const s = T.solarDay(k, lat, lon);
        if (new Date(s.noon).toLocaleDateString("en-CA", { timeZone: tz }) === want) return s;
    }
    throw new Error("no solar day found for " + want);
}

// ---- Independent reference: Astronomical Almanac low-precision Sun + bisection
// (a different ephemeris and a different root-finder than truetime.js uses)
function altitudeAA(ms, lat, lon) {
    const n = ms / DAY + 2440587.5 - 2451545.0;
    const L = (280.460 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
    const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
    const eps = (23.439 - 0.0000004 * n) * RAD;
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
    const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    const gmstDeg = ((18.697374558 + 24.06570982441908 * n) % 24) * 15;
    const ha = (gmstDeg + lon) * RAD - ra;
    return (
        Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD
    );
}
function bisect(f, a, b) {
    let fa = f(a);
    for (let i = 0; i < 60; i++) {
        const m = (a + b) / 2;
        const fm = f(m);
        if (fm > 0 === fa > 0) { a = m; fa = fm; } else { b = m; }
    }
    return (a + b) / 2;
}

// ---- 1. Sunrise / sunset accuracy ------------------------------------------
console.log("\nSunrise / sunset accuracy");

test("matches published tables (London solstices, Boston, Sydney) within 90 s", () => {
    // Values as published by timeanddate/NWS-style tables (minute resolution),
    // so allow a minute of rounding plus convention differences.
    const cases = [
        ["London 2024-06-21", 51.5074, -0.1278, "Europe/London", 2024, 6, 21, "04:43", "21:21"],
        ["London 2024-12-21", 51.5074, -0.1278, "Europe/London", 2024, 12, 21, "08:04", "15:53"],
        ["Sydney 2024-12-21", -33.8688, 151.2093, "Australia/Sydney", 2024, 12, 21, "05:41", "20:05"],
        ["Boston 2024-06-20", 42.3601, -71.0589, "America/New_York", 2024, 6, 20, "05:07", "20:25"],
        ["Boston 2024-12-21", 42.3601, -71.0589, "America/New_York", 2024, 12, 21, "07:11", "16:15"],
    ];
    const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
    for (const [name, lat, lon, tz, y, m, d, rise, set] of cases) {
        const s = solarDayOn(lat, lon, tz, y, m, d);
        near(toMin(hhmm(s.rise, tz)), toMin(rise), 1.5, name + " sunrise (min)");
        near(toMin(hhmm(s.set, tz)), toMin(set), 1.5, name + " sunset (min)");
    }
});

test("agrees with an independent ephemeris + bisection to < 20 s (12 places x 52 dates)", () => {
    const places = [
        [42.36, -71.06], [25.76, -80.19], [47.61, -122.33], [61.22, -149.9], [21.31, -157.86], [51.51, -0.13],
        [-33.87, 151.21], [-0.18, -78.47], [64.15, -21.94], [-17.7, 179.0], [51.9, -179.0], [1.35, 103.82],
    ];
    const k0 = Math.floor(Date.UTC(2026, 0, 1) / DAY);
    let worst = 0;
    for (const [lat, lon] of places) {
        for (let doy = 0; doy < 365; doy += 7) {
            const s = T.solarDay(k0 + doy, lat, lon);
            if (s.rise === null || s.set === null) continue;
            const f = (ms) => altitudeAA(ms, lat, lon) + 0.833;
            worst = Math.max(
                worst,
                Math.abs(s.rise - bisect(f, s.noon - 12 * 3600e3, s.noon)) / 1000,
                Math.abs(s.set - bisect(f, s.noon, s.noon + 12 * 3600e3)) / 1000
            );
        }
    }
    assert(worst < 20, `worst disagreement ${worst.toFixed(1)} s`);
});

// ---- 2. The clock itself ----------------------------------------------------
console.log("\nTrue clock");

test("0:00 is exactly the midpoint of sunset and the next sunrise", () => {
    const k0 = Math.floor(Date.UTC(2026, 11, 6) / DAY);
    const a = T.solarDay(k0, BOSTON.lat, BOSTON.lon);
    const b = T.solarDay(k0 + 1, BOSTON.lat, BOSTON.lon);
    const mid = (a.set + b.rise) / 2;
    assert(T.computeState(mid, BOSTON.lat, BOSTON.lon).timeText === "00:00", "00:00 at the midpoint");
    assert(T.computeState(mid - 1000, BOSTON.lat, BOSTON.lon).timeText === "23:59", "23:59 one second before");
    near(T.findCycle(mid + 1000, BOSTON.lat, BOSTON.lon).start, mid, 1, "cycle start");
});

test("the clock never jumps: strictly monotonic, one wrap per cycle (Boston, 2026-12-06, 1-min steps)", () => {
    const t0 = Date.UTC(2026, 11, 6, 0, 0, 0);
    let prev = -1;
    let wraps = 0;
    for (let i = 0; i < 2 * 1440; i++) {
        const txt = T.computeState(t0 + i * 60000, BOSTON.lat, BOSTON.lon).timeText;
        const v = Number(txt.slice(0, 2)) * 60 + Number(txt.slice(3));
        if (prev >= 0) {
            const delta = (v - prev + 1440) % 1440;
            assert(delta <= 2, `jump of ${delta} true minutes at step ${i} (${txt})`);
            if (v < prev) wraps++;
        }
        prev = v;
    }
    assert(wraps === 2 || wraps === 3, "expected 2-3 wraps over two days, got " + wraps);
});

test("every cycle is within 90 s of 24 h all year in Boston", () => {
    let worst = 0;
    const k0 = Math.floor(Date.UTC(2026, 0, 1) / DAY);
    for (let d = 0; d < 365; d++) {
        const c = T.findCycle((k0 + d) * DAY + 12 * 3600e3, BOSTON.lat, BOSTON.lon);
        worst = Math.max(worst, Math.abs(c.end - c.start - DAY) / 1000);
    }
    assert(worst < 90, `worst cycle deviates ${worst.toFixed(1)} s from 24 h`);
});

test("12:00 on the true clock is close to the midpoint of sunrise and sunset", () => {
    const k0 = Math.floor(Date.UTC(2026, 11, 6) / DAY);
    for (const k of [k0, k0 + 100, k0 + 200]) {
        const s = T.solarDay(k, BOSTON.lat, BOSTON.lon);
        const noonish = (s.rise + s.set) / 2;
        const c = T.findCycle(noonish, BOSTON.lat, BOSTON.lon);
        const trueMin = ((noonish - c.start) / (c.end - c.start)) * 1440;
        near(trueMin, 720, 4, "true minute of sunrise/sunset midpoint");
    }
});

test("msToNextMinute lands on the minute boundary", () => {
    const now = Date.UTC(2026, 11, 6, 15, 37, 12, 345);
    const s = T.computeState(now, BOSTON.lat, BOSTON.lon);
    assert(s.msToNextMinute > 0 && s.msToNextMinute <= 61000, "delay out of range: " + s.msToNextMinute);
    const before = T.computeState(now + s.msToNextMinute - 100, BOSTON.lat, BOSTON.lon).timeText;
    const after = T.computeState(now + s.msToNextMinute + 5, BOSTON.lat, BOSTON.lon).timeText;
    assert(before === s.timeText, "still the same minute just before the timer fires");
    assert(after !== s.timeText, "minute has advanced right after the timer fires");
});

// ---- 3. The date ------------------------------------------------------------
console.log("\nDate rollover");

test("date rolls over at true midnight, not system midnight", () => {
    const k0 = Math.floor(Date.UTC(2026, 11, 5) / DAY);
    const a = T.solarDay(k0, BOSTON.lat, BOSTON.lon);
    const b = T.solarDay(k0 + 1, BOSTON.lat, BOSTON.lon);
    const mid = (a.set + b.rise) / 2;
    const before = localDate(T.computeState(mid - 1000, BOSTON.lat, BOSTON.lon).dateMs);
    const after = localDate(T.computeState(mid + 1000, BOSTON.lat, BOSTON.lon).dateMs);
    assert(dayNumber(after) === dayNumber(before) + 1, `date went ${before} -> ${after}`);
    // For Boston in December true midnight falls shortly before system midnight:
    const sys = new Date(mid).toLocaleTimeString("en-GB", { hour12: false });
    assert(sys >= "23:00:00" && sys <= "23:59:59", "expected true midnight shortly before system midnight, got " + sys);
});

test("each date appears exactly once, in order, all year (including both DST changes)", () => {
    const dates = [];
    const t0 = Date.UTC(2026, 0, 1);
    for (let i = 0; i < 366 * 24 * 2; i++) {
        const d = localDate(T.computeState(t0 + i * 30 * 60000, BOSTON.lat, BOSTON.lon).dateMs);
        if (dates.length === 0 || dates[dates.length - 1] !== d) dates.push(d);
    }
    for (let i = 1; i < dates.length; i++) {
        assert(dayNumber(dates[i]) === dayNumber(dates[i - 1]) + 1, `dates ${dates[i - 1]} -> ${dates[i]} not consecutive`);
    }
    assert(dates.length >= 365, "only " + dates.length + " distinct dates");
});

// ---- 4. Next sunrise / sunset ----------------------------------------------
console.log("\nNext sunrise / sunset");

test("nextEvent is the earliest sunrise/sunset after now (brute-force comparison)", () => {
    const base = Date.UTC(2026, 11, 6, 0, 0, 0);
    for (let i = 0; i < 96; i++) {
        const now = base + i * 15 * 60000;
        const k0 = Math.floor(now / DAY);
        const all = [];
        for (let k = k0 - 2; k <= k0 + 3; k++) {
            const d = T.solarDay(k, BOSTON.lat, BOSTON.lon);
            all.push({ type: "sunrise", ms: d.rise }, { type: "sunset", ms: d.set });
        }
        const expected = all.filter((e) => e.ms > now).sort((x, y) => x.ms - y.ms)[0];
        const got = T.nextEvent(now, BOSTON.lat, BOSTON.lon);
        assert(got.type === expected.type && got.ms === expected.ms, `at step ${i}: ${JSON.stringify(got)} vs ${JSON.stringify(expected)}`);
    }
});

test("reports a true-clock time for the event, consistent with the event's own cycle", () => {
    const now = Date.UTC(2026, 11, 6, 18, 0, 0);
    const s = T.computeState(now, BOSTON.lat, BOSTON.lon);
    assert(s.nextEvent.type === "sunrise" || s.nextEvent.type === "sunset", "type");
    const c = T.findCycle(s.nextEvent.ms, BOSTON.lat, BOSTON.lon);
    const idx = T.minuteIndex(c, s.nextEvent.ms);
    const expected = String(Math.floor(idx / 60)).padStart(2, "0") + ":" + String(idx % 60).padStart(2, "0");
    assert(s.nextEvent.trueText === expected, `${s.nextEvent.trueText} vs ${expected}`);
    // Sunset should read roughly 12:00 + half the day length on the true clock.
    const sunset = T.nextEvent(Date.UTC(2026, 11, 6, 12, 0, 0), BOSTON.lat, BOSTON.lon);
    assert(sunset.type === "sunset", "expected a sunset in the afternoon");
    const txt = T.computeState(Date.UTC(2026, 11, 6, 12, 0, 0), BOSTON.lat, BOSTON.lon).nextEvent.trueText;
    assert(txt >= "16:00" && txt <= "17:15", "Boston Dec sunset should be ~16:35 true time, got " + txt);
});

// ---- 5. Edge cases ------------------------------------------------------------
console.log("\nEdge cases");

test("polar night / midnight sun (Tromso): no exceptions, ~24 h cycles, sensible next event", () => {
    const lat = 69.65, lon = 18.96;
    for (const [y, m, d] of [[2026, 12, 21], [2026, 6, 21], [2026, 11, 20], [2026, 5, 15]]) {
        const now = Date.UTC(y, m - 1, d, 12);
        const s = T.computeState(now, lat, lon);
        assert(/^\d\d:\d\d$/.test(s.timeText), "time text " + s.timeText);
        const len = s.cycleEndMs - s.cycleStartMs;
        near(len, DAY, 20 * 60000, `cycle length on ${y}-${m}-${d}`);
    }
    const dec = T.computeState(Date.UTC(2026, 11, 21, 12), lat, lon);
    assert(dec.polarFallback === true, "polar fallback flagged in polar night");
    assert(dec.nextEvent && dec.nextEvent.type === "sunrise" && dec.nextEvent.ms > Date.UTC(2027, 0, 1), "next event should be a sunrise in January");
    const jun = T.computeState(Date.UTC(2026, 5, 21, 12), lat, lon);
    assert(jun.nextEvent && jun.nextEvent.type === "sunset" && jun.nextEvent.ms > Date.UTC(2026, 6, 1), "next event should be a sunset in July");
});

test("no-event fallback never produces a backwards clock (Tromso, Nov-Feb, hourly)", () => {
    const lat = 69.65, lon = 18.96;
    let prev = -1;
    const t0 = Date.UTC(2026, 10, 1);
    for (let i = 0; i < 120 * 24; i++) {
        const t = t0 + i * 3600e3;
        const c = T.findCycle(t, lat, lon);
        assert(c.end > c.start && t >= c.start && t < c.end, "cycle must contain now");
        if (prev >= 0) assert(c.start >= prev - 1, "cycle start moved backwards");
        prev = c.start;
    }
});

test("works across the date line (lon +179 and -179) and at the equator", () => {
    for (const [lat, lon] of [[-17.7, 179.0], [51.9, -179.0], [0, 0], [-0.18, -78.47]]) {
        for (let h = 0; h < 48; h += 5) {
            const now = Date.UTC(2026, 2, 20, 0) + h * 3600e3;
            const s = T.computeState(now, lat, lon);
            near(s.cycleEndMs - s.cycleStartMs, DAY, 5 * 60000, `cycle length at ${lat},${lon}`);
            assert(now >= s.cycleStartMs && now < s.cycleEndMs, "cycle contains now");
            assert(s.nextEvent && s.nextEvent.ms > now, "has a next event");
        }
    }
});

test("southern hemisphere summer/winter: Sydney clock stays continuous across the year", () => {
    const lat = -33.87, lon = 151.21;
    const k0 = Math.floor(Date.UTC(2026, 0, 1) / DAY);
    for (let d = 0; d < 365; d += 3) {
        const c = T.findCycle((k0 + d) * DAY + 5 * 3600e3, lat, lon);
        near(c.end - c.start, DAY, 90000, "Sydney cycle length");
    }
});

test("extreme / odd coordinates do not throw", () => {
    for (const [lat, lon] of [[90, 0], [-90, 0], [89.99, 179.99], [0, 180], [0, -180], [45, 360 - 1e-9 - 360]]) {
        const s = T.computeState(Date.UTC(2026, 11, 6, 12), lat, lon);
        assert(/^\d\d:\d\d$/.test(s.timeText), `bad output at ${lat},${lon}`);
    }
});

test("performance: a full refresh is fast (< 5 ms average)", () => {
    const t0 = process.hrtime.bigint();
    const N = 500;
    for (let i = 0; i < N; i++) T.computeState(Date.UTC(2026, 11, 6) + i * 60000, BOSTON.lat, BOSTON.lon);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6 / N;
    assert(ms < 5, `average ${ms.toFixed(3)} ms per refresh`);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
