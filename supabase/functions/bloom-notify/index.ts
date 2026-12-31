// Bloom notifications. Three callers:
//  - pg_cron every 5 minutes (x-bloom-secret): sends reminders that are due
//  - a database trigger on a new request (x-bloom-secret, {request}): alerts the admin
//  - the app: {key:true} for the public push key, or {test:true} when signed in
import webpush from "npm:web-push@3.6.7";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { allowed, due, local, message } from "./logic.js";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
type Row = Record<string, any>;
const ok = (r: { data: any; error: any }) => { if (r.error) throw r.error; return r.data; };

let S: Record<string, string> | null = null;
async function secrets() {
  if (S) return S;
  const read = async () => Object.fromEntries((ok(await sb.rpc("bloom_get_secrets")) || []).map((r: Row) => [r.name, r.value]));
  let s = await read();
  if (!s.vapid) { // first run: make the push keys once and keep them in the private table
    const k = webpush.generateVAPIDKeys();
    ok(await sb.rpc("bloom_add_secret", { p_name: "vapid", p_value: `${k.publicKey}|${k.privateKey}` }));
    s = await read();
  }
  return (S = s);
}
async function send(row: Row, msg: Row) {
  if (!allowed(row.endpoint)) return false;
  const [publicKey, privateKey] = (await secrets()).vapid.split("|");
  try {
    const d = webpush.generateRequestDetails({ ...row.sub, endpoint: row.endpoint }, JSON.stringify(msg), { TTL: 3600, urgency: "high", vapidDetails: { subject: "https://skizzle01-netizen.github.io/bloom/", publicKey, privateKey } });
    const headers = Object.fromEntries(Object.entries(d.headers as Row).filter(([k]) => k.toLowerCase() !== "content-length").map(([k, v]) => [k, String(v)]));
    const r = await fetch(d.endpoint, { method: "POST", headers, body: d.body as any, signal: AbortSignal.timeout(10_000) });
    if (r.status === 404 || r.status === 410) await sb.from("bloom_push_subs").delete().eq("endpoint", row.endpoint);
    if (!r.ok) console.error("push failed", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error("push error", String(e)); return false; }
}
const sendAll = async (rows: Row[], msg: Row) => (await Promise.all(rows.map((r) => send(r, msg)))).filter(Boolean).length;

async function reminders() {
  const subs: Row[] = ok(await sb.from("bloom_push_subs").select("*"));
  const admins = new Set(ok(await sb.from("bloom_admins").select("user_id")).map((a: Row) => a.user_id));
  let sent = 0;
  for (const uid of new Set(subs.map((s) => s.user_id))) {
    if (admins.has(uid)) continue;
    try {
      const mine = subs.filter((s) => s.user_id === uid).sort((a, b) => a.created_at < b.created_at ? 1 : -1);
      const { date, mins } = local(mine[0].tz);
      const set = ok(await sb.from("bloom_entries").select("data").eq("user_id", uid).eq("kind", "settings").eq("id", "main").maybeSingle());
      const kinds = due(set?.data?.rem, mins);
      if (!kinds.length) continue;
      const rows = [...ok(await sb.from("bloom_entries").select("kind,id,data").eq("user_id", uid).in("kind", ["am", "pm"])),
        ...ok(await sb.from("bloom_entries").select("kind,id,data").eq("user_id", uid).eq("kind", "done").eq("id", date)),
        // Only dates and names are read here, never what she wrote.
        ...ok(await sb.from("bloom_entries").select("kind,id,date:data->>date,name:data->>name,done:data->>done").eq("user_id", uid).in("kind", ["wo", "jr"]).eq("data->>date", date))
          .map((r: Row) => ({ kind: r.kind, id: r.id, data: { date: r.date, name: r.name, done: r.done === "true" } }))];
      for (const kind of kinds) {
        const claim = await sb.from("bloom_reminders_sent").insert({ user_id: uid, kind, day: date });
        if (claim.error) continue; // already handled today
        const msg = message(kind, rows, date);
        if (msg) sent += await sendAll(mine, msg);
      }
    } catch (e) { console.error("reminder error", String((e as any)?.message || e)); }
  }
  return { devices: subs.length, sent };
}
async function alertAdmin(id: string) {
  const q = ok(await sb.from("bloom_requests").select("*").eq("id", id).maybeSingle());
  if (!q) return { sent: 0 };
  const set = ok(await sb.from("bloom_entries").select("data").eq("user_id", q.user_id).eq("kind", "settings").eq("id", "main").maybeSingle());
  const ids = ok(await sb.from("bloom_admins").select("user_id")).map((a: Row) => a.user_id);
  const subs = ok(await sb.from("bloom_push_subs").select("*").in("user_id", ids));
  const kind = ({ idea: "New idea", fix: "Something is broken", change: "Change something" } as Row)[q.kind];
  return { sent: await sendAll(subs, { title: `Bloom request from ${set?.data?.name || "her"}`, body: `${kind}: ${q.body.slice(0, 160)}`, tag: "req-" + id }) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const body = await req.json().catch(() => ({}));
  try {
    const s = await secrets();
    if (body.key) return Response.json({ key: s.vapid.split("|")[0] }, { headers: cors });
    if (req.headers.get("x-bloom-secret") === s.cron) return Response.json(body.request ? await alertAdmin(String(body.request)) : await reminders());
    const { data: u } = await sb.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /, ""));
    if (!u?.user || !body.test) return new Response("Unauthorized", { status: 401, headers: cors });
    const subs = ok(await sb.from("bloom_push_subs").select("*").eq("user_id", u.user.id));
    return Response.json({ sent: await sendAll(subs, { title: "Bloom notifications are on", body: "This is what they will look like.", tag: "test" }) }, { headers: cors });
  } catch (e) {
    console.error(String((e as any)?.message || e));
    return Response.json({ error: "Something went wrong" }, { status: 500, headers: cors });
  }
});
