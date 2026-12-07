.pragma library

// ---------------------------------------------------------------------------
// truetime.js - "true midnight" clock engine
//
// Pure JavaScript, no dependencies, no network. Loaded by QML as a library
// (hence the .pragma line above) and by the Node test suite in ../../../tests.
//
// Definitions
//   * Sunrise / sunset: the Sun's upper limb at the horizon, with standard
//     atmospheric refraction (geometric altitude -0.833 degrees).
//   * True midnight: the exact midpoint between a sunset and the next sunrise.
//   * Clock cycle: the span between two consecutive true midnights. It is
//     divided into 24 equal "hours" (1440 equal "minutes"), so 0:00 is always
//     true midnight and the display never jumps - each cycle is simply
//     stretched or squeezed (by well under a minute) to fit exactly 24 hours.
//   * Polar fallback: if the Sun doesn't rise or set (midnight sun / polar
//     night) the midnight is taken as the midpoint of the two surrounding
//     solar noons, i.e. the Sun's lowest point.
//
// Solar position uses the NOAA General Solar Position equations. Event times
// are refined iteratively with the Sun's declination and the equation of time
// evaluated at the event itself, so results are good to a few seconds.
//
// Longitudes are degrees EAST-positive. Times are Unix milliseconds (UTC).
// ---------------------------------------------------------------------------

var MS_PER_MINUTE = 60000;
var MS_PER_DAY = 86400000;
var RAD = Math.PI / 180;
var SUN_ALTITUDE_DEG = -0.833;

// How far ahead (in solar days) to look for the next sunrise/sunset. Covers the
// longest polar night / midnight sun at any latitude.
var NEXT_EVENT_SEARCH_DAYS = 200;

// Small cushion so a timer scheduled for "the next minute" lands just after it.
var TIMER_CUSHION_MS = 50;

function pad2(n) {
    return (n < 10 ? "0" : "") + n;
}

function clampLatitude(lat) {
    // cos(latitude) -> 0 at the poles; stay a hair away to avoid dividing by 0.
    return Math.max(-89.9, Math.min(89.9, lat));
}

// ---- Solar position -------------------------------------------------------

// Returns { decl: declination (radians), eqTime: equation of time (minutes) }
function solarPosition(ms) {
    var jd = ms / MS_PER_DAY + 2440587.5;
    var t = (jd - 2451545.0) / 36525.0; // Julian centuries since J2000

    var l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
    var m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    var e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    var mr = m * RAD;

    var c = Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t))
          + Math.sin(2 * mr) * (0.019993 - 0.000101 * t)
          + Math.sin(3 * mr) * 0.000289;

    var trueLong = l0 + c;
    var omega = (125.04 - 1934.136 * t) * RAD;
    var apparentLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega);

    var meanObliq = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
    var obliq = meanObliq + 0.00256 * Math.cos(omega);

    var decl = Math.asin(Math.sin(obliq * RAD) * Math.sin(apparentLong * RAD));

    var y = Math.tan(obliq * RAD / 2);
    y = y * y;
    var l0r = l0 * RAD;
    var eqRad = y * Math.sin(2 * l0r)
              - 2 * e * Math.sin(mr)
              + 4 * e * y * Math.sin(mr) * Math.cos(2 * l0r)
              - 0.5 * y * y * Math.sin(4 * l0r)
              - 1.25 * e * e * Math.sin(2 * mr);

    return { decl: decl, eqTime: eqRad / RAD * 4 };
}

// ---- Sunrise / sunset / noon ----------------------------------------------

// One sunrise or sunset for "solar day" k. Solar day k is the one whose solar
// noon falls in the 24 h window starting at UTC midnight of day-number k
// (give or take the equation of time). Every solar day has exactly one such
// noon, regardless of longitude, which keeps day bookkeeping simple.
// sign = -1 for sunrise, +1 for sunset. Returns null if the Sun doesn't cross
// the horizon that day.
function horizonCrossing(base, noon, lat, lon, sign) {
    var phi = clampLatitude(lat) * RAD;
    var sinH0 = Math.sin(SUN_ALTITUDE_DEG * RAD);
    var t = noon;
    var iterations = 6;
    for (var i = 0; i < iterations; i++) {
        var p = solarPosition(t);
        var cosH = (sinH0 - Math.sin(phi) * Math.sin(p.decl)) / (Math.cos(phi) * Math.cos(p.decl));
        if (cosH > 1 || cosH < -1) {
            // Out of range at this guess. Close to the polar-day / polar-night
            // boundary the declination at the event itself (around local
            // midnight) can differ enough from the declination at noon to make
            // the event real, so clamp and keep iterating; only the final pass
            // may declare "no event".
            if (i === iterations - 1) {
                return null;
            }
            cosH = cosH > 1 ? 1 : -1;
        }
        var hourAngleDeg = Math.acos(cosH) / RAD;
        t = base + (720 - 4 * lon + sign * 4 * hourAngleDeg - p.eqTime) * MS_PER_MINUTE;
    }
    return t;
}

// { noon, rise, set } for solar day k (rise / set are null when absent).
function solarDay(k, lat, lon) {
    var base = k * MS_PER_DAY;
    var noon = base + (720 - 4 * lon) * MS_PER_MINUTE;
    for (var i = 0; i < 3; i++) {
        noon = base + (720 - 4 * lon - solarPosition(noon).eqTime) * MS_PER_MINUTE;
    }
    return {
        noon: noon,
        rise: horizonCrossing(base, noon, lat, lon, -1),
        set: horizonCrossing(base, noon, lat, lon, +1)
    };
}

// ---- True midnights and clock cycles ---------------------------------------

// Sorted list of true midnights surrounding `ms`: [{ ms, fallback }, ...]
// A midnight sits between solar day i and i+1. Five solar days around `ms`
// give four midnights, which always bracket `ms` for any longitude.
function midnightsAround(ms, lat, lon) {
    var dayIdx = Math.floor(ms / MS_PER_DAY);
    var days = [];
    for (var k = dayIdx - 2; k <= dayIdx + 2; k++) {
        days.push(solarDay(k, lat, lon));
    }
    var mids = [];
    for (var i = 0; i < days.length - 1; i++) {
        var a = days[i];
        var b = days[i + 1];
        if (a.set !== null && b.rise !== null) {
            mids.push({ ms: (a.set + b.rise) / 2, fallback: false });
        } else {
            mids.push({ ms: (a.noon + b.noon) / 2, fallback: true });
        }
    }
    return mids;
}

// The clock cycle containing `ms`: { start, end, fallback }
function findCycle(ms, lat, lon) {
    var mids = midnightsAround(ms, lat, lon);
    for (var i = 0; i < mids.length - 1; i++) {
        if (ms >= mids[i].ms && ms < mids[i + 1].ms) {
            return {
                start: mids[i].ms,
                end: mids[i + 1].ms,
                fallback: mids[i].fallback || mids[i + 1].fallback
            };
        }
    }
    // Unreachable in practice; degrade to a plain 24 h cycle rather than throw.
    var start = Math.floor(ms / MS_PER_DAY) * MS_PER_DAY;
    return { start: start, end: start + MS_PER_DAY, fallback: true };
}

// Which of the cycle's 1440 equal minutes does `ms` fall in? (0..1439)
function minuteIndex(cycle, ms) {
    var frac = (ms - cycle.start) / (cycle.end - cycle.start);
    return Math.max(0, Math.min(1439, Math.floor(frac * 1440)));
}

function clockText(cycle, ms) {
    var idx = minuteIndex(cycle, ms);
    return pad2(Math.floor(idx / 60)) + ":" + pad2(idx % 60);
}

// ---- Next sunrise / sunset --------------------------------------------------

// The earliest sunrise or sunset strictly after `ms`: { type, ms } or null.
function nextEvent(ms, lat, lon) {
    var dayIdx = Math.floor(ms / MS_PER_DAY);
    for (var k = dayIdx - 1; k <= dayIdx + NEXT_EVENT_SEARCH_DAYS; k++) {
        var d = solarDay(k, lat, lon);
        if (d.rise !== null && d.rise > ms) {
            return { type: "sunrise", ms: d.rise };
        }
        if (d.set !== null && d.set > ms) {
            return { type: "sunset", ms: d.set };
        }
    }
    return null;
}

// ---- Public entry point -----------------------------------------------------

// Everything the widget needs for one refresh.
//   timeText         "HH:MM" on the true clock
//   dateMs           a timestamp inside the cycle's own calendar day (the cycle
//                    midpoint ~ true noon); format it with local date getters
//                    so the date rolls over at true midnight
//   msToNextMinute   real milliseconds until the displayed minute changes
//   nextEvent        { type: "sunrise"|"sunset", ms, trueText } or null
//   polarFallback    true if the Sun-free/Sun-always fallback was used
function computeState(nowMs, lat, lon) {
    var cycle = findCycle(nowMs, lat, lon);
    var len = cycle.end - cycle.start;
    var idx = minuteIndex(cycle, nowMs);
    var nextBoundary = cycle.start + (idx + 1) * len / 1440;

    var ev = nextEvent(nowMs, lat, lon);
    var evOut = null;
    if (ev !== null) {
        evOut = {
            type: ev.type,
            ms: ev.ms,
            trueText: clockText(findCycle(ev.ms, lat, lon), ev.ms)
        };
    }

    return {
        timeText: pad2(Math.floor(idx / 60)) + ":" + pad2(idx % 60),
        cycleStartMs: cycle.start,
        cycleEndMs: cycle.end,
        dateMs: (cycle.start + cycle.end) / 2,
        msToNextMinute: Math.max(1, nextBoundary - nowMs + TIMER_CUSHION_MS),
        nextEvent: evOut,
        polarFallback: cycle.fallback
    };
}
