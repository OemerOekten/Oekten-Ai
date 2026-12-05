import { computeHours, METHODS, qiblaBearing, distanceToKaaba } from './prayer.js';
import { SURAHS, CITIES, DAILY_VERSES, HIJRI_MONTHS, EVENTS } from './data.js';
import * as DY from './diyanet.js';
import * as N from './native.js';

/* ---------- Hilfen ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
const API = 'https://api.alquran.cloud/v1';

const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('nur.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('nur.' + k, JSON.stringify(v));
    } catch {}
  },
};

const DEFAULTS = {
  loc: null,
  method: 'DIYANET',
  asr: 'shafi',
  diyanet: null,
  remind: 15,
  notify: false,
  atTime: false,
  prayersOn: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
  hijriAdj: 0,
  translation: 'de.bubenheim',
  translit: false,
  arScale: 1,
  theme: 'dark',
  lastRead: null,
  v: 2,
};
const stored = store.get('settings', {}) || {};
const S = Object.assign({}, DEFAULTS, stored);
S.prayersOn = Object.assign({}, DEFAULTS.prayersOn, S.prayersOn);
if (Object.keys(stored).length && (stored.v || 1) < 2) {
  // Umstellung: Diyanet und dunkles Design als Standard
  Object.assign(S, { theme: 'dark', method: 'DIYANET', asr: 'shafi', hijriAdj: 0, diyanet: null, v: 2 });
  store.set('settings', S);
}
const save = () => store.set('settings', S);

const FALLBACK = { name: 'Berlin', country: 'Deutschland', region: 'Berlin', lat: 52.52, lon: 13.405, tz: 'Europe/Berlin' };
const loc = () => S.loc || FALLBACK;
const deviceTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

/* ---------- Zeit & Zeitzonen ---------- */
const partFmts = new Map();
function zoned(date, tz) {
  let f = partFmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
    });
    partFmts.set(tz, f);
  }
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(o.weekday);
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second, wd };
}
function tzOffset(tz, date) {
  const p = zoned(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return (asUtc - Math.floor(date.getTime() / 1000) * 1000) / 3600e3;
}
const addDays = (c, n) => {
  const t = new Date(Date.UTC(c.y, c.m - 1, c.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const civKey = (c) => `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`;
const civDate = (c) => new Date(Date.UTC(c.y, c.m - 1, c.d, 12));
const weekdayOf = (c) => (civDate(c).getUTCDay() + 6) % 7; // Mo = 0
const todayCiv = () => {
  const p = zoned(new Date(), loc().tz);
  return { y: p.y, m: p.m, d: p.d };
};
const dayIndex = (c) => Math.floor(Date.UTC(c.y, c.m - 1, c.d) / 864e5);

const timeFmts = new Map();
function fmtTime(date, tz = loc().tz) {
  let f = timeFmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    timeFmts.set(tz, f);
  }
  return f.format(date);
}
const fmtGreg = (c, opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Intl.DateTimeFormat('de-DE', { timeZone: 'UTC', ...opts }).format(civDate(c));

/* ---------- Gebetszeiten ---------- */
const PRAYERS = [
  { k: 'fajr', de: 'Fadschr', sub: 'Morgengebet', ar: 'الفجر' },
  { k: 'sunrise', de: 'Sonnenaufgang', sub: 'Schurūq · Ende des Fadschr', ar: 'الشروق', noPrayer: true },
  { k: 'dhuhr', de: 'Zuhr', sub: 'Mittagsgebet', ar: 'الظهر' },
  { k: 'asr', de: 'Asr', sub: 'Nachmittagsgebet', ar: 'العصر' },
  { k: 'maghrib', de: 'Maghrib', sub: 'Abendgebet', ar: 'المغرب' },
  { k: 'isha', de: 'Ischa', sub: 'Nachtgebet', ar: 'العشاء' },
];
const prayerLabel = (p, c) =>
  p.k === 'dhuhr' && weekdayOf(c) === 4 ? { ...p, de: 'Dschumʿa', sub: 'Freitagsgebet', ar: 'الجمعة' } : p;

/* Diyanet: offizielle Zeiten, falls vorhanden; sonst Berechnung */
const isDY = () => S.method === 'DIYANET';
let dyData = null; // { t, days: { 'YYYY-MM-DD': { fajr, sunrise, dhuhr, asr, maghrib, isha, hijri } } }
let dyState = 'idle'; // idle | loading | ok | error | unresolved
let dyHint = {};
const officialDay = (c) => (isDY() && S.diyanet && dyData ? dyData.days[civKey(c)] || null : null);

const timesCache = new Map();
function dayTimes(c) {
  const L = loc();
  const od = officialDay(c);
  const key = `${civKey(c)}|${L.lat}|${L.lon}|${L.tz}|${S.method}|${S.asr}|${od ? 'dy' + S.diyanet.id + '.' + dyData.t : 'calc'}`;
  if (timesCache.has(key)) return timesCache.get(key);
  const off = tzOffset(L.tz, civDate(c));
  const base = Date.UTC(c.y, c.m - 1, c.d);
  const out = { official: !!od };
  if (od) {
    for (const k of ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha']) {
      const [h, mi] = od[k].split(':').map(Number);
      out[k] = new Date(base + Math.round(h * 60 + mi - off * 60) * 60e3);
    }
  } else {
    const hrs = computeHours({ ...c, lat: L.lat, lon: L.lon, tzOffset: off, method: S.method, asr: isDY() ? 'shafi' : S.asr });
    for (const k in hrs) out[k] = new Date(base + Math.round((hrs[k] - off) * 60) * 60e3);
  }
  timesCache.set(key, out);
  return out;
}
const hoursLocal = (date) => {
  const p = zoned(date, loc().tz);
  return p.h + p.mi / 60 + p.s / 3600;
};

/* ---------- Hidschri ---------- */
const hijriFmt = (() => {
  for (const cal of ['islamic-umalqura', 'islamic-civil', 'islamic']) {
    try {
      const f = new Intl.DateTimeFormat(`en-u-ca-${cal}-nu-latn`, { timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric' });
      if (f.resolvedOptions().calendar === cal) return f;
    } catch {}
  }
  return null;
})();
function tabularHijri(c) {
  const jd = dayIndex(c) + 2440588;
  let l = jd - 1948440 + 10632;
  const n = Math.floor((l - 1) / 10631);
  l = l - 10631 * n + 354;
  const j = Math.floor((10985 - l) / 5316) * Math.floor((50 * l) / 17719) + Math.floor(l / 5670) * Math.floor((43 * l) / 15238);
  l = l - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50) - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
  const m = Math.floor((24 * l) / 709);
  return { y: 30 * n + j - 30, m, d: l - Math.floor((709 * m) / 24) };
}
const hijriCache = new Map();
let hijriAuto = 0; // Verschiebung, damit der Kalender mit Diyanet übereinstimmt
const hijriAdj = () => (Number(S.hijriAdj) ? Number(S.hijriAdj) : hijriAuto);
function computeHijriAuto() {
  hijriAuto = 0;
  const c = todayCiv();
  const od = officialDay(c);
  if (!od || !od.hijri) return;
  const [d, m] = od.hijri.split('.').map(Number);
  for (const k of [0, 1, -1, 2, -2]) {
    const h = hijri(c, k);
    if (h.d === d && h.m === m) {
      hijriAuto = k;
      break;
    }
  }
  hijriCache.clear();
}
function hijri(c, forceAdj) {
  const adj = forceAdj ?? hijriAdj();
  const key = civKey(c) + '|' + adj;
  if (hijriCache.has(key)) return hijriCache.get(key);
  const a = addDays(c, adj);
  let r;
  if (hijriFmt) {
    const o = {};
    for (const p of hijriFmt.formatToParts(civDate(a))) o[p.type] = p.value;
    r = { y: parseInt(o.year, 10), m: parseInt(o.month, 10), d: parseInt(o.day, 10) };
  } else r = tabularHijri(a);
  hijriCache.set(key, r);
  return r;
}
const hijriText = (h) => `${h.d}. ${HIJRI_MONTHS[h.m - 1][0]} ${h.y}`;
const hijriAr = (h) => `${arNum(h.d)} ${HIJRI_MONTHS[h.m - 1][1]} ${arNum(h.y)}`;

function eventOn(c) {
  const h = hijri(c);
  return EVENTS.find((e) => e[0] === h.m && e[1] === h.d) || null;
}
function upcomingEvents(from, days = 400) {
  const seen = new Set();
  const out = [];
  for (let i = 0; i < days && seen.size < EVENTS.length; i++) {
    const c = addDays(from, i);
    const e = eventOn(c);
    if (e && !seen.has(e[2])) {
      seen.add(e[2]);
      out.push({ e, c, inDays: i, h: hijri(c) });
    }
  }
  return out;
}

/* ---------- Ansichten / Navigation ---------- */
const VIEWS = ['heute', 'kalender', 'quran', 'qibla', 'einstellungen'];
let current = '';
function route() {
  const h = decodeURIComponent(location.hash.replace('#', ''));
  const m = h.match(/^sure-(\d{1,3})(?:-(\d{1,3}))?$/);
  let view = VIEWS.includes(h) ? h : 'heute';
  if (m) view = 'quran';
  for (const v of VIEWS) $(`#view-${v}`).hidden = v !== view;
  $$('.tabbar a').forEach((a) => (a.dataset.tab === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (view !== current) window.scrollTo(0, 0);
  current = view;
  if (view === 'quran') {
    if (m) openSurah(+m[1], m[2] ? +m[2] : null);
    else closeReader();
  }
  if (view === 'kalender') renderCalendar();
  if (view === 'qibla') renderQibla();
  if (view !== 'qibla') stopCompass();
}
window.addEventListener('hashchange', route);
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) location.hash = go.dataset.go;
  if (e.target.closest('[data-open-loc]')) openLocSheet();
});

/* ---------- HEUTE ---------- */
let lastDayKey = '';
function renderHeader() {
  const L = loc();
  $('#locChipName').textContent = S.loc ? L.name : 'Standort wählen';
  $('#locChip').classList.toggle('unset', !S.loc);
  $('#locPrompt').hidden = !!S.loc;
  const official = dayTimes(todayCiv()).official;
  $('#methodPill').textContent = isDY() ? (official ? 'Diyanet' : 'Berechnet') : S.method === 'MAKKAH' ? 'Umm al-Qura' : S.method;
  renderSource();
}
const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s\-(/])(\S)/g, (m, a, b) => a + b.toUpperCase());
function renderSource() {
  const el = $('#timesSource');
  const official = dayTimes(todayCiv()).official;
  let html;
  if (!isDY()) html = `Berechnet nach ${esc(METHODS[S.method]?.name || S.method)}.`;
  else if (official) html = `<span class="src-ok">Offizielle Zeiten der Diyanet</span> für ${esc(titleCase(S.diyanet.name))}. <button type="button" class="link" data-open-dy>Diyanet-Ort ändern</button>`;
  else if (dyState === 'loading') html = 'Offizielle Diyanet-Zeiten werden geladen …';
  else if (dyState === 'unresolved') html = `<span class="src-warn">Für ${esc(loc().name)} ist kein Diyanet-Ort hinterlegt.</span> Die Zeiten sind berechnet und können einige Minuten abweichen. <button type="button" class="link" data-open-dy>Diyanet-Ort wählen</button>`;
  else html = `<span class="src-warn">Keine Verbindung zur Diyanet.</span> Die Zeiten sind berechnet und können einige Minuten abweichen. <button type="button" class="link" data-dy-retry>Erneut laden</button>`;
  el.innerHTML = html;
}

function renderTimes() {
  const c = todayCiv();
  const t = dayTimes(c);
  const now = Date.now();
  const cur = currentPrayer(now);
  const ol = $('#timesList');
  ol.innerHTML = PRAYERS.map((p0) => {
    const p = prayerLabel(p0, c);
    const at = t[p.k];
    const isCur = cur && cur.k === p.k && cur.day === civKey(c);
    const past = at.getTime() <= now && !isCur;
    const bell = p.noPrayer
      ? '<span class="bell-spacer"></span>'
      : `<button class="bell ${S.notify && S.prayersOn[p.k] ? 'on' : ''}" type="button" data-bell="${p.k}" aria-pressed="${S.notify && S.prayersOn[p.k]}" aria-label="Erinnerung für ${esc(p.de)} ${S.notify && S.prayersOn[p.k] ? 'aus' : 'ein'}schalten"><svg viewBox="0 0 24 24"><use href="#${S.notify && S.prayersOn[p.k] ? 'i-bell' : 'i-bell-off'}"/></svg></button>`;
    return `<li class="time-row ${isCur ? 'is-current' : ''} ${past ? 'is-past' : ''}">
      <span class="t-name">${isCur ? '<span class="now-tag">Jetzt</span>' : ''}<b>${esc(p.de)}</b><small>${esc(p.sub)}</small></span>
      <span class="t-time">${fmtTime(at)}</span>${bell}</li>`;
  }).join('');
  const hint = $('#notifyHint');
  if (!S.notify) hint.textContent = 'Tippe auf eine Glocke, um dich 15 Minuten vor dem Gebet erinnern zu lassen.'.replace('15', S.remind);
  else hint.textContent = `Erinnerung ${S.remind} Minuten vor jedem markierten Gebet.`;
}

$('#timesList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-bell]');
  if (!b) return;
  const k = b.dataset.bell;
  if (!S.notify) {
    const ok = await enableNotifications();
    if (!ok) return;
    PRAYERS.forEach((p) => !p.noPrayer && (S.prayersOn[p.k] = false));
    S.prayersOn[k] = true;
  } else {
    S.prayersOn[k] = !S.prayersOn[k];
  }
  save();
  renderTimes();
  renderSettings();
  scheduleNative();
  const p = PRAYERS.find((x) => x.k === k);
  toast(S.prayersOn[k] ? `Erinnerung für ${p.de} an` : `Erinnerung für ${p.de} aus`);
});

function prayerEvents(fromCiv, days) {
  const list = [];
  for (let i = 0; i < days; i++) {
    const c = addDays(fromCiv, i);
    const t = dayTimes(c);
    for (const p of PRAYERS) list.push({ ...prayerLabel(p, c), at: t[p.k], day: civKey(c), civ: c });
  }
  return list;
}
function currentPrayer(now) {
  const list = prayerEvents(addDays(todayCiv(), -1), 2).filter((p) => p.at.getTime() <= now);
  const last = list[list.length - 1];
  if (!last || last.noPrayer) return null;
  return last;
}
function nextPrayer(now) {
  return prayerEvents(todayCiv(), 2).find((p) => p.at.getTime() > now && !p.noPrayer);
}

function skyPhase(now) {
  const t = dayTimes(todayCiv());
  const n = now;
  if (n < t.fajr.getTime()) return 'night';
  if (n < t.sunrise.getTime() + 40 * 60e3) return 'dawn';
  if (n < t.maghrib.getTime() - 50 * 60e3) return 'day';
  if (n < t.isha.getTime()) return 'dusk';
  return 'night';
}

function renderSunpath() {
  const c = todayCiv();
  const t = dayTimes(c);
  const W = 360, H = 110, base = 58, A = 42;
  const noon = hoursLocal(t.dhuhr);
  const y = (h) => base - A * Math.cos((2 * Math.PI * (h - noon)) / 24);
  const x = (h) => (h / 24) * W;
  const horizon = y(hoursLocal(t.sunrise));
  let d = '';
  for (let i = 0; i <= 96; i++) {
    const h = (i / 96) * 24;
    d += `${i ? 'L' : 'M'}${x(h).toFixed(1)},${y(h).toFixed(1)}`;
  }
  const marks = PRAYERS.map((p) => {
    const h = hoursLocal(t[p.k]);
    return `<circle cx="${x(h).toFixed(1)}" cy="${y(h).toFixed(1)}" r="${p.noPrayer ? 2.5 : 3.6}" fill="${p.noPrayer ? 'rgba(255,255,255,.55)' : '#fff'}" />`;
  }).join('');
  const nh = hoursLocal(new Date());
  $('#sunpath').innerHTML = `
    <defs>
      <clipPath id="above"><rect x="0" y="-20" width="${W}" height="${horizon + 20}"/></clipPath>
      <clipPath id="below"><rect x="0" y="${horizon}" width="${W}" height="${H}"/></clipPath>
      <radialGradient id="glow"><stop offset="0" stop-color="#ffe6a6" stop-opacity=".95"/><stop offset="1" stop-color="#ffe6a6" stop-opacity="0"/></radialGradient>
    </defs>
    <line x1="0" x2="${W}" y1="${horizon}" y2="${horizon}" stroke="rgba(255,255,255,.28)" stroke-width="1" stroke-dasharray="3 4"/>
    <path d="${d}" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="1.6" clip-path="url(#above)"/>
    <path d="${d}" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="1.4" clip-path="url(#below)"/>
    ${marks}
    <circle cx="${x(nh).toFixed(1)}" cy="${y(nh).toFixed(1)}" r="16" fill="url(#glow)"/>
    <circle cx="${x(nh).toFixed(1)}" cy="${y(nh).toFixed(1)}" r="6" fill="#ffd77a" stroke="#fff" stroke-width="1.5"/>`;
}

function tick() {
  const now = Date.now();
  const c = todayCiv();
  const key = civKey(c) + S.method + S.asr + loc().name + S.hijriAdj;
  const nx = nextPrayer(now);
  if (key !== lastDayKey) {
    lastDayKey = key;
    const h = hijri(c);
    $('#skyHijri').textContent = hijriText(h);
    $('#skyHijriAr').textContent = hijriAr(h);
    $('#skyGreg').textContent = fmtGreg(c);
    renderVerse();
    renderEventTeaser();
  }
  const sky = $('#sky');
  const phase = 'phase-' + skyPhase(now);
  if (!sky.classList.contains(phase)) {
    sky.classList.remove('phase-dawn', 'phase-day', 'phase-dusk', 'phase-night');
    sky.classList.add(phase);
  }
  if (nx) {
    const diff = Math.max(0, nx.at.getTime() - now);
    const hh = Math.floor(diff / 3600e3), mm = Math.floor((diff % 3600e3) / 60e3), ss = Math.floor((diff % 60e3) / 1e3);
    $('#nextName').textContent = nx.de;
    $('#nextAr').textContent = nx.ar;
    $('#countdown').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    const tomorrow = nx.day !== civKey(c) ? 'morgen ' : '';
    $('#nextAt').textContent = `${tomorrow}um ${fmtTime(nx.at)} Uhr · ${loc().name}`;
    document.title = `${nx.de} in ${hh ? hh + ' Std. ' : ''}${mm} Min. · Nur`;
  }
  // Der islamische Tag beginnt mit Maghrib
  const t = dayTimes(c);
  const eve = $('#skyEve');
  if (now >= t.maghrib.getTime()) {
    const hn = hijri(addDays(c, 1));
    eve.hidden = false;
    eve.textContent = `Seit Maghrib hat der ${hn.d}. ${HIJRI_MONTHS[hn.m - 1][0]} begonnen.`;
  } else eve.hidden = true;

  if (now % 60000 < 1100 || !tick.did) {
    tick.did = true;
    renderTimes();
    renderSunpath();
  }
}

/* ---------- Vers des Tages ---------- */
let verseOffset = 0;
let verseData = null;
const memo = new Map();
async function getJSON(url) {
  if (memo.has(url)) return memo.get(url);
  const p = fetch(url).then((r) => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).then((j) => {
    if (j.code && j.code !== 200) throw new Error(j.status || 'Fehler');
    return j.data;
  });
  memo.set(url, p);
  p.catch(() => memo.delete(url));
  return p;
}

async function renderVerse() {
  const c = todayCiv();
  const idx = (((dayIndex(c) + verseOffset) % DAILY_VERSES.length) + DAILY_VERSES.length) % DAILY_VERSES.length;
  const ref = DAILY_VERSES[idx];
  const [s, a] = ref.split(':').map(Number);
  const meta = SURAHS[s - 1];
  $('#verseRef').textContent = `Sure ${s}, Vers ${a}`;
  const body = $('#verseBody');
  const cacheKey = `verse.${ref}.${S.translation}`;
  const cached = store.get(cacheKey, null);
  const show = (ar, de) => {
    verseData = { s, a, ar, de, name: meta[2] };
    body.innerHTML = `<p class="verse-ar" lang="ar" dir="rtl">${esc(ar)} <span class="ayah-end">﴿${arNum(a)}﴾</span></p>
      <p class="verse-de">${esc(de)}</p>
      <p class="verse-src">${esc(meta[2])} (${esc(meta[3])}) ${s}:${a}</p>`;
  };
  if (cached) return show(cached.ar, cached.de);
  body.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton short"></div>';
  try {
    const d = await getJSON(`${API}/ayah/${ref}/editions/quran-uthmani,${S.translation}`);
    const ar = stripBismillah(d[0].text, s, a);
    const de = d[1].text;
    store.set(cacheKey, { ar, de });
    if (DAILY_VERSES[idx] === ref) show(ar, de);
  } catch {
    verseData = { s, a, ar: '', de: '', name: meta[2] };
    body.innerHTML = `<p class="verse-src">${esc(meta[2])} ${s}:${a}</p><p class="muted">Der Vers lädt, sobald du wieder online bist.</p>`;
  }
}
$('#verseNext').addEventListener('click', () => {
  verseOffset += 1 + Math.floor(Math.random() * (DAILY_VERSES.length - 1));
  renderVerse();
});
$('#verseRead').addEventListener('click', () => {
  if (verseData) location.hash = `sure-${verseData.s}-${verseData.a}`;
});
$('#verseShare').addEventListener('click', async () => {
  if (!verseData) return;
  const text = `${verseData.ar}\n\n„${verseData.de}“\n— Quran ${verseData.s}:${verseData.a} (${verseData.name})`;
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Vers kopiert');
  } catch {
    toast('Kopieren war nicht möglich');
  }
});

function renderEventTeaser() {
  const up = upcomingEvents(todayCiv(), 400)[0];
  const el = $('#eventTeaser');
  if (!up) return (el.hidden = true);
  el.hidden = false;
  const days = up.inDays === 0 ? 'Heute' : up.inDays === 1 ? 'Morgen' : `${up.inDays}`;
  el.innerHTML = `<span class="et-text"><small>Nächster besonderer Tag</small><b>${esc(up.e[2])}</b><small>${fmtGreg(up.c, { weekday: 'short', day: 'numeric', month: 'long' })} · ${esc(hijriText(up.h))}</small></span>
    <span class="et-days">${days}${up.inDays > 1 ? '<small>Tage</small>' : ''}</span>`;
}

/* ---------- KALENDER ---------- */
let calCursor = null;
let calSel = null;
function monthBounds(c) {
  const h = hijri(c);
  let start = c;
  for (let i = 0; i < 31; i++) {
    const p = addDays(start, -1);
    if (hijri(p).m !== h.m) break;
    start = p;
  }
  let end = c;
  for (let i = 0; i < 31; i++) {
    const n = addDays(end, 1);
    if (hijri(n).m !== h.m) break;
    end = n;
  }
  return { start, end, h };
}
function renderCalendar() {
  const today = todayCiv();
  if (!calCursor) calCursor = today;
  if (!calSel) calSel = today;
  const { start, end, h } = monthBounds(calCursor);
  $('#calMonth').textContent = `${HIJRI_MONTHS[h.m - 1][0]} ${h.y}`;
  const g1 = fmtGreg(start, { month: 'long', year: 'numeric' });
  const g2 = fmtGreg(end, { month: 'long', year: 'numeric' });
  $('#calGreg').textContent = `${HIJRI_MONTHS[h.m - 1][1]} · ${g1 === g2 ? g1 : g1.replace(/ \d{4}$/, (y) => (g2.endsWith(y.trim()) ? '' : y)) + ' – ' + g2}`;
  $('#calSubtitle').textContent = `Heute ist der ${hijriText(hijri(today))}`;
  const lead = weekdayOf(start);
  let html = '';
  for (let i = 0; i < lead; i++) html += '<span></span>';
  for (let c = start; dayIndex(c) <= dayIndex(end); c = addDays(c, 1)) {
    const hd = hijri(c);
    const isToday = civKey(c) === civKey(today);
    const isSel = civKey(c) === civKey(calSel);
    const ev = eventOn(c);
    const gLabel = c.d === 1 || dayIndex(c) === dayIndex(start) ? `${c.d}.${c.m}.` : c.d;
    html += `<button type="button" class="cal-cell ${isToday ? 'is-today' : ''} ${isSel ? 'is-sel' : ''} ${ev ? 'has-event' : ''} ${weekdayOf(c) === 4 ? 'is-fri' : ''}"
      data-day="${civKey(c)}" aria-label="${hd.d}. ${esc(HIJRI_MONTHS[hd.m - 1][0])}, ${fmtGreg(c, { day: 'numeric', month: 'long' })}${ev ? ', ' + esc(ev[2]) : ''}">
      <span class="h">${hd.d}</span><span class="g">${gLabel}</span></button>`;
  }
  $('#calGrid').innerHTML = html;
  renderDayDetail();
  $('#eventsList').innerHTML = upcomingEvents(today, 400)
    .map((u) => `<li><b>${esc(u.e[2])}</b><span class="ev-in">${u.inDays === 0 ? 'Heute' : u.inDays === 1 ? 'Morgen' : 'in ' + u.inDays + ' Tagen'}</span>
      <small>${fmtGreg(u.c, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · ${u.h.d}. ${esc(HIJRI_MONTHS[u.h.m - 1][0])} · ${esc(u.e[3])}</small></li>`)
    .join('');
}
function renderDayDetail() {
  const c = calSel;
  const h = hijri(c);
  const ev = eventOn(c);
  const t = dayTimes(c);
  $('#dayDetail').innerHTML = `<div class="day-detail-head"><h2>${hijriText(h)}</h2><span class="day-detail-ar" lang="ar" dir="rtl">${hijriAr(h)}</span></div>
    <p class="muted">${fmtGreg(c)}${isDY() && !t.official ? ' · Zeiten berechnet' : ''}</p>
    ${ev ? `<p class="day-event"><b>${esc(ev[2])}</b> · ${esc(ev[3])}</p>` : ''}
    <div class="mini-times">${PRAYERS.map((p0) => {
      const p = prayerLabel(p0, c);
      return `<div><small>${esc(p.de)}</small><b>${fmtTime(t[p.k])}</b></div>`;
    }).join('')}</div>`;
}
$('#calGrid').addEventListener('click', (e) => {
  const b = e.target.closest('[data-day]');
  if (!b) return;
  const [y, m, d] = b.dataset.day.split('-').map(Number);
  calSel = { y, m, d };
  $$('.cal-cell.is-sel').forEach((x) => x.classList.remove('is-sel'));
  b.classList.add('is-sel');
  renderDayDetail();
});
$('#calPrev').addEventListener('click', () => {
  calCursor = addDays(monthBounds(calCursor).start, -1);
  renderCalendar();
});
$('#calNext').addEventListener('click', () => {
  calCursor = addDays(monthBounds(calCursor).end, 1);
  renderCalendar();
});
$('#calToday').addEventListener('click', () => {
  calCursor = calSel = todayCiv();
  renderCalendar();
});

/* ---------- QURAN ---------- */
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[ʿʾ'’`-]/g, '').replace(/\s+/g, ' ');
function renderSurahList() {
  const q = norm($('#surahSearch').value.trim());
  const list = SURAHS.filter((s) => !q || String(s[0]) === q || norm(s[2]).includes(q) || norm(s[3]).includes(q) || s[1].includes(q));
  $('#surahList').innerHTML = list.length
    ? list.map((s) => `<li><button class="surah" type="button" data-surah="${s[0]}">
      <span class="s-num">${s[0]}</span>
      <span class="s-main"><b>${esc(s[2])}</b><small>${esc(s[3])} · ${s[4]} Verse · ${s[5] === 'M' ? 'mekkanisch' : 'medinensisch'}</small></span>
      <span class="s-ar" lang="ar">${s[1]}</span></button></li>`).join('')
    : '<li class="empty">Keine Sure gefunden. Versuche es mit der Nummer, z. B. 36.</li>';
  const lr = S.lastRead;
  const cont = $('#continueRead');
  if (lr && SURAHS[lr.s - 1]) {
    const m = SURAHS[lr.s - 1];
    cont.hidden = false;
    cont.innerHTML = `<span><small>Weiterlesen</small><b>${esc(m[2])}, Vers ${lr.a}</b></span><span class="c-ar" lang="ar">${m[1]}</span>`;
  } else cont.hidden = true;
}
$('#surahSearch').addEventListener('input', renderSurahList);
$('#surahList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-surah]');
  if (b) location.hash = 'sure-' + b.dataset.surah;
});
$('#continueRead').addEventListener('click', () => {
  if (S.lastRead) location.hash = `sure-${S.lastRead.s}-${S.lastRead.a}`;
});
$('#readerBack').addEventListener('click', () => (location.hash = 'quran'));

function stripBismillah(text, s, a) {
  let t = String(text).replace(/^﻿/, '');
  if (s !== 1 && s !== 9 && a === 1 && t.startsWith('بِسْمِ')) {
    const w = t.split(' ');
    if (w.length > 4) t = w.slice(4).join(' ');
  }
  return t;
}

let reader = { s: 0, ayahs: [], key: '' };
const audio = new Audio();
audio.preload = 'none';
let playing = { s: 0, i: -1, continuous: false };

function closeReader() {
  $('#quranList').hidden = false;
  $('#reader').hidden = true;
  renderSurahList();
}

async function openSurah(n, target) {
  if (n < 1 || n > 114) return (location.hash = 'quran');
  const meta = SURAHS[n - 1];
  $('#quranList').hidden = true;
  $('#reader').hidden = false;
  $('#readerBarTitle').textContent = `${n}. ${meta[2]}`;
  $('#surahHead').innerHTML = `<p class="sh-ar" lang="ar">${meta[1]}</p><h1>${esc(meta[2])}</h1>
    <p>${esc(meta[3])} · ${meta[4]} Verse · ${meta[5] === 'M' ? 'in Mekka offenbart' : 'in Medina offenbart'}</p>
    ${n !== 1 && n !== 9 ? '<p class="bismillah" lang="ar" dir="rtl">بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ</p>' : ''}`;
  const pager = [];
  if (n > 1) pager.push(`<a class="btn btn-ghost" href="#sure-${n - 1}">← ${esc(SURAHS[n - 2][2])}</a>`);
  if (n < 114) pager.push(`<a class="btn btn-ghost" href="#sure-${n + 1}">${esc(SURAHS[n][2])} →</a>`);
  $('#readerPager').innerHTML = pager.join('');

  const key = `${n}|${S.translation}|${S.translit}`;
  const box = $('#ayahs');
  if (reader.key !== key) {
    stopAudio();
    reader = { s: n, ayahs: [], key };
    box.innerHTML = '<div class="reader-msg"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton short"></div></div>';
    const eds = ['quran-uthmani', S.translation].concat(S.translit ? ['en.transliteration'] : []);
    try {
      const d = await getJSON(`${API}/surah/${n}/editions/${eds.join(',')}`);
      if (reader.key !== key) return;
      reader.ayahs = d[0].ayahs.map((ay, i) => ({
        n: ay.numberInSurah,
        g: ay.number,
        ar: stripBismillah(ay.text, n, ay.numberInSurah),
        de: d[1].ayahs[i]?.text || '',
        tr: S.translit ? d[2]?.ayahs[i]?.text || '' : '',
      }));
      box.innerHTML = reader.ayahs.map((a) => `<article class="ayah" id="a-${a.n}" data-i="${a.n}">
        <div class="ayah-top"><span class="ayah-no">${n}:${a.n}</span>
          <span class="ayah-tools">
            <button type="button" data-act="play" aria-label="Vers ${a.n} anhören"><svg viewBox="0 0 24 24"><use href="#i-play"/></svg></button>
            <button type="button" data-act="mark" aria-label="Hier weiterlesen merken" class="${S.lastRead && S.lastRead.s === n && S.lastRead.a === a.n ? 'on' : ''}"><svg viewBox="0 0 24 24"><use href="#i-bookmark"/></svg></button>
            <button type="button" data-act="copy" aria-label="Vers kopieren"><svg viewBox="0 0 24 24"><use href="#i-copy"/></svg></button>
          </span></div>
        <p class="ayah-ar" lang="ar" dir="rtl">${esc(a.ar)} <span class="ayah-end">﴿${arNum(a.n)}﴾</span></p>
        ${a.tr ? `<p class="ayah-tr">${esc(a.tr)}</p>` : ''}
        <p class="ayah-de">${esc(a.de)}</p></article>`).join('');
    } catch {
      reader.key = '';
      box.innerHTML = `<div class="reader-msg"><p>Die Sure konnte nicht geladen werden. Prüfe deine Internetverbindung.</p>
        <button class="btn btn-ghost" type="button" id="retrySurah">Erneut versuchen</button></div>`;
      $('#retrySurah').addEventListener('click', () => openSurah(n, target));
      return;
    }
  }
  if (target) {
    const el = document.getElementById('a-' + target);
    if (el) {
      $$('.ayah.is-target').forEach((x) => x.classList.remove('is-target'));
      el.classList.add('is-target');
      requestAnimationFrame(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }
  } else window.scrollTo(0, 0);
  if (!target && (!S.lastRead || S.lastRead.s !== n)) {
    S.lastRead = { s: n, a: 1 };
    save();
  }
}

$('#ayahs').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const art = b.closest('.ayah');
  const i = +art.dataset.i;
  const ay = reader.ayahs[i - 1];
  if (b.dataset.act === 'play') {
    if (playing.i === i && !audio.paused) stopAudio();
    else playAyah(i, false);
  } else if (b.dataset.act === 'mark') {
    S.lastRead = { s: reader.s, a: i };
    save();
    $$('[data-act="mark"].on').forEach((x) => x.classList.remove('on'));
    b.classList.add('on');
    toast(`Gemerkt: ${SURAHS[reader.s - 1][2]}, Vers ${i}`);
  } else if (b.dataset.act === 'copy') {
    const text = `${ay.ar}\n\n${ay.de}\n— Quran ${reader.s}:${i}`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Vers kopiert');
    } catch {
      toast('Kopieren war nicht möglich');
    }
  }
});

function setPlayIcons() {
  $$('.ayah').forEach((el) => {
    const on = +el.dataset.i === playing.i && !audio.paused;
    el.classList.toggle('is-playing', on);
    el.querySelector('[data-act="play"] use').setAttribute('href', on ? '#i-pause' : '#i-play');
  });
  $('#readerPlayIcon').setAttribute('href', playing.continuous && !audio.paused ? '#i-pause' : '#i-play');
}
function playAyah(i, continuous) {
  const ay = reader.ayahs[i - 1];
  if (!ay) return stopAudio();
  playing = { s: reader.s, i, continuous };
  audio.src = `https://cdn.islamic.network/quran/audio/128/ar.alafasy/${ay.g}.mp3`;
  audio.play().then(setPlayIcons).catch(() => {
    toast('Die Rezitation konnte nicht abgespielt werden.');
    stopAudio();
  });
  if (continuous) document.getElementById('a-' + i)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setPlayIcons();
}
function stopAudio() {
  audio.pause();
  playing = { s: 0, i: -1, continuous: false };
  setPlayIcons();
}
audio.addEventListener('ended', () => {
  if (playing.continuous && playing.s === reader.s && playing.i < reader.ayahs.length) playAyah(playing.i + 1, true);
  else stopAudio();
});
audio.addEventListener('pause', setPlayIcons);
$('#readerPlay').addEventListener('click', () => {
  if (playing.continuous && !audio.paused) return stopAudio();
  if (!reader.ayahs.length) return;
  playAyah(playing.i > 0 && playing.s === reader.s ? playing.i : 1, true);
});

/* ---------- QIBLA ---------- */
const DIRS = ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'];
const dirName = (deg) => DIRS[Math.round(deg / 45) % 8];
let compass = { on: false, heading: null, smooth: null, got: false, buzzed: false, handler: null, evt: '' };

function drawDial(qibla) {
  let ticks = '';
  for (let a = 0; a < 360; a += 5) {
    const major = a % 30 === 0;
    const r1 = 140, r2 = major ? 126 : 132;
    const rad = (a - 90) * (Math.PI / 180);
    ticks += `<line x1="${150 + r1 * Math.cos(rad)}" y1="${150 + r1 * Math.sin(rad)}" x2="${150 + r2 * Math.cos(rad)}" y2="${150 + r2 * Math.sin(rad)}" stroke="var(--muted)" stroke-opacity="${major ? 0.9 : 0.45}" stroke-width="${major ? 1.6 : 1}"/>`;
  }
  const letters = [['N', 0], ['O', 90], ['S', 180], ['W', 270]].map(([l, a]) => {
    const rad = (a - 90) * (Math.PI / 180);
    return `<text x="${150 + 108 * Math.cos(rad)}" y="${150 + 108 * Math.sin(rad)}" text-anchor="middle" dominant-baseline="central" font-family="Manrope, sans-serif" font-weight="700" font-size="15" fill="${l === 'N' ? 'var(--danger)' : 'var(--fg)'}" transform="rotate(${a} ${150 + 108 * Math.cos(rad)} ${150 + 108 * Math.sin(rad)})">${l}</text>`;
  }).join('');
  const qr = (qibla - 90) * (Math.PI / 180);
  const kx = 150 + 118 * Math.cos(qr), ky = 150 + 118 * Math.sin(qr);
  $('#dial').innerHTML = `
    <circle cx="150" cy="150" r="146" fill="var(--surface-2)" stroke="var(--line)"/>
    <circle cx="150" cy="150" r="88" fill="var(--surface)" stroke="var(--line)"/>
    ${ticks}${letters}
    <line x1="${150 + 90 * Math.cos(qr)}" y1="${150 + 90 * Math.sin(qr)}" x2="${150 + 100 * Math.cos(qr)}" y2="${150 + 100 * Math.sin(qr)}" stroke="var(--gold)" stroke-width="3" stroke-linecap="round" opacity=".9"/>
    <g transform="translate(${kx - 15} ${ky - 15}) rotate(${qibla} 15 15)">
      <circle cx="15" cy="15" r="17" fill="var(--gold)"/>
      <svg x="4" y="4" width="22" height="22" viewBox="0 0 24 24" style="color:#14100a"><use href="#i-kaaba"/></svg>
    </g>`;
}
function renderQibla() {
  const L = loc();
  const q = qiblaBearing(L.lat, L.lon);
  const dist = distanceToKaaba(L.lat, L.lon);
  $('#qiblaSub').textContent = `Von ${L.name} liegt die Kaaba bei ${Math.round(q)}° (${dirName(q)}), ${Math.round(dist).toLocaleString('de-DE')} km entfernt.`;
  drawDial(q);
  if (!compass.on) {
    $('#dial').style.transform = 'rotate(0deg)';
    $('#compassDeg').textContent = `${Math.round(q)}°`;
    $('#compassState').textContent = 'Richtung Mekka ab Norden';
  }
}
function onOrientation(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (e.alpha != null && (e.absolute || compass.evt === 'deviceorientationabsolute')) {
    const so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    h = (360 - e.alpha + so) % 360;
  }
  if (h == null || Number.isNaN(h)) return;
  compass.got = true;
  // Glättung über den kürzesten Winkel
  if (compass.smooth == null) compass.smooth = h;
  else {
    let d = ((h - (compass.smooth % 360) + 540) % 360) - 180;
    compass.smooth += d * 0.25;
  }
  const heading = ((compass.smooth % 360) + 360) % 360;
  const L = loc();
  const q = qiblaBearing(L.lat, L.lon);
  $('#dial').style.transform = `rotate(${-compass.smooth}deg)`;
  const off = ((q - heading + 540) % 360) - 180;
  const aligned = Math.abs(off) < 5;
  $('#compass').classList.toggle('aligned', aligned);
  $('#compassDeg').textContent = `${Math.round(heading)}°`;
  $('#compassState').textContent = aligned ? 'Du schaust Richtung Mekka' : off > 0 ? `${Math.round(off)}° nach rechts drehen` : `${Math.round(-off)}° nach links drehen`;
  if (aligned && !compass.buzzed) {
    compass.buzzed = true;
    navigator.vibrate?.(60);
  }
  if (!aligned && Math.abs(off) > 12) compass.buzzed = false;
}
async function startCompass() {
  if (compass.on) return stopCompass();
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') {
        $('#compassState').textContent = 'Zugriff auf den Kompass wurde abgelehnt';
        return;
      }
    }
  } catch {}
  compass = { on: true, heading: null, smooth: null, got: false, buzzed: false, handler: onOrientation, evt: '' };
  compass.evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(compass.evt, onOrientation, true);
  $('#compassStart').textContent = 'Kompass stoppen';
  $('#compassState').textContent = 'Suche Sensor …';
  setTimeout(() => {
    if (compass.on && !compass.got) {
      stopCompass();
      $('#compassState').textContent = 'Kein Kompass-Sensor gefunden';
      $('#compassHint').textContent = 'Dieses Gerät meldet keine Himmelsrichtung, zum Beispiel ein Laptop. Richte dich nach Norden aus: die Kaaba liegt beim goldenen Symbol auf der Skala.';
    }
  }, 2500);
}
function stopCompass() {
  if (!compass.on) return;
  window.removeEventListener(compass.evt, onOrientation, true);
  compass.on = false;
  $('#compassStart').textContent = 'Kompass starten';
  $('#compass').classList.remove('aligned');
  if (current === 'qibla') renderQibla();
}
$('#compassStart').addEventListener('click', startCompass);

/* ---------- STANDORT ---------- */
const sheet = $('#locSheet');
function openLocSheet() {
  $('#locSearch').value = '';
  $('#gpsStatus').textContent = '';
  renderLocResults([], '');
  if (sheet.showModal) sheet.showModal();
  else sheet.setAttribute('open', '');
}
const closeSheet = () => (sheet.close ? sheet.close() : sheet.removeAttribute('open'));
$('#locChip').addEventListener('click', openLocSheet);
$('#locClose').addEventListener('click', closeSheet);
sheet.addEventListener('click', (e) => {
  if (e.target === sheet) closeSheet();
});

function setLocation(L, msg) {
  S.loc = { name: L.name, country: L.country || '', region: L.region || '', lat: +(+L.lat).toFixed(4), lon: +(+L.lon).toFixed(4), tz: L.tz || deviceTz(), source: L.source || 'search' };
  S.diyanet = null;
  dyData = null;
  save();
  timesCache.clear();
  partFmts.clear();
  timeFmts.clear();
  closeSheet();
  refreshAll();
  toast(msg || `Standort: ${S.loc.name}`);
  syncDiyanet();
}

const cityObj = (c) => ({ name: c[0], country: c[1], lat: c[2], lon: c[3], tz: c[4], region: c[5] });
let lastResults = [];
function renderLocResults(remote, q) {
  const nq = norm(q);
  const local = CITIES.filter((c) => !nq || norm(c[0]).includes(nq) || norm(c[1]).includes(nq)).map(cityObj);
  const seen = new Set(local.map((l) => l.name + l.country));
  const rem = remote.filter((r) => !seen.has(r.name + r.country));
  lastResults = [...rem, ...(nq ? local : local.slice(0, 12))];
  const item = (l, i) => `<li><button type="button" data-res="${i}"><span>${esc(l.name)}</span><small>${esc([l.region, l.country].filter(Boolean).join(', '))}</small></button></li>`;
  let html = '';
  if (rem.length) html += rem.map((l, i) => item(l, i)).join('');
  const locals = lastResults.slice(rem.length);
  if (locals.length) html += `<li class="loc-group">${nq ? 'Gespeicherte Städte' : 'Beliebte Städte'}</li>` + locals.map((l, i) => item(l, i + rem.length)).join('');
  if (!html && nq) html = `<li class="empty">${searchBusy ? 'Suche …' : 'Kein Ort gefunden. Prüfe die Schreibweise oder gib Koordinaten ein.'}</li>`;
  $('#locResults').innerHTML = html;
}
let searchTimer, searchBusy = false, searchSeq = 0;
$('#locSearch').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  clearTimeout(searchTimer);
  renderLocResults([], q);
  if (q.length < 2) return;
  searchTimer = setTimeout(async () => {
    const seq = ++searchSeq;
    searchBusy = true;
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=8&language=de&format=json`).then((x) => x.json());
      if (seq !== searchSeq) return;
      const res = (r.results || []).map((x) => ({ name: x.name, country: x.country || '', region: x.admin1 || '', lat: x.latitude, lon: x.longitude, tz: x.timezone || deviceTz() }));
      searchBusy = false;
      renderLocResults(res, q);
    } catch {
      searchBusy = false;
      if (seq === searchSeq) renderLocResults([], q);
    }
  }, 300);
});
$('#locResults').addEventListener('click', (e) => {
  const b = e.target.closest('[data-res]');
  if (b) setLocation(lastResults[+b.dataset.res]);
});
// Ortsname zu Koordinaten (höchstens 6 Sekunden warten, sonst ohne Namen weiter)
async function reverseName(lat, lon) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=de`, { signal: ctrl.signal }).then((x) => x.json());
    const a = r.address || {};
    return {
      name: a.city || a.town || a.village || a.municipality || a.county || 'Mein Standort',
      country: a.country || '',
      region: a.state || '',
    };
  } catch {
    return { name: 'Mein Standort', country: '', region: '' };
  } finally {
    clearTimeout(timer);
  }
}
const kmBetween = (a, b) => {
  const R = 6371, d = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * d) / 2) ** 2 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(((b.lon - a.lon) * d) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
function locate(opts = {}) {
  if (N.isNative) return N.getPosition();
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject({ code: 0 });
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60e3, ...opts });
  });
}
async function useDevicePosition(pos, quiet) {
  const { latitude: lat, longitude: lon } = pos.coords;
  // Nur übernehmen, wenn es noch keinen Standort gibt oder du dich merklich bewegt hast
  if (quiet && S.loc && S.loc.source === 'gps' && kmBetween(S.loc, { lat, lon }) < 3) return;
  const n = await reverseName(lat, lon);
  setLocation({ ...n, lat, lon, tz: deviceTz(), source: 'gps' }, quiet ? `Standort aktualisiert: ${n.name}` : `Standort erkannt: ${n.name}`);
}
$('#useGps').addEventListener('click', async () => {
  const st = $('#gpsStatus');
  if (!N.isNative && !('geolocation' in navigator)) return (st.textContent = 'Dein Browser kann den Standort nicht bestimmen. Suche deinen Ort stattdessen.');
  st.textContent = 'Standort wird bestimmt …';
  try {
    const pos = await locate();
    st.textContent = 'Ort wird ermittelt …';
    await useDevicePosition(pos, false);
  } catch (err) {
    st.textContent = err && err.code === 1
      ? (N.isNative
        ? 'Du hast den Zugriff auf den Standort abgelehnt. Erlaube ihn in den Einstellungen deines Handys bei der App Nur oder suche deinen Ort.'
        : 'Du hast den Zugriff auf den Standort abgelehnt. Erlaube ihn in den Einstellungen deines Handys (Safari bzw. Chrome → Standort) oder suche deinen Ort.')
      : 'Der Standort konnte nicht bestimmt werden. Suche deinen Ort stattdessen.';
  }
});
// Beim Start: Ist die Standort-Freigabe schon erteilt, wird sie automatisch genutzt
async function autoLocate() {
  if (S.loc && S.loc.source !== 'gps') return; // selbst gewählter Ort hat Vorrang
  let state = 'unknown';
  try {
    state = N.isNative ? await N.locationPermission() : (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch {}
  if (state !== 'granted') return;
  try {
    await useDevicePosition(await locate(), true);
  } catch {}
}
$('#manualForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const lat = parseFloat($('#mLat').value), lon = parseFloat($('#mLon').value);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return toast('Bitte gültige Koordinaten eingeben');
  setLocation({ name: $('#mName').value.trim() || 'Eigener Ort', country: '', lat, lon, tz: deviceTz(), source: 'manual' });
});

/* ---------- ERINNERUNGEN ---------- */
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let nativePerm = 'prompt'; // Stand der Mitteilungs-Freigabe in der App
let nativeSched = null; // { count, last } der zuletzt geplanten Erinnerungen
const notifyPerm = () =>
  N.isNative ? (nativePerm === 'granted' ? 'granted' : nativePerm === 'denied' ? 'denied' : 'default')
    : 'Notification' in window ? Notification.permission : 'unsupported';

async function enableNotifications() {
  if (N.isNative) {
    let p = await N.notifyPermission();
    if (p !== 'granted' && p !== 'denied') p = await N.requestNotifyPermission();
    nativePerm = p;
    if (p !== 'granted') {
      S.notify = false;
      S.wantNotify = true;
      save();
      renderSettings();
      showNotifyHelp();
      return false;
    }
    S.notify = true;
    S.wantNotify = false;
    save();
    scheduleNative();
    checkExactAlarm();
    return true;
  }
  if (!('Notification' in window)) {
    if (isIOS) showNotifyHelp();
    else toast('Dieser Browser unterstützt keine Benachrichtigungen.');
    return false;
  }
  let p = Notification.permission;
  if (p === 'default') p = await Notification.requestPermission();
  if (p !== 'granted') {
    // Wunsch merken: sobald die Freigabe in den Einstellungen erteilt ist, schaltet Nur sich selbst ein
    S.notify = false;
    S.wantNotify = true;
    save();
    renderSettings();
    if (p === 'denied') showNotifyHelp();
    else toast('Benachrichtigungen wurden nicht erlaubt.');
    return false;
  }
  S.notify = true;
  S.wantNotify = false;
  save();
  return true;
}
// Anleitung passend zum Gerät, wie man blockierte Benachrichtigungen wieder erlaubt
function notifyHelpHtml() {
  const android = /android/i.test(navigator.userAgent);
  if (N.platform === 'ios')
    return `<b>So erlaubst du Mitteilungen für Nur:</b>
      <ol><li>Öffne die <b>Einstellungen</b> deines iPhones.</li>
      <li>Scrolle nach unten zu <b>Apps</b> und tippe auf <b>Nur</b>.</li>
      <li>Tippe auf <b>Mitteilungen</b> und schalte <b>Mitteilungen erlauben</b> ein.</li>
      <li>Komm zurück zu Nur. Die Erinnerungen schalten sich dann selbst ein.</li></ol>`;
  if (N.platform === 'android')
    return `<b>So erlaubst du Benachrichtigungen für Nur:</b>
      <ol><li>Öffne die <b>Einstellungen</b> deines Handys, dann <b>Apps</b> und <b>Nur</b>.</li>
      <li>Tippe auf <b>Benachrichtigungen</b> und schalte sie ein.</li>
      <li>Komm zurück zu Nur. Die Erinnerungen schalten sich dann selbst ein.</li></ol>`;
  if (isIOS && isStandalone())
    return `<b>So erlaubst du Benachrichtigungen auf dem iPhone:</b>
      <ol><li>Öffne die <b>Einstellungen</b> deines iPhones.</li>
      <li>Tippe auf <b>Mitteilungen</b> und such in der Liste <b>Nur</b>.</li>
      <li>Schalte <b>Mitteilungen erlauben</b> ein.</li>
      <li>Komm zurück zu Nur. Die Erinnerungen schalten sich dann selbst ein.</li></ol>
      <p>Steht Nur nicht in der Liste: Lösche Nur vom Home-Bildschirm, öffne den Link neu in Safari, lege ihn wieder auf den Home-Bildschirm und tippe beim Einschalten auf <b>Erlauben</b>.</p>`;
  if (isIOS)
    return `<b>Auf dem iPhone gehen Benachrichtigungen nur aus dem Home-Bildschirm:</b>
      <ol><li>Tippe in Safari unten auf das <b>Teilen-Symbol</b>.</li>
      <li>Wähle <b>Zum Home-Bildschirm</b>.</li>
      <li>Öffne Nur über das neue Symbol und schalte die Erinnerung dort ein.</li></ol>`;
  if (android && isStandalone())
    return `<b>So erlaubst du Benachrichtigungen auf Android:</b>
      <ol><li>Halte das Nur-Symbol auf dem Startbildschirm gedrückt.</li>
      <li>Tippe auf <b>App-Info</b> (ⓘ), dann auf <b>Benachrichtigungen</b>.</li>
      <li>Schalte die Benachrichtigungen ein und komm zurück zu Nur.</li></ol>`;
  if (android)
    return `<b>So erlaubst du Benachrichtigungen in Chrome:</b>
      <ol><li>Tippe oben links neben der Adresse auf das <b>Schloss- bzw. Regler-Symbol</b>.</li>
      <li>Tippe auf <b>Berechtigungen</b> bzw. <b>Benachrichtigungen</b> und wähle <b>Zulassen</b>.</li>
      <li>Lade die Seite neu.</li></ol>`;
  return `<b>So erlaubst du Benachrichtigungen im Browser:</b>
    <ol><li>Klicke links neben der Adresse auf das <b>Schloss- bzw. Regler-Symbol</b>.</li>
    <li>Stelle <b>Benachrichtigungen</b> auf <b>Zulassen</b>.</li>
    <li>Lade die Seite neu.</li></ol>`;
}
function showNotifyHelp() {
  const box = $('#notifyHelp');
  box.innerHTML = notifyHelpHtml();
  box.hidden = false;
  if (current !== 'einstellungen') location.hash = 'einstellungen';
  setTimeout(() => box.scrollIntoView({ block: 'center', behavior: 'smooth' }), 120);
}
// Nach der Rückkehr aus den Einstellungen: Freigabe erteilt? Dann Erinnerungen automatisch an
async function recheckNotifyPermission() {
  if (N.isNative) nativePerm = await N.notifyPermission();
  else if (!('Notification' in window)) return;
  if (notifyPerm() === 'granted' && S.wantNotify && !S.notify) {
    S.notify = true;
    S.wantNotify = false;
    save();
    primeSent();
    toast(`Erinnerungen sind jetzt an (${S.remind} Minuten vorher)`);
  }
  renderSettings();
  renderTimes();
  scheduleNative();
  if (N.isNative && S.notify) checkExactAlarm();
}

// App: Erinnerungen im Voraus beim System anmelden (kommen auch bei geschlossener App)
let schedTimer;
function scheduleNative() {
  if (!N.isNative) return;
  clearTimeout(schedTimer);
  schedTimer = setTimeout(doScheduleNative, 600);
}
async function doScheduleNative() {
  if (!S.notify || nativePerm !== 'granted') {
    await N.cancelAll();
    nativeSched = null;
    return;
  }
  const items = [];
  const days = N.platform === 'ios' ? 14 : 30;
  for (const p of prayerEvents(todayCiv(), days)) {
    if (p.noPrayer || !S.prayersOn[p.k]) continue;
    const id = 1000 + dayIndex(p.civ) * 20 + PRAYERS.findIndex((x) => x.k === p.k) * 2;
    items.push({ id, at: new Date(p.at.getTime() - S.remind * 60e3), title: `${p.de} in ${S.remind} Minuten`, body: `${p.sub} um ${fmtTime(p.at)} Uhr · ${loc().name}` });
    if (S.atTime) items.push({ id: id + 1, at: p.at, title: `Zeit für ${p.de}`, body: `${p.ar} · ${fmtTime(p.at)} Uhr in ${loc().name}` });
  }
  items.sort((a, b) => a.at - b.at);
  nativeSched = await N.reschedule(items, { title: 'Nur: Erinnerungen verlängern', body: 'Öffne Nur kurz, damit deine Gebetserinnerungen weiterlaufen.' });
  renderSettings();
}
// Android 12+: ohne „Wecker & Erinnerungen“ können Erinnerungen einige Minuten zu spät kommen
async function checkExactAlarm() {
  if (N.platform !== 'android') return;
  $('#exactHint').hidden = (await N.exactAlarmState()) === 'granted';
}
async function showNote(title, body, tag) {
  const opts = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', vibrate: [180, 80, 180], renotify: true, data: { url: location.href.split('#')[0] + '#heute' } };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) return await reg.showNotification(title, opts);
  } catch {}
  try {
    new Notification(title, opts);
  } catch {}
}
const sent = new Set(store.get('sent', []));
function checkReminders() {
  if (N.isNative) return; // in der App übernimmt das System die Erinnerungen
  if (!S.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const now = Date.now();
  for (const p of prayerEvents(addDays(todayCiv(), 0), 2)) {
    if (p.noPrayer || !S.prayersOn[p.k]) continue;
    const at = p.at.getTime();
    const before = at - S.remind * 60e3;
    const k1 = `${p.k}@${at}`;
    if (now >= before && now < at && !sent.has(k1)) {
      sent.add(k1);
      const mins = Math.max(1, Math.round((at - now) / 60e3));
      showNote(`${p.de} in ${mins} Minuten`, `${p.sub} um ${fmtTime(p.at)} Uhr · ${loc().name}`, k1);
    }
    const k2 = `${p.k}#${at}`;
    if (S.atTime && now >= at && now < at + 10 * 60e3 && !sent.has(k2)) {
      sent.add(k2);
      showNote(`Zeit für ${p.de}`, `${p.ar} · ${fmtTime(p.at)} Uhr in ${loc().name}`, k2);
    }
  }
  const keep = [...sent].filter((k) => +k.split(/[@#]/)[1] > now - 2 * 864e5);
  store.set('sent', keep);
}
function primeSent() {
  // Verpasste Erinnerungen aus der Vergangenheit nicht nachträglich zeigen
  const now = Date.now();
  for (const p of prayerEvents(addDays(todayCiv(), -1), 3)) {
    const at = p.at.getTime();
    if (at - S.remind * 60e3 < now - 60e3 && at <= now) {
      sent.add(`${p.k}@${at}`);
    }
    if (at + 10 * 60e3 < now) sent.add(`${p.k}#${at}`);
  }
}

function buildIcs() {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  const L = loc();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Nur//Gebetszeiten//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:Gebetszeiten ${L.name}`];
  const now = new Date();
  for (const p of prayerEvents(todayCiv(), 30)) {
    if (p.noPrayer || !S.prayersOn[p.k] || p.at < now) continue;
    const end = new Date(p.at.getTime() + 15 * 60e3);
    lines.push('BEGIN:VEVENT', `UID:${p.k}-${p.day}-${L.lat}-${L.lon}@nur`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(p.at)}`, `DTEND:${stamp(end)}`,
      `SUMMARY:${p.de} (${p.sub})`, `DESCRIPTION:Gebetszeit in ${L.name}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${p.de} in ${S.remind} Minuten`, `TRIGGER:-PT${S.remind}M`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
$('#exportIcs').addEventListener('click', () => {
  const blob = new Blob([buildIcs()], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gebetszeiten-${norm(loc().name).replace(/\s+/g, '-')}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Kalenderdatei erstellt. Öffne sie, um die Termine hinzuzufügen.');
});
$('#testNotify').addEventListener('click', async () => {
  if (!(await enableNotifications())) return;
  renderSettings();
  renderTimes();
  const nx = nextPrayer(Date.now());
  const title = `${nx ? nx.de : 'Gebet'} in ${S.remind} Minuten`;
  const body = `So sieht deine Erinnerung aus · ${loc().name}`;
  if (N.isNative) {
    await N.testNotification(title, body).catch(() => toast('Die Test-Erinnerung konnte nicht geplant werden.'));
    toast('Die Test-Erinnerung kommt in 3 Sekunden');
    return;
  }
  showNote(title, body, 'nur-test');
});

/* ---------- EINSTELLUNGEN ---------- */
function renderSettings() {
  const L = loc();
  $('#setLocName').textContent = S.loc ? `${L.name}${L.country ? ', ' + L.country : ''}` : 'Noch nicht festgelegt (Berlin)';
  $('#setLocMeta').textContent = `${L.lat.toFixed(3)}°, ${L.lon.toFixed(3)}° · ${L.tz.replace('_', ' ')}${S.loc?.source === 'gps' ? ' · per GPS' : ''}`;
  $('#setNotify').checked = !!S.notify;
  const perm = notifyPerm();
  const until = N.isNative && nativeSched && nativeSched.last
    ? ` · geplant bis ${nativeSched.last.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}` : '';
  $('#notifyState').textContent =
    perm === 'unsupported' ? (isIOS ? 'Erst auf den Home-Bildschirm legen' : 'Von diesem Browser nicht unterstützt')
      : perm === 'denied' ? 'Auf diesem Gerät blockiert'
      : S.notify ? `An · ${S.remind} Minuten vorher${until}` : 'Aus';
  $('#setRemind').value = String(S.remind);
  $('#setAtTime').checked = !!S.atTime;
  $('#prayerChips').innerHTML = PRAYERS.filter((p) => !p.noPrayer).map((p) => `<button type="button" class="chip" data-chip="${p.k}" aria-pressed="${!!S.prayersOn[p.k]}">${esc(p.de)}</button>`).join('');
  $('#setMethod').innerHTML = Object.entries(METHODS).map(([k, m]) => `<option value="${k}">${esc(m.name)}</option>`).join('');
  $('#setMethod').value = S.method;
  $('#setAsr').value = isDY() ? 'shafi' : S.asr;
  $('#setAsr').disabled = isDY();
  $('#asrHint').hidden = !isDY();
  $('#dyRow').hidden = !isDY();
  $('#setDyName').textContent = S.diyanet ? titleCase(S.diyanet.name) : dyState === 'loading' ? 'Wird gesucht …' : 'Nicht gefunden';
  $('#setDyMeta').textContent = S.diyanet ? `${titleCase(S.diyanet.region)}, ${titleCase(S.diyanet.country)}` : 'Bitte selbst auswählen';
  $('#setHijri').value = String(S.hijriAdj);
  $('#setTrans').value = S.translation;
  $('#setTranslit').checked = !!S.translit;
  $('#setSize').value = String(S.arScale);
  $$('#themeSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.themeVal === S.theme)));
  $('#iosHint').hidden = N.isNative || !(isIOS && !isStandalone());
  $('#exportIcs').hidden = N.isNative;
  $('#notifyExplain').textContent = N.isNative
    ? (N.platform === 'ios'
      ? 'Nur meldet die Erinnerungen beim iPhone an. Sie kommen auch, wenn die App geschlossen ist. Das iPhone erlaubt etwa 12 Tage im Voraus. Öffne Nur ab und zu, dann plant die App automatisch nach.'
      : 'Nur meldet die Erinnerungen für die nächsten 30 Tage beim Handy an. Sie kommen auch, wenn die App geschlossen ist.')
    : 'Nur erinnert dich, solange die App geöffnet ist oder im Hintergrund läuft. Für Erinnerungen auch bei geschlossener App übernimmst du die Gebetszeiten der nächsten 30 Tage mit Alarm in deinen Handy-Kalender.';
  const blocked = perm === 'denied' || (perm === 'unsupported' && isIOS);
  $('#notifyFix').hidden = !blocked;
  if (!blocked) $('#notifyHelp').hidden = true;
}
$('#setNotify').addEventListener('change', async (e) => {
  if (e.target.checked) {
    const ok = await enableNotifications();
    e.target.checked = ok;
    if (ok) {
      primeSent();
      toast(`Erinnerung ${S.remind} Minuten vor dem Gebet ist an`);
    }
  } else {
    S.notify = false;
    S.wantNotify = false;
    save();
  }
  renderSettings();
  renderTimes();
  scheduleNative();
});
$('#exactBtn').addEventListener('click', async () => {
  await N.openExactAlarmSetting();
  checkExactAlarm();
});
$('#notifyFix').addEventListener('click', showNotifyHelp);
window.addEventListener('focus', () => recheckNotifyPermission());
$('#setRemind').addEventListener('change', (e) => {
  S.remind = +e.target.value;
  save();
  primeSent();
  renderSettings();
  renderTimes();
  scheduleNative();
});
$('#setAtTime').addEventListener('change', (e) => {
  S.atTime = e.target.checked;
  save();
  scheduleNative();
});
$('#prayerChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-chip]');
  if (!b) return;
  S.prayersOn[b.dataset.chip] = !S.prayersOn[b.dataset.chip];
  save();
  renderSettings();
  renderTimes();
  scheduleNative();
});
$('#setMethod').addEventListener('change', (e) => {
  S.method = e.target.value;
  save();
  timesCache.clear();
  computeHijriAuto();
  refreshAll();
  syncDiyanet();
});
$('#setAsr').addEventListener('change', (e) => {
  S.asr = e.target.value;
  save();
  timesCache.clear();
  refreshAll();
});
$('#setHijri').addEventListener('change', (e) => {
  S.hijriAdj = +e.target.value;
  save();
  hijriCache.clear();
  refreshAll();
});
$('#setTrans').addEventListener('change', (e) => {
  S.translation = e.target.value;
  save();
  renderVerse();
});
$('#setTranslit').addEventListener('change', (e) => {
  S.translit = e.target.checked;
  save();
});
$('#setSize').addEventListener('input', (e) => {
  S.arScale = +e.target.value;
  applyLook();
  save();
});
$('#themeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-theme-val]');
  if (!b) return;
  S.theme = b.dataset.themeVal;
  save();
  applyLook();
  renderSettings();
});
function applyLook() {
  const r = document.documentElement;
  if (S.theme === 'auto') r.removeAttribute('data-theme');
  else r.setAttribute('data-theme', S.theme);
  r.style.setProperty('--ar-scale', S.arScale);
  const dark = S.theme === 'dark' || (S.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#0b1420' : '#eef2f1');
}

/* ---------- Installation & Service Worker ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  $('#installBtn').hidden = false;
});
$('#installBtn').addEventListener('click', async () => {
  if (!installEvt) return;
  installEvt.prompt();
  await installEvt.userChoice.catch(() => {});
  installEvt = null;
  $('#installBtn').hidden = true;
});
if (!N.isNative && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

/* ---------- Diyanet laden ---------- */
let dySyncing = false;
let dyPending = false;
const locToken = () => `${loc().lat},${loc().lon}`;
async function syncDiyanet(force = false) {
  if (!isDY()) return;
  if (dySyncing) {
    dyPending = true; // Standort hat sich während des Ladens geändert: danach erneut
    return;
  }
  dySyncing = true;
  const token = locToken();
  try {
    if (!S.diyanet) {
      dyState = 'loading';
      renderSource();
      renderSettings();
      try {
        const r = await DY.resolvePlace(loc());
        if (token !== locToken()) return; // veraltet, Standort wurde inzwischen geändert
        if (r.place) {
          S.diyanet = { ...r.place, for: token };
          save();
        } else {
          dyState = 'unresolved';
          dyHint = r.hint || {};
          return;
        }
      } catch {
        dyState = 'error';
        return;
      }
    }
    dyData = DY.cachedTimes(S.diyanet.id);
    const today = civKey(todayCiv());
    const ahead = civKey(addDays(todayCiv(), 7));
    const fresh = dyData && dyData.days[today] && dyData.days[ahead] && Date.now() - dyData.t < 3 * 864e5;
    if (fresh && !force) {
      dyState = 'ok';
      return;
    }
    dyState = 'loading';
    applyDiyanet();
    try {
      const id = S.diyanet.id;
      const data = await DY.fetchTimes(id);
      if (!S.diyanet || S.diyanet.id !== id) return;
      dyData = data;
      dyState = 'ok';
    } catch {
      dyState = dyData && dyData.days[today] ? 'ok' : 'error';
    }
  } finally {
    dySyncing = false;
    if (dyPending) {
      dyPending = false;
      setTimeout(() => syncDiyanet(), 0);
    } else applyDiyanet();
  }
}
function applyDiyanet() {
  timesCache.clear();
  computeHijriAuto();
  refreshAll();
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-open-dy]')) openDySheet();
  if (e.target.closest('[data-dy-retry]')) syncDiyanet(true);
});

/* Diyanet-Ort selbst wählen */
const dySheet = $('#dySheet');
async function fillSelect(sel, items, id, name, selected, placeholder) {
  sel.innerHTML = `<option value="">${placeholder}</option>` + items.map((x) => `<option value="${esc(x[id])}">${esc(titleCase(x[name]))}</option>`).join('');
  if (selected && items.some((x) => x[id] === selected)) sel.value = selected;
}
async function dyLoadRegions(countryId, regionId, placeId) {
  const rs = countryId ? await DY.regions(countryId) : [];
  await fillSelect($('#dyRegion'), rs, 'SehirID', 'SehirAdi', regionId, 'Bundesland / Provinz wählen');
  $('#dyRegion').disabled = !countryId;
  await dyLoadPlaces($('#dyRegion').value, placeId);
}
async function dyLoadPlaces(regionId, placeId) {
  const ps = regionId ? await DY.places(regionId) : [];
  await fillSelect($('#dyPlace'), ps, 'IlceID', 'IlceAdi', placeId, 'Ort wählen');
  $('#dyPlace').disabled = !regionId;
  $('#dySave').disabled = !$('#dyPlace').value;
}
async function openDySheet() {
  $('#dyStatus').textContent = 'Lade Orte der Diyanet …';
  dySheet.showModal ? dySheet.showModal() : dySheet.setAttribute('open', '');
  try {
    const cs = await DY.countries();
    const cur = S.diyanet || dyHint || {};
    const de = cs.find((c) => c.UlkeAdiEn === 'GERMANY');
    const named = cs.map((c) => ({ ...c, Name: DY.countryName(c) })).sort((a, b) => a.Name.localeCompare(b.Name, 'de'));
    await fillSelect($('#dyCountry'), named, 'UlkeID', 'Name', cur.countryId || (de && de.UlkeID), 'Land wählen');
    await dyLoadRegions($('#dyCountry').value, cur.regionId, S.diyanet && S.diyanet.id);
    $('#dyStatus').textContent = 'Wähle den Ort, der deinem Wohnort am nächsten liegt.';
  } catch {
    $('#dyStatus').textContent = 'Die Orte konnten nicht geladen werden. Prüfe deine Internetverbindung.';
  }
}
$('#dyCountry').addEventListener('change', (e) => dyLoadRegions(e.target.value).catch(() => {}));
$('#dyRegion').addEventListener('change', (e) => dyLoadPlaces(e.target.value).catch(() => {}));
$('#dyPlace').addEventListener('change', (e) => ($('#dySave').disabled = !e.target.value));
$('#dyClose').addEventListener('click', () => dySheet.close());
dySheet.addEventListener('click', (e) => e.target === dySheet && dySheet.close());
$('#dySave').addEventListener('click', () => {
  const opt = (sel) => sel.options[sel.selectedIndex];
  const place = {
    id: $('#dyPlace').value,
    name: opt($('#dyPlace')).text.toUpperCase(),
    region: opt($('#dyRegion')).text.toUpperCase(),
    regionId: $('#dyRegion').value,
    country: opt($('#dyCountry')).text.toUpperCase(),
    countryId: $('#dyCountry').value,
  };
  if (!place.id) return;
  S.diyanet = { ...place, manual: true };
  S.method = 'DIYANET';
  dyData = null;
  save();
  dySheet.close();
  toast(`Diyanet-Ort: ${titleCase(place.name)}`);
  syncDiyanet(true);
});

/* ---------- Start ---------- */
function refreshAll() {
  lastDayKey = '';
  tick.did = false;
  renderHeader();
  renderSettings();
  tick();
  if (current === 'kalender') renderCalendar();
  if (current === 'qibla') renderQibla();
  scheduleNative();
}
applyLook();
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyLook);
primeSent();
route();
// Automatisch gefundener Diyanet-Ort muss zum aktuellen Standort gehören (repariert alte Einträge)
if (S.diyanet && !S.diyanet.manual && S.diyanet.for !== locToken()) {
  S.diyanet = null;
  save();
}
if (isDY() && S.diyanet) {
  dyData = DY.cachedTimes(S.diyanet.id);
  computeHijriAuto();
}
refreshAll();
syncDiyanet();
autoLocate();
setInterval(tick, 1000);
setInterval(checkReminders, 20000);
setInterval(() => syncDiyanet(), 3600e3);
checkReminders();
function onForeground() {
  tick.did = false;
  tick();
  checkReminders();
  syncDiyanet();
  autoLocate();
  recheckNotifyPermission();
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) onForeground();
});
if (N.isNative) {
  document.documentElement.classList.add('native', 'native-' + N.platform);
  N.init().then(() => recheckNotifyPermission());
  N.onResume(onForeground);
}
