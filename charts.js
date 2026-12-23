/* charts.js — small hand-drawn SVG charts. Every string that reaches markup is escaped. */
(function () {
  const K = window.K;
  const esc = K.esc;
  const C = (K.charts = {});

  const niceMax = (v) => {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  };

  // Drawn at the width the card gets, so 14px text really is 14px.
  const width = (full) => {
    const vw = document.documentElement.clientWidth;
    if (vw <= 860) return Math.max(260, vw - 66);
    const inner = Math.min(1120, vw - 48);
    return full ? inner - 50 : (inner - 24) / 2 - 50;
  };

  // Income (outlined) and spending (solid) per month; click a month to open it.
  C.bars = (series, selected, base) => {
    const W = width(), H = 240, L = 60, R = 4, T = 14, B = 30;
    const max = niceMax(Math.max(1, ...series.map((s) => Math.max(s.income, s.expense))));
    const iw = (W - L - R) / series.length;
    const y = (v) => T + (H - T - B) * (1 - v / max);
    let g = '';
    [0, 0.5, 1].forEach((f) => {
      const yy = y(max * f);
      g += `<line class="axis" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>`;
      g += `<text x="${L - 6}" y="${yy + 5}" text-anchor="end">${esc(K.short(max * f, base))}</text>`;
    });
    series.forEach((s, i) => {
      const x0 = L + i * iw;
      const bw = Math.min(22, iw * 0.3);
      const cx = x0 + iw / 2;
      if (s.month === selected) g += `<rect class="sel" x="${x0 + 2}" y="${T - 6}" width="${iw - 4}" height="${H - T - B + 6}" rx="6"/>`;
      const yi = y(s.income), ye = y(s.expense);
      g += `<rect class="inc" x="${cx - bw - 2}" y="${yi}" width="${bw}" height="${Math.max(0, H - B - yi)}" rx="2"/>`;
      g += `<rect class="exp" x="${cx + 2}" y="${ye}" width="${bw}" height="${Math.max(0, H - B - ye)}" rx="2"/>`;
      g += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${Number(s.month.slice(5))}月</text>`;
      g += `<rect class="hit" role="button" tabindex="0" data-act="month" data-month="${esc(s.month)}" data-tip="${esc(
        K.monthLabel(s.month) + '\n収入 ' + K.fmt(s.income, base) + '\n支出 ' + K.fmt(s.expense, base) + '\n差額 ' + K.fmt(s.income - s.expense, base, { plus: true })
      )}" aria-label="${esc(K.monthLabel(s.month) + 'を開く。収入 ' + K.fmt(s.income, base) + '、支出 ' + K.fmt(s.expense, base))}" x="${x0}" y="0" width="${iw}" height="${H}"/>`;
    });
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="group" aria-label="月ごとの収入と支出">${g}</svg></div>
      <div class="legend"><span><i class="inc"></i>収入</span><span><i class="exp"></i>支出</span></div>
      <details class="asdata"><summary>数字で見る</summary><table class="num"><thead><tr><th>月</th><th>収入</th><th>支出</th><th>差額</th></tr></thead><tbody>${series.map((s) => `<tr><th>${Number(s.month.slice(5))}月</th><td>${esc(K.fmt(s.income, base))}</td><td>${esc(K.fmt(s.expense, base))}</td><td>${esc(K.fmt(s.income - s.expense, base))}</td></tr>`).join('')}</tbody></table></details>`;
  };

  // Net worth trend: area + line, with the latest point emphasised.
  C.spark = (points, base, tall) => {
    const W = width(tall), H = tall ? 220 : 160, L = 8, R = 8, T = 18, B = 28;
    if (points.length < 2) return '<p class="muted small">推移は2か月分の記録がたまると表示されます。</p>';
    const vals = points.map((p) => p.value);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi === lo) { hi += 1; lo -= 1; }
    const padv = (hi - lo) * 0.15;
    lo -= padv; hi += padv;
    const x = (i) => L + ((W - L - R) * i) / (points.length - 1);
    const y = (v) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
    const line = points.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.value).toFixed(1)).join(' ');
    const area = line + ` L${x(points.length - 1)},${H - B} L${x(0)},${H - B} Z`;
    const last = points[points.length - 1];
    let g = `<line class="axis" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>`;
    g += `<path class="area" d="${area}"/><path class="ln" d="${line}"/>`;
    g += `<circle class="dot" cx="${x(points.length - 1)}" cy="${y(last.value)}" r="4.5"/>`;
    g += `<text x="${x(0)}" y="${H - 6}">${Number(points[0].month.slice(5))}月 ${esc(K.short(points[0].value, base))}</text>`;
    g += `<text x="${x(points.length - 1)}" y="${H - 6}" text-anchor="end">${Number(last.month.slice(5))}月 ${esc(K.short(last.value, base))}</text>`;
    const step = (W - L - R) / (points.length - 1);
    points.forEach((p, i) => { g += `<rect class="hit" style="cursor:default" data-tip="${esc(K.monthLabel(p.month) + '\n' + K.fmt(p.value, base))}" x="${x(i) - step / 2}" y="0" width="${step}" height="${H - B}"/>`; });
    return `<div class="chart spark"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="純資産の推移">${g}</svg></div>`;
  };

  // Where the month's money came from and where it went.
  // Node bars are split by the currency actually used (teal = đồng, amber = yen).
  C.flow = (s, base) => {
    const left = [], right = [];
    K.INC.forEach((c) => { if (s.inc[c.id] && s.inc[c.id].total > 0) left.push({ name: c.name, v: s.inc[c.id].total, parts: s.inc[c.id] }); });
    const exps = K.EXP.filter((c) => s.exp[c.id] && s.exp[c.id].total > 0)
      .map((c) => ({ name: c.name, v: s.exp[c.id].total, parts: s.exp[c.id] }))
      .sort((a, b) => b.v - a.v);
    const top = exps.slice(0, 6);
    const rest = exps.slice(6);
    if (rest.length) {
      const o = { name: 'ほか' + rest.length + '項目', v: 0, parts: { VND: 0, JPY: 0 } };
      rest.forEach((r) => { o.v += r.v; o.parts.VND += r.parts.VND; o.parts.JPY += r.parts.JPY; });
      top.push(o);
    }
    top.forEach((t) => right.push(t));
    if (s.net > 0) {
      const saved = Math.max(0, Math.min(s.net, s.savedIn - s.savedOut));
      if (saved > 0) right.push({ name: '貯金へ', v: saved, kind: 'save' });
      if (s.net - saved > 0) right.push({ name: '手元に残る', v: s.net - saved, kind: 'keep' });
    } else if (s.net < 0) {
      left.push({ name: '蓄えから', v: -s.net, kind: 'def' });
    }
    if (!left.length || !right.length) return '<p class="empty">この月の収入と支出を記録すると、お金の流れがここに表示されます。</p>';

    const W = width(true), NW = 12, GAP = 8, MINH = 40;
    const total = left.reduce((a, n) => a + n.v, 0);
    const maxN = Math.max(left.length, right.length);
    const H = Math.max(260, maxN * 50 + 10);
    const lay = (nodes) => {
      const avail = H - 8 - GAP * (nodes.length - 1);
      let hs = nodes.map((n) => Math.max(MINH, (n.v / total) * avail));
      const sum = hs.reduce((a, b) => a + b, 0);
      if (sum > avail) {
        const flex = hs.reduce((a, h) => a + (h - MINH), 0);
        const over = sum - avail;
        hs = hs.map((h) => (flex > 0 ? h - ((h - MINH) / flex) * over : h));
      }
      let yy = 4 + (avail - hs.reduce((a, b) => a + b, 0)) / 2;
      nodes.forEach((n, i) => { n.y = yy; n.h = hs[i]; yy += hs[i] + GAP; });
    };
    lay(left); lay(right);
    const TH = Math.min(H - 8, Math.max(...[left, right].map((ns) => ns.reduce((a, n) => a + n.h, 0))) * 0.82);
    const TY = (H - TH) / 2, TX = W / 2;
    const rib = (x0, a0, a1, x1, b0, b1, cls) => {
      const mx = (x0 + x1) / 2;
      return `<path class="rib ${cls || ''}" d="M${x0},${a0} C${mx},${a0} ${mx},${b0} ${x1},${b0} L${x1},${b1} C${mx},${b1} ${mx},${a1} ${x0},${a1} Z"/>`;
    };
    const node = (n, x) => {
      if (n.kind === 'def') return `<rect class="node def" x="${x}" y="${n.y}" width="${NW}" height="${n.h}" rx="2"/>`;
      if (!n.parts || !n.v) return `<rect class="node ${n.kind === 'save' || n.kind === 'keep' ? 'save' : ''}" x="${x}" y="${n.y}" width="${NW}" height="${n.h}" rx="2"/>`;
      const hv = (n.parts.VND / n.v) * n.h;
      return `<rect class="node VND" x="${x}" y="${n.y}" width="${NW}" height="${hv}"/><rect class="node JPY" x="${x}" y="${n.y + hv}" width="${NW}" height="${n.h - hv}"/>`;
    };
    let g = '';
    let ty = TY;
    left.forEach((n) => {
      const th = (n.v / total) * TH;
      g += rib(NW, n.y, n.y + n.h, TX - 3, ty, ty + th, n.kind === 'def' ? 'def' : '');
      ty += th;
    });
    ty = TY;
    right.forEach((n) => {
      const th = (n.v / total) * TH;
      g += rib(TX + 3, ty, ty + th, W - NW, n.y, n.y + n.h, n.kind === 'save' || n.kind === 'keep' ? 'save' : '');
      ty += th;
    });
    g += `<rect class="node" x="${TX - 3}" y="${TY}" width="6" height="${TH}" rx="2"/>`;
    left.forEach((n) => {
      g += node(n, 0);
      const cy = n.y + n.h / 2;
      g += `<text class="n" x="${NW + 8}" y="${cy - 2}">${esc(n.name)}</text><text class="a" x="${NW + 8}" y="${cy + 16}">${esc(K.fmt(n.v, base))}</text>`;
    });
    right.forEach((n) => {
      g += node(n, W - NW);
      const cy = n.y + n.h / 2;
      g += `<text class="n" x="${W - NW - 8}" y="${cy - 2}" text-anchor="end">${esc(n.name)}</text><text class="a" x="${W - NW - 8}" y="${cy + 16}" text-anchor="end">${esc(K.fmt(n.v, base))}</text>`;
    });
    return `<div class="chart flow"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="収入から支出と貯金への流れ">${g}</svg></div>
      <div class="legend"><span><i class="VND"></i>ドンで動いたお金</span><span><i class="JPY"></i>円で動いたお金</span></div>`;
  };
})();
