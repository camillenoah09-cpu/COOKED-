import { useState, useEffect, useRef, useMemo } from "react";
import { storage } from "./storage.js";
import { api } from "./api.js";

/* Palette — dark-primär.
   Grund: Signal (#FF4D00) und Pulse (#19C37D) erreichen auf Creme nur 2.97:1
   bzw. 2.05:1 und fallen damit durch WCAG AA. Auf dunklem Grund sind es
   5.85:1 und 8.48:1. Die Marke funktioniert nur dunkel — also ist Dunkel
   der Grund, und Creme bleibt eine einzige bewusst invertierte Fläche
   (die Paywall), wo sie die Aufmerksamkeit trägt statt sie zu schlucken. */
const C = {
  void_: "#0E0C10",  // Seitengrund
  tar: "#17141B",    // erhabene Fläche / Karte
  tar2: "#221E28",   // Inset
  line: "#2E2934",   // Haarlinie
  line2: "#37323D",  // stärkere Haarlinie / Chart-Raster
  bone: "#F4F2EB",   // Primärtext auf Dunkel     17.4:1
  mute: "#C7C1B4",   // Fließtext auf Dunkel      10.9:1
  dim: "#9A9485",    // Labels                     6.4:1
  faint: "#8A8477",  // Tertiär (AA-Minimum)       5.2:1
  signal: "#FF4D00", // Akzent                     5.9:1
  pulse: "#19C37D",  // Positiv / verifiziert      8.5:1
};
const FONT_DISPLAY = "'Anton', 'Arial Narrow', Impact, sans-serif";
const FONT_BODY = "'Space Grotesk', -apple-system, 'Helvetica Neue', sans-serif";
const FONT_MONO = "'IBM Plex Mono', 'SF Mono', Menlo, monospace";

/* ---------- Storage ----------
   v2: Buckets von 20 (5-Punkt-Auflösung) auf 100 (1-Punkt) angehoben —
   alter v1-Schlüssel wird dadurch automatisch ignoriert statt fehlzuschlagen. */
const AGG_KEY = "cooked-agg-v2";

async function loadAgg() {
  try {
    const a = await storage.get(AGG_KEY);
    if (a && Array.isArray(a.b) && a.b.length === 100) return a;
  } catch {}
  return { b: Array(100).fill(0), n: 0 };
}
async function saveAgg(a) { await storage.set(AGG_KEY, a); }
async function saveDuel(code, rec) {
  try { await storage.set("cooked-duel-" + code, rec); return true; } catch { return false; }
}
async function loadDuel(code) {
  try { return await storage.get("cooked-duel-" + code.trim().toUpperCase()); } catch { return null; }
}
function makeCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = ""; for (let i = 0; i < 4; i++) c += A[Math.floor(Math.random() * A.length)];
  return c;
}
const CODE_OK = /^[A-HJ-NP-Z2-9]{4}$/;

/* Beim Domain-Wechsel nur diese zwei Zeilen anpassen */
const APP_URL = "https://cooked.camille-noah09.workers.dev";
const APP_HOST = "cooked.camille-noah09.workers.dev";

/* ---------- Score-Logik ----------
   9 Faktoren statt vormals 5 — mehr Hebel, also ist ein hoher Score
   schwerer zu erreichen (keine einzelne gute Antwort trägt mehr allein). */
function damageOf(a) {
  return Math.min(a.hours / 10, 1) * 0.28
    + a.pickups * 0.14
    + a.app * 0.10
    + a.morning * 0.07
    + a.night * 0.07
    + a.notif * 0.11
    + a.limits * 0.10
    + a.meals * 0.07
    + a.compare * 0.06;
}
function scoreOf(a) { return Math.max(1, Math.min(99, Math.round(100 - damageOf(a) * 100))); }
function tierOf(s) { if (s >= 85) return 0; if (s >= 70) return 1; if (s >= 50) return 2; if (s >= 30) return 3; return 4; }
function potentialOf(a, score) {
  const p = Math.min(95, scoreOf({
    ...a, morning: 0, night: 0, notif: 0, limits: 0, meals: 0,
    pickups: Math.max(0, a.pickups - 0.33), hours: Math.max(1, a.hours - 1.5),
  }));
  return Math.max(4, p - score);
}
function erf(x) { const a = 0.147, s = x < 0 ? -1 : 1, x2 = x * x; return s * Math.sqrt(1 - Math.exp(-x2 * (4 / Math.PI + a * x2) / (1 + a * x2))); }
/* Mittelwert 0.46 bleibt (typische Antworten über 9 Faktoren ergeben
   rechnerisch denselben Schwerpunkt wie vorher über 5). Die Streuung
   sinkt leicht auf 0.155 — mehr unabhängige Faktoren mitteln sich
   stärker zur Mitte hin, bevor echte Ergebnisse die Schätzung ablösen. */
function estBetterThan(a) {
  const z = (damageOf(a) - 0.46) / 0.155;
  return Math.max(1, Math.min(99, Math.round(100 - 0.5 * (1 + erf(z / Math.SQRT2)) * 100)));
}
/* 100 Buckets (1-Punkt-Auflösung) statt vormals 20 (5-Punkt) — mit mehr
   echten Ergebnissen lohnt sich die feinere Vergleichsbasis. */
function realShares(agg, score) {
  const bk = Math.min(99, Math.max(0, Math.floor(score)));
  let below = 0; for (let i = 0; i < bk; i++) below += agg.b[i];
  let t85 = 0, t70 = 0;
  for (let i = 85; i < 100; i++) t85 += agg.b[i];
  for (let i = 70; i < 100; i++) t70 += agg.b[i];
  return {
    betterThan: Math.max(1, Math.min(99, agg.n ? Math.round((100 * below) / agg.n) : 0)),
    monkPct: agg.n ? Math.max(1, Math.round((100 * t85) / agg.n)) : 4,
    stablePct: agg.n ? Math.max(1, Math.round((100 * t70) / agg.n)) : 18,
  };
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


/* ---------- Sprache (App-UI) ---------- */
const STR = {
  de: {
    eyebrowLanding: "Das Screen-Time-Ranking",
    heroA: "SCHAFFST DU", heroB: "MONK MODE?",
    heroSub: "10 Fragen. 90 Sekunden. Ein Rang von GEKOCHT bis MONK MODE — die wenigsten kommen über STABIL hinaus.",
    cta: "Meinen Rang berechnen",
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
      { key: "notif", label: "Wie viele Push-Mitteilungen bekommst du an einem normalen Tag?", type: "choice", opts: [["Kaum welche (unter 10)", 0], ["Ein paar (10–30)", 0.3], ["Ständig (30–70)", 0.6], ["Keine Ahnung, mein Handy vibriert dauernd", 1]] },
      { key: "limits", label: "Nutzt du Zeitlimits für Apps (z. B. Bildschirmzeit-Timer)?", type: "choice", opts: [["Ja, und ich halte mich dran", 0], ["Ja, aber ich drücke sie meistens weg", 0.7], ["Hab ich nicht eingerichtet", 1]] },
      { key: "meals", label: "Handy mit am Tisch beim Essen?", type: "choice", opts: [["So gut wie nie", 0], ["Manchmal", 0.5], ["Fast immer", 1]] },
      { key: "compare", label: "Fühlst du dich nach Social Media öfter schlechter als vorher?", type: "choice", opts: [["Nein, eigentlich nie", 0], ["Manchmal", 0.5], ["Ja, ziemlich oft", 1]] },
    ],
    hoursUnit: "h / Tag", next: "Weiter", back: "Zurück",
    sliderMin: "0,5 h", sliderMax: "12 h",
    scoreOfShort: "/ 100",
    verifyTitle: "VERIFIED-Stempel holen (optional)",
    verifyHint: "Screenshot: Einstellungen → Bildschirmzeit. Wird lokal gelesen, nie hochgeladen.",
    verifyBtn: "Screenshot wählen",
    verifyReading: "Lese Screenshot … (lokal, kann ein paar Sekunden dauern)",
    verifyOk: (h) => `Erkannt: ${h.toLocaleString("de-DE")} h — übernommen. VERIFIED ✓`,
    verifyFail: "Automatisch nicht lesbar. Stimmt dein Regler mit dem Screenshot überein?",
    verifyManual: "Ja — Wert stimmt mit dem Screenshot überein",
    analyzing: ["Antworten werden gewertet …", "Lade echte Vergleichsdaten …", "Rang wird berechnet …", "Karte wird gedruckt …"],
    reportTitle: "SCREEN-TIME-RANKING", seasonTag: "SEASON 1",
    scoreLabel: "BRAIN SCORE", of: "von 100",
    verifiedChip: "VERIFIED", selfChip: "SELBST GEMELDET",
    rankLabel: "Rang", topPct: (x) => `TOP ${x}%`,
    basisReal: (n) => `Basis: ${n.toLocaleString("de-DE")} echte Ergebnisse`,
    basisEst: (n) => `Schätzung (Studien-Ø). Echte Kurve ab 50 Ergebnissen — aktuell ${n}.`,
    rarityLabel: "Seltenheit", rarityValue: (p) => `${p}%`, raritySub: "aller Getesteten erreichen diesen Rang. Du gehörst dazu.",
    potLabel: "Recovery-Potenzial", potValue: (x) => `+${x}`, potSub: "Punkte rechnerisch drin, wenn du deine fixbaren Gewohnheiten umdrehst.",
    ladderCaption: (m) => `Nur ${m} % erreichen MONK MODE.`,
    challengeLine: "SCHLAG MEINEN SCORE", codeSub: APP_HOST + " → Code eingeben",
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
    restart: "Nochmal antreten", langBtn: "EN",
  },
  en: {
    eyebrowLanding: "The Screen-Time Ranking",
    heroA: "CAN YOU HIT", heroB: "MONK MODE?",
    heroSub: "10 questions. 90 seconds. A rank from COOKED to MONK MODE — most people never make it past STABLE.",
    cta: "Calculate my rank",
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
      { key: "notif", label: "How many push notifications do you get on a normal day?", type: "choice", opts: [["Barely any (under 10)", 0], ["A few (10–30)", 0.3], ["Constantly (30–70)", 0.6], ["No idea, my phone never stops buzzing", 1]] },
      { key: "limits", label: "Do you use app time limits (e.g. Screen Time timers)?", type: "choice", opts: [["Yes, and I stick to them", 0], ["Yes, but I mostly swipe past them", 0.7], ["Never set any up", 1]] },
      { key: "meals", label: "Phone at the table during meals?", type: "choice", opts: [["Pretty much never", 0], ["Sometimes", 0.5], ["Almost always", 1]] },
      { key: "compare", label: "Do you feel worse after social media more often than not?", type: "choice", opts: [["No, rarely", 0], ["Sometimes", 0.5], ["Yes, pretty often", 1]] },
    ],
    hoursUnit: "h / day", next: "Next", back: "Back",
    sliderMin: "0.5 h", sliderMax: "12 h",
    scoreOfShort: "/ 100",
    verifyTitle: "Get the VERIFIED stamp (optional)",
    verifyHint: "Screenshot: Settings → Screen Time. Read locally, never uploaded.",
    verifyBtn: "Choose screenshot",
    verifyReading: "Reading screenshot … (local, may take a few seconds)",
    verifyOk: (h) => `Detected: ${h}h — applied. VERIFIED ✓`,
    verifyFail: "Couldn't read it automatically. Does your slider match the screenshot?",
    verifyManual: "Yes — value matches the screenshot",
    analyzing: ["Scoring your answers …", "Loading real comparison data …", "Computing rank …", "Printing card …"],
    reportTitle: "SCREEN-TIME RANKING", seasonTag: "SEASON 1",
    scoreLabel: "BRAIN SCORE", of: "out of 100",
    verifiedChip: "VERIFIED", selfChip: "SELF-REPORTED",
    rankLabel: "Rank", topPct: (x) => `TOP ${x}%`,
    basisReal: (n) => `Based on ${n.toLocaleString("en-US")} real results`,
    basisEst: (n) => `Estimate (study avg). Real curve unlocks at 50 results — currently ${n}.`,
    rarityLabel: "Rarity", rarityValue: (p) => `${p}%`, raritySub: "of everyone tested reach this rank. You're one of them.",
    potLabel: "Recovery potential", potValue: (x) => `+${x}`, potSub: "points mathematically within reach once you flip your fixable habits.",
    ladderCaption: (m) => `Only ${m}% reach MONK MODE.`,
    challengeLine: "BEAT MY SCORE", codeSub: APP_HOST + " → enter code",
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
    restart: "Run it again", langBtn: "DE",
  },
};
const TIER_NAMES = {
  de: [["MONK MODE", "Werkseinstellungen. Selten genug für einen Screenshot."], ["STABIL", "Solide. Ein Stockwerk unter der Spitze — der Rest ist Feinschliff."], ["ANGEKRATZT", "Mittelfeld. Der Aufstieg ist der einfache Teil der Leiter."], ["FRITTIERT", "Untere Tabelle. Von hier kommen die größten Sprünge."], ["GEKOCHT", "Letzter Rang. Heißt auch: maximales Recovery-Potenzial."]],
  en: [["MONK MODE", "Factory settings. Rare enough to screenshot."], ["STABLE", "Solid. One floor below the top — the rest is fine-tuning."], ["SCRATCHED", "Midfield. The climb is the easy part of the ladder."], ["DEEP-FRIED", "Lower table. The biggest jumps start here."], ["COOKED", "Last rank. Also means: maximum recovery potential."]],
};

/* ---------- Kleine Bausteine ---------- */
function Eyebrow({ children, color = C.dim }) {
  return <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.16em", color, textTransform: "uppercase" }}>{children}</div>;
}
/* Statuszeile: Label links, Marker rechts — dasselbe Muster wie der
   Kartenkopf, damit Seite und Karte als ein Objekt gelesen werden. */
function StatusRow({ left, right, color = C.dim }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
      <Eyebrow color={color}>{left}</Eyebrow>
      {right && <span style={{ fontFamily: FONT_MONO, fontSize: 10.5, letterSpacing: "0.14em", color: C.faint, whiteSpace: "nowrap" }}>{right}</span>}
    </div>
  );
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

/* ============================================================ */
export default function App() {
  const [lang, setLang] = useState("de");
  const [step, setStep] = useState("boot"); // boot | landing | quiz | analyzing | result
  const [qi, setQi] = useState(0);
  const [ans, setAns] = useState({ age: 17, hours: 5, app: 1, pickups: 0.66, morning: 1, night: 0.5, notif: 0.3, limits: 0.7, meals: 0.5, compare: 0.5 });
  const [ticker, setTicker] = useState(0);
  const [anaMsg, setAnaMsg] = useState(0);
  const [result, setResult] = useState(null);
  const [duelTarget, setDuelTarget] = useState(null);
  const [codeInput, setCodeInput] = useState("");
  const [duelError, setDuelError] = useState(false);
  const [duelLoading, setDuelLoading] = useState(false);
  const [verify, setVerify] = useState({ status: "idle" });
  const fileRef = useRef(null);
  const t = STR[lang];
  const tiers = TIER_NAMES[lang];

  useEffect(() => { setStep("landing"); }, []);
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
      /* Aggregat: Server zuerst (globale Vergleichsdaten), lokal als Fallback */
      let agg = await api.getAgg();
      if (!agg || !Array.isArray(agg.b) || agg.b.length !== 100) agg = await loadAgg();
      const sh = realShares(agg, score);
      n = agg.n;
      if (agg.n >= 50) { betterThan = sh.betterThan; monkPct = sh.monkPct; stablePct = sh.stablePct; basis = "real"; }
      api.submitScore(score);
      const bk = Math.min(99, Math.floor(score));
      const localAgg = await loadAgg();
      localAgg.b[bk] += 1; localAgg.n += 1;
      await saveAgg(localAgg);
      /* Duell-Code: Server generiert (cross-device), lokaler Spiegel für
         Same-Device-Lookups; ohne API rein lokaler Code wie bisher */
      const remote = await api.createDuel({ s: score, t: tier, v: verified });
      if (remote && CODE_OK.test(remote.code || "")) {
        code = remote.code;
        await saveDuel(code, { s: score, t: tier, v: verified });
      } else {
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
      };
      await minTime;
      setResult(res);
      if (typeof window !== "undefined") window.plausible?.("quiz-complete", { props: { score, tier } });
      setStep("result");
    })();
    return () => clearInterval(iv);
  }, [step]); // eslint-disable-line

  const startQuiz = () => {
    if (typeof window !== "undefined") window.plausible?.("quiz-start");
    setVerify({ status: "idle" }); setQi(0); setStep("quiz");
  };
  const answer = (key, value) => {
    setAns({ ...ans, [key]: value });
    if (qi < t.q.length - 1) setQi(qi + 1); else setStep("analyzing");
  };
  const acceptDuel = async () => {
    if (!codeInput.trim()) return;
    setDuelLoading(true); setDuelError(false);
    let rec = await api.getDuel(codeInput);
    if (!rec) rec = await loadDuel(codeInput);
    setDuelLoading(false);
    if (rec && typeof rec.s === "number") { setDuelTarget({ s: rec.s, t: rec.t, v: !!rec.v }); startQuiz(); }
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

  if (step === "boot") return <div style={{ minHeight: "100dvh", background: C.void_ }} />;

  return (
    <div style={{ minHeight: "100dvh", background: C.void_, fontFamily: FONT_BODY, color: C.bone }}>
      <style>{`
        * { box-sizing: border-box; margin: 0; }
        html, body { background: ${C.void_}; }
        button { cursor: pointer; -webkit-tap-highlight-color: transparent; }
        @keyframes rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes sweep { from { transform: scaleX(0); } to { transform: scaleX(1); } }
        .rise { animation: rise .45s cubic-bezier(.2,.7,.3,1) both; }

        /* Druckfeedback statt Hover-Abhängigkeit — auf dem Handy gibt es
           keinen Hover, und das ist das Hauptgerät dieser App. */
        .press { transition: transform .12s ease, border-color .12s ease, background .12s ease; }
        .press:active { transform: scale(.985); }
        @media (hover: hover) { .opt:hover { border-color: ${C.signal}; background: ${C.tar2}; } }
        .opt:active { border-color: ${C.signal}; background: ${C.tar2}; }

        input[type=range] { width: 100%; accent-color: ${C.signal}; height: 44px; background: transparent; }
        input[type=text], input[type=number] { font-family: ${FONT_MONO}; }
        button:focus-visible, input:focus-visible, a:focus-visible {
          outline: 3px solid ${C.signal}; outline-offset: 2px; border-radius: 2px;
        }
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after { animation: none !important; transition: none !important; }
        }
      `}</style>

      <header style={{
        display: "flex", justifyContent: "space-between", alignItems: "center",
        padding: "14px 20px", borderBottom: `1px solid ${C.line}`,
        position: "sticky", top: 0, zIndex: 10, background: C.void_,
      }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: 22, letterSpacing: "0.01em" }}>COOKED<span style={{ color: C.signal }}>?</span></div>
        <button onClick={() => setLang(lang === "de" ? "en" : "de")} className="press"
          aria-label={lang === "de" ? "Switch to English" : "Auf Deutsch umschalten"}
          style={{ fontFamily: FONT_MONO, fontSize: 12, background: "transparent", color: C.mute, border: `1px solid ${C.line2}`, padding: "8px 14px", borderRadius: 999, minHeight: 36 }}>
          {t.langBtn}
        </button>
      </header>

      <main style={{ maxWidth: 560, margin: "0 auto", padding: "0 20px calc(72px + env(safe-area-inset-bottom))" }}>

        {/* ------------ LANDING ------------ */}
        {step === "landing" && (
          <div className="rise" style={{ paddingTop: 40 }}>
            <StatusRow left={t.eyebrowLanding} right={t.seasonTag} color={C.signal} />
            <h1 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(52px, 14vw, 88px)", lineHeight: 0.92, marginTop: 16, letterSpacing: "-0.005em" }}>
              {t.heroA}<br /><span style={{ color: C.signal }}>{t.heroB}</span>
            </h1>
            <p style={{ marginTop: 18, fontSize: 17, lineHeight: 1.55, maxWidth: 460, color: C.mute }}>{t.heroSub}</p>

            <button onClick={startQuiz} className="press"
              style={{
                marginTop: 24, width: "100%", background: C.signal, color: C.void_, border: "none",
                padding: "20px 24px", fontFamily: FONT_DISPLAY, fontSize: 21, letterSpacing: "0.04em", borderRadius: 4,
              }}>
              {t.cta} →
            </button>

            <div style={{ marginTop: 16, background: C.tar, border: `1px solid ${C.line}`, borderRadius: 8, padding: "16px 16px 14px" }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 12, letterSpacing: "0.08em", color: C.mute }}>{t.duelLabel}</div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <input type="text" value={codeInput} maxLength={5} size={5}
                  onChange={(e) => { setCodeInput(e.target.value.toUpperCase()); setDuelError(false); }}
                  placeholder={t.duelPlaceholder} aria-label={t.duelLabel}
                  autoCapitalize="characters" autoCorrect="off" spellCheck="false"
                  style={{ flex: 1, minWidth: 0, border: `1.5px solid ${C.line2}`, borderRadius: 4, padding: "13px 14px", fontSize: 18, letterSpacing: "0.3em", textTransform: "uppercase", background: C.void_, color: C.bone }} />
                <button onClick={acceptDuel} disabled={duelLoading} className="press"
                  style={{ background: C.signal, color: C.void_, border: "none", padding: "12px 20px", fontFamily: FONT_DISPLAY, fontSize: 16, borderRadius: 4, opacity: duelLoading ? 0.6 : 1 }}>
                  {duelLoading ? "…" : t.duelGo}
                </button>
              </div>
              {duelError && <div role="alert" style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 12, color: C.signal }}>{t.duelNotFound}</div>}
              <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 11, lineHeight: 1.5, color: C.faint }}>{t.privacyNote}</div>
            </div>

            <div style={{ marginTop: 18, fontFamily: FONT_MONO, fontSize: 13, color: C.faint }}>
              {t.tickerPre} <span style={{ color: C.pulse, fontWeight: 600 }}>{ticker}</span> {t.tickerPost}
            </div>
            <div style={{ marginTop: 32, borderTop: `1px solid ${C.line}`, paddingTop: 16, fontSize: 14, lineHeight: 1.6, color: C.mute }}>
              {t.statLine}
            </div>
          </div>
        )}

        {/* ------------ QUIZ ------------ */}
        {step === "quiz" && (
          /* Flex-Spalte über die volle Höhe: die Antworten sitzen unten im
             Daumenbereich, nicht im oberen Drittel wie bisher. */
          <div className="rise" key={qi} style={{ paddingTop: 24, minHeight: "calc(100dvh - 150px)", display: "flex", flexDirection: "column" }}>
            {duelTarget && (
              <div style={{ marginBottom: 14, display: "inline-block", alignSelf: "flex-start", fontFamily: FONT_MONO, fontSize: 11.5, letterSpacing: "0.14em", color: C.signal, border: `1.5px solid ${C.signal}`, padding: "5px 10px", borderRadius: 3 }}>
                {t.duelBanner(duelTarget.s, tiers[duelTarget.t][0], duelTarget.v)}
              </div>
            )}
            <div style={{ display: "flex", gap: 5 }}>
              {t.q.map((_, i) => <div key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= qi ? C.signal : C.line2 }} />)}
            </div>

            <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center", minHeight: 36 }}>
              <Eyebrow>{String(qi + 1).padStart(2, "0")} / {String(t.q.length).padStart(2, "0")}</Eyebrow>
              {qi > 0 && (
                <button onClick={() => setQi(qi - 1)} className="press"
                  style={{ background: "none", border: "none", color: C.faint, fontFamily: FONT_MONO, fontSize: 12, padding: "8px 4px" }}>
                  ← {t.back}
                </button>
              )}
            </div>

            {/* Frage und Antworten bleiben als Block zusammen und sitzen
                unten — sonst klafft auf großen Screens eine Lücke dazwischen. */}
            <div style={{ marginTop: "auto", paddingTop: 28, paddingBottom: 8 }}>
            <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px, 7.5vw, 40px)", lineHeight: 1.05 }}>{t.q[qi].label}</h2>
            {t.q[qi].sub && <p style={{ marginTop: 10, fontSize: 14.5, lineHeight: 1.5, color: C.mute }}>{t.q[qi].sub}</p>}

            <div style={{ marginTop: 26 }}>
              {t.q[qi].type === "slider" ? (
                <div>
                  {/* Die wichtigste Zahl der App gehört in die Display-Schrift,
                      nicht in die Utility-Schrift. */}
                  <div style={{ textAlign: "center", display: "flex", alignItems: "baseline", justifyContent: "center", gap: 10 }}>
                    <span style={{ fontFamily: FONT_DISPLAY, fontSize: 72, lineHeight: 0.9, color: ans.hours >= 6 ? C.signal : C.bone }}>
                      {ans.hours.toFixed(1).replace(".", lang === "de" ? "," : ".")}
                    </span>
                    <span style={{ fontFamily: FONT_MONO, fontSize: 14, letterSpacing: "0.1em", color: C.dim }}>{t.hoursUnit}</span>
                  </div>
                  <input type="range" min="0.5" max="12" step="0.5" value={ans.hours}
                    onChange={(e) => { setAns({ ...ans, hours: parseFloat(e.target.value) }); if (verify.status === "ok") setVerify({ ...verify, status: "fail" }); }}
                    aria-label={t.q[qi].label} aria-valuetext={`${ans.hours} ${t.hoursUnit}`} />
                  <div style={{ display: "flex", justifyContent: "space-between", fontFamily: FONT_MONO, fontSize: 11, color: C.faint, marginTop: -4 }}>
                    <span>{t.sliderMin}</span><span>{t.sliderMax}</span>
                  </div>

                  {/* VERIFIED via Screenshot */}
                  <div style={{ marginTop: 18, background: C.tar, border: `1px solid ${isVerified() ? C.pulse : C.line}`, borderRadius: 8, padding: "14px 14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.12em", color: isVerified() ? C.pulse : C.mute, textTransform: "uppercase" }}>{t.verifyTitle}</div>
                        <div style={{ fontFamily: FONT_MONO, fontSize: 11, lineHeight: 1.5, color: C.faint, marginTop: 4 }}>{t.verifyHint}</div>
                      </div>
                      {verify.thumbUrl && <img src={verify.thumbUrl} alt="" style={{ width: 40, height: 40, flexShrink: 0, objectFit: "cover", borderRadius: 4, border: `1px solid ${C.line2}` }} />}
                    </div>
                    <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }}
                      onChange={(e) => handleShot(e.target.files && e.target.files[0])} />
                    {verify.status === "idle" && (
                      <button onClick={() => fileRef.current && fileRef.current.click()} className="press"
                        style={{ marginTop: 12, width: "100%", background: "transparent", color: C.bone, border: `1.5px solid ${C.line2}`, padding: "13px", fontFamily: FONT_MONO, fontSize: 12.5, borderRadius: 4 }}>
                        {t.verifyBtn}
                      </button>
                    )}
                    {verify.status === "reading" && (
                      <div role="status" style={{ marginTop: 12, fontFamily: FONT_MONO, fontSize: 12, lineHeight: 1.5, color: C.dim }}>{t.verifyReading}</div>
                    )}
                    {verify.status === "ok" && (
                      <div role="status" style={{ marginTop: 12, fontFamily: FONT_MONO, fontSize: 12.5, color: C.pulse, fontWeight: 600 }}>{t.verifyOk(verify.hours)}</div>
                    )}
                    {verify.status === "fail" && (
                      <div style={{ marginTop: 12 }}>
                        <div style={{ fontFamily: FONT_MONO, fontSize: 12, lineHeight: 1.5, color: C.signal }}>{t.verifyFail}</div>
                        <label style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, minHeight: 44, fontSize: 14, color: C.mute, cursor: "pointer" }}>
                          <input type="checkbox" checked={!!verify.manual}
                            onChange={(e) => setVerify({ ...verify, manual: e.target.checked })}
                            style={{ width: 20, height: 20, flexShrink: 0, accentColor: C.pulse }} />
                          {t.verifyManual}
                        </label>
                      </div>
                    )}
                  </div>

                  <button onClick={() => answer("hours", ans.hours)} className="press"
                    style={{ marginTop: 14, width: "100%", background: C.signal, color: C.void_, border: "none", padding: "18px", fontFamily: FONT_DISPLAY, fontSize: 19, letterSpacing: "0.04em", borderRadius: 4 }}>
                    {t.next} →
                  </button>
                </div>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {t.q[qi].opts.map(([label, value]) => (
                    <button key={label} onClick={() => answer(t.q[qi].key, value)} className="opt press"
                      style={{ textAlign: "left", background: C.tar, color: C.bone, border: `1.5px solid ${C.line2}`, padding: "17px 18px", fontSize: 16.5, fontFamily: FONT_BODY, fontWeight: 500, borderRadius: 6, minHeight: 56 }}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            </div>
          </div>
        )}

        {/* ------------ ANALYSE ------------ */}
        {step === "analyzing" && (
          /* Der Spannungsmoment der App. Die vier Meldungen sind eine echte
             Sequenz — also wird sie auch als Sequenz gezeigt, mit einem
             determinierten Balken statt eines blinkenden Platzhalters. */
          <div style={{ paddingTop: 72 }}>
            <StatusRow left={t.reportTitle} right={t.seasonTag} color={C.signal} />
            <div style={{ marginTop: 28, height: 14, borderRadius: 2, overflow: "hidden", background: C.tar }}>
              <div style={{
                height: "100%", width: "100%", transformOrigin: "left",
                background: `repeating-linear-gradient(-45deg, ${C.signal} 0 12px, ${C.tar} 12px 24px)`,
                animation: "sweep 2.6s cubic-bezier(.4,0,.2,1) both",
              }} />
            </div>
            <div role="status" aria-live="polite" style={{ marginTop: 26, display: "grid", gap: 12 }}>
              {t.analyzing.map((msg, i) => (
                <div key={msg} style={{ display: "flex", gap: 12, alignItems: "baseline", fontFamily: FONT_MONO, fontSize: 13.5, color: i < anaMsg ? C.faint : i === anaMsg ? C.bone : C.line2 }}>
                  <span style={{ color: i < anaMsg ? C.pulse : i === anaMsg ? C.signal : C.line2, flexShrink: 0 }}>
                    {i < anaMsg ? "[ok]" : i === anaMsg ? "[..]" : "[  ]"}
                  </span>
                  <span>{msg}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ------------ ERGEBNIS ------------ */}
        {step === "result" && result && (
          <ResultView t={t} tiers={tiers} lang={lang} r={result}
            onRestart={() => { setStep("landing"); setResult(null); setDuelTarget(null); setCodeInput(""); }} />
        )}
      </main>
    </div>
  );
}

/* ---------- Rang-Leiter ---------- */
/* Fünf Stufen, aber nur die beiden Endpunkte beschriftet: die Leiter
   kommuniziert Position, nicht fünf Namen. Vorher standen hier fünf
   Labels in 7,5px — unter jeder lesbaren Grenze. */
function Ladder({ tiers, tier, monkPct, caption }) {
  const order = [4, 3, 2, 1, 0];
  const mark = tier <= 1 ? C.pulse : C.signal;
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: "flex", gap: 3 }}>
        {order.map((ti) => {
          const active = ti === tier, isTop = ti === 0;
          return (
            <div key={ti} style={{ flex: 1 }}>
              {active && <div style={{ textAlign: "center", fontFamily: FONT_MONO, fontSize: 9, lineHeight: 1, marginBottom: 3, color: mark }}>▼</div>}
              <div style={{ height: 8, marginTop: active ? 0 : 12, borderRadius: 2, background: active ? mark : isTop ? "transparent" : C.line2, border: isTop && !active ? `1px solid ${C.pulse}` : "none" }} />
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 7, display: "flex", justifyContent: "space-between", fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.08em", color: C.dim }}>
        <span>{tiers[4][0]}</span><span>{tiers[0][0]}</span>
      </div>
      <div style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 11, color: C.dim }}>{caption(monkPct)}</div>
    </div>
  );
}

/* ---------- Ergebnis / Karte ---------- */
function ResultView({ t, tiers, lang, r, onRestart }) {
  const score = useCountUp(r.score, 1400, true);
  const [tierName, tierDesc] = tiers[r.tier];
  /* Seriennummer aus dem Code ableiten. Vorher stand hier ein
     Math.random() im Rendern — die Nummer flackerte während der
     1,4 s Count-up-Animation durch ~80 Werte. */
  const serial = useMemo(() => {
    const seed = (r.code || "0000").split("").reduce((a, ch) => a * 31 + ch.charCodeAt(0), r.score) >>> 0;
    return String(1000 + (seed % 9000));
  }, [r.code, r.score]);
  const tierColor = r.tier <= 1 ? C.pulse : C.signal;
  const duelLine = r.duel
    ? r.score > r.duel.opp ? t.duelWin(r.score, r.duel.opp) : r.score < r.duel.opp ? t.duelLose(r.score, r.duel.opp) : t.duelTie(r.score, r.duel.opp)
    : null;

  const shareOrDownload = async () => {
    if (typeof window !== "undefined") window.plausible?.("share-click");
    if (navigator.share) {
      try {
        await navigator.share({
          title: "COOKED?",
          text: lang === "de"
            ? `Mein Brain Score: ${r.score}/100 — ${tierName}. Schlag das: ${APP_HOST}`
            : `My Brain Score: ${r.score}/100 — ${tierName}. Beat that: ${APP_HOST}`,
          url: APP_URL,
        });
      } catch {}
    } else {
      const text = lang === "de"
        ? `Mein Brain Score: ${r.score}/100 — ${tierName}. Schlag das: ${APP_HOST}` + (r.code ? ` Code: ${r.code}` : "")
        : `My Brain Score: ${r.score}/100 — ${tierName}. Beat that: ${APP_HOST}` + (r.code ? ` Code: ${r.code}` : "");
      try { await navigator.clipboard.writeText(text); } catch {}
    }
  };

  return (
    <div className="rise" style={{ paddingTop: 28 }}>
      {duelLine && (
        <div style={{ marginBottom: 16, fontFamily: FONT_DISPLAY, fontSize: 22, padding: "12px 16px", borderRadius: 6, background: r.score >= r.duel.opp ? C.pulse : C.signal, color: C.tar, letterSpacing: "0.03em" }}>
          {duelLine}
        </div>
      )}
      {/* Die Rang-Karte — das eigentliche Produkt. Sie muss auf einen
          Handy-Screen passen, weil die ganze Schleife „Screenshot → Story"
          heißt. Die Rang-Beschreibung steht deshalb unter der Karte. */}
      <div style={{ background: C.tar, color: C.bone, borderRadius: 10, overflow: "hidden", border: `1px solid ${C.line}`, boxShadow: "0 24px 60px rgba(0,0,0,0.45)" }}>
        <div style={{ height: 12, background: `repeating-linear-gradient(-45deg, ${C.signal} 0 12px, ${C.tar} 12px 24px)` }} />
        <div style={{ padding: "18px 18px 16px" }}>
          {/* Rechts bewusst kurz („S1"), sonst bricht der 19 Zeichen lange
              Titel bei 375px auf zwei Zeilen um. */}
          <StatusRow left={t.reportTitle} right={`S1 · N° ${serial}`} color={C.signal} />

          <div style={{ marginTop: 12, display: "flex", alignItems: "flex-end", gap: 12 }}>
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(88px, 27vw, 116px)", lineHeight: 0.8, color: tierColor }}>{score}</div>
            <div style={{ paddingBottom: 6, minWidth: 0 }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 10.5, letterSpacing: "0.16em", color: C.dim }}>{t.scoreLabel}</div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 12, color: C.faint }}>{t.scoreOfShort}</div>
            </div>
          </div>

          <div style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ display: "inline-block", border: `2px solid ${tierColor}`, color: tierColor, fontFamily: FONT_DISPLAY, fontSize: "clamp(22px, 6.5vw, 28px)", letterSpacing: "0.06em", padding: "5px 13px", transform: "rotate(-1.5deg)" }}>
              {tierName}
            </div>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.12em", padding: "5px 9px", borderRadius: 3, border: `1.5px solid ${r.verified ? C.pulse : C.faint}`, color: r.verified ? C.pulse : C.dim }}>
              {r.verified ? t.verifiedChip + " ✓" : t.selfChip}
            </span>
          </div>

          <Ladder tiers={tiers} tier={r.tier} monkPct={r.monkPct} caption={t.ladderCaption} />

          <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1, background: C.line, border: `1px solid ${C.line}`, borderRadius: 6, overflow: "hidden" }}>
            {/* minHeight auf den Labels: „RECOVERY-POTENZIAL" bricht auf zwei
                Zeilen, „RANG" nicht — ohne das stehen die beiden Werte auf
                verschiedenen Grundlinien. */}
            <div style={{ background: C.tar, padding: "11px 12px", minWidth: 0 }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, lineHeight: 1.35, minHeight: 26, letterSpacing: "0.1em", color: C.dim, textTransform: "uppercase" }}>{t.rankLabel}</div>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 28, color: C.bone, marginTop: 3, whiteSpace: "nowrap" }}>{t.topPct(Math.max(1, 100 - r.betterThan))}</div>
            </div>
            <div style={{ background: C.tar, padding: "11px 12px", minWidth: 0 }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 9.5, lineHeight: 1.35, minHeight: 26, letterSpacing: "0.1em", color: C.dim, textTransform: "uppercase" }}>
                {r.tier <= 1 ? t.rarityLabel : t.potLabel}
              </div>
              <div style={{ fontFamily: FONT_DISPLAY, fontSize: 28, color: C.pulse, marginTop: 3, whiteSpace: "nowrap" }}>
                {r.tier <= 1 ? t.rarityValue(r.tier === 0 ? r.monkPct : r.stablePct) : t.potValue(r.potential)}
              </div>
            </div>
          </div>

          {/* Erklärung der zweiten Kennzahl über die volle Breite statt
              in einer 120px-Spalte gequetscht. */}
          <div style={{ marginTop: 7, fontFamily: FONT_MONO, fontSize: 10.5, lineHeight: 1.5, color: C.dim }}>
            {r.tier <= 1 ? t.raritySub : `${t.potValue(r.potential)} ${t.potSub}`}
          </div>

          {r.code && (
            <div style={{ marginTop: 12, background: C.void_, borderRadius: 6, padding: "10px 14px 12px" }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.18em", color: C.signal }}>{t.challengeLine}</div>
              <div style={{ marginTop: 4, fontFamily: FONT_DISPLAY, fontSize: 34, letterSpacing: "0.1em", lineHeight: 1, color: C.bone }}>{r.code}</div>
              <div style={{ marginTop: 4, fontFamily: FONT_MONO, fontSize: 10, lineHeight: 1.4, color: C.faint, overflowWrap: "anywhere" }}>{t.codeSub}</div>
            </div>
          )}

          <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, borderTop: `1px solid ${C.line}`, paddingTop: 10 }}>
            <span style={{ fontFamily: FONT_MONO, fontSize: 9, letterSpacing: "0.04em", lineHeight: 1.4, color: C.faint }}>{t.disclaimerCard}</span>
            <span style={{ fontFamily: FONT_DISPLAY, fontSize: 15, flexShrink: 0 }}>COOKED<span style={{ color: C.signal }}>?</span></span>
          </div>
        </div>
      </div>

      {/* Rang-Beschreibung: aus der Karte heraus, damit die Karte auf einen
          Screen passt — und hier hat sie mehr Platz zum Atmen. */}
      <p style={{ marginTop: 14, fontSize: 15.5, lineHeight: 1.55, color: C.mute }}>{tierDesc}</p>
      <p style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 11.5, lineHeight: 1.5, color: C.faint }}>
        {r.basis === "real" ? t.basisReal(r.n) : t.basisEst(r.n)}
      </p>

      <div style={{ marginTop: 16, display: "flex", gap: 10 }}>
        <button onClick={shareOrDownload} className="press"
          style={{ flex: 1, background: C.signal, color: C.void_, border: "none", padding: "16px", fontFamily: FONT_DISPLAY, fontSize: 17, borderRadius: 4, letterSpacing: "0.04em" }}>
          {navigator.share ? (lang === "de" ? "TEILEN" : "SHARE") : (lang === "de" ? "KOPIEREN" : "COPY")}
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(
          (lang === "de"
            ? `Ich bin ${tierName} mit ${r.score}/100. Schlag das: ${APP_HOST}`
            : `I'm ${tierName} with ${r.score}/100. Beat that: ${APP_HOST}`)
          + (r.code ? ` · Code: ${r.code}` : "")
        )}`} target="_blank" rel="noopener" className="press"
          aria-label={lang === "de" ? "Per WhatsApp teilen" : "Share via WhatsApp"}
          style={{ display: "flex", alignItems: "center", justifyContent: "center", background: "#25D366", border: "none", padding: "16px 20px", borderRadius: 4, textDecoration: "none", flexShrink: 0 }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill={C.void_} aria-hidden="true">
            <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.87 9.87 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.23 8.23 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.23 8.25-8.23 2.2 0 4.27.86 5.83 2.42a8.18 8.18 0 0 1 2.41 5.82c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.25-.64.81-.79.98-.14.16-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.13-.15.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.42-.56-.43h-.47c-.17 0-.43.06-.66.31-.23.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.08.14-1.18-.06-.11-.22-.17-.47-.29Z" />
          </svg>
        </a>
      </div>
      <p style={{ textAlign: "center", marginTop: 10, fontFamily: FONT_MONO, fontSize: 11.5, lineHeight: 1.5, color: C.faint }}>{t.shareHint}</p>

      {/* Realität */}
      <div style={{ marginTop: 36 }}>
        <Eyebrow color={C.signal}>{t.realityTitle}</Eyebrow>
        <div style={{ marginTop: 14, borderBottom: `1px solid ${C.line}`, paddingBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
            <span style={{ fontFamily: FONT_DISPLAY, fontSize: 44, color: C.signal }}>{r.lifeYears}</span>
            <span style={{ fontFamily: FONT_MONO, fontSize: 12, letterSpacing: "0.12em", color: C.dim }}>{t.lifeUnit}</span>
          </div>
          <div style={{ fontSize: 14, lineHeight: 1.55, color: C.mute, marginTop: 6 }}>{t.lifeLabel} — {t.lifeSub}</div>
        </div>
        <div style={{ marginTop: 18, fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.14em", color: C.dim, textTransform: "uppercase" }}>{t.perYearTitle}</div>
        {/* Zahlen rechtsbündig in fester Spalte — sonst tanzen drei- und
            vierstellige Werte gegeneinander. */}
        <div style={{ marginTop: 12, display: "grid", gap: 12 }}>
          {[[r.books, t.books], [r.gym, t.gym], [r.langs, t.lang]].map(([n, label]) => (
            <div key={label} style={{ display: "flex", alignItems: "baseline", gap: 14, borderBottom: `1px solid ${C.line}`, paddingBottom: 12 }}>
              <span style={{ fontFamily: FONT_DISPLAY, fontSize: 30, width: 82, flexShrink: 0, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{n}</span>
              <span style={{ fontSize: 14.5, lineHeight: 1.45, color: C.mute }}>{label}</span>
            </div>
          ))}
        </div>
      </div>

      <button onClick={onRestart} className="press"
        style={{ marginTop: 20, width: "100%", background: "transparent", border: `1px solid ${C.line2}`, padding: "15px", fontFamily: FONT_MONO, fontSize: 13, borderRadius: 4, color: C.mute }}>
        ↺ {t.restart}
      </button>
    </div>
  );
}

export { scoreOf, tierOf, potentialOf, parseScreenTime };
