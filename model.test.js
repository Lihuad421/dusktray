'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('./model.js');
const { kitchen: k, baseline: a, trial: b, target: t } = M.initial;
const values = (r) => [r.served, r.lost, r.left];

test('late cooking can lose orders and still leave food', () => {
  const A = M.run(k, a),
    B = M.run(k, b);
  assert.deepEqual(values(A), [31, 4, 9]);
  assert.deepEqual(values(B), [35, 0, 1]);
  assert.equal(A.rows[4].lost, 4);
  assert.equal(A.rows[5].delivered, 12);
  assert.equal(B.started, 2);
  assert.equal(B.ready, 4);
  assert.equal(M.percent(A.rate), '88.6%');
});
test('a sale cannot be served retroactively', () => {
  const r = M.run({ ...k, stock: 0, demand: [8, 0, 0, 0, 0, 0] }, { kind: 'fixed', batch: 8, at: 0 });
  assert.deepEqual(values(r), [0, 8, 8]);
  assert.equal(r.rows[0].close, 0);
});
test('an exact threshold triggers and no second pot is permitted', () => {
  const r = M.run({ ...k, stock: 12, demand: [60, 60, 60, 60, 60, 60] }, b);
  assert.equal(r.started, 0);
  assert.equal(r.rows.filter((x) => x.start).length, 1);
  assert.equal(r.rows.filter((x) => x.delivered).length, 1);
});
test('no demand is reported separately from a perfect rate', () => {
  const r = M.run({ ...k, demand: [0, 0, 0, 0, 0, 0] }, { kind: 'none' });
  assert.equal(r.rate, null);
  assert.equal(M.percent(r.rate), '无需求');
  assert.equal(r.left, k.stock);
  assert.equal(M.meets(r, 100), true);
});
test('cutoff excludes deliveries at closing, including a late threshold', () => {
  assert.throws(() => M.run(k, { ...a, at: 4 }), /收档/);
  const r = M.run(k, { ...b, level: 0 });
  assert.equal(r.ready, null);
  assert.equal(r.prepared, 28);
});
test('exact ratios control the guardrail without rounding', () => {
  assert.equal(M.meets({ demand: 10000, served: 9499 }, 95), false);
  assert.equal(M.meets({ demand: 20, served: 19 }, 95), true);
});
test('capacity and invalid data are enforced', () => {
  assert.throws(() => M.run({ ...k, capacity: 6 }, b));
  assert.throws(() => M.run({ ...k, stock: -1 }, a));
  assert.throws(() => M.run({ ...k, demand: Array(6) }, a));
  assert.throws(() => M.run({ ...k, lead: 0 }, a));
  assert.throws(() => M.run(k, { kind: 'unknown' }));
  assert.throws(() => M.search(k, 101));
});
test('demand parser accepts a spreadsheet row and rejects ambiguous rows', () => {
  assert.deepEqual(M.parseDemand('8, 8，7\t5 4  3'), k.demand);
  for (const text of [
    '1,,2,3,4,5,6',
    '1 2 3 4 5',
    '-1 0 0 0 0 0',
    '0 0 0 0 0 5.5',
    '61 1 2 3 4 5',
    '2 2 3\n4 4 3',
    '=1+2 0 0 0 0 0',
  ]) {
    assert.throws(() => M.parseDemand(text));
  }
});
test('moving demand earlier preserves volume and can change the outcome', () => {
  const report = M.assess(k, b, t);
  const [base, early, half, party] = report.runs;
  assert.equal(early.demand, base.demand);
  assert.equal(early.lost, 2);
  assert.equal(half.demand, 28);
  assert.equal(party.demand, 43);
  assert.equal(report.passes, false);
  assert.doesNotThrow(() => M.search({ ...k, demand: [60, 60, 60, 60, 60, 60] }, 95));
});
test('a higher target cannot increase the number of feasible policies', () => {
  const low = M.search(k, 85),
    middle = M.search(k, 95),
    high = M.search(k, 100);
  assert.ok(low.qualified >= middle.qualified && middle.qualified >= high.qualified);
  assert.deepEqual([middle.count, middle.qualified], [529, 60]);
  assert.deepEqual(middle.best.policy, { kind: 'threshold', level: 16, batch: 13 });
  assert.equal(middle.best.peakLeft, 13);
  assert.ok(middle.best.runs.every((r) => M.meets(r, 95)));
  assert.equal(M.search({ ...k, capacity: 1 }, 100).qualified, 0);
});
test('waste minimization matches the feasible set, or the fallback maximizes coverage', () => {
  for (const preset of M.presets)
    for (const lead of [1, 2, 3]) {
      const input = { ...k, lead, demand: preset.demand };
      const candidates = Array.from(M.strategies(input), (p) => M.assess(input, p, 95));
      const passing = candidates.filter((r) => r.passes);
      const { best } = M.search(input, 95);
      if (passing.length) assert.equal(best.peakLeft, Math.min(...passing.map((r) => r.peakLeft)));
      else assert.equal(best.worstRate, Math.max(...candidates.map((r) => r.worstRate)));
    }
});
test('conservation holds in each slot and for each full run', () => {
  for (const p of M.strategies(k))
    for (const r of M.assess(k, p, t).runs) {
      assert.equal(r.served + r.left, r.prepared);
      assert.equal(r.served + r.lost, r.demand);
      assert.ok(r.rows.filter((row) => row.start).length <= 1);
      for (const row of r.rows) {
        assert.equal(row.open + row.delivered, row.close + row.served);
        assert.equal(row.served + row.lost, row.demand);
        assert.ok(row.close >= 0 && row.served >= 0);
      }
    }
});
test('CSV includes all 48 rows and both policies', () => {
  const csv = M.csv(k, a, b, t);
  assert.equal(csv[0], '\uFEFF');
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 49);
  assert.ok(rows.every((r) => r.split(',').length === 17));
  assert.match(csv, /加来一桌,试验方案/);
});
