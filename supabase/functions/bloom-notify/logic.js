// Pure reminder rules for Bloom. No database or network here, so they can be tested alone.
export const DEFAULTS = { am: { on: true, t: "07:00" }, wo: { on: true, t: "16:00" }, jr: { on: false, t: "20:00" }, pm: { on: true, t: "21:00" } };
export function local(tz, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute) };
}
// Which reminders are due: from the chosen time until 30 minutes after it.
export function due(rem, mins) {
  return Object.keys(DEFAULTS).filter((k) => {
    const r = { ...DEFAULTS[k], ...(rem?.[k] || {}) }, m = /^(\d\d):(\d\d)$/.exec(r.t || "");
    if (!r.on || !m) return false;
    const at = Number(m[1]) * 60 + Number(m[2]);
    return mins >= at && mins < at + 30;
  });
}
const left = (rows, kind, date) => {
  const done = rows.find((r) => r.kind === "done" && r.id === date)?.data?.v || {};
  return rows.filter((r) => r.kind === kind && !done[r.id]).length;
};
// Returns null when there is nothing to remind about. Never includes journal or mood content.
export function message(kind, rows, date) {
  if (kind === "am" || kind === "pm") {
    const n = left(rows, kind, date);
    if (!n) return null;
    const what = `${n} step${n === 1 ? "" : "s"}`;
    return kind === "am" ? { title: "Good morning", body: `Your affirmation is ready, and your morning routine has ${what} to go.`, tag: "am" }
      : { title: "Time to wind down", body: `Your night routine has ${what} to go.`, tag: "pm" };
  }
  if (kind === "wo") {
    const w = rows.filter((r) => r.kind === "wo" && r.data.date === date && !r.data.done);
    return w.length ? { title: "Workout today", body: `${w.map((x) => String(x.data.name || "Workout").slice(0, 60)).join(" and ")} is on your plan.`, tag: "wo" } : null;
  }
  if (kind === "jr") return rows.some((r) => r.kind === "jr" && r.data.date === date) ? null : { title: "Your journal is open", body: "Take a minute to write about today.", tag: "jr" };
  return null;
}
export const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
export const allowed = (endpoint) => { try { const u = new URL(endpoint); return u.protocol === "https:" && PUSH_HOSTS.test(u.hostname); } catch { return false; } };
