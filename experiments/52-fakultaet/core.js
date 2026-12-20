/* 52! Sekunden – exakte Rechen-Engine.
 * Alles in rationaler Arithmetik auf BigInt-Basis (Zähler/Nenner), keine
 * Gleitkommazahl im Rechenweg. Number wird nur für die Grafik (log10) benutzt.
 * Läuft im Browser (window.Core) und in Node (module.exports).
 */
(function (root) {
  'use strict';

  // ---------- Rationale Zahlen ----------
  const abs = (a) => (a < 0n ? -a : a);
  function gcd(a, b) { a = abs(a); b = abs(b); while (b) { [a, b] = [b, a % b]; } return a; }
  const P10 = (k) => 10n ** BigInt(k);

  class Q {
    constructor(n, d = 1n) {
      n = BigInt(n); d = BigInt(d);
      if (d === 0n) throw new Error('Division durch null');
      if (d < 0n) { n = -n; d = -d; }
      const g = gcd(n, d) || 1n;
      this.n = n / g; this.d = d / g;
    }
    static of(x) { return x instanceof Q ? x : new Q(BigInt(x)); }
    add(o) { o = Q.of(o); return new Q(this.n * o.d + o.n * this.d, this.d * o.d); }
    sub(o) { o = Q.of(o); return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
    mul(o) { o = Q.of(o); return new Q(this.n * o.n, this.d * o.d); }
    div(o) { o = Q.of(o); return new Q(this.n * o.d, this.d * o.n); }
    cmp(o) { o = Q.of(o); const l = this.n * o.d, r = o.n * this.d; return l < r ? -1 : l > r ? 1 : 0; }
    isInt() { return this.d === 1n; }
    floor() { const q = this.n / this.d; return (this.n % this.d !== 0n && this.n < 0n) ? q - 1n : q; }
    ceil() { const q = this.n / this.d; return (this.n % this.d !== 0n && this.n > 0n) ? q + 1n : q; }
    sign() { return this.n > 0n ? 1 : this.n < 0n ? -1 : 0; }
  }

  // Dezimalstring -> exakte rationale Zahl. Akzeptiert "40075000", "0,05", "1.332e21", "1,332·10^21", "1 000".
  function parseDec(s) {
    if (s instanceof Q) return s;
    let t = String(s).trim().replace(/[\s\u202f\u00a0_']/g, '').replace(/[·×x\*]10\^/i, 'e').replace(',', '.');
    const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(t);
    if (!m || (m[2] === '' && (m[3] === undefined || m[3] === ''))) throw new Error('Keine gültige Zahl: ' + s);
    const frac = m[3] || '';
    let n = BigInt((m[2] || '0') + frac);
    let e = (m[4] ? parseInt(m[4], 10) : 0) - frac.length;
    if (m[1] === '-') n = -n;
    return e >= 0 ? new Q(n * P10(e)) : new Q(n, P10(-e));
  }

  // ---------- Formatierung ----------
  // Exponent e mit 10^e <= q < 10^(e+1), q > 0
  function exp10(q) {
    let e = q.n.toString().length - q.d.toString().length;
    // korrigieren
    const ge = (k) => (k >= 0 ? q.n >= q.d * P10(k) : q.n * P10(-k) >= q.d);
    while (!ge(e)) e--;
    while (ge(e + 1)) e++;
    return e;
  }
  // Rundet auf `sig` signifikante Stellen (kaufmännisch). -> {mant: "8,0658", e: 67, digits:"80658"}
  function sci(q, sig = 5) {
    q = Q.of(q);
    if (q.sign() === 0) return { neg: false, digits: '0', e: 0 };
    const neg = q.sign() < 0; if (neg) q = new Q(-q.n, q.d);
    let e = exp10(q);
    const k = sig - 1 - e; // q * 10^k hat sig Stellen vor dem Komma
    let scaled = k >= 0 ? new Q(q.n * P10(k), q.d) : new Q(q.n, q.d * P10(-k));
    let r = (scaled.n * 2n + scaled.d) / (2n * scaled.d); // round half up
    if (r.toString().length > sig) { r = r / 10n; e += 1; }
    return { neg, digits: r.toString(), e };
  }
  function sciStr(q, sig = 5, opt = {}) {
    const { neg, digits, e } = sci(q, sig);
    let m = digits[0] + (digits.length > 1 ? ',' + digits.slice(1) : '');
    if (opt.trim) m = m.replace(/,?0+$/, '');
    const sup = String(e).replace(/-/g, '⁻').replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]);
    if (opt.plain) return (neg ? '−' : '') + m + 'e' + e;
    if (e === 0 && !opt.force) return (neg ? '−' : '') + m;
    return (neg ? '−' : '') + m + ' · 10' + sup;
  }
  // HTML-Variante mit <sup>
  function sciHTML(q, sig = 5, opt = {}) {
    const { neg, digits, e } = sci(q, sig);
    let m = digits[0] + (digits.length > 1 ? ',' + digits.slice(1) : '');
    if (opt.trim) m = m.replace(/,?0+$/, '');
    if (e === 0 && !opt.force) return (neg ? '−' : '') + m;
    return (neg ? '−' : '') + m + '<span class="x">·10</span><sup>' + (e < 0 ? '−' + -e : e) + '</sup>';
  }
  // Ganze Zahl mit Tausendertrennzeichen (schmales Leerzeichen)
  function group(bi) {
    const s = abs(BigInt(bi)).toString();
    return (BigInt(bi) < 0n ? '−' : '') + s.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  }
  // log10 als Number (für Grafiken). Exakt bis ~15 Stellen.
  function log10(q) {
    q = Q.of(q);
    if (q.sign() <= 0) return -Infinity;
    const { digits, e } = sci(q, 16);
    return e + Math.log10(Number(digits) / 1e15);
  }
  // Q -> Number (nur Anzeige / Animation)
  function toNum(q) { q = Q.of(q); const { neg, digits, e } = sci(q, 17); return (neg ? -1 : 1) * Number(digits[0] + '.' + digits.slice(1) + 'e' + e); }

  function factorial(n) { let r = 1n; for (let i = 2n; i <= BigInt(n); i++) r *= i; return r; }

  // ---------- Das Modell ----------
  const DEFAULTS = {
    circumference_m: '40075000',   // Erdumfang am Äquator
    step_m: '1',                   // Schrittlänge
    wait_years: '1000000000',      // Wartezeit pro Schritt
    ocean_L: '1.332e21',           // Ozeanvolumen
    drop_mL: '0.05',               // Tropfenvolumen
    au_m: '149597870700',          // Erde–Sonne (1 AE, per IAU-Definition exakt)
    sheet_mm: '0.1',               // Papierdicke
    n: '52',
  };
  const DAYS_PER_YEAR = new Q(36525n, 100n);   // julianisches Jahr, 365,25 d (exakt per Definition)
  const SEC_PER_YEAR = DAYS_PER_YEAR.mul(86400n); // 31 557 600 s

  function compute(params = {}) {
    const p = Object.assign({}, DEFAULTS, params);
    const C = parseDec(p.circumference_m), s = parseDec(p.step_m), w = parseDec(p.wait_years);
    const V = parseDec(p.ocean_L), v = parseDec(p.drop_mL), D = parseDec(p.au_m), d = parseDec(p.sheet_mm);
    const n = parseInt(p.n, 10);
    for (const [k, x] of [['Erdumfang', C], ['Schrittlänge', s], ['Wartezeit', w], ['Ozeanvolumen', V], ['Tropfenvolumen', v], ['Entfernung', D], ['Papierdicke', d]])
      if (x.sign() <= 0) throw new Error(k + ' muss größer als 0 sein');
    if (!(n >= 1 && n <= 400)) throw new Error('n muss zwischen 1 und 400 liegen');

    const fact = factorial(n);                  // n! (Sekunden)
    const factQ = new Q(fact);

    // Etappe 1
    const stepsRatio = C.div(s);
    const stepsPerLap = stepsRatio.ceil();       // angefangener letzter Schritt zählt voll
    const lapYears = w.mul(stepsPerLap);         // N Wartezeiten pro Runde
    const lapSec = lapYears.mul(SEC_PER_YEAR);
    const V_mL = V.mul(1000n);
    const dropsRatio = V_mL.div(v);
    const drops = dropsRatio.ceil();             // Resttropfen zählt als ganzer Tropfen
    const laps1 = drops;                         // 1 Tropfen pro Runde
    const t1Years = lapYears.mul(laps1);
    const t1Sec = lapSec.mul(laps1);

    // Etappe 2
    const D_mm = D.mul(1000n);
    const sheetsRatio = D_mm.div(d);
    const sheets = sheetsRatio.ceil();           // Stapel muss Distanz mindestens erreichen
    const laps2 = sheets - 1n;                   // erstes Blatt liegt VOR der ersten Runde
    const t2Years = lapYears.mul(laps2);
    const t2Sec = lapSec.mul(laps2);

    // Auswertung
    const totalSec = t1Sec.add(t2Sec);
    const totalYears = t1Years.add(t2Years);
    const remainSec = factQ.sub(totalSec);
    const fraction = totalSec.div(factQ);
    const reps = factQ.div(totalSec);
    const repsFull = reps.floor();               // vollständige Durchläufe, die in n! passen
    const repsNeeded = reps.ceil();              // Durchläufe, um n! zu erreichen/überschreiten
    const factYears = factQ.div(SEC_PER_YEAR);

    return {
      input: { C, s, w, V, v, D, d, n }, SEC_PER_YEAR, DAYS_PER_YEAR,
      fact, factQ, factYears,
      stepsRatio, stepsPerLap, lapYears, lapSec,
      V_mL, dropsRatio, drops, laps1, t1Years, t1Sec,
      D_mm, sheetsRatio, sheets, laps2, t2Years, t2Sec,
      totalSec, totalYears, remainSec, fraction, reps, repsFull, repsNeeded,
    };
  }

  const api = { Q, parseDec, sci, sciStr, sciHTML, group, log10, toNum, factorial, compute, DEFAULTS, SEC_PER_YEAR, DAYS_PER_YEAR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
