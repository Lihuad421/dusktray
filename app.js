'use strict';
(() => {
  const M = DuskTray;
  const $ = (id) => document.getElementById(id);
  const copy = (value) => JSON.parse(JSON.stringify(value));
  let state = copy(M.initial),
    slot = 4,
    advice;
  const names = { a: '原方案', b: '试验方案' };
  const policy = (key) => (key === 'a' ? state.baseline : state.trial);
  const k = () => state.kitchen;
  const options = (values, current) =>
    values
      .map(
        ([value, label]) =>
          `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`,
      )
      .join('');
  const choices = [
    ['fixed', '定时开锅'],
    ['threshold', '看余量开锅'],
    ['none', '不再补锅'],
  ];

  function drawControls() {
    for (const id of ['stock', 'capacity', 'lead']) $(id).value = k()[id];
    $('target').value = state.target;
    $('demand').innerHTML = k()
      .demand.map(
        (d, i) => `<label>${M.clock(i)}
      <input required type="number" min="0" max="60" step="1" data-demand="${i}" value="${d}" aria-label="${M.clock(i)} 需求份数"></label>`,
      )
      .join('');
    for (const key of ['a', 'b']) drawPolicy(key);
  }
  function drawPolicy(key) {
    const p = policy(key);
    const times = Array.from({ length: 6 - k().lead }, (_, i) => [i, M.clock(i)]);
    const prefix = names[key];
    const condition =
      p.kind === 'fixed'
        ? `<label>开锅时间<select aria-label="${prefix}开锅时间" data-prop="at">${options(times, p.at)}</select></label>`
        : `<label>余量 ≤<input aria-label="${prefix}余量触发线" type="number" data-prop="level" min="0" max="80" step="1" required value="${p.level}"></label>`;
    $(key + '-policy').innerHTML = `<div class="between">
      <h3><i class="chip ${key}">${key.toUpperCase()}</i>${prefix}</h3>
      <span id="${key}-ready"></span></div>
      <div class="policy-fields"><label>补锅方式<select aria-label="${prefix}补锅方式" data-prop="kind">${options(choices, p.kind)}</select></label>
      ${p.kind === 'none' ? '' : condition + `<label>补锅量<input aria-label="${prefix}补锅量" type="number" data-prop="batch" min="1" max="${k().capacity}" required step="1" value="${p.batch}"></label>`}</div>`;
  }
  function fitPolicies() {
    const changes = [];
    for (const key of ['a', 'b']) {
      const p = policy(key);
      if (p.kind !== 'none' && p.batch > k().capacity) {
        p.batch = k().capacity;
        changes.push(names[key] + '补锅量降至上限');
      }
      if (p.kind === 'fixed' && p.at > 5 - k().lead) {
        p.at = 5 - k().lead;
        changes.push(names[key] + '提前至最晚可开锅时刻');
      }
      drawPolicy(key);
    }
    return changes;
  }
  function showScores(A, B) {
    const diff = (before, after, unit) => {
      const delta = after - before;
      return delta === 0 ? '持平' : `${delta > 0 ? '多' : '少'} ${Math.abs(delta)} ${unit}`;
    };
    const scores = [
      [
        '满足率',
        M.percent(A.rate),
        M.percent(B.rate),
        A.rate === null
          ? '无需求'
          : A.served === B.served
            ? '持平'
            : `${B.served > A.served ? '提高' : '降低'} ${(Math.abs(B.rate - A.rate) * 100).toFixed(1)} 个百分点`,
        B.served - A.served,
      ],
      ['收档剩餐', A.left, B.left, diff(A.left, B.left, '份'), A.left - B.left],
      ['未满足需求', A.lost, B.lost, diff(A.lost, B.lost, '份'), A.lost - B.lost],
    ];
    $('scores').innerHTML = scores
      .map(
        ([label, left, right, change, amount]) => `<div class="metric">
      <div class="m-label">${label}${label === '满足率' ? '' : ' · 份'}</div>
      <div class="pair"><span>${left}</span><small>→</small><strong>${right}</strong></div>
      <div class="change ${amount > 0 ? 'better' : amount < 0 ? 'worse' : ''}">${change}</div></div>`,
      )
      .join('');
  }
  function plot(A, B) {
    const max = Math.max(1, ...A.rows.map((r) => r.close), ...B.rows.map((r) => r.close));
    function bar(r, key) {
      return `<span class="column ${key}" style="--fill:${(r.close * 100) / max}%"><span>${r.close}</span></span>`;
    }
    $('graph').innerHTML = A.rows
      .map((a, i) => {
        const b = B.rows[i];
        const loss = a.lost || b.lost;
        return `<button type="button" data-slot="${i}" class="tick" aria-label="查看 ${M.clock(i)} 明细" aria-pressed="${slot === i}">
        <span class="bar-space">${bar(a, 'a')}${bar(b, 'b')}</span>
        <span class="time">${M.clock(i)}</span>
        <span class="loss">${loss ? `缺 ${a.lost} / ${b.lost}` : '—'}</span>
      </button>`;
      })
      .join('');
    inspect(A, B);
  }
  function inspect(A, B) {
    const a = A.rows[slot],
      b = B.rows[slot];
    const note = (r, key) => {
      const event = r.delivered
        ? `出锅 ${r.delivered} 份，`
        : r.start
          ? `开锅 ${policy(key).batch} 份，`
          : '';
      return `<div><i class="chip ${key}">${key.toUpperCase()}</i>${event}售出 ${r.served} 份${r.lost ? '，缺 ' + r.lost + ' 份' : '，全部满足'}。</div>`;
    };
    $('inspector').innerHTML =
      `<div class="inspect-title">${M.clock(slot)} – ${M.clock(slot + 1)}<strong>需求 ${a.demand} 份</strong></div>
      <div class="inspect-facts">${note(a, 'a')}${note(b, 'b')}</div>`;
    [...$('graph').children].forEach((item, i) =>
      item.setAttribute('aria-pressed', String(slot === i)),
    );
  }
  function ledger(r, key) {
    return `<table><caption>${key.toUpperCase()} · ${names[key]}　${M.description(policy(key))}</caption>
    <thead><tr><th>开始</th><th>期初</th><th>出锅</th><th>开锅</th><th>需求</th><th>售出</th><th>缺餐</th><th>期末</th></tr></thead><tbody>
      ${r.rows.map((row) => `<tr><th>${M.clock(row.i)}</th><td>${row.open}</td><td>${row.delivered}</td><td>${row.start ? policy(key).batch : '—'}</td><td>${row.demand}</td><td>${row.served}</td><td>${row.lost}</td><td>${row.close}</td></tr>`).join('')}
    </tbody></table><p>可售 ${r.prepared} = 售出 ${r.served} + 剩餐 ${r.left}　·　需求 ${r.demand} = 售出 ${r.served} + 缺餐 ${r.lost}</p>`;
  }
  function stressTable(a, b, scenarios) {
    const cell = (r) =>
      `<td><span class="${M.meets(r, state.target) ? 'pass' : 'fail'}">${M.percent(r.rate)}${r.rate === null ? '' : M.meets(r, state.target) ? ' ✓' : ' ×'}</span><small>剩 ${r.left} · 缺 ${r.lost}</small></td>`;
    $('stress-table').innerHTML =
      `<table><thead><tr><th>客流情境</th><th>A · 原方案</th><th>B · 试验方案</th></tr></thead><tbody>${scenarios
        .map(
          (s, i) =>
            `<tr><th>${s.name}<small>合计 ${M.total(s.demand)} 份</small></th>${cell(a.runs[i])}${cell(b.runs[i])}</tr>`,
        )
        .join('')}</tbody></table>`;
    $('scenario-details').innerHTML = scenarios
      .map((s) => `<p><b>${s.name}</b>　${s.note}。逐段为 ${s.demand.join('、')} 份。</p>`)
      .join('');
    const { best, count, qualified } = M.search(k(), state.target);
    advice = best.policy;
    $('match').textContent = `${qualified} / ${count} 条达标`;
    $('proposal').innerHTML = `<h4>${M.description(advice)}</h4>
      <p>${best.passes ? '四种情境均达标。' : '<strong>没有策略全部达标。</strong>这条规则的最低满足率最高。'}</p>
      <div class="recommend-numbers"><div><span>最低满足率</span><b>${M.percent(best.worstRate)}</b></div>
      <div><span>最多剩餐</span><b>${best.peakLeft} 份</b></div></div>
      <p>当前客流下，预计剩 ${best.runs[0].left} 份，缺 ${best.runs[0].lost} 份。</p>`;
    const same = M.description(advice) === M.description(state.trial);
    $('apply').textContent = same ? '已用于试验方案' : '用作试验方案 ↑';
    $('apply').disabled = same;
  }
  function render(messages = []) {
    const firstInvalid = document.querySelector('.controls input:invalid');
    $('warning').textContent = firstInvalid
      ? '请填写范围内的整数，当前保留上一次有效推演。'
      : messages.join('，') + (messages.length ? '。' : '');
    $('download').disabled = !!firstInvalid;
    if (firstInvalid) {
      $('apply').disabled = true;
      return;
    }
    $('target-out').textContent = state.target + '%';
    $('total').textContent = '合计 ' + M.total(k().demand) + ' 份';
    Array.from($('presets').children).forEach((b, i) =>
      b.setAttribute('aria-pressed', String(M.presets[i].demand.join() === k().demand.join())),
    );
    const scenarios = M.stresses(k());
    const a = M.assess(k(), state.baseline, state.target, scenarios);
    const b = M.assess(k(), state.trial, state.target, scenarios);
    const A = a.runs[0],
      B = b.runs[0];
    for (const [key, r] of [
      ['a', A],
      ['b', B],
    ]) {
      $(key + '-ready').textContent =
        r.started === null
          ? policy(key).kind === 'none'
            ? '本场不补'
            : '截止前未触发'
          : `${M.clock(r.started)} 开锅 → ${M.clock(r.ready)} 出锅`;
    }
    showScores(A, B);
    plot(A, B);
    $('tables').innerHTML = ledger(A, 'a') + ledger(B, 'b');
    stressTable(a, b, scenarios);
  }
  $('presets').innerHTML = M.presets
    .map((s, i) => `<button type="button" data-preset="${i}">${s.name}</button>`)
    .join('');
  function setDemand(list) {
    k().demand = list.slice();
    document.querySelectorAll('[data-demand]').forEach((el, i) => (el.value = list[i]));
    slot = 4;
    render();
  }
  $('presets').onclick = (e) => {
    const button = e.target.closest('[data-preset]');
    if (button) setDemand(M.presets[button.dataset.preset].demand);
  };
  $('demand').oninput = (e) => {
    const el = e.target;
    if (el.validity.valid) k().demand[Number(el.dataset.demand)] = Number(el.value);
    render();
  };
  for (const id of ['stock', 'lead', 'capacity']) {
    $(id)[id === 'capacity' ? 'onchange' : 'oninput'] = () => {
      if (!$(id).validity.valid) return render();
      k()[id] = Number($(id).value);
      render(id === 'stock' ? [] : fitPolicies());
    };
  }
  $('capacity').oninput = () => {
    if (!$('capacity').validity.valid) render();
  };
  for (const key of ['a', 'b']) {
    $(key + '-policy').oninput = (e) => {
      const el = e.target;
      if (!el.validity.valid) return render();
      const p = policy(key);
      const prop = el.dataset.prop;
      if (prop === 'kind') {
        p.kind = el.value;
        p.at = Math.min(p.at ?? 2, 5 - k().lead);
        p.level = p.level ?? Math.min(12, k().stock);
        p.batch = Math.min(p.batch ?? 8, k().capacity);
        drawPolicy(key);
        $(key + '-policy')
          .querySelector('select')
          .focus();
      } else p[prop] = Number(el.value);
      render();
    };
  }
  $('graph').onclick = (e) => {
    const tick = e.target.closest('button[data-slot]');
    if (!tick || document.querySelector('.controls input:invalid')) return;
    slot = Number(tick.dataset.slot);
    inspect(M.run(k(), state.baseline), M.run(k(), state.trial));
  };
  $('target').oninput = () => {
    state.target = Number($('target').value);
    render();
  };
  $('apply').onclick = () => {
    state.trial = copy(advice);
    drawPolicy('b');
    render(['已将试算规则放入 B 方案']);
    $('board').focus({ preventScroll: true });
    $('board').scrollIntoView({ block: 'start' });
  };
  $('reset').onclick = () => {
    state = copy(M.initial);
    slot = 4;
    drawControls();
    render();
  };
  $('rules').onclick = () => $('rule-dialog').showModal();
  $('paste').onclick = () => {
    $('demand-line').value = k().demand.join(', ');
    $('parse-error').textContent = '';
    $('paste-dialog').showModal();
    $('demand-line').select();
  };
  $('close-paste').onclick = () => $('paste-dialog').close();
  $('paste-form').onsubmit = (e) => {
    e.preventDefault();
    try {
      setDemand(M.parseDemand($('demand-line').value));
      $('paste-dialog').close();
    } catch (err) {
      $('parse-error').textContent = err.message;
    }
  };
  $('download').onclick = () => {
    const csv = M.csv(k(), state.baseline, state.trial, state.target);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'DuskTray-四情境对比.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  drawControls();
  render();
})();
