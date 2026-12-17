/* DuskTray. Six ten-minute slots. Every event is an integer number of portions. */
(function (host) {
  'use strict';
  const presets = [
    { name: '平常晚餐', demand: [8, 8, 7, 5, 4, 3] },
    { name: '雨天早散', demand: [10, 7, 5, 2, 1, 0] },
    { name: '球赛散场', demand: [4, 5, 3, 4, 13, 11] },
    { name: '两次高峰', demand: [11, 9, 2, 1, 11, 6] },
  ];
  const initial = {
    kitchen: { stock: 28, lead: 2, capacity: 16, demand: presets[0].demand.slice() },
    baseline: { kind: 'fixed', at: 3, batch: 12 },
    trial: { kind: 'threshold', level: 12, batch: 8 },
    target: 95,
  };
  const total = (list) => list.reduce((sum, n) => sum + n, 0);
  const clock = (i) => (i === 6 ? '19:00' : '18:' + String(i * 10).padStart(2, '0'));
  const percent = (n) => (n === null ? '无需求' : (100 * n).toFixed(1).replace(/\.0$/, '') + '%');
  const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const description = (p) =>
    p.kind === 'none'
      ? '不再补锅'
      : (p.kind === 'fixed' ? clock(p.at) + ' 开锅' : '余量 ≤ ' + p.level + ' 份时开锅') +
        ' · ' +
        p.batch +
        ' 份';
  function validateKitchen(k) {
    if (!k || !inRange(k.stock, 0, 80) || !inRange(k.lead, 1, 3) || !inRange(k.capacity, 1, 30))
      throw new Error('初始余量填 0–80 份，制作需 1–3 格，每锅上限 1–30 份。');
    if (
      !Array.isArray(k.demand) ||
      k.demand.length !== 6 ||
      !Array.from(k.demand).every((n) => inRange(n, 0, 60))
    )
      throw new Error('请输入 6 个 0–60 之间的整数。');
  }
  function validatePolicy(k, p) {
    if (!p || !['none', 'fixed', 'threshold'].includes(p.kind)) throw new Error('未知补锅规则。');
    if (p.kind === 'none') return;
    if (!inRange(p.batch, 1, k.capacity)) throw new Error('补锅数量应在单锅上限内。');
    if (p.kind === 'fixed' && !inRange(p.at, 0, 5 - k.lead)) throw new Error('这锅出餐时已经收档。');
    if (p.kind === 'threshold' && !inRange(p.level, 0, 80))
      throw new Error('余量触发线填 0–80 的整数。');
  }
  function run(k, p) {
    validateKitchen(k);
    validatePolicy(k, p);
    return replay(k, p);
  }
  function replay(k, p) {
    let stock = k.stock,
      started = null,
      ready = null;
    const rows = k.demand.map((demand, i) => {
      const open = stock;
      const delivered = i === ready ? p.batch : 0;
      stock += delivered;
      // Decisions use inventory at the start of this slot. No future demand is read.
      const canFinish = i + k.lead < 6;
      const wantsBatch = p.kind === 'fixed' ? i === p.at : p.kind === 'threshold' && stock <= p.level;
      const start = started === null && canFinish && wantsBatch;
      if (start) {
        started = i;
        ready = i + k.lead;
      }
      const served = Math.min(stock, demand);
      stock -= served;
      return { i, open, delivered, start, demand, served, lost: demand - served, close: stock };
    });
    const demand = total(k.demand);
    const served = total(rows.map((row) => row.served));
    return {
      rows,
      started,
      ready,
      prepared: k.stock + (started === null ? 0 : p.batch),
      demand,
      served,
      lost: demand - served,
      left: stock,
      rate: demand === 0 ? null : served / demand,
    };
  }
  function stresses(k) {
    validateKitchen(k);
    const base = k.demand.slice();
    const early = base.slice();
    // Half of each later group (rounded down) arrives one slot earlier, once.
    for (let i = 1; i < 6; i++) {
      const moved = Math.floor(base[i] / 2);
      early[i] -= moved;
      early[i - 1] += moved;
    }
    return [
      { name: '当前客流', note: '保持六段输入', demand: base },
      { name: '提前到店', note: '后五段各一半提前 10 分钟，向下取整', demand: early },
      {
        name: '临时改道',
        note: '后半小时各段需求减半，向下取整',
        demand: base.map((n, i) => (i < 3 ? n : Math.floor(n / 2))),
      },
      {
        name: '加来一桌',
        note: '18:40 额外增加 8 份需求',
        demand: base.map((n, i) => (i === 4 ? n + 8 : n)),
      },
    ];
  }
  function meets(result, target) {
    return result.demand === 0 || 100 * result.served >= target * result.demand;
  }
  function summarize(runs, target) {
    const rates = runs.map((r) => r.rate).filter((v) => v !== null);
    return {
      passes: runs.every((r) => meets(r, target)),
      worstRate: rates.length ? Math.min(...rates) : null,
      peakLeft: Math.max(...runs.map((r) => r.left)),
      sumLeft: total(runs.map((r) => r.left)),
      starts: runs.filter((r) => r.started !== null).length,
    };
  }
  function assess(k, p, target, scenarios = stresses(k)) {
    validateKitchen(k);
    validatePolicy(k, p);
    if (!inRange(target, 0, 100)) throw new Error('满足率目标应为 0–100 的整数。');
    // Synthetic surges can exceed the input cap of 60 portions.
    const runs = scenarios.map((s) => replay({ ...k, demand: s.demand }, p));
    return { policy: p, runs, ...summarize(runs, target) };
  }
  function* strategies(k) {
    yield { kind: 'none' };
    for (let batch = 1; batch <= k.capacity; batch++) {
      for (let at = 0; at + k.lead < 6; at++) yield { kind: 'fixed', at, batch };
      for (let level = 0; level <= k.stock; level++) yield { kind: 'threshold', level, batch };
    }
  }
  // Prefer meeting every guardrail. Among infeasible choices, disclose best coverage.
  function compare(a, b) {
    const coverage = (b.worstRate ?? 1) - (a.worstRate ?? 1);
    return (
      Number(b.passes) - Number(a.passes) ||
      (!a.passes ? coverage : 0) ||
      a.peakLeft - b.peakLeft ||
      a.sumLeft - b.sumLeft ||
      coverage ||
      a.starts - b.starts ||
      (a.policy.batch || 0) - (b.policy.batch || 0) ||
      Number(a.policy.kind === 'fixed') - Number(b.policy.kind === 'fixed') ||
      (a.policy.level ?? 0) - (b.policy.level ?? 0) ||
      (b.policy.at ?? 0) - (a.policy.at ?? 0)
    );
  }
  function search(k, target) {
    const scenarios = stresses(k);
    let best,
      count = 0,
      qualified = 0;
    for (const p of strategies(k)) {
      const entry = assess(k, p, target, scenarios);
      count++;
      if (entry.passes) qualified++;
      if (!best || compare(entry, best) < 0) best = entry;
    }
    return { best, count, qualified };
  }
  function parseDemand(text) {
    if (typeof text !== 'string') throw new Error('需要一行需求数据。');
    const cleaned = text.trim();
    if (!/^\d+(?:(?:[ \t]*[,，][ \t]*|[ \t]+)\d+){5}$/.test(cleaned))
      throw new Error('请粘贴一行 6 个整数，用逗号、空格或制表符隔开。');
    const demand = cleaned.split(/[,，\s]+/).map(Number);
    validateKitchen({ ...initial.kitchen, demand });
    return demand;
  }
  function csv(k, a, b, target) {
    const scenarios = stresses(k);
    const lines = [
      [
        '情境',
        '方案',
        '规则',
        '开场余量',
        '单锅上限',
        '制作分钟',
        '目标满足率百分数',
        '时段开始',
        '期初',
        '出锅',
        '开锅份数',
        '需求',
        '售出',
        '未满足',
        '期末',
        '全程满足率',
        '达标',
      ],
    ];
    for (const [label, p] of [
      ['原方案', a],
      ['试验方案', b],
    ]) {
      const report = assess(k, p, target, scenarios);
      report.runs.forEach((r, index) => {
        for (const row of r.rows)
          lines.push([
            scenarios[index].name,
            label,
            description(p),
            k.stock,
            k.capacity,
            10 * k.lead,
            target,
            clock(row.i),
            row.open,
            row.delivered,
            row.start ? p.batch : 0,
            row.demand,
            row.served,
            row.lost,
            row.close,
            percent(r.rate),
            r.rate === null ? '无需求' : meets(r, target) ? '是' : '否',
          ]);
      });
    }
    return '\uFEFF' + lines.map((row) => row.join(',')).join('\r\n') + '\r\n';
  }
  const api = {
    initial,
    presets,
    total,
    clock,
    percent,
    description,
    run,
    meets,
    stresses,
    assess,
    strategies,
    compare,
    search,
    parseDemand,
    csv,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else host.DuskTray = api;
})(globalThis);
