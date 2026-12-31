// Bloom family calendar: returns the FamilyWall events the signed-in person may see. Read-only.
// The admin can pass {user} to see the same filtered list.
import ICAL from "npm:ical.js@2.2.1";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { expandICS, tagMap } from "./expand.js";
import { visible } from "./filter.js";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info" };
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: cors });
const ok = (r: { data: any; error: any }) => { if (r.error) throw r.error; return r.data; };
const cache = new Map<string, { at: number; text: string }>();
const shift = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function feed(url: string) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.text;
  const u = new URL(url);
  if (u.protocol !== "https:" || u.hostname !== "api.familywall.com") throw new Error("bad host");
  const r = await fetch(u.href, { headers: { "User-Agent": "Bloom/1.0", Accept: "text/calendar, */*" }, redirect: "error", signal: AbortSignal.timeout(12_000) });
  const text = await r.text();
  if (!r.ok || !text.includes("BEGIN:VCALENDAR") || text.length > 5_000_000) throw new Error("feed " + r.status);
  cache.set(url, { at: Date.now(), text });
  return text;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const { data: u } = await sb.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /, ""));
  if (!u?.user) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    const admins: string[] = ok(await sb.from("bloom_admins").select("user_id")).map((a: any) => a.user_id);
    let who = u.user.id;
    if (body.user && body.user !== who) { if (!admins.includes(who)) return json({ error: "Not allowed" }, 403); who = String(body.user); }
    const f = ok(await sb.from("bloom_feeds").select("*").eq("user_id", who).maybeSingle());
    if (!f) return json({ state: "none", events: [] });
    let text: string;
    try { text = await feed(f.url); } catch (e) { console.error(String(e)); return json({ state: "error", events: [] }); }
    if (!f.verified) return json({ state: "checking", events: [] });
    // The parent's link only completes the tags. If it cannot be read, show nothing rather than guess.
    const prof = ok(await sb.from("docs").select("data").in("user_id", admins).eq("col", "profile").eq("id", "main").maybeSingle());
    const parent = String(prof?.data?.familyIcal || "").trim().replace(/^webcal:\/\//i, "https://");
    let tags: Map<string, string[]>;
    try { tags = tagMap(ICAL, await feed(parent)); } catch (e) { console.error("parent " + String(e)); return json({ state: "error", events: [] }); }
    const tz = "America/New_York", today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return json({ state: "on", events: visible(expandICS(ICAL, text, shift(today, -31), shift(today, 366), tz), tags, f.member) });
  } catch (e) { console.error(String((e as any)?.message || e)); return json({ state: "error", events: [] }); }
});
