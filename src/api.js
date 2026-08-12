/* COOKED? API-Client — Duelle & Aggregat laufen über den
   Cloudflare Worker (cross-device). Jede Funktion liefert bei
   Fehler/Timeout null; die App fällt dann auf IndexedDB zurück.
   Prod-URL nach dem ersten `wrangler deploy` hier eintragen
   oder per VITE_API_URL env setzen. */

/* Prod: same-origin — der Worker serviert Frontend und API gemeinsam */
const API_BASE =
  import.meta.env.VITE_API_URL ??
  (import.meta.env.DEV ? "http://localhost:8787" : "");

async function req(path, opts = {}, timeoutMs = 3500) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(API_BASE + path, {
      ...opts,
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(to);
  }
}

export const api = {
  getAgg: () => req("/api/agg"),
  submitScore: (score) => req("/api/agg", { method: "POST", body: JSON.stringify({ score }) }),
  createDuel: (rec) => req("/api/duel", { method: "POST", body: JSON.stringify(rec) }),
  getDuel: (code) => req("/api/duel/" + encodeURIComponent(code.trim().toUpperCase())),
};
