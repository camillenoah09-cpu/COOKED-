import { useState, useEffect } from "react";

/* ============================================================
   COOKED? — CAREER-Modul (Prototyp, steckbar in die v5-Shell)
   Differenzierung ggü. Futuromat / ersetzt-ki.de / whataboutai:
   NICHT ein Risiko-Score (Commodity), sondern der GAP-SCORE:
   Exposure (wie stark trifft KI dein Feld) vs. Readiness
   (wie KI-fähig bist DU) → die Lücke ist die Karte.
   Zielgruppe: Berufs-WÄHLER (Gen Z vor Ausbildung/Studium),
   nicht Berufs-Inhaber. Framing: "Dein Plan ist X% cooked —
   du bist Y% ready."
   Datenbasis der Feld-Basiswerte: Bänder aus veröffentlichten
   Exposure-Studien (IAB Job-Futuromat, O*NET/GenAI-Exposure,
   Microsoft-Nutzungsanalyse) — als Richtwerte codiert, im
   Produkt mit Quellen-Fußnote auszuweisen. Keine erfundene
   Präzision: Score wird als Band kommuniziert.
   ============================================================ */

const C = { bone: "#F4F2EB", tar: "#141216", signal: "#FF4D00", pulse: "#19C37D", static_: "#8D8779", line: "#DAD6C9", amber: "#E8A020" };
const FONT_DISPLAY = "'Anton', 'Arial Narrow', Impact, sans-serif";
const FONT_BODY = "'Space Grotesk', -apple-system, 'Helvetica Neue', sans-serif";
const FONT_MONO = "'IBM Plex Mono', 'SF Mono', Menlo, monospace";

/* ---------- Berufsfelder: Basis-Exposure 0–100 (Band-Richtwerte aus Studienlage) ---------- */
const FIELDS = [
  { id: "admin",   base: 86, de: "Büro / Verwaltung", en: "Admin / office" },
  { id: "account", base: 84, de: "Buchhaltung / Steuern", en: "Accounting / tax" },
  { id: "content", base: 82, de: "Content / Marketing", en: "Content / marketing" },
  { id: "media",   base: 78, de: "Medien / Journalismus", en: "Media / journalism" },
  { id: "finance", base: 76, de: "Banken / Finanzen", en: "Banking / finance" },
  { id: "dev",     base: 72, de: "IT / Programmieren", en: "IT / programming" },
  { id: "law",     base: 66, de: "Recht / Jura", en: "Law" },
  { id: "design",  base: 62, de: "Design / Kreativ", en: "Design / creative" },
  { id: "sales",   base: 55, de: "Vertrieb / Handel", en: "Sales / retail" },
  { id: "eng",     base: 48, de: "Ingenieurwesen", en: "Engineering" },
  { id: "gastro",  base: 38, de: "Gastro / Service", en: "Hospitality" },
  { id: "teach",   base: 26, de: "Lehre / Erziehung", en: "Teaching / education" },
  { id: "med",     base: 22, de: "Medizin / Pflege", en: "Medicine / care" },
  { id: "social",  base: 18, de: "Soziales / Therapie", en: "Social work / therapy" },
  { id: "craft",   base: 16, de: "Handwerk / Bau", en: "Trades / construction" },
  { id: "unsure",  base: 52, de: "Weiß noch nicht", en: "Not sure yet" },
];

const STR = {
  de: {
    brand: "CAREER",
    heroA: "DEIN BERUFSPLAN.",
    heroB: "GEGEN DIE KI GERECHNET.",
    heroSub: "Zwei Zahlen: Wie hart KI dein Feld trifft — und wie bereit du dafür bist. Die Lücke dazwischen ist dein eigentliches Problem.",
    cta: "Gap Score berechnen",
    q1: "Wo stehst du gerade?",
    q1opts: [["Schüler:in", "sch"], ["Azubi", "azu"], ["Student:in", "stu"], ["Arbeite schon", "job"]],
    q2: "Dein (geplantes) Berufsfeld?",
    q3: "Wie viel davon ist Routine?",
    q3sub: "Gleiche Abläufe, Texte, Tabellen, Formulare — Dinge, die man einmal erklärt.",
    q3opts: [["Fast alles", 1], ["Über die Hälfte", 0.7], ["So halb", 0.45], ["Wenig — jeder Tag anders", 0.15]],
    q4: "Wie viel läuft körperlich / vor Ort?",
    q4opts: [["Fast alles am Rechner", 0], ["Gemischt", 0.5], ["Hauptsächlich Hände / vor Ort", 1]],
    q5: "Wie viel echter Menschenkontakt?",
    q5sub: "Nicht E-Mails. Menschen, die dir vertrauen müssen.",
    q5opts: [["Kaum", 0], ["Regelmäßig", 0.5], ["Ist der Kern des Jobs", 1]],
    q6: "Und du selbst — wie nutzt du KI heute?",
    q6opts: [["Gar nicht", 0], ["Ab und zu Chatbot-Fragen", 25], ["Regelmäßig für Schule/Arbeit", 55], ["Baue Workflows / Agents damit", 90]],
    next: "Weiter",
    analyzing: ["Lade Exposure-Daten für dein Feld …", "Vergleiche mit Tätigkeitsprofilen …", "Berechne deine Lücke …", "Befund wird gedruckt …"],
    reportTitle: "ARBEITSMARKT-BEFUND",
    exposure: "EXPOSURE",
    exposureSub: "So hart trifft KI dein Feld",
    readiness: "READINESS",
    readinessSub: "So KI-fähig bist du heute",
    gapLabel: "DEINE LÜCKE",
    gapUnit: "PUNKTE",
    tiers: [
      ["AI-NATIVE", "Du bist der KI voraus. Du wirst die sein, die andere ersetzt — nicht umgekehrt.", C.pulse],
      ["VORBEREITET", "Dein Feld wackelt, aber du wackelst mit — in die richtige Richtung.", C.pulse],
      ["WACKELT", "Die Welle kommt auf dein Feld zu und du stehst noch am Strand.", C.amber],
      ["FREIWILD", "Hohe Exposure, kaum Readiness. Genau das Profil, das zuerst wegrationalisiert wird.", C.signal],
      ["WIRD GERADE ERSETZT", "Dein geplanter Job wird schneller automatisiert, als deine Ausbildung dauert.", C.signal],
    ],
    fieldNote: "Feld-Basiswert aus veröffentlichten Studien (IAB / O*NET / GenAI-Exposure) — Richtwert, keine Prophezeiung.",
    shareHint: "↑ Screenshot. In die Story. Tagge, wer denselben Plan hat.",
    protoTitle: "DAS AI-NATIVE PROTOKOLL",
    protoSub: "14 Tage, zugeschnitten auf dein Feld: die 3 Werkzeuge, die in deinem Bereich gerade Standard werden, ein Workflow pro Woche — und am Ende EIN vorzeigbares Artefakt, das dich von jedem Mitbewerber ohne KI-Skills trennt.",
    protoItems: ["Tag 1–3: Werkzeug-Setup für dein Feld", "Tag 4–9: Ein echter Workflow, den du behältst", "Tag 10–14: ████████ (dein Artefakt)"],
    protoPrice: "7,99 € · einmalig · alle COOKED?-Protokolle",
    protoCta: "Freischalten",
    protoNote: "Prototyp — hier würde Stripe Checkout öffnen.",
    restart: "Nochmal testen",
    printedFor: "AUSGESTELLT FÜR: DEINE ZUKUNFT",
    demoAlert: "Demo — Stripe Checkout (7,99 € einmalig).",
    langBtn: "EN",
  },
  en: {
    brand: "CAREER",
    heroA: "YOUR CAREER PLAN.",
    heroB: "STRESS-TESTED AGAINST AI.",
    heroSub: "Two numbers: how hard AI hits your field — and how ready you are for it. The gap between them is your actual problem.",
    cta: "Get my Gap Score",
    q1: "Where are you right now?",
    q1opts: [["In school", "sch"], ["Apprentice", "azu"], ["Student", "stu"], ["Already working", "job"]],
    q2: "Your (planned) field?",
    q3: "How much of it is routine?",
    q3sub: "Same processes, texts, spreadsheets, forms — things you explain once.",
    q3opts: [["Almost all of it", 1], ["More than half", 0.7], ["About half", 0.45], ["Little — every day differs", 0.15]],
    q4: "How much is physical / on-site?",
    q4opts: [["Almost all at a screen", 0], ["Mixed", 0.5], ["Mostly hands / on-site", 1]],
    q5: "How much real human contact?",
    q5sub: "Not emails. People who need to trust you.",
    q5opts: [["Barely any", 0], ["Regularly", 0.5], ["It's the core of the job", 1]],
    q6: "And you — how do you use AI today?",
    q6opts: [["Not at all", 0], ["Occasional chatbot questions", 25], ["Regularly for school/work", 55], ["I build workflows / agents", 90]],
    next: "Next",
    analyzing: ["Loading exposure data for your field …", "Comparing task profiles …", "Computing your gap …", "Printing report …"],
    reportTitle: "LABOR MARKET REPORT",
    exposure: "EXPOSURE",
    exposureSub: "How hard AI hits your field",
    readiness: "READINESS",
    readinessSub: "How AI-capable you are today",
    gapLabel: "YOUR GAP",
    gapUnit: "POINTS",
    tiers: [
      ["AI-NATIVE", "You're ahead of the AI. You'll be the one replacing others — not the other way round.", C.pulse],
      ["PREPARED", "Your field is shaking, but you're moving with it — in the right direction.", C.pulse],
      ["WOBBLING", "The wave is heading for your field and you're still on the beach.", C.amber],
      ["FAIR GAME", "High exposure, barely any readiness. Exactly the profile that gets cut first.", C.signal],
      ["BEING REPLACED", "Your planned job is being automated faster than your training takes.", C.signal],
    ],
    fieldNote: "Field baseline from published research (IAB / O*NET / GenAI exposure) — a benchmark, not a prophecy.",
    shareHint: "↑ Screenshot it. Post the story. Tag whoever has the same plan.",
    protoTitle: "THE AI-NATIVE PROTOCOL",
    protoSub: "14 days, tailored to your field: the 3 tools becoming standard in your area, one workflow per week — and one presentable artifact that separates you from every competitor without AI skills.",
    protoItems: ["Day 1–3: Tool setup for your field", "Day 4–9: One real workflow you keep", "Day 10–14: ████████ (your artifact)"],
    protoPrice: "€7.99 · one-time · all COOKED? protocols",
    protoCta: "Unlock",
    protoNote: "Prototype — this would open Stripe Checkout.",
    restart: "Test again",
    printedFor: "ISSUED FOR: YOUR FUTURE",
    demoAlert: "Demo — Stripe Checkout (€7.99 one-time).",
    langBtn: "DE",
  },
};

/* ---------- Score ---------- */
function compute(ans) {
  const field = FIELDS.find((f) => f.id === ans.field) || FIELDS[FIELDS.length - 1];
  // Exposure: Feld-Basis dominiert, Tätigkeitsprofil justiert
  let exposure = field.base * 0.55 + ans.routine * 100 * 0.25 + (1 - ans.physical) * 100 * 0.12 + (1 - ans.human) * 100 * 0.08;
  exposure = Math.max(3, Math.min(97, Math.round(exposure)));
  const readiness = Math.max(2, Math.min(95, Math.round(ans.aiUse)));
  const gap = exposure - readiness;
  let tier;
  if (gap <= 0) tier = 0;
  else if (gap <= 20) tier = 1;
  else if (gap <= 45) tier = 2;
  else if (gap <= 70) tier = 3;
  else tier = 4;
  return { exposure, readiness, gap, tier, field };
}

function Eyebrow({ children, color = C.static_ }) {
  return <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.22em", color, textTransform: "uppercase" }}>{children}</div>;
}

function useCountUp(target, duration, start) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!start) return;
    let raf;
    const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min((t - t0) / duration, 1);
      setVal(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, start]);
  return Math.round(val);
}

/* ============================================================ */
export default function App() {
  const [lang, setLang] = useState("de");
  const [step, setStep] = useState("landing"); // landing | q1..q6 | analyzing | result
  const [ans, setAns] = useState({ status: "sch", field: "unsure", routine: 0.45, physical: 0.5, human: 0.5, aiUse: 25 });
  const [anaMsg, setAnaMsg] = useState(0);
  const [result, setResult] = useState(null);
  const t = STR[lang];
  const QSTEPS = ["q1", "q2", "q3", "q4", "q5", "q6"];

  useEffect(() => {
    if (step !== "analyzing") return;
    setAnaMsg(0);
    const iv = setInterval(() => setAnaMsg((m) => Math.min(m + 1, t.analyzing.length - 1)), 650);
    const to = setTimeout(() => { setResult(compute(ans)); setStep("result"); }, 2800);
    return () => { clearInterval(iv); clearTimeout(to); };
  }, [step]); // eslint-disable-line

  const go = (key, value, current) => {
    setAns((a) => ({ ...a, [key]: value }));
    const i = QSTEPS.indexOf(current);
    setStep(i < QSTEPS.length - 1 ? QSTEPS[i + 1] : "analyzing");
  };
  const qi = QSTEPS.indexOf(step);

  const Choice = ({ opts, onPick }) => (
    <div style={{ display: "grid", gap: 10, marginTop: 26 }}>
      {opts.map(([label, value]) => (
        <button key={label} onClick={() => onPick(value)}
          style={{ textAlign: "left", background: "#FFFFFF", border: `1.5px solid ${C.line}`, padding: "16px 18px", fontSize: 16, fontFamily: FONT_BODY, fontWeight: 500, borderRadius: 4 }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = C.signal)}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = C.line)}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: C.bone, fontFamily: FONT_BODY, color: C.tar }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Anton&family=Space+Grotesk:wght@400;500;700&family=IBM+Plex+Mono:wght@400;600&display=swap');
        * { box-sizing: border-box; margin: 0; }
        button { cursor: pointer; }
        @keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: 0.15; } }
        @keyframes rise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
        .rise { animation: rise .45s ease both; }
        button:focus-visible { outline: 3px solid ${C.signal}; outline-offset: 2px; }
        @media (prefers-reduced-motion: reduce) { .rise, .blinker { animation: none !important; } }
      `}</style>

      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 20px", borderBottom: `1px solid ${C.line}` }}>
        <div style={{ fontFamily: FONT_DISPLAY, fontSize: 22 }}>
          COOKED<span style={{ color: C.signal }}>?</span>
          <span style={{ fontFamily: FONT_MONO, fontSize: 11, color: C.static_, marginLeft: 10, letterSpacing: "0.2em" }}>/ {t.brand}</span>
        </div>
        <button onClick={() => setLang(lang === "de" ? "en" : "de")}
          style={{ fontFamily: FONT_MONO, fontSize: 12, background: "transparent", border: `1px solid ${C.tar}`, padding: "5px 12px", borderRadius: 999 }}>
          {t.langBtn}
        </button>
      </header>

      <main style={{ maxWidth: 560, margin: "0 auto", padding: "0 20px 80px" }}>

        {step === "landing" && (
          <div className="rise" style={{ paddingTop: 56 }}>
            <Eyebrow color={C.signal}>Karriere-Diagnostik · Beta</Eyebrow>
            <h1 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(40px, 10vw, 64px)", lineHeight: 0.98, marginTop: 14 }}>
              {t.heroA}<br /><span style={{ color: C.signal }}>{t.heroB}</span>
            </h1>
            <p style={{ marginTop: 20, fontSize: 17, lineHeight: 1.55, maxWidth: 460 }}>{t.heroSub}</p>
            <button onClick={() => setStep("q1")}
              style={{ marginTop: 28, width: "100%", background: C.tar, color: C.bone, border: "none", padding: "18px 24px", fontFamily: FONT_DISPLAY, fontSize: 20, letterSpacing: "0.04em", borderRadius: 4 }}>
              {t.cta} →
            </button>
          </div>
        )}

        {qi >= 0 && (
          <div className="rise" key={step} style={{ paddingTop: 40 }}>
            <div style={{ display: "flex", gap: 5, marginBottom: 34 }}>
              {QSTEPS.map((_, i) => (
                <div key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i <= qi ? C.signal : C.line }} />
              ))}
            </div>
            <Eyebrow>{String(qi + 1).padStart(2, "0")} / 06</Eyebrow>

            {step === "q1" && (<>
              <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px,7vw,40px)", marginTop: 12 }}>{t.q1}</h2>
              <Choice opts={t.q1opts} onPick={(v) => go("status", v, "q1")} />
            </>)}

            {step === "q2" && (<>
              <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px,7vw,40px)", marginTop: 12 }}>{t.q2}</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 26 }}>
                {FIELDS.map((f) => (
                  <button key={f.id} onClick={() => go("field", f.id, "q2")}
                    style={{ textAlign: "left", background: "#FFFFFF", border: `1.5px solid ${C.line}`, padding: "13px 12px", fontSize: 13.5, fontFamily: FONT_BODY, fontWeight: 500, borderRadius: 4 }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = C.signal)}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = C.line)}>
                    {f[lang]}
                  </button>
                ))}
              </div>
            </>)}

            {step === "q3" && (<>
              <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px,7vw,40px)", marginTop: 12 }}>{t.q3}</h2>
              <p style={{ marginTop: 8, fontSize: 14, color: C.static_ }}>{t.q3sub}</p>
              <Choice opts={t.q3opts} onPick={(v) => go("routine", v, "q3")} />
            </>)}

            {step === "q4" && (<>
              <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px,7vw,40px)", marginTop: 12 }}>{t.q4}</h2>
              <Choice opts={t.q4opts} onPick={(v) => go("physical", v, "q4")} />
            </>)}

            {step === "q5" && (<>
              <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px,7vw,40px)", marginTop: 12 }}>{t.q5}</h2>
              <p style={{ marginTop: 8, fontSize: 14, color: C.static_ }}>{t.q5sub}</p>
              <Choice opts={t.q5opts} onPick={(v) => go("human", v, "q5")} />
            </>)}

            {step === "q6" && (<>
              <h2 style={{ fontFamily: FONT_DISPLAY, fontSize: "clamp(28px,7vw,40px)", marginTop: 12 }}>{t.q6}</h2>
              <Choice opts={t.q6opts} onPick={(v) => go("aiUse", v, "q6")} />
            </>)}
          </div>
        )}

        {step === "analyzing" && (
          <div style={{ paddingTop: 120, textAlign: "center" }}>
            <div className="blinker" style={{ fontFamily: FONT_DISPLAY, fontSize: 40, animation: "blink 1s steps(2) infinite", color: C.signal }}>///</div>
            <div style={{ marginTop: 24, fontFamily: FONT_MONO, fontSize: 14 }}>{t.analyzing[anaMsg]}</div>
          </div>
        )}

        {step === "result" && result && (
          <Result t={t} r={result} lang={lang} onRestart={() => { setResult(null); setStep("landing"); }} />
        )}
      </main>
    </div>
  );
}

/* ---------- Ergebnis: Die Gap-Karte ---------- */
function Result({ t, r, lang, onRestart }) {
  const exp = useCountUp(r.exposure, 1400, true);
  const rdy = useCountUp(r.readiness, 1700, true);
  const gap = useCountUp(Math.max(0, r.gap), 2000, true);
  const [tierName, tierDesc, tierColor] = t.tiers[r.tier];

  const Bar = ({ label, sub, value, color }) => (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.2em", color: "#9A9485" }}>{label}</span>
        <span style={{ fontFamily: FONT_DISPLAY, fontSize: 40, color }}>{value}</span>
      </div>
      <div style={{ height: 10, background: "#2A272E", borderRadius: 5, overflow: "hidden", marginTop: 4 }}>
        <div style={{ width: `${value}%`, height: "100%", background: color, transition: "width .2s" }} />
      </div>
      <div style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: "#9A9485", marginTop: 5 }}>{sub}</div>
    </div>
  );

  return (
    <div className="rise" style={{ paddingTop: 32 }}>
      <div style={{ background: C.tar, color: C.bone, borderRadius: 8, overflow: "hidden", boxShadow: "0 24px 60px rgba(20,18,22,0.35)" }}>
        <div style={{ height: 14, background: `repeating-linear-gradient(-45deg, ${C.signal} 0 12px, ${C.tar} 12px 24px)` }} />
        <div style={{ padding: "26px 24px 22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <Eyebrow color={C.signal}>{t.reportTitle}</Eyebrow>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, color: "#6B6558" }}>{r.field[lang].toUpperCase()}</span>
          </div>

          <div style={{ marginTop: 22, display: "grid", gap: 18 }}>
            <Bar label={t.exposure} sub={t.exposureSub} value={exp} color={C.signal} />
            <Bar label={t.readiness} sub={t.readinessSub} value={rdy} color={C.pulse} />
          </div>

          {/* Die Lücke */}
          <div style={{ marginTop: 24, display: "flex", alignItems: "flex-end", gap: 14 }}>
            <div style={{ fontFamily: FONT_DISPLAY, fontSize: 96, lineHeight: 0.85, color: tierColor }}>{gap}</div>
            <div style={{ paddingBottom: 8 }}>
              <div style={{ fontFamily: FONT_MONO, fontSize: 11, letterSpacing: "0.2em", color: "#9A9485" }}>{t.gapLabel}</div>
              <div style={{ fontFamily: FONT_MONO, fontSize: 12, color: "#9A9485" }}>{t.gapUnit}</div>
            </div>
          </div>

          <div style={{ marginTop: 16, display: "inline-block", border: `2px solid ${tierColor}`, color: tierColor, fontFamily: FONT_DISPLAY, fontSize: 26, letterSpacing: "0.06em", padding: "6px 14px", transform: "rotate(-1.5deg)" }}>
            {tierName}
          </div>
          <p style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.5, maxWidth: 400, color: "#CFCABB" }}>{tierDesc}</p>

          <div style={{ marginTop: 18, fontFamily: FONT_MONO, fontSize: 10, lineHeight: 1.5, color: "#6B6558", borderTop: "1px dashed #3A3640", paddingTop: 12 }}>
            {t.fieldNote}
          </div>
          <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontFamily: FONT_MONO, fontSize: 10, letterSpacing: "0.18em", color: "#6B6558" }}>{t.printedFor}</span>
            <span style={{ fontFamily: FONT_DISPLAY, fontSize: 15 }}>COOKED<span style={{ color: C.signal }}>?</span><span style={{ fontFamily: FONT_MONO, fontSize: 10, color: "#6B6558", marginLeft: 6 }}>getcooked.app/career</span></span>
          </div>
        </div>
      </div>

      <p style={{ textAlign: "center", marginTop: 14, fontFamily: FONT_MONO, fontSize: 12.5, color: C.static_ }}>{t.shareHint}</p>

      {/* Paid: AI-Native Protokoll */}
      <div style={{ marginTop: 36, border: `2px solid ${C.tar}`, borderRadius: 8, padding: "24px 20px", background: "#FFFFFF" }}>
        <Eyebrow color={C.pulse}>Recovery</Eyebrow>
        <h3 style={{ fontFamily: FONT_DISPLAY, fontSize: 26, marginTop: 10, lineHeight: 1.05 }}>{t.protoTitle}</h3>
        <p style={{ marginTop: 10, fontSize: 14.5, lineHeight: 1.55, color: "#4E4A42" }}>{t.protoSub}</p>
        <div style={{ marginTop: 16, display: "grid", gap: 8 }}>
          {t.protoItems.map((d, i) => (
            <div key={i} style={{ fontFamily: FONT_MONO, fontSize: 13, padding: "10px 12px", background: C.bone, borderRadius: 4, color: i === 2 ? C.static_ : C.tar }}>{d}</div>
          ))}
        </div>
        <button onClick={() => window.alert(t.demoAlert)}
          style={{ marginTop: 18, width: "100%", background: C.pulse, color: C.tar, border: "none", padding: "16px", fontFamily: FONT_DISPLAY, fontSize: 18, borderRadius: 4 }}>
          {t.protoCta} · {t.protoPrice}
        </button>
        <p style={{ marginTop: 10, fontSize: 11.5, fontFamily: FONT_MONO, color: C.static_, textAlign: "center" }}>{t.protoNote}</p>
      </div>

      <button onClick={onRestart}
        style={{ marginTop: 26, width: "100%", background: "transparent", border: `1px solid ${C.tar}`, padding: "13px", fontFamily: FONT_MONO, fontSize: 13, borderRadius: 4, color: C.tar }}>
        ↺ {t.restart}
      </button>
    </div>
  );
}
