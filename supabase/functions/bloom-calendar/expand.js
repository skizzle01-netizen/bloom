// Turns an iCal feed into a flat list of event occurrences between two dates, in the given time zone.
// Handles repeats, edited single occurrences, deleted occurrences, all-day events and time zones.
export function expandICS(ICAL, text, fromDate, toDate, tz) {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const z of root.getAllSubcomponents("vtimezone")) { try { ICAL.TimezoneService.register(z); } catch { /* ignore a bad zone */ } }
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const pad = (n) => String(n).padStart(2, "0");
  const known = (t) => t.zone && (t.zone === ICAL.Timezone.utcTimezone || (t.zone.tzid && ICAL.TimezoneService.has(t.zone.tzid)));
  const toLocal = (t) => {
    const day = `${t.year}-${pad(t.month)}-${pad(t.day)}`;
    if (t.isDate) return { date: day, time: "" };
    if (!known(t)) return { date: day, time: `${pad(t.hour)}:${pad(t.minute)}` };
    const p = Object.fromEntries(fmt.formatToParts(t.toJSDate()).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  const events = new Map(), exceptions = [];
  for (const c of root.getAllSubcomponents("vevent")) {
    if (c.hasProperty("recurrence-id")) exceptions.push(c);
    else { const ev = new ICAL.Event(c); events.set(ev.uid, ev); }
  }
  for (const c of exceptions) { try { events.get(c.getFirstPropertyValue("uid"))?.relateException(c); } catch { /* skip */ } }
  const from = ICAL.Time.fromDateString(fromDate), to = ICAL.Time.fromDateString(toDate), out = [];
  const push = (item, start, end) => {
    if (String(item.component.getFirstPropertyValue("status") || "").toUpperCase() === "CANCELLED") return;
    const s = toLocal(start), e = end ? toLocal(end) : s;
    let endDate = e.date;
    if (e.date > s.date && (start.isDate || e.time === "00:00")) { const d = new Date(e.date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); endDate = d.toISOString().slice(0, 10); }
    out.push({ uid: item.uid, tags: tagsOf(item.component), title: item.summary || "(No title)", date: s.date, time: s.time, endDate, end: e.time, place: item.location || "" });
  };
  for (const ev of events.values()) {
    if (!ev.startDate) continue;
    if (ev.isRecurring()) {
      const it = ev.iterator(); let next, guard = 0;
      while ((next = it.next()) && guard++ < 3000) {
        if (next.compare(to) > 0) break;
        const d = ev.getOccurrenceDetails(next);
        if (d.endDate.compare(from) >= 0) push(d.item, d.startDate, d.endDate);
      }
    } else if (ev.startDate.compare(to) <= 0 && (ev.endDate || ev.startDate).compare(from) >= 0) push(ev, ev.startDate, ev.endDate);
  }
  return out.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}
const tagsOf = (c) => c.getAllProperties("attendee").map((a) => String(a.getParameter("cn") || "").trim()).filter(Boolean);
export function tagMap(ICAL, text) {
  const m = new Map();
  for (const c of new ICAL.Component(ICAL.parse(text)).getAllSubcomponents("vevent")) {
    const uid = c.getFirstPropertyValue("uid"); m.set(uid, [...(m.get(uid) || []), ...tagsOf(c)]);
  }
  return m;
}
