// Offizielle Gebetszeiten der Diyanet (Präsidium für Religionsangelegenheiten der Türkei),
// abgerufen über den öffentlichen Spiegel ezanvakti.emushaf.net (Daten von namazvakitleri.diyanet.gov.tr).

const BASE = 'https://ezanvakti.emushaf.net';

const ls = {
  get(k, d) {
    try {
      const v = localStorage.getItem('nur.dy.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('nur.dy.' + k, JSON.stringify(v));
    } catch {}
  },
};

async function getList(path, maxAgeDays = 30) {
  const hit = ls.get('list' + path, null);
  if (hit && Date.now() - hit.t < maxAgeDays * 864e5) return hit.d;
  try {
    const r = await fetch(BASE + path);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (!Array.isArray(d)) throw new Error('Ungültige Antwort');
    ls.set('list' + path, { t: Date.now(), d });
    return d;
  } catch (e) {
    if (hit) return hit.d;
    throw e;
  }
}

export const countries = () => getList('/ulkeler');
export const regions = (countryId) => getList('/sehirler/' + countryId);
export const places = (regionId) => getList('/ilceler/' + regionId);

// Vergleichsschlüssel: ohne Akzente/Umlaute, Großbuchstaben, nur Buchstaben und Ziffern
export const key = (s) =>
  String(s || '')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();

const COUNTRY_DE = {
  DEUTSCHLAND: 'GERMANY', OSTERREICH: 'AUSTRIA', SCHWEIZ: 'SWITZERLAND', NIEDERLANDE: 'NETHERLANDS',
  BELGIEN: 'BELGIUM', FRANKREICH: 'FRANCE', TURKEI: 'TURKIYE', TURKIYE: 'TURKIYE', TURKEY: 'TURKIYE',
  'VEREINIGTES KONIGREICH': 'UNITED KINGDOM', GROSSBRITANNIEN: 'UNITED KINGDOM', ITALIEN: 'ITALY', SPANIEN: 'SPAIN',
  DANEMARK: 'DENMARK', SCHWEDEN: 'SWEDEN', NORWEGEN: 'NORWAY', FINNLAND: 'FINLAND', POLEN: 'POLAND',
  TSCHECHIEN: 'CZECHIA', 'BOSNIEN UND HERZEGOWINA': 'BOSNIA HERZEGOVINA', KOSOVO: 'KOSOVO', NORDMAZEDONIEN: 'NORTH MACEDONIA',
  ALBANIEN: 'ALBANIA', SERBIEN: 'SERBIA', KROATIEN: 'CROATIA', GRIECHENLAND: 'GREECE', BULGARIEN: 'BULGARIA',
  RUMANIEN: 'ROMANIA', UNGARN: 'HUNGARY', LUXEMBURG: 'LUXEMBOURG', IRLAND: 'IRELAND', PORTUGAL: 'PORTUGAL',
  'SAUDI ARABIEN': 'SAUDI ARABIA', AGYPTEN: 'EGYPT', 'VEREINIGTE ARABISCHE EMIRATE': 'UNITED ARAB EMIRATES',
  MAROKKO: 'MOROCCO', TUNESIEN: 'TUNISIA', ALGERIEN: 'ALGERIA', LIBANON: 'LEBANON', JORDANIEN: 'JORDAN',
  IRAK: 'IRAQ', SYRIEN: 'SYRIA', INDONESIEN: 'INDONESIA', USA: 'UNITED STATES', 'VEREINIGTE STAATEN': 'UNITED STATES',
  'VEREINIGTE STAATEN VON AMERIKA': 'UNITED STATES', KANADA: 'CANADA', AUSTRALIEN: 'AUSTRALIA', ASERBAIDSCHAN: 'AZERBAIJAN',
  KATAR: 'QATAR', KUWAIT: 'KUWAIT', OMAN: 'OMAN', PAKISTAN: 'PAKISTAN', INDIEN: 'INDIA', MALAYSIA: 'MALAYSIA',
  IRAN: 'IRAN', RUSSLAND: 'RUSSIA', UKRAINE: 'UKRAINE', GEORGIEN: 'GEORGIA', 'NORDZYPERN': 'NORTHERN CYPRUS',
};

const DE_NAME = {};
for (const [de, en] of Object.entries(COUNTRY_DE)) if (!DE_NAME[en]) DE_NAME[en] = de;
DE_NAME.TURKIYE = 'TÜRKEI';
DE_NAME.GERMANY = 'DEUTSCHLAND';
DE_NAME.AUSTRIA = 'ÖSTERREICH';
DE_NAME['UNITED KINGDOM'] = 'VEREINIGTES KÖNIGREICH';
DE_NAME['SAUDI ARABIA'] = 'SAUDI-ARABIEN';
/** Ländername auf Deutsch, sonst Englisch (Großbuchstaben) */
export const countryName = (c) => DE_NAME[key(c.UlkeAdiEn)] || c.UlkeAdiEn;

function findCountry(list, name) {
  const k = key(name);
  if (!k) return null;
  const mapped = COUNTRY_DE[k] || k;
  return list.find((c) => key(c.UlkeAdiEn) === mapped || key(c.UlkeAdi) === k || key(c.UlkeAdiEn) === k) || null;
}

// Wie gut passt ein Diyanet-Ortsname zum Namen des Standorts? 0 = gar nicht
function score(dyName, locName) {
  const a = key(dyName), b = key(locName);
  if (!a || !b) return 0;
  if (a === b) return 3;
  const aw = a.split(' '), bw = b.split(' ');
  const prefix = (x, y) => x.length <= y.length && x.every((w, i) => w === y[i]);
  if (prefix(aw, bw) || prefix(bw, aw)) return 2;
  if (aw[0].length >= 4 && aw[0] === bw[0]) return 1;
  return 0;
}
function bestPlace(list, name) {
  let best = null, s = 0;
  for (const p of list) {
    const v = score(p.IlceAdi, name);
    if (v > s) {
      s = v;
      best = p;
    }
  }
  return s ? best : null;
}
const label = (p, r, c) => ({
  id: p.IlceID,
  name: p.IlceAdi,
  region: r.SehirAdi,
  regionId: r.SehirID,
  country: countryName(c),
  countryId: c.UlkeID,
});

/**
 * Sucht den passenden Diyanet-Ort für einen Standort {name, region, country}.
 * Ergebnis: { place } bei Treffer, sonst { hint } mit Land/Region für die manuelle Auswahl.
 */
export async function resolvePlace(loc) {
  const cs = await countries();
  const c = findCountry(cs, loc.country);
  if (!c) return { hint: {} };
  const rs = await regions(c.UlkeID);
  const rk = key(loc.region);
  let r = rk ? rs.find((x) => key(x.SehirAdi) === rk || key(x.SehirAdiEn) === rk) : null;
  if (!r) r = rs.find((x) => score(x.SehirAdi, loc.name) >= 2 || score(x.SehirAdiEn, loc.name) >= 2) || null;
  if (r) {
    const ps = await places(r.SehirID);
    const p = bestPlace(ps, loc.name) || (ps.length === 1 ? ps[0] : null);
    if (p) return { place: label(p, r, c) };
    return { hint: { countryId: c.UlkeID, regionId: r.SehirID } };
  }
  // Ohne Region: in kleinen Ländern alle Regionen durchsuchen
  if (rs.length <= 25) {
    for (const x of rs) {
      const ps = await places(x.SehirID);
      const p = ps.find((q) => score(q.IlceAdi, loc.name) >= 2);
      if (p) return { place: label(p, x, c) };
    }
  }
  return { hint: { countryId: c.UlkeID } };
}

const toIso = (dmy) => {
  const [d, m, y] = dmy.split('.').map(Number);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Holt die Zeiten (ca. 30 Tage) und speichert sie. Liefert {t, days:{'YYYY-MM-DD': {...}}} */
export async function fetchTimes(placeId) {
  const r = await fetch(`${BASE}/vakitler/${placeId}`);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const list = await r.json();
  if (!Array.isArray(list) || !list.length) throw new Error('Keine Zeiten erhalten');
  const days = {};
  for (const x of list) {
    days[toIso(x.MiladiTarihKisa)] = {
      fajr: x.Imsak, sunrise: x.Gunes, dhuhr: x.Ogle, asr: x.Ikindi, maghrib: x.Aksam, isha: x.Yatsi,
      hijri: x.HicriTarihKisa,
    };
  }
  const old = ls.get('times.' + placeId, null);
  // Ältere, schon geladene Tage behalten (nur die letzten 7 Tage)
  const keepFrom = toIso(new Date(Date.now() - 7 * 864e5).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }));
  const merged = {};
  if (old) for (const k in old.days) if (k >= keepFrom) merged[k] = old.days[k];
  Object.assign(merged, days);
  const data = { t: Date.now(), days: merged };
  ls.set('times.' + placeId, data);
  return data;
}
export const cachedTimes = (placeId) => ls.get('times.' + placeId, null);
