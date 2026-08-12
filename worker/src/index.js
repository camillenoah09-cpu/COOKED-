/* COOKED? API — Cloudflare Worker + KV
   Endpoints:
   GET  /api/agg            → { b: number[100], n }
   POST /api/agg  {score}   → increment bucket, returns updated agg
   POST /api/duel {s,t,v}   → server generates code, returns { code }
   GET  /api/duel/:code     → { s, t, v } | 404
   KV binding: DUELS. Duel-Keys expire after 90 days.
   Aggregat: read-modify-write auf einem Key — bei sehr hohem
   Traffic gehen einzelne Inkremente verloren (KV ist eventually
   consistent). Für Vergleichsdaten akzeptabel; bei Skalierung
   auf Durable Object umstellen.
   Buckets: 100 (1-Punkt-Auflösung), vormals 20 (5-Punkt). Alte
   gespeicherte Daten (Länge 20) werden beim ersten Lesen automatisch
   auf die feinere Auflösung hochgerechnet — kein Datenverlust. */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_RE = /^[A-HJ-NP-Z2-9]{4}$/;
const DUEL_TTL = 60 * 60 * 24 * 90;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

async function safeJson(req) {
  try { return await req.json(); } catch { return null; }
}

function genCode() {
  const buf = new Uint8Array(4);
  crypto.getRandomValues(buf);
  let c = "";
  for (let i = 0; i < 4; i++) c += ALPHABET[buf[i] % ALPHABET.length];
  return c;
}

/* Verteilt jeden alten 5-Punkt-Bucket auf seinen Mittelpunkt im neuen
   1-Punkt-Raster — Summe n bleibt exakt erhalten, nur die Position
   der historischen Ergebnisse ist eine Näherung (±2 Punkte). */
function upsample20to100(oldB) {
  const b = Array(100).fill(0);
  for (let i = 0; i < 20; i++) b[Math.min(99, i * 5 + 2)] += oldB[i];
  return b;
}

async function getAgg(env) {
  const raw = await env.DUELS.get("agg", "json");
  if (raw && Array.isArray(raw.b) && raw.b.length === 100 && Number.isInteger(raw.n)) return raw;
  if (raw && Array.isArray(raw.b) && raw.b.length === 20 && Number.isInteger(raw.n)) {
    const migrated = { b: upsample20to100(raw.b), n: raw.n };
    await env.DUELS.put("agg", JSON.stringify(migrated));
    return migrated;
  }
  return { b: Array(100).fill(0), n: 0 };
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (pathname === "/api/agg" && req.method === "GET") {
      return json(await getAgg(env));
    }

    if (pathname === "/api/agg" && req.method === "POST") {
      const body = await safeJson(req);
      const score = Number(body?.score);
      if (!Number.isInteger(score) || score < 1 || score > 99) return json({ error: "bad score" }, 400);
      const agg = await getAgg(env);
      agg.b[Math.min(99, score)] += 1;
      agg.n += 1;
      await env.DUELS.put("agg", JSON.stringify(agg));
      return json(agg);
    }

    if (pathname === "/api/duel" && req.method === "POST") {
      const body = await safeJson(req);
      const s = Number(body?.s), t = Number(body?.t), v = !!body?.v;
      if (!Number.isInteger(s) || s < 1 || s > 99) return json({ error: "bad score" }, 400);
      if (!Number.isInteger(t) || t < 0 || t > 4) return json({ error: "bad tier" }, 400);
      for (let i = 0; i < 5; i++) {
        const code = genCode();
        if ((await env.DUELS.get("duel:" + code)) === null) {
          await env.DUELS.put("duel:" + code, JSON.stringify({ s, t, v }), { expirationTtl: DUEL_TTL });
          return json({ code });
        }
      }
      return json({ error: "collision" }, 503);
    }

    const m = pathname.match(/^\/api\/duel\/([A-Za-z0-9]{1,8})$/);
    if (m && req.method === "GET") {
      const code = m[1].toUpperCase();
      if (!CODE_RE.test(code)) return json({ error: "not found" }, 404);
      const rec = await env.DUELS.get("duel:" + code, "json");
      return rec ? json(rec) : json({ error: "not found" }, 404);
    }

    return json({ error: "not found" }, 404);
  },
};
