// Gebetszeiten-Berechnung nach dem bekannten astronomischen Verfahren (vgl. praytimes.org).
// Läuft vollständig lokal, ohne Server.

const DEG = Math.PI / 180;
const dsin = (d) => Math.sin(d * DEG);
const dcos = (d) => Math.cos(d * DEG);
const dtan = (d) => Math.tan(d * DEG);
const darcsin = (x) => Math.asin(x) / DEG;
const darccos = (x) => Math.acos(x) / DEG;
const darctan2 = (y, x) => Math.atan2(y, x) / DEG;
const darccot = (x) => Math.atan(1 / x) / DEG;
const fix = (a, b) => {
  a = a - b * Math.floor(a / b);
  return a < 0 ? a + b : a;
};

export const METHODS = {
  MWL: { name: 'Muslim World League (18° / 17°)', fajr: 18, isha: 17 },
  DIYANET: {
    name: 'Diyanet, Türkei (Annäherung)',
    fajr: 18,
    isha: 17,
    offsets: { sunrise: -7, dhuhr: 5, asr: 4, maghrib: 7 },
  },
  UOIF: { name: 'UOIF, Frankreich (12° / 12°)', fajr: 12, isha: 12 },
  ISNA: { name: 'ISNA, Nordamerika (15° / 15°)', fajr: 15, isha: 15 },
  EGYPT: { name: 'Ägyptische Behörde (19,5° / 17,5°)', fajr: 19.5, isha: 17.5 },
  MAKKAH: { name: 'Umm al-Qura, Mekka (18,5° / 90 Min.)', fajr: 18.5, ishaMin: 90 },
  KARACHI: { name: 'Universität Karachi (18° / 18°)', fajr: 18, isha: 18 },
};

function julian(y, m, d) {
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}

function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fix(357.529 + 0.98560028 * D, 360);
  const q = fix(280.459 + 0.98564736 * D, 360);
  const L = fix(q + 1.915 * dsin(g) + 0.02 * dsin(2 * g), 360);
  const e = 23.439 - 0.00000036 * D;
  const RA = darctan2(dcos(e) * dsin(L), dcos(L)) / 15;
  const eqt = q / 15 - fix(RA, 24);
  const decl = darcsin(dsin(e) * dsin(L));
  return { decl, eqt };
}

/**
 * Liefert Gebetszeiten als Ortszeit-Stunden (Dezimal) für das Datum y-m-d.
 * tzOffset: Abstand der Ortszeit zu UTC in Stunden an diesem Tag.
 */
export function computeHours({ y, m, d, lat, lon, tzOffset, method = 'MWL', asr = 'shafi' }) {
  const M = METHODS[method] || METHODS.MWL;
  const jd = julian(y, m, d) - lon / (15 * 24);

  const midDay = (t) => fix(12 - sunPosition(jd + t).eqt, 24);
  const angleTime = (angle, t, ccw) => {
    const { decl } = sunPosition(jd + t);
    const noon = midDay(t);
    const v = (-dsin(angle) - dsin(decl) * dsin(lat)) / (dcos(decl) * dcos(lat));
    const tt = darccos(v) / 15;
    return noon + (ccw ? -tt : tt);
  };
  const asrTime = (factor, t) => {
    const { decl } = sunPosition(jd + t);
    const angle = -darccot(factor + dtan(Math.abs(lat - decl)));
    return angleTime(angle, t);
  };

  const init = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, sunset: 18, isha: 18 };
  let T = { ...init };
  for (let i = 0; i < 2; i++) {
    const p = (k) => (Number.isFinite(T[k]) ? T[k] : init[k]) / 24;
    T = {
      fajr: angleTime(M.fajr, p('fajr'), true),
      sunrise: angleTime(0.833, p('sunrise'), true),
      dhuhr: midDay(p('dhuhr')),
      asr: asrTime(asr === 'hanafi' ? 2 : 1, p('asr')),
      sunset: angleTime(0.833, p('sunset')),
      isha: M.ishaMin ? NaN : angleTime(M.isha, p('isha')),
    };
  }

  const shift = tzOffset - lon / 15;
  for (const k in T) T[k] += shift;
  if (M.ishaMin) T.isha = T.sunset + M.ishaMin / 60;

  // Hohe Breitengrade (z. B. Norddeutschland im Sommer): Winkel-Methode
  const night = 24 - (T.sunset - T.sunrise);
  const fajrPortion = (M.fajr / 60) * night;
  if (!Number.isFinite(T.fajr) || T.sunrise - T.fajr > fajrPortion) T.fajr = T.sunrise - fajrPortion;
  if (!M.ishaMin) {
    const ishaPortion = (M.isha / 60) * night;
    if (!Number.isFinite(T.isha) || T.isha - T.sunset > ishaPortion) T.isha = T.sunset + ishaPortion;
  }

  const out = {
    fajr: T.fajr,
    sunrise: T.sunrise,
    dhuhr: T.dhuhr,
    asr: T.asr,
    maghrib: T.sunset,
    isha: T.isha,
  };
  const off = M.offsets || {};
  for (const k in off) out[k] += off[k] / 60;
  return out;
}

const KAABA = { lat: 21.422487, lon: 39.826206 };

export function qiblaBearing(lat, lon) {
  const dl = (KAABA.lon - lon) * DEG;
  const p1 = lat * DEG;
  const p2 = KAABA.lat * DEG;
  const b = Math.atan2(Math.sin(dl), Math.cos(p1) * Math.tan(p2) - Math.sin(p1) * Math.cos(dl));
  return fix(b / DEG, 360);
}

export function distanceToKaaba(lat, lon) {
  const R = 6371;
  const dp = (KAABA.lat - lat) * DEG;
  const dl = (KAABA.lon - lon) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat * DEG) * Math.cos(KAABA.lat * DEG) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
