// Brücke zu den nativen Funktionen, wenn Nur als iOS- oder Android-App läuft (Capacitor).
// Im Browser ist isNative false und alle Funktionen werden nicht benutzt.

const C = typeof window !== 'undefined' ? window.Capacitor : undefined;
export const isNative = !!(C && C.isNativePlatform && C.isNativePlatform());
export const platform = isNative ? C.getPlatform() : 'web';

const plugin = (name) => (isNative && C.registerPlugin ? C.registerPlugin(name) : null);
const LN = plugin('LocalNotifications');
const Geo = plugin('Geolocation');
const App = plugin('App');
const Splash = plugin('SplashScreen');
const StatusBar = plugin('StatusBar');

const CHANNEL = 'gebet';
// iOS erlaubt höchstens 64 geplante Mitteilungen. Android hat diese Grenze praktisch nicht.
const MAX = platform === 'ios' ? 63 : 200;

export async function init() {
  if (!isNative) return;
  try {
    await StatusBar?.setStyle({ style: 'DARK' });
  } catch {}
  try {
    if (platform === 'android') {
      await LN.createChannel({
        id: CHANNEL,
        name: 'Gebetserinnerungen',
        description: 'Erinnerung vor jedem Gebet',
        importance: 4,
        visibility: 1,
        vibration: true,
        lights: true,
      });
    }
  } catch {}
  try {
    await Splash?.hide();
  } catch {}
}

export function onResume(fn) {
  if (!isNative) return;
  try {
    App.addListener('resume', fn);
  } catch {}
}

/* ---------- Mitteilungen ---------- */
export async function notifyPermission() {
  try {
    return (await LN.checkPermissions()).display; // granted | denied | prompt | prompt-with-rationale
  } catch {
    return 'denied';
  }
}
export async function requestNotifyPermission() {
  try {
    return (await LN.requestPermissions()).display;
  } catch {
    return 'denied';
  }
}
// Android 12+: genaue Uhrzeit für Erinnerungen
export async function exactAlarmState() {
  if (platform !== 'android') return 'granted';
  try {
    return (await LN.checkExactNotificationSetting()).exact_alarm;
  } catch {
    return 'granted';
  }
}
export async function openExactAlarmSetting() {
  try {
    return (await LN.changeExactNotificationSetting()).exact_alarm;
  } catch {
    return 'denied';
  }
}

/**
 * Plant alle Erinnerungen neu. items: [{ id, at: Date, title, body }], sortiert nach Zeit.
 * Liefert die Anzahl geplanter Erinnerungen und das Datum der letzten.
 */
export async function reschedule(items, refillNote) {
  if (!isNative) return { count: 0 };
  try {
    const pending = await LN.getPending();
    if (pending.notifications.length) {
      await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    }
  } catch {}
  const now = Date.now() + 5000;
  let list = items.filter((x) => x.at.getTime() > now);
  let last = null;
  if (list.length > MAX) {
    list = list.slice(0, MAX);
    last = list[list.length - 1].at;
    // Hinweis nach der letzten geplanten Erinnerung: App öffnen, damit es weitergeht
    if (refillNote) list.push({ id: 1, at: new Date(last.getTime() + 30 * 60e3), ...refillNote });
  }
  if (!list.length) return { count: 0 };
  try {
    await LN.schedule({
      notifications: list.map((x) => ({
        id: x.id,
        title: x.title,
        body: x.body,
        schedule: { at: x.at, allowWhileIdle: true },
        channelId: CHANNEL,
        smallIcon: 'ic_stat_nur',
        iconColor: '#E3B65B',
      })),
    });
    return { count: list.length, last };
  } catch (e) {
    return { count: 0, error: String(e && e.message ? e.message : e) };
  }
}
export async function cancelAll() {
  if (!isNative) return;
  try {
    const pending = await LN.getPending();
    if (pending.notifications.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  } catch {}
}
export async function testNotification(title, body) {
  await LN.schedule({ notifications: [{ id: 2, title, body, schedule: { at: new Date(Date.now() + 3000), allowWhileIdle: true }, channelId: CHANNEL, smallIcon: 'ic_stat_nur', iconColor: '#E3B65B' }] });
}

/* ---------- Standort ---------- */
export async function locationPermission() {
  try {
    const r = await Geo.checkPermissions();
    return r.location === 'granted' || r.coarseLocation === 'granted' ? 'granted' : r.location;
  } catch {
    return 'denied';
  }
}
export async function getPosition() {
  const perm = await locationPermission();
  if (perm !== 'granted') {
    const r = await Geo.requestPermissions({ permissions: ['coarseLocation'] }).catch(() => ({ location: 'denied', coarseLocation: 'denied' }));
    if (r.location !== 'granted' && r.coarseLocation !== 'granted') throw { code: 1 };
  }
  return Geo.getCurrentPosition({ enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * 60e3 });
}
