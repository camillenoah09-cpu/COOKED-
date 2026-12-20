// Tests der Rechen-Engine: `node test.js`
const assert = require('assert');
const C = require('./core.js');
const { Q, parseDec, compute, sciStr, group } = C;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('✓', name); };

t('52! exakt', () => assert.strictEqual(C.factorial(52).toString(),
  '80658175170943878571660636856403766975289505440883277824000000000000'));
t('Jahr = 31 557 600 s', () => assert.ok(C.SEC_PER_YEAR.cmp(31557600n) === 0));
t('parseDec Varianten', () => {
  assert.ok(parseDec('1.332e21').cmp(1332n * 10n ** 18n) === 0);
  assert.ok(parseDec('0,05').cmp(new Q(1n, 20n)) === 0);
  assert.ok(parseDec('1,332·10^21').cmp(parseDec('1332e18')) === 0);
  assert.ok(parseDec('40 075 000').cmp(40075000n) === 0);
  assert.throws(() => parseDec('abc'));
});
t('sci-Rundung inkl. Übertrag', () => {
  assert.strictEqual(sciStr(parseDec('9.99996'), 5, { plain: 1 }), '1,0000e1');
  assert.strictEqual(sciStr(parseDec('0.000123456'), 3, { plain: 1 }), '1,23e-4');
  assert.strictEqual(sciStr(new Q(C.factorial(52)), 5, { plain: 1 }), '8,0658e67');
});

const r = compute();
t('Etappe 1', () => {
  assert.strictEqual(r.stepsPerLap, 40075000n);
  assert.ok(r.lapYears.cmp(40075000n * 10n ** 9n) === 0);
  assert.ok(r.lapSec.cmp(1264670820000000000000000n) === 0);
  assert.strictEqual(r.drops, 26640000000000000000000000n);
  assert.strictEqual(r.laps1, r.drops);
  assert.ok(r.t1Sec.cmp(33690830644800000000000000000000000000000000000000n) === 0);
  assert.strictEqual(sciStr(r.t1Sec, 3, { plain: 1 }), '3,37e49');
});
t('Etappe 2 (kein Off-by-one)', () => {
  assert.strictEqual(r.sheets, 1495978707000000n);
  assert.strictEqual(r.laps2, 1495978706999999n);
  assert.ok(r.t2Sec.cmp(r.lapSec.mul(1495978706999999n)) === 0);
});
t('Auswertung', () => {
  assert.ok(r.totalSec.cmp(33690830646691920618084228475329180000000000000000n) === 0);
  assert.ok(r.remainSec.add(r.totalSec).cmp(r.factQ) === 0);
  assert.strictEqual(r.repsFull, 2394069057447345812n);
  assert.strictEqual(r.repsNeeded, r.repsFull + 1n);
  assert.strictEqual(sciStr(r.fraction, 5, { plain: 1 }), '4,1770e-19');
  assert.strictEqual(sciStr(r.factYears, 4, { plain: 1 }), '2,556e60');
  // Konsistenz: floor(reps)*T <= 52! < ceil(reps)*T
  assert.ok(r.totalSec.mul(r.repsFull).cmp(r.factQ) <= 0);
  assert.ok(r.totalSec.mul(r.repsNeeded).cmp(r.factQ) > 0);
});
t('Nicht-ganzzahlige Verhältnisse runden korrekt auf', () => {
  const q = compute({ circumference_m: '10.5', step_m: '1', ocean_L: '0.001', drop_mL: '0.3', au_m: '1', sheet_mm: '0.3' });
  assert.strictEqual(q.stepsPerLap, 11n);          // 10,5 Schritte -> 11
  assert.strictEqual(q.drops, 4n);                 // 1 mL / 0,3 mL = 3,33 -> 4
  assert.strictEqual(q.sheets, 3334n);             // 1000 mm / 0,3 = 3333,3 -> 3334
  assert.strictEqual(q.laps2, 3333n);
});
t('Ein-Blatt-Grenzfall: 0 Runden in Etappe 2', () => {
  const q = compute({ au_m: '0.0001', sheet_mm: '0.1' });
  assert.strictEqual(q.sheets, 1n); assert.strictEqual(q.laps2, 0n);
  assert.strictEqual(q.t2Sec.sign(), 0);
});
t('Ungültige Parameter werden abgelehnt', () => {
  assert.throws(() => compute({ step_m: '0' }));
  assert.throws(() => compute({ drop_mL: '-1' }));
});
t('Formatierung', () => assert.strictEqual(group(1234567n), '1\u202f234\u202f567'));
t('log10', () => assert.ok(Math.abs(C.log10(r.factQ) - 67.906644) < 1e-5));
console.log(`\n${n} Tests bestanden.`);
