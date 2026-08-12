import { useState, useEffect, useRef } from "react";

/* ============================================================
   COOKED? v4 — die vollständige Web-App + Ranked-Modus
   Neu in v4: Live-Score — tägliche (verifizierte) Uploads bewegen
   den Rang; Score-Verlaufskurve; Ranking läuft nach Tag 14 weiter.
   Kernschleife: Quiz → Rang-Karte (VERIFIED via Screenshot-OCR)
   → Duell-Code → One-time Unlock → personalisierter 14-Tage-Plan
   (regelbasiert aus den Antworten generiert) → Check-ins →
   Tag 14 Re-Test → Comeback-Karte.
   Backend: window.storage — shared (Aggregat, Duelle) +
   personal (Plan-Fortschritt). Beim Deploy: KV-Store + Stripe.
   OCR: tesseract.js von cdnjs, komplett client-seitig (das Bild
   verlässt das Gerät nie). Fallback: manuelle Bestätigung.
   Bewusst NICHT drin: Accounts, Push, Community, Blocking (Phase 3).
   ============================================================ */

const C = {
  bone: "#F4F2EB", tar: "#141216", tar2: "#1E1B21", signal: "#FF4D00",
  pulse: "#19C37D", static_: "#8D8779", line: "#DAD6C9", dim: "#9A9485", faint: "#6B6558",
};
const FONT_DISPLAY = "'Anton', 'Arial Narrow', Impact, sans-serif";
const FONT_BODY = "'Space Grotesk', -apple-system, 'Helvetica Neue', sans-serif";
const FONT_MONO = "'IBM Plex Mono', 'SF Mono', Menlo, monospace";

/* ---------- Storage ---------- */
const AGG_KEY = "cooked-agg-v1";
const USER_KEY = "cooked-user-v3";
const hasStorage = () => typeof window !== "undefined" && !!window.storage;
const mem = { user: null }; // Fallback ohne storage: Session-Gedächtnis

async function loadAgg() {
  try {
    const r = await window.storage.get(AGG_KEY, true);
    const a = JSON.parse(r.value);
    if (Array.isArray(a.b) && a.b.length === 20) return a;
  } catch (e) {}
  return { b: Array(20).fill(0), n: 0 };
}
async function saveAgg(a) { try { await window.storage.set(AGG_KEY, JSON.stringify(a), true); } catch (e) {} }
async function saveDuel(code, rec) {
  try { await window.storage.set("cooked-duel-" + code, JSON.stringify(rec), true); return true; } catch (e) { return false; }
}
async function loadDuel(code) {
  try { const r = await window.storage.get("cooked-duel-" + code.trim().toUpperCase(), true); return JSON.parse(r.value); } catch (e) { return null; }
}
async function loadUser() {
  if (!hasStorage()) return mem.user;
  try { const r = await window.storage.get(USER_KEY, false); return JSON.parse(r.value); } catch (e) { return null; }
}
async function saveUser(u) {
  mem.user = u;
  if (!hasStorage()) return;
  try {
    if (u === null) await window.storage.delete(USER_KEY, false);
    else await window.storage.set(USER_KEY, JSON.stringify(u), false);
  } catch (e) {}
}
function makeCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}

/* ---------- Score-Logik ---------- */
function damageOf(a) { return Math.min(a.hours / 10, 1) * 0.5 + a.pickups * 0.15 + a.app * 0.15 + a.morning * 0.1 + a.night * 0.1; }
function scoreOf(a) { return Math.max(1, Math.min(99, Math.round(100 - damageOf(a) * 100))); }
function tierOf(s) { if (s >= 85) return 0; if (s >= 70) return 1; if (s >= 50) return 2; if (s >= 30) return 3; return 4; }
function potentialOf(a, score) {
  const p = Math.min(95, scoreOf({ ...a, morning: 0, night: 0, pickups: Math.max(0, a.pickups - 0.33), hours: Math.max(1, a.hours - 1.5) }));
  return Math.max(4, p - score);
}
function erf(x) { const a = 0.147, s = x < 0 ? -1 : 1, x2 = x * x; return s * Math.sqrt(1 - Math.exp(-x2 * (4 / Math.PI + a * x2) / (1 + a * x2))); }
function estBetterThan(a) {
  const z = (damageOf(a) - 0.46) / 0.17;
  return Math.max(1, Math.min(99, Math.round(100 - 0.5 * (1 + erf(z / Math.SQRT2)) * 100)));
}
function realShares(agg, score) {
  const bk = Math.min(19, Math.floor(score / 5));
  let below = 0; for (let i = 0; i < bk; i++) below += agg.b[i];
  let t85 = 0, t70 = 0;
  for (let i = 17; i < 20; i++) t85 += agg.b[i];
  for (let i = 14; i < 20; i++) t70 += agg.b[i];
  return {
    betterThan: Math.max(1, Math.min(99, agg.n ? Math.round((100 * below) / agg.n) : 0)),
    monkPct: agg.n ? Math.max(1, Math.round((100 * t85) / agg.n)) : 4,
    stablePct: agg.n ? Math.max(1, Math.round((100 * t70) / agg.n)) : 18,
  };
}
function dominantPattern(a) {
  if (a.morning === 1) return "morning";
  if (a.night === 1) return "night";
  if (a.pickups >= 0.66) return "pickups";
  return "hours";
}
function appKey(v) {
  if (v >= 0.95) return "tiktok"; if (v >= 0.75) return "shorts"; if (v >= 0.65) return "snap";
  if (v >= 0.55) return "games"; if (v <= 0.35) return "whatsapp"; return "other";
}

/* ---------- OCR: Screenshot → Stunden (alles client-seitig) ---------- */
function loadTesseract() {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res(window.Tesseract);
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/6.0.1/tesseract.min.js";
    s.onload = () => (window.Tesseract ? res(window.Tesseract) : rej(new Error("no global")));
    s.onerror = () => rej(new Error("load fail"));
    document.head.appendChild(s);
  });
}
function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}
function fileToScaledDataUrl(file, maxW) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxW / img.width);
      const cv = document.createElement("canvas");
      cv.width = Math.round(img.width * scale);
      cv.height = Math.round(img.height * scale);
      cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      res(cv.toDataURL("image/png"));
    };
    img.onerror = rej;
    img.src = url;
  });
}
/* Parser — in Node gegen synthetische iOS-Screenshots (DE dark / EN light) validiert */
function parseScreenTime(raw) {
  const t = (raw || "").replace(/[|]/g, " ").replace(/\s+/g, " ");
  let m = t.match(/(\d{1,2})\s*S(?:td|id|tcl|t)\.?\s*(?:und)?\s*(\d{1,2})?\s*M/i);
  if (!m) m = t.match(/(\d{1,2})\s*h(?:rs)?\.?\s*(\d{1,2})?\s*m/i);
  if (!m) m = t.match(/(\d{1,2})\s*Stunden\s*(?:und)?\s*(\d{1,2})?/i);
  if (!m) return null;
  const h = parseInt(m[1], 10), min = m[2] ? parseInt(m[2], 10) : 0;
  if (isNaN(h) || h < 0 || h > 18 || min > 59) return null;
  const v = h + min / 60;
  if (v < 0.25 || v > 16) return null;
  return Math.round(v * 2) / 2;
}

/* ---------- 14-Tage-Plan: regelbasiert aus den Antworten ---------- */
function generatePlan(ans, lang) {
  const P = PLAN[lang];
  const pat = dominantPattern(ans);
  const app = appKey(ans.app);
  const heavy = ans.hours >= 6;
  const days = [];
  days.push(P.d1[pat]);
  days.push(P.d2[app]);
  days.push(ans.pickups >= 0.66 ? P.d3gray : P.d3);
  days.push(heavy ? P.d4long : P.d4short);
  const secondary = [];
  if (pat !== "morning" && ans.morning === 1) secondary.push("morning");
  if (pat !== "night" && ans.night >= 0.5) secondary.push("night");
  if (pat !== "pickups" && ans.pickups >= 0.66) secondary.push("pickups");
  days.push(secondary.length ? P.d1[secondary[0]] : P.d5default);
  days.push(P.d6);
  days.push(P.d7);
  days.push(heavy ? P.d8heavy : P.d8);
  days.push(P.d9);
  days.push(P.d10[app]);
  days.push(P.d11);
  days.push(P.d12);
  days.push(P.d13);
  days.push(P.d14);
  return days;
}

const PLAN = {
  de: {
    d1: {
      morning: { t: "Die ersten 60 Minuten", a: "Lade dein Handy ab heute außer Reichweite deines Betts. Nach dem Aufwachen: Wasser, Licht, Bewegung — erst dann entsperren.", c: "Handy heute frühestens 60 Min nach dem Aufwachen entsperrt." },
      night: { t: "Die Abend-Schleuse", a: "Richte einen festen Ladeplatz außerhalb des Schlafzimmers ein. Ab 23:00 bleibt das Handy dort — Wecker ersetzt du analog.", c: "Nach Mitternacht nicht gescrollt." },
      pickups: { t: "Der Griff-Zähler", a: "Heute wird nichts verboten — nur gezählt. Führe eine Strichliste für jeden Griff zum Handy. Abends: Zahl notieren, ohne Urteil.", c: "Die Tageszahl steht schriftlich." },
      hours: { t: "Der Block-Schnitt", a: "Finde deine zwei größten Scroll-Blöcke: Wann? Wo? Wie lange? Schreib beide mit Uhrzeit auf — sie sind ab Tag 4 dein Ziel.", c: "Beide Blöcke stehen schriftlich mit Uhrzeit." },
    },
    d2: {
      tiktok: { t: "App-Umbau: TikTok", a: "10 Minuten Feed-Entgiftung: alles Unpassende „Nicht interessiert“. Dann: App vom Homescreen in einen Ordner auf Seite 2, Browser-Login löschen.", c: "TikTok ist nicht mehr auf dem Homescreen." },
      shorts: { t: "App-Umbau: Shorts", a: "YouTube-Verlauf pausieren, Shorts-Regal per „Nicht interessiert“ ausdünnen, App vom Homescreen in einen Ordner auf Seite 2.", c: "YouTube ist nicht mehr auf dem Homescreen." },
      snap: { t: "App-Umbau: Snapchat", a: "Sag deinen drei wichtigsten Kontakten, dass du 14 Tage reduzierst — Streak-Pakt oder bewusster Streak-Bruch. Der Druck fällt, wenn er ausgesprochen ist.", c: "Die Nachricht ist verschickt." },
      games: { t: "App-Umbau: Games", a: "Neue Regel: keine Session ohne schriftlichen Vorsatz („1 Runde = X Min“) und gestellten Timer. Der Timer beendet, nicht dein Wille.", c: "Heute keine Session ohne Timer gestartet." },
      whatsapp: { t: "App-Umbau: Messenger", a: "Alle Gruppen stumm. Nur 1:1-Chats dürfen klingeln. Gruppen liest du künftig, wenn DU willst — nicht wenn sie wollen.", c: "Alle Gruppen sind stummgeschaltet." },
      other: { t: "App-Umbau", a: "Deine Endgegner-App: runter vom Homescreen, Badge aus, wo möglich ausloggen. Jede Reibung zählt.", c: "App ist vom Homescreen verschwunden." },
    },
    d3: { t: "Benachrichtigungs-Schnitt", a: "Alles, was kein Mensch ist, wird stumm: nur Anrufe und 1:1-Nachrichten dürfen sich melden. Apps, die dich rufen, wollen dein Geld, nicht dein Gutes.", c: "Null Nicht-Menschen-Pushes empfangen." },
    d3gray: { t: "Benachrichtigungs-Schnitt + Graustufen", a: "Alles, was kein Mensch ist, wird stumm. Zusätzlich: Graustufen an (Einstellungen → Bedienungshilfen → Farbfilter) — Farbe ist der halbe Sog.", c: "Pushes gezähmt + Handy ist grau." },
    d4short: { t: "Anker-Block 1", a: "45 Minuten handyfreie Zone, gelegt auf deinen größten Scroll-Block. Handy in einen anderen Raum — Sichtweite reicht nicht.", c: "45 Min gehalten, Handy in anderem Raum." },
    d4long: { t: "Anker-Block 1", a: "90 Minuten handyfreie Zone, gelegt auf deinen größten Scroll-Block. Handy in einen anderen Raum — Sichtweite reicht nicht.", c: "90 Min gehalten, Handy in anderem Raum." },
    d5default: { t: "Homescreen-Diät", a: "Ein einziger Homescreen, maximal acht Apps, keine davon ein Feed. Alles andere lebt in der Suche — wer sucht, entscheidet bewusst.", c: "Homescreen hat ≤8 Apps, kein Feed darunter." },
    d6: { t: "Ersatz installieren", a: "Der Griff braucht ein neues Ziel: Leg EIN analoges Objekt an deinen Hauptscrollplatz — Buch, Notizbuch, Hanteln. Heute mindestens einmal benutzt statt gescrollt.", c: "Ersatz 1× benutzt, wo sonst gescrollt wurde." },
    d7: { t: "Zwischenstand", a: "Screenshot deiner Bildschirmzeit, Vergleich mit Tag 0. Nur die Zahl notieren — kein Urteil. Zahlen ohne Drama sind der Ton dieses Protokolls.", c: "Delta zu Tag 0 steht schriftlich." },
    d8: { t: "Anker-Block 2", a: "Zweiter 45-Min-Block auf deinen zweiten Hotspot. Ab heute laufen beide Blöcke täglich — sie sind dein neues Grundgerüst.", c: "Beide Blöcke heute gehalten." },
    d8heavy: { t: "Anker-Block 2", a: "Zweiter 90-Min-Block auf deinen zweiten Hotspot. Ab heute laufen beide Blöcke täglich — sie sind dein neues Grundgerüst.", c: "Beide Blöcke heute gehalten." },
    d9: { t: "Sozialer Einsatz", a: "Schick deinen Duell-Code an eine Person, die dich schlagen will. Öffentlicher Einsatz hält länger als Willenskraft — deshalb Tag 9, nicht Tag 1.", c: "Code ist verschickt." },
    d10: {
      tiktok: { t: "Feed-Hygiene II", a: "TikToks eigenes Zeitlimit auf 40 Min stellen (Profil → Einstellungen → Bildschirmzeit). Das Limit nervt — genau dafür ist es da.", c: "In-App-Limit ist aktiv." },
      shorts: { t: "Feed-Hygiene II", a: "Lesezeichen auf youtube.com/feed/subscriptions als einziger Einstieg. Der Abo-Feed zeigt, was du gewählt hast — nicht, was dich hält.", c: "Heute nur über den Abo-Feed eingestiegen." },
      snap: { t: "Feed-Hygiene II", a: "Stories nur noch in einem festen 15-Minuten-Fenster am Tag. Eines. Du wählst wann — aber es bleibt eines.", c: "Story-Fenster eingehalten." },
      games: { t: "Feed-Hygiene II", a: "Neue Reihenfolge: die erste Runde gibt es erst NACH deinem Anker-Block. Das Spiel wird Belohnung statt Ausweichfläche.", c: "Reihenfolge heute gehalten." },
      whatsapp: { t: "Feed-Hygiene II", a: "Drei feste Antwort-Fenster statt Dauerbereitschaft — z. B. mittags, nach der Schule, abends. Außerhalb bleibt der Chat zu.", c: "Nur in den Fenstern geantwortet." },
      other: { t: "Feed-Hygiene II", a: "iOS-Bildschirmzeit-Limit von 45 Min auf deine Endgegner-App. Das Limit nervt — genau dafür ist es da.", c: "Limit ist aktiv." },
    },
    d11: { t: "Härtetest", a: "Bewusst 20 Minuten Feed — mit gestelltem Timer, danach sofort in eine Anker-Aktivität. Kontrolle heißt nicht Abstinenz, sondern rauskommen können.", c: "Nach dem Timer sofort ausgestiegen." },
    d12: { t: "Konsolidieren", a: "Heute beides an einem Tag: die ersten 60 Minuten ohne Handy UND die Abend-Schleuse ab 23:00. Der volle Rahmen, einmal komplett.", c: "Morgen- und Abendregel beide gehalten." },
    d13: { t: "Aufräumen", a: "Blick auf deine Check-ins: Welche Regel ist am öftesten gefallen? Genau die gilt heute doppelt streng. Der Plan endet bei deiner schwächsten Stelle.", c: "Schwachstelle benannt und heute gehalten." },
    d14: { t: "Re-Test", a: "Quiz erneut, diesmal mit Screenshot verifiziert. Hol dir die Comeback-Karte — und dann entscheide, wen du damit herausforderst.", c: "Re-Test gemacht, Comeback-Karte gezogen." },
  },
  en: {
    d1: {
      morning: { t: "The first 60 minutes", a: "Starting today, charge your phone out of reach of your bed. After waking: water, light, movement — only then unlock.", c: "Phone unlocked no earlier than 60 min after waking." },
      night: { t: "The evening gate", a: "Set up a fixed charging spot outside your bedroom. From 11 pm the phone stays there — replace the alarm with an analog one.", c: "No scrolling after midnight." },
      pickups: { t: "The pickup counter", a: "Nothing gets banned today — only counted. Keep a tally for every phone grab. Tonight: write the number down, no judgment.", c: "Today's number is written down." },
      hours: { t: "The block cut", a: "Find your two biggest scroll blocks: When? Where? How long? Write both down with times — they're your target from day 4.", c: "Both blocks written down with times." },
    },
    d2: {
      tiktok: { t: "App rebuild: TikTok", a: "10 minutes of feed detox: hit “Not interested” on everything off. Then: app off the home screen into a folder on page 2, delete the browser login.", c: "TikTok is off the home screen." },
      shorts: { t: "App rebuild: Shorts", a: "Pause YouTube history, thin out the Shorts shelf via “Not interested”, move the app off the home screen into a folder on page 2.", c: "YouTube is off the home screen." },
      snap: { t: "App rebuild: Snapchat", a: "Tell your three closest contacts you're cutting down for 14 days — streak pact or a deliberate streak break. The pressure drops once it's said.", c: "The message is sent." },
      games: { t: "App rebuild: Games", a: "New rule: no session without a written intent (“1 round = X min”) and a set timer. The timer ends it, not your willpower.", c: "No session started without a timer today." },
      whatsapp: { t: "App rebuild: Messengers", a: "Mute all groups. Only 1:1 chats may ring. From now on you read groups when YOU want — not when they want.", c: "All groups are muted." },
      other: { t: "App rebuild", a: "Your final-boss app: off the home screen, badge off, log out where possible. Every bit of friction counts.", c: "App is gone from the home screen." },
    },
    d3: { t: "Notification cut", a: "Everything that isn't a human goes silent: only calls and 1:1 messages may speak. Apps that call you want your money, not your good.", c: "Zero non-human pushes received." },
    d3gray: { t: "Notification cut + grayscale", a: "Everything that isn't a human goes silent. Plus: grayscale on (Settings → Accessibility → Color Filters) — color is half the pull.", c: "Pushes tamed + phone is gray." },
    d4short: { t: "Anchor block 1", a: "45 minutes of phone-free zone, placed on your biggest scroll block. Phone in another room — line of sight isn't enough.", c: "45 min held, phone in another room." },
    d4long: { t: "Anchor block 1", a: "90 minutes of phone-free zone, placed on your biggest scroll block. Phone in another room — line of sight isn't enough.", c: "90 min held, phone in another room." },
    d5default: { t: "Home screen diet", a: "One single home screen, max eight apps, none of them a feed. Everything else lives in search — searching means choosing.", c: "Home screen has ≤8 apps, no feed among them." },
    d6: { t: "Install a replacement", a: "The grab needs a new target: place ONE analog object at your main scroll spot — book, notebook, dumbbells. Used at least once today instead of scrolling.", c: "Replacement used 1× where you'd have scrolled." },
    d7: { t: "Midpoint check", a: "Screenshot your screen time, compare with day 0. Write down the number only — no verdict. Numbers without drama is this protocol's tone.", c: "Delta vs day 0 written down." },
    d8: { t: "Anchor block 2", a: "Second 45-min block on your second hotspot. From today both blocks run daily — they're your new scaffolding.", c: "Both blocks held today." },
    d8heavy: { t: "Anchor block 2", a: "Second 90-min block on your second hotspot. From today both blocks run daily — they're your new scaffolding.", c: "Both blocks held today." },
    d9: { t: "Social stake", a: "Send your duel code to one person who'd love to beat you. Public stakes last longer than willpower — that's why it's day 9, not day 1.", c: "Code sent." },
    d10: {
      tiktok: { t: "Feed hygiene II", a: "Set TikTok's own time limit to 40 min (Profile → Settings → Screen Time). The limit is annoying — that's exactly its job.", c: "In-app limit is active." },
      shorts: { t: "Feed hygiene II", a: "Bookmark youtube.com/feed/subscriptions as your only entry. The subs feed shows what you chose — not what holds you.", c: "Entered only via the subs feed today." },
      snap: { t: "Feed hygiene II", a: "Stories only in one fixed 15-minute window per day. One. You pick when — but it stays one.", c: "Story window respected." },
      games: { t: "Feed hygiene II", a: "New order: the first round comes only AFTER your anchor block. The game becomes a reward, not an escape hatch.", c: "Order held today." },
      whatsapp: { t: "Feed hygiene II", a: "Three fixed reply windows instead of constant availability — e.g. noon, after school, evening. Outside them the chat stays shut.", c: "Replied only inside the windows." },
      other: { t: "Feed hygiene II", a: "iOS Screen Time limit of 45 min on your final-boss app. The limit is annoying — that's exactly its job.", c: "Limit is active." },
    },
    d11: { t: "Stress test", a: "Deliberately 20 minutes of feed — with a set timer, then straight into an anchor activity. Control isn't abstinence; it's being able to leave.", c: "Exited immediately after the timer." },
    d12: { t: "Consolidate", a: "Both on one day: the first 60 minutes without the phone AND the evening gate from 11 pm. The full frame, once, complete.", c: "Morning and evening rule both held." },
    d13: { t: "Clean-up", a: "Look at your check-ins: which rule fell most often? That exact one runs double-strict today. The plan ends at your weakest spot.", c: "Weak spot named and held today." },
    d14: { t: "Re-test", a: "Take the quiz again, screenshot-verified this time. Pull your comeback card — then decide who you challenge with it.", c: "Re-test done, comeback card pulled." },
  },
};

/* ---------- Sprache (App-UI) ---------- */
const STR = {
  de: {
    eyebrowLanding: "Das Screen-Time-Ranking · Season 1",
    heroA: "SCHAFFST DU", heroB: "MONK MODE?",
    heroSub: "6 Fragen. 60 Sekunden. Ein Rang von GEKOCHT bis MONK MODE — die wenigsten kommen über STABIL hinaus.",
    cta: "Meinen Rang berechnen",
    continueCta: (d) => `WEITER: TAG ${d} · CHECK-IN →`,
    seasonDone: "Season abgeschlossen · Comeback ansehen →",
    duelLabel: "Du wurdest herausgefordert?", duelPlaceholder: "CODE", duelGo: "Annehmen",
    duelNotFound: "Code nicht gefunden. Tippfehler — oder dein Kumpel hat geblufft.",
    duelBanner: (s, t, v) => `ZU SCHLAGEN: ${s} · ${t}${v ? " · VERIFIED" : ""}`,
    privacyNote: "Anonym: gespeichert werden nur Score und Rang. Screenshots verlassen dein Gerät nie.",
    offlineNote: "Vergleichsserver nicht erreichbar — Schätzmodus, ohne Duelle und ohne Speicherung.",
    tickerPre: "Du bist seit", tickerPost: "Sekunden hier, ohne zu scrollen. Guter Start.",
    statLine: "Studien-Durchschnitt deiner Altersgruppe: rund 5 h Bildschirmzeit am Tag. Das Ranking zeigt, wo du wirklich stehst.",
    q: [
      { key: "age", label: "Wie alt bist du?", type: "choice", opts: [["13–15", 14], ["16–18", 17], ["19–22", 20], ["23–26", 24], ["27+", 29]] },
      { key: "hours", label: "Screen Time pro Tag?", sub: "Einstellungen → Bildschirmzeit. Oder direkt per Screenshot verifizieren.", type: "slider" },
      { key: "app", label: "Deine Endgegner-App?", type: "choice", opts: [["TikTok / Reels", 1.0], ["YouTube / Shorts", 0.8], ["Snapchat", 0.7], ["Games", 0.6], ["WhatsApp & Co.", 0.3], ["Was anderes", 0.45]] },
      { key: "pickups", label: "Wie oft nimmst du dein Handy am Tag in die Hand?", type: "choice", opts: [["Unter 50×", 0], ["50–100×", 0.33], ["100–150×", 0.66], ["Keine Ahnung. Oft.", 1]] },
      { key: "morning", label: "Handy in den ersten 5 Minuten nach dem Aufwachen?", type: "choice", opts: [["Ja, sofort", 1], ["Nein", 0]] },
      { key: "night", label: "Scrollen nach Mitternacht?", type: "choice", opts: [["Regelmäßig", 1], ["Manchmal", 0.5], ["Nie", 0]] },
    ],
    hoursUnit: "h / Tag", next: "Weiter",
    verifyTitle: "VERIFIED-Stempel holen (optional)",
    verifyHint: "Screenshot: Einstellungen → Bildschirmzeit. Wird lokal gelesen, nie hochgeladen.",
    verifyBtn: "Screenshot wählen",
    verifyReading: "Lese Screenshot … (lokal, kann ein paar Sekunden dauern)",
    verifyOk: (h) => `Erkannt: ${h.toLocaleString("de-DE")} h — übernommen. VERIFIED ✓`,
    verifyFail: "Automatisch nicht lesbar. Stimmt dein Regler mit dem Screenshot überein?",
    verifyManual: "Ja — Wert stimmt mit dem Screenshot überein",
    analyzing: ["Antworten werden gewertet …", "Lade echte Vergleichsdaten …", "Rang wird berechnet …", "Karte wird gedruckt …"],
    reportTitle: "SCREEN-TIME-RANKING", seasonTag: "SEASON 1",
    comebackTag: "RE-TEST · TAG 14",
    scoreLabel: "BRAIN SCORE", of: "von 100",
    verifiedChip: "VERIFIED", selfChip: "SELBST GEMELDET",
    rankLabel: "Rang", topPct: (x) => `TOP ${x}%`,
    basisReal: (n) => `Basis: ${n.toLocaleString("de-DE")} echte Ergebnisse`,
    basisEst: (n) => `Schätzung (Studien-Ø). Echte Kurve ab 50 Ergebnissen — aktuell ${n}.`,
    rarityLabel: "Seltenheit", rarityValue: (p) => `${p}%`, raritySub: "aller Getesteten erreichen diesen Rang. Du gehörst dazu.",
    potLabel: "Recovery-Potenzial", potValue: (x) => `+${x}`, potSub: "Punkte in 14 Tagen rechnerisch drin — deine fixbaren Gewohnheiten, umgedreht.",
    comebackLabel: "Comeback", comebackSub: (o) => `von ${o} hochgekämpft. Season 1 beendet.`,
    ladderCaption: (m) => `Nur ${m} % erreichen MONK MODE.`,
    challengeLine: "SCHLAG MEINEN SCORE", codeSub: "getcooked.app → Code eingeben",
    disclaimerCard: "KEIN MEDIZIN-TEST · EHRLICHE MATHE",
    shareHint: "Screenshot → Story. Oder schick nur den Code: „Schlag das.“",
    duelWin: (a, b) => `GEWONNEN · ${a} : ${b}. Rangordnung geklärt.`,
    duelLose: (a, b) => `VERLOREN · ${a} : ${b}. Revanche nach dem Reset.`,
    duelTie: (a, b) => `GLEICHSTAND · ${a} : ${b}. Unentschieden zählt nicht.`,
    realityTitle: "Deine Zahlen, ohne Rang-Kostüm",
    lifeUnit: "JAHRE", lifeSub: "Dreisatz, keine Diagnose: deine Stunden × Tage × Jahre bis 82.",
    lifeLabel: "Hochrechnung: Lebenszeit am Bildschirm",
    perYearTitle: "So viel steckt pro Jahr in deinen Stunden:",
    books: "Bücher passen da rein", gym: "Gym-Sessions passen da rein", lang: "× eine Sprache bis B1 passt da rein",
    protoTitle: "DEIN PROTOKOLL. AUS DEINEN ANTWORTEN GEBAUT.",
    protoSub: "Das 14-Tage-Reset wird aus deinen sechs Antworten generiert — dein Tag 1 ist nicht der Tag 1 von anderen. Mit täglichem Check-in und Re-Test an Tag 14: neuer Score, neuer Rang, Comeback-Karte.",
    previewLabel: "Dein Tag 1, abgeleitet aus deinen Antworten:",
    protoFeatures: ["Generiert aus deinem Profil — nicht googlebar", "Live-Score: tägliche verifizierte Uploads bewegen deinen Rang", "Tag 14: Re-Test → neuer Rang → Comeback-Karte"],
    protoPrice: "4,99 € · einmalig", protoCta: "Protokoll freischalten",
    protoNote: "Demo-Checkout: Beim Deploy hängt hier Stripe. Der Plan dahinter ist echt und startet sofort.",
    toPlan: "Zu deinem Plan →",
    restart: "Nochmal antreten", langBtn: "EN",
    planTitle: "DEIN 14-TAGE-RESET",
    planGoal: (s, p, t) => `Ziel: ${s} + ${p} Punkte → ${t} an Tag 14`,
    dayOf: (d) => `TAG ${d} VON 14`,
    checkLabel: "Check-in", checkDone: "Erledigt ✓", checkOpen: "Als erledigt abhaken",
    checkCrit: "Erledigt, wenn:",
    doneDays: (n) => `${n} von 14 Check-ins geschafft`,
    lockedDay: "ab Tag", todayTag: "HEUTE",
    retestCta: "TAG 14: RE-TEST STARTEN →", retestLocked: "Re-Test öffnet an Tag 14",
    demoSkip: "Demo: einen Tag vorspulen",
    resetAll: "Plan zurücksetzen", resetConfirm: "Plan und Fortschritt wirklich löschen?",
    liveTitle: "LIVE-SCORE",
    liveSub: "Der 3-Tage-Schnitt deiner Uploads bewegt deinen Rang. Kein Upload, keine Bewegung.",
    liveDelta: (d) => `${d >= 0 ? "+" + d : d} seit Quiz`,
    liveDay: (d) => `TAG ${d}`,
    uploadCta: "Heutige Bildschirmzeit hochladen",
    uploadOkToday: (h) => `Heute verbucht: ${h.toLocaleString("de-DE")} h · VERIFIED ✓`,
    uploadUnvToday: (h) => `Heute verbucht: ${h.toLocaleString("de-DE")} h · ohne Stempel`,
    uploadManualLabel: "Nicht lesbar — Stunden manuell:",
    uploadManualBtn: "Ohne Stempel verbuchen",
    uploadRedo: "Neu hochladen",
    chartQuiz: "QUIZ",
    rankedNote: "Der Plan ist vorbei — dein Ranking nicht. Täglicher Upload hält den Score am Leben, Duelle bleiben offen.",
    comebackDone: (o, n2) => `COMEBACK · ${o} → ${n2}`,
    backToPlan: "← Zurück zum Plan",
  },
  en: {
    eyebrowLanding: "The Screen-Time Ranking · Season 1",
    heroA: "CAN YOU HIT", heroB: "MONK MODE?",
    heroSub: "6 questions. 60 seconds. A rank from COOKED to MONK MODE — most people never make it past STABLE.",
    cta: "Calculate my rank",
    continueCta: (d) => `CONTINUE: DAY ${d} · CHECK-IN →`,
    seasonDone: "Season finished · view comeback →",
    duelLabel: "Someone challenged you?", duelPlaceholder: "CODE", duelGo: "Accept",
    duelNotFound: "Code not found. Typo — or your friend bluffed.",
    duelBanner: (s, t, v) => `TO BEAT: ${s} · ${t}${v ? " · VERIFIED" : ""}`,
    privacyNote: "Anonymous: only score and rank are stored. Screenshots never leave your device.",
    offlineNote: "Comparison server unreachable — estimate mode, no duels, no saving.",
    tickerPre: "You've been here for", tickerPost: "seconds without scrolling. Good start.",
    statLine: "Study average for your age group: about 5 h of screen time a day. The ranking shows where you actually stand.",
    q: [
      { key: "age", label: "How old are you?", type: "choice", opts: [["13–15", 14], ["16–18", 17], ["19–22", 20], ["23–26", 24], ["27+", 29]] },
      { key: "hours", label: "Daily screen time?", sub: "Settings → Screen Time. Or verify directly with a screenshot.", type: "slider" },
      { key: "app", label: "Your final-boss app?", type: "choice", opts: [["TikTok / Reels", 1.0], ["YouTube / Shorts", 0.8], ["Snapchat", 0.7], ["Games", 0.6], ["WhatsApp etc.", 0.3], ["Something else", 0.45]] },
      { key: "pickups", label: "How often do you pick up your phone per day?", type: "choice", opts: [["Under 50×", 0], ["50–100×", 0.33], ["100–150×", 0.66], ["No idea. A lot.", 1]] },
      { key: "morning", label: "Phone within 5 minutes of waking up?", type: "choice", opts: [["Yes, instantly", 1], ["No", 0]] },
      { key: "night", label: "Scrolling after midnight?", type: "choice", opts: [["Regularly", 1], ["Sometimes", 0.5], ["Never", 0]] },
    ],
    hoursUnit: "h / day", next: "Next",
    verifyTitle: "Get the VERIFIED stamp (optional)",
    verifyHint: "Screenshot: Settings → Screen Time. Read locally, never uploaded.",
    verifyBtn: "Choose screenshot",
    verifyReading: "Reading screenshot … (local, may take a few seconds)",
    verifyOk: (h) => `Detected: ${h}h — applied. VERIFIED ✓`,
    verifyFail: "Couldn't read it automatically. Does your slider match the screenshot?",
    verifyManual: "Yes — value matches the screenshot",
    analyzing: ["Scoring your answers …", "Loading real comparison data …", "Computing rank …", "Printing card …"],
    reportTitle: "SCREEN-TIME RANKING", seasonTag: "SEASON 1",
    comebackTag: "RE-TEST · DAY 14",
    scoreLabel: "BRAIN SCORE", of: "out of 100",
    verifiedChip: "VERIFIED", selfChip: "SELF-REPORTED",
    rankLabel: "Rank", topPct: (x) => `TOP ${x}%`,
    basisReal: (n) => `Based on ${n.toLocaleString("en-US")} real results`,
    basisEst: (n) => `Estimate (study avg). Real curve unlocks at 50 results — currently ${n}.`,
    rarityLabel: "Rarity", rarityValue: (p) => `${p}%`, raritySub: "of everyone tested reach this rank. You're one of them.",
    potLabel: "Recovery potential", potValue: (x) => `+${x}`, potSub: "points mathematically within reach in 14 days — your fixable habits, flipped.",
    comebackLabel: "Comeback", comebackSub: (o) => `fought up from ${o}. Season 1 complete.`,
    ladderCaption: (m) => `Only ${m}% reach MONK MODE.`,
    challengeLine: "BEAT MY SCORE", codeSub: "getcooked.app → enter code",
    disclaimerCard: "NOT A MEDICAL TEST · HONEST MATH",
    shareHint: "Screenshot → story. Or just send the code: “Beat that.”",
    duelWin: (a, b) => `WON · ${a} : ${b}. Hierarchy settled.`,
    duelLose: (a, b) => `LOST · ${a} : ${b}. Rematch after the reset.`,
    duelTie: (a, b) => `TIE · ${a} : ${b}. Ties don't count.`,
    realityTitle: "Your numbers, without the rank costume",
    lifeUnit: "YEARS", lifeSub: "Simple arithmetic, not a diagnosis: your hours × days × years to 82.",
    lifeLabel: "Projection: lifetime on screen",
    perYearTitle: "What fits into your yearly hours:",
    books: "books fit in there", gym: "gym sessions fit in there", lang: "× one language to B1 fits in there",
    protoTitle: "YOUR PROTOCOL. BUILT FROM YOUR ANSWERS.",
    protoSub: "The 14-day reset is generated from your six answers — your day 1 isn't anyone else's day 1. With a daily check-in and the day-14 re-test: new score, new rank, comeback card.",
    previewLabel: "Your day 1, derived from your answers:",
    protoFeatures: ["Generated from your profile — not googleable", "Live score: daily verified uploads move your rank", "Day 14: re-test → new rank → comeback card"],
    protoPrice: "€4.99 · one-time", protoCta: "Unlock protocol",
    protoNote: "Demo checkout: Stripe hooks in here at deploy. The plan behind it is real and starts immediately.",
    toPlan: "To your plan →",
    restart: "Run it again", langBtn: "DE",
    planTitle: "YOUR 14-DAY RESET",
    planGoal: (s, p, t) => `Goal: ${s} + ${p} points → ${t} on day 14`,
    dayOf: (d) => `DAY ${d} OF 14`,
    checkLabel: "Check-in", checkDone: "Done ✓", checkOpen: "Mark as done",
    checkCrit: "Done when:",
    doneDays: (n) => `${n} of 14 check-ins completed`,
    lockedDay: "from day", todayTag: "TODAY",
    retestCta: "DAY 14: START RE-TEST →", retestLocked: "Re-test opens on day 14",
    demoSkip: "Demo: skip one day ahead",
    resetAll: "Reset plan", resetConfirm: "Really delete plan and progress?",
    liveTitle: "LIVE SCORE",
    liveSub: "The 3-day average of your uploads moves your rank. No upload, no movement.",
    liveDelta: (d) => `${d >= 0 ? "+" + d : d} since quiz`,
    liveDay: (d) => `DAY ${d}`,
    uploadCta: "Upload today's screen time",
    uploadOkToday: (h) => `Logged today: ${h}h · VERIFIED ✓`,
    uploadUnvToday: (h) => `Logged today: ${h}h · no stamp`,
    uploadManualLabel: "Couldn't read it — hours manually:",
    uploadManualBtn: "Log without stamp",
    uploadRedo: "Upload again",
    chartQuiz: "QUIZ",
    rankedNote: "The plan is over — your ranking isn't. Daily uploads keep the score alive, duels stay open.",
    comebackDone: (o, n2) => `COMEBACK · ${o} → ${n2}`,
    backToPlan: "← Back to plan",
  },
};
const TIER_NAMES = {
  de: [["MONK MODE", "Werkseinstellungen. Selten genug für einen Screenshot."], ["STABIL", "Solide. Ein Stockwerk unter der Spitze — der Rest ist Feinschliff."], ["ANGEKRATZT", "Mittelfeld. Der Aufstieg ist der einfache Teil der Leiter."], ["FRITTIERT", "Untere Tabelle. Von hier kommen die größten Sprünge."], ["GEKOCHT", "Letzter Rang. Heißt auch: maximales Recovery-Potenzial."]],
  en: [["MONK MODE", "Factory settings. Rare enough to screenshot."], ["STABLE", "Solid. One floor below the top — the rest is fine-tuning."], ["SCRATCHED", "Midfield. The climb is the easy part of the ladder."], ["DEEP-FRIED", "Lower table. The biggest jumps start here."], ["COOKED", "Last rank. Also means: maximum recovery potential."]],
};

/* ---------- Kleine Bausteine ---------- */
function Eyebrow({ children, color = C.static_ }) {
  return <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.22em", color, textTransform: "uppercase" }}>{children}</div>;
}
function useCountUp(target, duration, start) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!start) return;
    let raf; const t0 = performance.now();
    const tick = (t) => { const p = Math.min((t - t0) / duration, 1); setVal(target * (1 - Math.pow(1 - p, 3))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, start]);
  return Math.round(val);
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY_MS = 86400000;
function currentDay(start) { return Math.max(1, Math.min(14, Math.floor((Date.now() - start) / DAY_MS) + 1)); }
function rawDayOf(start) { return Math.max(1, Math.floor((Date.now() - start) / DAY_MS) + 1); }
/* Ranked-Kurve: Quiz-Baseline + ein Punkt pro Upload.
   Score je Punkt = Formel mit 3-Tage-Schnitt der Stunden bis dahin —
   dieselbe ehrliche Mathe wie im Quiz, nur mit lebenden Daten. */
function chartSeries(user) {
  const pts = [{ d: 0, s: user.baseline.score, v: !!user.baseline.verified }];
  const acc = [];
  for (const e of user.daily || []) {
    acc.push(e);
    const last = acc.slice(-3);
    const h = last.reduce((s2, x) => s2 + x.h, 0) / last.length;
    pts.push({ d: e.d, s: scoreOf({ ...user.ans, hours: h }), v: !!e.v });
  }
  return pts;
}

/* ============================================================ */
export default function App() {
  const [lang, setLang] = useState("de");
  const [step, setStep] = useState("boot"); // boot | landing | quiz | analyzing | result | plan
  const [qi, setQi] = useState(0);
  const [ans, setAns] = useState({ age: 17, hours: 5, app: 1, pickups: 0.66, morning: 1, night: 0.5 });
  const [ticker, setTicker] = useState(0);
  const [anaMsg, setAnaMsg] = useState(0);
  const [result, setResult] = useState(null);
  const [duelTarget, setDuelTarget] = useState(null);
  const [codeInput, setCodeInput] = useState("");
  const [duelError, setDuelError] = useState(false);
  const [duelLoading, setDuelLoading] = useState(false);
  const [verify, setVerify] = useState({ status: "idle" });
  const [user, setUser] = useState(null);
  const [retestMode, setRetestMode] = useState(false);
  const fileRef = useRef(null);
  const t = STR[lang];
  const tiers = TIER_NAMES[lang];

  useEffect(() => { (async () => { setUser(await loadUser()); setStep("landing"); })(); }, []);
  useEffect(() => { const iv = setInterval(() => setTicker((s) => s + 1), 1000); return () => clearInterval(iv); }, []);

  const isVerified = () => verify.status === "ok" || (verify.thumbUrl && verify.manual);

  /* ---- Analyse: echte Arbeit hinter dem Spannungs-Screen ---- */
  useEffect(() => {
    if (step !== "analyzing") return;
    setAnaMsg(0);
    const iv = setInterval(() => setAnaMsg((m) => Math.min(m + 1, t.analyzing.length - 1)), 650);
    (async () => {
      const minTime = delay(2600);
      const score = scoreOf(ans);
      const tier = tierOf(score);
      const verified = isVerified();
      let betterThan = estBetterThan(ans), basis = "est", n = 0, monkPct = 4, stablePct = 18, code = null;
      if (hasStorage()) {
        const agg = await loadAgg();
        const sh = realShares(agg, score);
        n = agg.n;
        if (agg.n >= 50) { betterThan = sh.betterThan; monkPct = sh.monkPct; stablePct = sh.stablePct; basis = "real"; }
        const bk = Math.min(19, Math.floor(score / 5));
        agg.b[bk] += 1; agg.n += 1;
        await saveAgg(agg);
        const c = makeCode();
        if (await saveDuel(c, { s: score, t: tier, v: verified })) code = c;
      }
      const yearsLeft = Math.max(1, 82 - ans.age);
      const yearlyHours = ans.hours * 365;
      const res = {
        score, tier, verified, betterThan, basis, n, monkPct, stablePct, code,
        potential: potentialOf(ans, score),
        lifeYears: ((ans.hours * yearsLeft) / 24).toFixed(1),
        books: Math.round(yearlyHours / 6), gym: Math.round(yearlyHours / 1.5), langs: (yearlyHours / 400).toFixed(1),
        duel: duelTarget ? { opp: duelTarget.s } : null,
        comebackFrom: retestMode && user ? user.baseline.score : null,
      };
      if (retestMode && user) {
        const u2 = { ...user, retest: { score, tier, verified, code, date: Date.now() } };
        setUser(u2); await saveUser(u2);
      }
      await minTime;
      setResult(res);
      setStep("result");
    })();
    return () => clearInterval(iv);
  }, [step]); // eslint-disable-line

  const startQuiz = (retest = false) => { if (retest) setDuelTarget(null); setRetestMode(retest); setVerify({ status: "idle" }); setQi(0); setStep("quiz"); };
  const answer = (key, value) => {
    setAns({ ...ans, [key]: value });
    if (qi < t.q.length - 1) setQi(qi + 1); else setStep("analyzing");
  };
  const acceptDuel = async () => {
    if (!codeInput.trim()) return;
    setDuelLoading(true); setDuelError(false);
    const rec = await loadDuel(codeInput);
    setDuelLoading(false);
    if (rec && typeof rec.s === "number") { setDuelTarget({ s: rec.s, t: rec.t, v: !!rec.v }); startQuiz(false); }
    else setDuelError(true);
  };

  /* ---- Verifizierung: Screenshot → OCR → Stunden ---- */
  const handleShot = async (file) => {
    if (!file) return;
    const thumbUrl = URL.createObjectURL(file);
    setVerify({ status: "reading", thumbUrl });
    try {
      const T = await withTimeout(loadTesseract(), 15000);
      const dataUrl = await fileToScaledDataUrl(file, 1400);
      const res = await withTimeout(T.recognize(dataUrl, "eng"), 35000);
      const hrs = parseScreenTime(res && res.data ? res.data.text : "");
      if (hrs) { setAns((a) => ({ ...a, hours: hrs })); setVerify({ status: "ok", hours: hrs, thumbUrl }); }
      else setVerify({ status: "fail", thumbUrl });
    } catch (e) {
      setVerify({ status: "fail", thumbUrl });
    }
  };

  /* ---- Kauf (Demo-Checkout) → Plan anlegen ---- */
  const unlock = async () => {
    const u = {
      ans: { ...ans }, lang,
      baseline: { score: result.score, tier: result.tier, verified: result.verified, code: result.code, date: Date.now() },
      potential: result.potential,
      purchased: true, start: Date.now(), checks: Array(14).fill(false), daily: [], retest: null,
    };
    setUser(u); await saveUser(u); setStep("plan");
  };
  const toggleCheck = async (i) => {
    const checks = user.checks.slice(); checks[i] = !checks[i];
    const u = { ...user, checks }; setUser(u); await saveUser(u);
  };
  const logDaily = async (h, v) => {
    const d = rawDayOf(user.start);
    const daily = (user.daily || []).filter((e) => e.d !== d);
    daily.push({ d, h, v });
    daily.sort((a, b) => a.d - b.d);
    const u = { ...user, daily };
    setUser(u); await saveUser(u);
  };
  const demoSkip = async () => { const u = { ...user, start: user.start - DAY_MS }; setUser(u); await saveUser(u); };
  const resetPlan = async () => {
    if (!window.confirm(t.resetConfirm)) return;
    setUser(null); await saveUser(null); setStep("landing");
  };

  if (step === "boot") return <div style={{ minHeight: "100vh", background: C.bone }} />;

  return (
    <div style={{ minHeight: "100vh", background: C.bone, fontFamily: FONT_BODY, color: C.tar }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Anton&family=Space+Grotesk:wght@400;500;700&family=IBM+Plex+Mono:wght@400;600&display=swap');
        * { box-sizing: border-box; margin: 0; }
        button { cursor: pointer; }
        @keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: 0.15; } }
        @keyframes rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        .rise { animation: rise .45s ease both; }
        input[type=range] { width: 100%; accent-color: ${C.signal}; height: 34px; }
        input[type=text] { font-family: ${FONT_MONO}; }
        button:focus-visible, input:focus-visible { outline: 3px solid ${C.signal}; outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) { .rise, .blinker { animation: none !important; } }
      `}</style>

      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px", borderBottom: `1px solid ${C.line}` }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: 22 }}>COOKED<span style={{ color: C.signal }}>?</span></div>
        <button onClick={() => setLang(lang === "de" ? "en" : "de")}
          style={{ fontFamily: FONT_MONO, fontSize: 12, background: "transparent", border: `1px solid ${C.tar}`, padding: "5px 12px", borderRadius: 999 }}>
          {t.langBtn}
        </button>
      </header>

      <main style={{ maxWidth: 560, margin: "0 auto", padding: "0 20px 80px" }}>

        {/* ------------ LANDING ------------ */}
        {step === "landing" && (
          <div className="rise" style={{ paddingTop: 52 }}>
            <Eyebrow color={C.signal}>{t.eyebrowLanding}</Eyebrow>
            <h1 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(50px, 13vw, 84px)", lineHeight: 0.95, marginTop: 14 }}>
              {t.heroA}<br /><span style={{ color: C.signal }}>{t.heroB}</span>
            </h1>
            <p style={{ marginTop: 20, fontSize: 17, lineHeight: 1.55, maxWidth: 460 }}>{t.heroSub}</p>

            {user && user.purchased && (
              <button onClick={() => setStep("plan")}
                style={{ marginTop: 26, width: "100%", background: C.pulse, color: C.tar, border: "none", padding: "18px 24px", fontFamily: FONT_DISPLAY, fontSize: 19, letterSpacing: "0.04em", borderRadius: 4 }}>
                {user.retest ? t.seasonDone : t.continueCta(currentDay(user.start))}
              </button>
            )}

            <button onClick={() => startQuiz(false)}
              style={{ marginTop: user && user.purchased ? 12 : 26, width: "100%", background: user && user.purchased ? "transparent" : C.tar, color: user && user.purchased ? C.tar : C.bone, border: user && user.purchased ? `1.5px solid ${C.tar}` : "none", padding: "18px 24px", fontFamily: FONT_DISPLAY, fontSize: 20, letterSpacing: "0.04em", borderRadius: 4 }}>
              {t.cta} →
            </button>

            {hasStorage() ? (
              <div style={{ marginTop: 18, border: `1.5px dashed ${C.line}`, borderRadius: 6, padding: "14px 14px" }}>
                <div style={{ fontFamily: FONT_MONO, fontSize: 12, letterSpacing: "0.08em", color: "#4E4A42" }}>{t.duelLabel}</div>
                <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                  <input type="text" value={codeInput} maxLength={5}
                    onChange={(e) => { setCodeInput(e.target.value.toUpperCase()); setDuelError(false); }}
                    placeholder={t.duelPlaceholder} aria-label={t.duelLabel}
                    style={{ flex: 1, border: `1.5px solid ${C.line}`, borderRadius: 4, padding: "12px 14px", fontSize: 18, letterSpacing: "0.3em", textTransform: "uppercase", background: "#FFFFFF" }} />
                  <button onClick={acceptDuel} disabled={duelLoading}
                    style={{ background: C.signal, color: C.bone, border: "none", padding: "12px 18px", fontFamily: FONT_DISPLAY, fontSize: 16, borderRadius: 4, opacity: duelLoading ? 0.6 : 1 }}>
                    {duelLoading ? "…" : t.duelGo}
                  </button>
                </div>
                {duelError && <div style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 12, color: C.signal }}>{t.duelNotFound}</div>}
                <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 10.5, color: C.static_ }}>{t.privacyNote}</div>
              </div>
            ) : (
              <div style={{ marginTop: 14, fontFamily: FONT_MONO, fontSize: 11.5, color: C.static_ }}>{t.offlineNote}</div>
            )}

            <div style={{ marginTop: 20, fontFamily: FONT_MONO, fontSize: 13, color: C.static_ }}>
              {t.tickerPre} <span style={{ color: C.pulse, fontWeight: 600 }}>{ticker}</span> {t.tickerPost}
            </div>
            <div style={{ marginTop: 36, borderTop: `1px solid ${C.line}`, paddingTop: 16, fontSize: 13.5, lineHeight: 1.6, color: "#4E4A42" }}>
              {t.statLine}
            </div>
          </div>
        )}

        {/* ------------ QUIZ ------------ */}
        {step === "quiz" && (
          <div className="rise" key={qi} style={{ paddingTop: 36 }}>
            {retestMode && (
              <div style={{ marginBottom: 16, display: "inline-block", fontFamily: FONT_MONO, fontSize: 11.5, letterSpacing: "0.14em", color: C.pulse, border: `1.5px solid ${C.pulse}`, padding: "5px 10px", borderRadius: 3 }}>
                {t.comebackTag}
              </div>
            )}
            {duelTarget && !retestMode && (
              <div style={{ marginBottom: 16, display: "inline-block", fontFamily: FONT_MONO, fontSize: 11.5, letterSpacing: "0.14em", color: C.signal, border: `1.5px solid ${C.signal}`, padding: "5px 10px", borderRadius: 3 }}>
                {t.duelBanner(duelTarget.s, tiers[duelTarget.t][0], duelTarget.v)}
              </div>
            )}
            <div style={{ display: "flex", gap: 5, marginBottom: 30 }}>
              {t.q.map((_, i) => <div key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= qi ? C.signal : C.line }} />)}
            </div>

            <Eyebrow>{String(qi + 1).padStart(2, "0")} / {String(t.q.length).padStart(2, "0")}</Eyebrow>
            <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px, 7vw, 40px)", lineHeight: 1.05, marginTop: 12 }}>{t.q[qi].label}</h2>
            {t.q[qi].sub && <p style={{ marginTop: 8, fontSize: 14, color: C.static_ }}>{t.q[qi].sub}</p>}

            <div style={{ marginTop: 26 }}>
              {t.q[qi].type === "slider" ? (
                <div>
                  <div style={{ fontFamily: FONT_MONO, fontSize: 54, fontWeight: 600, textAlign: "center", color: ans.hours >= 6 ? C.signal : C.tar }}>
                    {ans.hours.toFixed(1)}<span style={{ fontSize: 16, color: C.static_, marginLeft: 8 }}>{t.hoursUnit}</span>
                  </div>
                  <input type="range" min="0.5" max="12" step="0.5" value={ans.hours}
                    onChange={(e) => { setAns({ ...ans, hours: parseFloat(e.target.value) }); if (verify.status === "ok") setVerify({ ...verify, status: "fail" }); }}
                    aria-label={t.q[qi].label} />

                  {/* VERIFIED via Screenshot */}
                  <div style={{ marginTop: 16, border: `1.5px dashed ${isVerified() ? C.pulse : C.line}`, borderRadius: 6, padding: "12px 14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                      <div>
                        <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.12em", color: isVerified() ? "#118A55" : "#4E4A42", textTransform: "uppercase" }}>{t.verifyTitle}</div>
                        <div style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: C.static_, marginTop: 4 }}>{t.verifyHint}</div>
                      </div>
                      {verify.thumbUrl && <img src={verify.thumbUrl} alt="" style={{ width: 38, height: 38, objectFit: "cover", borderRadius: 4, border: `1px solid ${C.line}` }} />}
                    </div>
                    <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }}
                      onChange={(e) => handleShot(e.target.files && e.target.files[0])} />
                    {verify.status === "idle" && (
                      <button onClick={() => fileRef.current && fileRef.current.click()}
                        style={{ marginTop: 10, width: "100%", background: "#FFFFFF", border: `1.5px solid ${C.tar}`, padding: "11px", fontFamily: FONT_MONO, fontSize: 12.5, borderRadius: 4 }}>
                        {t.verifyBtn}
                      </button>
                    )}
                    {verify.status === "reading" && (
                      <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 12, color: C.static_ }}>{t.verifyReading}</div>
                    )}
                    {verify.status === "ok" && (
                      <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 12, color: "#118A55", fontWeight: 600 }}>{t.verifyOk(verify.hours)}</div>
                    )}
                    {verify.status === "fail" && (
                      <div style={{ marginTop: 10 }}>
                        <div style={{ fontFamily: FONT_MONO, fontSize: 12, color: C.signal }}>{t.verifyFail}</div>
                        <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 13.5, cursor: "pointer" }}>
                          <input type="checkbox" checked={!!verify.manual}
                            onChange={(e) => setVerify({ ...verify, manual: e.target.checked })}
                            style={{ width: 18, height: 18, accentColor: C.pulse }} />
                          {t.verifyManual}
                        </label>
                      </div>
                    )}
                  </div>

                  <button onClick={() => answer("hours", ans.hours)}
                    style={{ marginTop: 16, width: "100%", background: C.tar, color: C.bone, border: "none", padding: "16px", fontFamily: FONT_DISPLAY, fontSize: 18, borderRadius: 4 }}>
                    {t.next} →
                  </button>
                </div>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {t.q[qi].opts.map(([label, value]) => (
                    <button key={label} onClick={() => answer(t.q[qi].key, value)}
                      style={{ textAlign: "left", background: "#FFFFFF", border: `1.5px solid ${C.line}`, padding: "16px 18px", fontSize: 16, fontFamily: FONT_BODY, fontWeight: 500, borderRadius: 4, transition: "border-color .12s" }}
                      onMouseEnter={(e) => (e.currentTarget.style.borderColor = C.signal)}
                      onMouseLeave={(e) => (e.currentTarget.style.borderColor = C.line)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ------------ ANALYSE ------------ */}
        {step === "analyzing" && (
          <div style={{ paddingTop: 120, textAlign: "center" }}>
            <div className="blinker" style={{ fontFamily: FONT_DISPLAY, fontSize: 40, animation: "blink 1s steps(2) infinite", color: C.signal }}>///</div>
            <div style={{ marginTop: 24, fontFamily: FONT_MONO, fontSize: 14 }}>{t.analyzing[anaMsg]}</div>
          </div>
        )}

        {/* ------------ ERGEBNIS ------------ */}
        {step === "result" && result && (
          <ResultView t={t} tiers={tiers} lang={lang} r={result} ans={ans}
            purchased={!!(user && user.purchased)}
            onUnlock={unlock}
            onToPlan={() => setStep("plan")}
            onRestart={() => { setStep("landing"); setResult(null); setDuelTarget(null); setCodeInput(""); }} />
        )}

        {/* ------------ PLAN ------------ */}
        {step === "plan" && user && user.purchased && (
          <PlanView t={t} tiers={tiers} lang={lang} user={user}
            onCheck={toggleCheck} onRetest={() => startQuiz(true)} onDaily={logDaily}
            onDemoSkip={demoSkip} onReset={resetPlan} onHome={() => setStep("landing")} />
        )}
      </main>
    </div>
  );
}

/* ---------- Rang-Leiter ---------- */
function Ladder({ tiers, tier, monkPct, caption }) {
  const order = [4, 3, 2, 1, 0];
  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: "flex", gap: 3 }}>
        {order.map((ti) => {
          const active = ti === tier, isTop = ti === 0;
          return (
            <div key={ti} style={{ flex: 1 }}>
              <div style={{ height: 8, borderRadius: 2, background: active ? (tier <= 1 ? C.pulse : C.signal) : isTop ? "#3C3842" : "#2A272E", border: isTop && !active ? `1px solid ${C.pulse}` : "none" }} />
              <div style={{ marginTop: 5, fontFamily: FONT_MONO, fontSize: 7.5, letterSpacing: "0.06em", color: active ? C.bone : C.faint, textAlign: "center", whiteSpace: "nowrap", overflow: "hidden" }}>
                {tiers[ti][0]}
              </div>
              {active && <div style={{ textAlign: "center", fontFamily: FONT_MONO, fontSize: 8, color: tier <= 1 ? C.pulse : C.signal }}>▲</div>}
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 10.5, color: C.dim }}>{caption(monkPct)}</div>
    </div>
  );
}

/* ---------- Ergebnis / Karte ---------- */
function ResultView({ t, tiers, lang, r, ans, purchased, onUnlock, onToPlan, onRestart }) {
  const score = useCountUp(r.score, 1400, true);
  const [tierName, tierDesc] = tiers[r.tier];
  const isComeback = r.comebackFrom !== null && r.comebackFrom !== undefined;
  const good = r.tier <= 1 || (isComeback && r.score > r.comebackFrom);
  const tierColor = good ? C.pulse : C.signal;
  const duelLine = r.duel
    ? r.score > r.duel.opp ? t.duelWin(r.score, r.duel.opp) : r.score < r.duel.opp ? t.duelLose(r.score, r.duel.opp) : t.duelTie(r.score, r.duel.opp)
    : null;
  const previewDay = generatePlan(ans, lang)[0];

  return (
    <div className="rise" style={{ paddingTop: 28 }}>
      {duelLine && (
        <div style={{ marginBottom: 16, fontFamily: FONT_DISPLAY, fontSize: 22, padding: "12px 16px", borderRadius: 6, background: r.score >= r.duel.opp ? C.pulse : C.signal, color: C.tar, letterSpacing: "0.03em" }}>
          {duelLine}
        </div>
      )}
      {isComeback && (
        <div style={{ marginBottom: 16, fontFamily: FONT_DISPLAY, fontSize: 22, padding: "12px 16px", borderRadius: 6, background: C.pulse, color: C.tar, letterSpacing: "0.03em" }}>
          {t.comebackDone(r.comebackFrom, r.score)}
        </div>
      )}

      {/* Die Rang-Karte */}
      <div style={{ background: C.tar, color: C.bone, borderRadius: 8, overflow: "hidden", boxShadow: "0 24px 60px rgba(20,18,22,0.35)" }}>
        <div style={{ height: 14, background: `repeating-linear-gradient(-45deg, ${C.signal} 0 12px, ${C.tar} 12px 24px)` }} />
        <div style={{ padding: "24px 24px 20px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <Eyebrow color={C.signal}>{isComeback ? t.comebackTag : t.reportTitle}</Eyebrow>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, color: C.faint }}>{t.seasonTag} · N° {String(Math.floor(1000 + Math.random() * 9000))}</span>
          </div>

          <div style={{ marginTop: 16, display: "flex", alignItems: "flex-end", gap: 14 }}>
            {isComeback && (
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 44, lineHeight: 0.9, color: C.faint, textDecoration: "line-through", paddingBottom: 6 }}>
                {r.comebackFrom}
              </div>
            )}
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: isComeback ? 96 : 112, lineHeight: 0.85, color: tierColor }}>{score}</div>
            <div style={{ paddingBottom: 8 }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.2em", color: C.dim }}>{t.scoreLabel}</div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 12, color: C.dim }}>{t.of}</div>
            </div>
          </div>

          <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ display: "inline-block", border: `2px solid ${tierColor}`, color: tierColor, fontFamily: FONT_DISPLAY, fontSize: 26, letterSpacing: "0.06em", padding: "6px 14px", transform: "rotate(-1.5deg)" }}>
              {isComeback && r.score > r.comebackFrom ? `COMEBACK · ${tierName}` : tierName}
            </div>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.14em", padding: "5px 9px", borderRadius: 3, border: `1.5px solid ${r.verified ? C.pulse : C.faint}`, color: r.verified ? C.pulse : C.faint }}>
              {r.verified ? t.verifiedChip + " ✓" : t.selfChip}
            </span>
          </div>
          <p style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.5, maxWidth: 400, color: "#CFCABB" }}>{tierDesc}</p>

          <Ladder tiers={tiers} tier={r.tier} monkPct={r.monkPct} caption={t.ladderCaption} />

          <div style={{ marginTop: 20, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, background: "#2A272E", border: "1px solid #2A272E", borderRadius: 6, overflow: "hidden" }}>
            <div style={{ background: C.tar, padding: "13px 14px" }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.16em", color: C.dim, textTransform: "uppercase" }}>{t.rankLabel}</div>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 32, color: C.bone, marginTop: 4 }}>{t.topPct(Math.max(1, 100 - r.betterThan))}</div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: C.dim, lineHeight: 1.45 }}>{r.basis === "real" ? t.basisReal(r.n) : t.basisEst(r.n)}</div>
            </div>
            {isComeback ? (
              <div style={{ background: C.tar, padding: "13px 14px" }}>
                <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.16em", color: C.dim, textTransform: "uppercase" }}>{t.comebackLabel}</div>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 32, color: C.pulse, marginTop: 4 }}>+{Math.max(0, r.score - r.comebackFrom)}</div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: C.dim, lineHeight: 1.45 }}>{t.comebackSub(r.comebackFrom)}</div>
              </div>
            ) : r.tier <= 1 ? (
              <div style={{ background: C.tar, padding: "13px 14px" }}>
                <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.16em", color: C.dim, textTransform: "uppercase" }}>{t.rarityLabel}</div>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 32, color: C.pulse, marginTop: 4 }}>{t.rarityValue(r.tier === 0 ? r.monkPct : r.stablePct)}</div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: C.dim, lineHeight: 1.45 }}>{t.raritySub}</div>
              </div>
            ) : (
              <div style={{ background: C.tar, padding: "13px 14px" }}>
                <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.16em", color: C.dim, textTransform: "uppercase" }}>{t.potLabel}</div>
                <div style={{ fontFamily: FONT_DISPLAY, fontSize: 32, color: C.pulse, marginTop: 4 }}>{t.potValue(r.potential)}</div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, color: C.dim, lineHeight: 1.45 }}>{t.potSub}</div>
              </div>
            )}
          </div>

          {r.code && (
            <div style={{ marginTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center", border: `1.5px dashed #3A3640`, borderRadius: 6, padding: "10px 14px" }}>
              <div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.18em", color: C.signal }}>{t.challengeLine}</div>
                <div style={{ fontFamily: FONT_MONO, fontSize: 10, color: C.faint, marginTop: 2 }}>{t.codeSub}</div>
              </div>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 30, letterSpacing: "0.14em", color: C.bone }}>{r.code}</div>
            </div>
          )}

          <div style={{ marginTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px dashed #3A3640", paddingTop: 12 }}>
            <span style={{ fontFamily: FONT_MONO, fontSize: 9, letterSpacing: "0.14em", color: C.faint }}>{t.disclaimerCard}</span>
            <span style={{ fontFamily: FONT_DISPLAY, fontSize: 15 }}>COOKED<span style={{ color: C.signal }}>?</span><span style={{ fontFamily: FONT_MONO, fontSize: 10, color: C.faint, marginLeft: 6 }}>getcooked.app</span></span>
          </div>
        </div>
      </div>

      <p style={{ textAlign: "center", marginTop: 14, fontFamily: FONT_MONO, fontSize: 12.5, color: C.static_ }}>{t.shareHint}</p>

      {/* Realität */}
      <div style={{ marginTop: 36 }}>
        <Eyebrow color={C.signal}>{t.realityTitle}</Eyebrow>
        <div style={{ marginTop: 14, borderBottom: `1px solid ${C.line}`, paddingBottom: 12 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <span style={{ fontFamily: FONT_DISPLAY, fontSize: 40, color: C.signal }}>{r.lifeYears}</span>
            <span style={{ fontFamily: FONT_MONO, fontSize: 12, letterSpacing: "0.12em", color: C.static_ }}>{t.lifeUnit}</span>
          </div>
          <div style={{ fontSize: 13.5, color: "#4E4A42", marginTop: 4 }}>{t.lifeLabel} — {t.lifeSub}</div>
        </div>
        <div style={{ marginTop: 16, fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.14em", color: C.static_, textTransform: "uppercase" }}>{t.perYearTitle}</div>
        <div style={{ marginTop: 10, display: "grid", gap: 10 }}>
          {[[r.books, t.books], [r.gym, t.gym], [r.langs, t.lang]].map(([n, label]) => (
            <div key={label} style={{ display: "flex", alignItems: "baseline", gap: 12, borderBottom: `1px solid ${C.line}`, paddingBottom: 10 }}>
              <span style={{ fontFamily: FONT_DISPLAY, fontSize: 28, minWidth: 74 }}>{n}</span>
              <span style={{ fontSize: 14.5, color: "#4E4A42" }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Paywall oder Plan-Link */}
      {isComeback || purchased ? (
        <button onClick={onToPlan}
          style={{ marginTop: 32, width: "100%", background: C.pulse, color: C.tar, border: "none", padding: "16px", fontFamily: FONT_DISPLAY, fontSize: 18, borderRadius: 4 }}>
          {t.toPlan}
        </button>
      ) : (
        <div style={{ marginTop: 40, border: `2px solid ${C.tar}`, borderRadius: 8, padding: "24px 20px", background: "#FFFFFF" }}>
          <Eyebrow color={C.pulse}>Recovery</Eyebrow>
          <h3 style={{ fontFamily: FONT_DISPLAY, fontSize: 25, marginTop: 10, lineHeight: 1.05 }}>{t.protoTitle}</h3>
          <p style={{ marginTop: 10, fontSize: 14.5, lineHeight: 1.55, color: "#4E4A42" }}>{t.protoSub}</p>
          <div style={{ marginTop: 14, background: C.bone, borderRadius: 4, padding: "12px 14px" }}>
            <div style={{ fontFamily: FONT_MONO, fontSize: 10.5, letterSpacing: "0.14em", color: C.static_, textTransform: "uppercase" }}>{t.previewLabel}</div>
            <div style={{ marginTop: 6, fontSize: 14, lineHeight: 1.5 }}><b>{previewDay.t}:</b> {previewDay.a}</div>
          </div>
          <div style={{ marginTop: 12, display: "grid", gap: 8 }}>
            {t.protoFeatures.map((f, i) => (
              <div key={i} style={{ fontFamily: FONT_MONO, fontSize: 12.5, padding: "9px 12px", background: C.bone, borderRadius: 4 }}>{i + 1}. {f}</div>
            ))}
          </div>
          <button onClick={onUnlock}
            style={{ marginTop: 16, width: "100%", background: C.pulse, color: C.tar, border: "none", padding: "16px", fontFamily: FONT_DISPLAY, fontSize: 18, borderRadius: 4 }}>
            {t.protoCta} · {t.protoPrice}
          </button>
          <p style={{ marginTop: 10, fontSize: 11.5, fontFamily: FONT_MONO, color: C.static_, textAlign: "center" }}>{t.protoNote}</p>
        </div>
      )}

      <button onClick={onRestart}
        style={{ marginTop: 24, width: "100%", background: "transparent", border: `1px solid ${C.tar}`, padding: "13px", fontFamily: FONT_MONO, fontSize: 13, borderRadius: 4, color: C.tar }}>
        ↺ {t.restart}
      </button>
    </div>
  );
}

/* ---------- Score-Verlauf (Ranked-Kurve, markeneigenes SVG) ---------- */
function ScoreChart({ pts, tiers, quizLabel }) {
  const W = 500, H = 180, PL = 10, PR = 72, PT = 12, PB = 22;
  const maxD = Math.max(14, ...pts.map((p) => p.d));
  const x = (d) => PL + (d / maxD) * (W - PL - PR);
  const y = (s) => PT + (1 - s / 100) * (H - PT - PB);
  const marks = [[85, tiers[0][0]], [70, tiers[1][0]], [50, tiers[2][0]], [30, tiers[3][0]]];
  const line = pts.map((p) => `${x(p.d)},${y(p.s)}`).join(" ");
  const last = pts[pts.length - 1];
  const up = last.s >= pts[0].s;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", display: "block" }} role="img" aria-label="Score-Verlauf">
      {marks.map(([s, name]) => (
        <g key={s}>
          <line x1={PL} x2={W - PR + 6} y1={y(s)} y2={y(s)} stroke="#2A272E" strokeDasharray="3 4" strokeWidth="1" />
          <text x={W - PR + 10} y={y(s) + 3} fill="#6B6558" fontSize="8.5" fontFamily="'IBM Plex Mono', monospace" letterSpacing="0.06em">{s} {name}</text>
        </g>
      ))}
      {pts.length > 1 && (
        <polyline points={line} fill="none" stroke={up ? "#19C37D" : "#FF4D00"} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      )}
      {pts.map((p, i) => (
        <circle key={i} cx={x(p.d)} cy={y(p.s)} r={i === pts.length - 1 ? 5 : 3}
          fill={p.v ? "#19C37D" : "#141216"} stroke={p.v ? "#19C37D" : "#8D8779"} strokeWidth="1.5" />
      ))}
      <text x={x(0)} y={H - 6} fill="#6B6558" fontSize="8.5" fontFamily="'IBM Plex Mono', monospace" textAnchor="middle" letterSpacing="0.06em">{quizLabel}</text>
      {last.d > 0 && (
        <text x={x(last.d)} y={H - 6} fill="#9A9485" fontSize="8.5" fontFamily="'IBM Plex Mono', monospace" textAnchor="middle">{last.d}</text>
      )}
    </svg>
  );
}

/* ---------- Plan-Ansicht ---------- */
function PlanView({ t, tiers, lang, user, onCheck, onRetest, onDaily, onDemoSkip, onReset, onHome }) {
  const plan = generatePlan(user.ans, lang);
  const day = currentDay(user.start);
  const doneCount = user.checks.filter(Boolean).length;
  const target = Math.min(95, user.baseline.score + user.potential);
  const targetTier = tiers[tierOf(target)][0];
  const finished = !!user.retest;
  const rawDay = rawDayOf(user.start);
  const daily = user.daily || [];
  const pts = chartSeries(user);
  const live = pts[pts.length - 1].s;
  const liveTier = tiers[tierOf(live)][0];
  const delta = live - user.baseline.score;
  const todayEntry = daily.find((e) => e.d === rawDay);
  const [dv, setDv] = useState({ status: "idle" });
  const [manualH, setManualH] = useState(3);
  const dailyRef = useRef(null);
  const handleDailyShot = async (file) => {
    if (!file) return;
    setDv({ status: "reading" });
    try {
      const T = await withTimeout(loadTesseract(), 15000);
      const dataUrl = await fileToScaledDataUrl(file, 1400);
      const res = await withTimeout(T.recognize(dataUrl, "eng"), 35000);
      const hrs = parseScreenTime(res && res.data ? res.data.text : "");
      if (hrs) { await onDaily(hrs, true); setDv({ status: "idle" }); }
      else setDv({ status: "fail" });
    } catch (e) { setDv({ status: "fail" }); }
  };

  return (
    <div className="rise" style={{ paddingTop: 32 }}>
      <Eyebrow color={C.signal}>{t.dayOf(day)}</Eyebrow>
      <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(30px, 8vw, 44px)", lineHeight: 1, marginTop: 10 }}>{t.planTitle}</h2>
      <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 12.5, color: "#4E4A42" }}>
        {t.planGoal(user.baseline.score, user.potential, targetTier)}
      </div>

      {/* Live-Score: der Rang lebt von täglichen Uploads */}
      <div style={{ marginTop: 18, background: C.tar, color: C.bone, borderRadius: 8, overflow: "hidden" }}>
        <div style={{ padding: "16px 16px 14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.18em", color: C.signal }}>{t.liveTitle}</span>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, color: C.faint }}>{t.liveDay(rawDay)}</span>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 12, marginTop: 8 }}>
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: 54, lineHeight: 0.9, color: delta >= 0 ? C.pulse : C.signal }}>{live}</div>
            <div style={{ paddingBottom: 4 }}>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 16 }}>{liveTier}</div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: delta >= 0 ? C.pulse : C.signal }}>{t.liveDelta(delta)}</div>
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <ScoreChart pts={pts} tiers={tiers} quizLabel={t.chartQuiz} />
          </div>
          <div style={{ marginTop: 6, fontFamily: FONT_MONO, fontSize: 10, color: C.dim, lineHeight: 1.5 }}>{t.liveSub}</div>

          <input ref={dailyRef} type="file" accept="image/*" style={{ display: "none" }}
            onChange={(e) => handleDailyShot(e.target.files && e.target.files[0])} />
          {dv.status === "reading" ? (
            <div style={{ marginTop: 12, fontFamily: FONT_MONO, fontSize: 11.5, color: C.dim }}>{t.verifyReading}</div>
          ) : dv.status === "fail" ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 11.5, color: C.signal }}>{t.uploadManualLabel}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input type="number" min="0.5" max="16" step="0.5" value={manualH}
                  onChange={(e) => setManualH(parseFloat(e.target.value) || 0.5)}
                  aria-label={t.uploadManualLabel}
                  style={{ width: 90, border: `1.5px solid ${C.faint}`, borderRadius: 4, padding: "9px 10px", fontSize: 15, background: C.tar2, color: C.bone, fontFamily: FONT_MONO }} />
                <button onClick={async () => { await onDaily(Math.min(16, Math.max(0.5, manualH || 0.5)), false); setDv({ status: "idle" }); }}
                  style={{ flex: 1, background: "transparent", color: C.bone, border: `1.5px solid ${C.dim}`, padding: "9px", fontFamily: FONT_MONO, fontSize: 11.5, borderRadius: 4 }}>
                  {t.uploadManualBtn}
                </button>
              </div>
            </div>
          ) : todayEntry ? (
            <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <span style={{ fontFamily: FONT_MONO, fontSize: 11.5, color: todayEntry.v ? C.pulse : C.dim }}>
                {todayEntry.v ? t.uploadOkToday(todayEntry.h) : t.uploadUnvToday(todayEntry.h)}
              </span>
              <button onClick={() => dailyRef.current && dailyRef.current.click()}
                style={{ background: "none", border: "none", fontFamily: FONT_MONO, fontSize: 10.5, color: C.dim, textDecoration: "underline", padding: 0 }}>
                {t.uploadRedo}
              </button>
            </div>
          ) : (
            <button onClick={() => dailyRef.current && dailyRef.current.click()}
              style={{ marginTop: 12, width: "100%", background: C.signal, color: C.bone, border: "none", padding: "13px", fontFamily: FONT_DISPLAY, fontSize: 15, letterSpacing: "0.04em", borderRadius: 4 }}>
              {t.uploadCta} →
            </button>
          )}

          {finished && (
            <div style={{ marginTop: 12, fontFamily: FONT_MONO, fontSize: 10.5, color: C.dim, lineHeight: 1.55, borderTop: "1px dashed #3A3640", paddingTop: 10 }}>
              {t.rankedNote}
            </div>
          )}
        </div>
      </div>

      {/* Fortschritt */}
      <div style={{ marginTop: 16, display: "flex", gap: 4 }}>
        {plan.map((_, i) => (
          <div key={i} style={{ flex: 1, height: 6, borderRadius: 3, background: user.checks[i] ? C.pulse : i + 1 === day && !finished ? C.signal : i + 1 < day ? "#C9C3B2" : C.line }} />
        ))}
      </div>
      <div style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 11.5, color: C.static_ }}>{t.doneDays(doneCount)}</div>

      {finished && (
        <div style={{ marginTop: 18, fontFamily: FONT_DISPLAY, fontSize: 20, padding: "12px 16px", borderRadius: 6, background: C.pulse, color: C.tar }}>
          {t.comebackDone(user.baseline.score, user.retest.score)}
        </div>
      )}

      {/* Tage */}
      <div style={{ marginTop: 22, display: "grid", gap: 10 }}>
        {plan.map((d, i) => {
          const n = i + 1;
          const isToday = n === day && !finished;
          const isPast = n < day || finished;
          const locked = n > day && !finished;
          if (isToday) {
            return (
              <div key={n} style={{ background: C.tar, color: C.bone, borderRadius: 8, overflow: "hidden" }}>
                <div style={{ height: 8, background: `repeating-linear-gradient(-45deg, ${C.signal} 0 10px, ${C.tar} 10px 20px)` }} />
                <div style={{ padding: "16px 16px 14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <span style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.18em", color: C.signal }}>{t.todayTag} · {String(n).padStart(2, "0")}</span>
                  </div>
                  <div style={{ fontFamily: FONT_DISPLAY, fontSize: 24, marginTop: 6 }}>{d.t}</div>
                  <p style={{ marginTop: 8, fontSize: 14.5, lineHeight: 1.55, color: "#CFCABB" }}>{d.a}</p>
                  <div style={{ marginTop: 12, fontFamily: FONT_MONO, fontSize: 11, color: C.dim }}>
                    {t.checkCrit} {d.c}
                  </div>
                  {n === 14 ? (
                    <button onClick={onRetest}
                      style={{ marginTop: 14, width: "100%", background: C.pulse, color: C.tar, border: "none", padding: "14px", fontFamily: FONT_DISPLAY, fontSize: 17, borderRadius: 4 }}>
                      {t.retestCta}
                    </button>
                  ) : (
                    <button onClick={() => onCheck(i)}
                      style={{ marginTop: 14, width: "100%", background: user.checks[i] ? C.pulse : "transparent", color: user.checks[i] ? C.tar : C.bone, border: `1.5px solid ${C.pulse}`, padding: "13px", fontFamily: FONT_DISPLAY, fontSize: 16, borderRadius: 4 }}>
                      {user.checks[i] ? t.checkDone : t.checkOpen}
                    </button>
                  )}
                </div>
              </div>
            );
          }
          return (
            <div key={n} style={{ display: "flex", alignItems: "center", gap: 12, border: `1px solid ${C.line}`, borderRadius: 6, padding: "12px 14px", background: isPast ? "#FFFFFF" : "transparent", opacity: locked ? 0.55 : 1 }}>
              <span style={{ fontFamily: FONT_MONO, fontSize: 11, color: user.checks[i] ? "#118A55" : C.static_, minWidth: 34 }}>
                {user.checks[i] ? "✓" : String(n).padStart(2, "0")}
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14.5, fontWeight: 600 }}>{d.t}</div>
                {locked && <div style={{ fontFamily: FONT_MONO, fontSize: 10, color: C.static_, marginTop: 2 }}>{t.lockedDay} {n}</div>}
                {isPast && !user.checks[i] && n < 14 && (
                  <button onClick={() => onCheck(i)} style={{ marginTop: 4, background: "none", border: "none", fontFamily: FONT_MONO, fontSize: 10.5, color: "#118A55", padding: 0, textDecoration: "underline" }}>
                    {t.checkOpen}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!finished && day < 14 && (
        <div style={{ marginTop: 14, fontFamily: FONT_MONO, fontSize: 11, color: C.static_, textAlign: "center" }}>{t.retestLocked}</div>
      )}

      <div style={{ marginTop: 26, display: "flex", gap: 10 }}>
        <button onClick={onHome} style={{ flex: 1, background: "transparent", border: `1px solid ${C.tar}`, padding: "12px", fontFamily: FONT_MONO, fontSize: 12, borderRadius: 4, color: C.tar }}>
          {lang === "de" ? "← Start" : "← Home"}
        </button>
        <button onClick={onDemoSkip} style={{ flex: 1, background: "transparent", border: `1px dashed ${C.static_}`, padding: "12px", fontFamily: FONT_MONO, fontSize: 11, borderRadius: 4, color: C.static_ }}>
          {t.demoSkip}
        </button>
      </div>
      <button onClick={onReset} style={{ marginTop: 10, width: "100%", background: "transparent", border: "none", fontFamily: FONT_MONO, fontSize: 10.5, color: C.static_, textDecoration: "underline" }}>
        {t.resetAll}
      </button>
    </div>
  );
}

export { generatePlan, scoreOf, tierOf, potentialOf, parseScreenTime, chartSeries, rawDayOf };
