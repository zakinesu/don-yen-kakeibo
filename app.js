/* app.js — state, views, sheets and event wiring.
   Records (income / expense) stand on their own: an amount, a currency, a category.
   Assets are a separate list of balances the owner types in or reads from a balance screenshot. */
(function () {
  const K = window.K, store = K.store, esc = K.esc, C = K.charts, A = K.ai;
  const $ = (s, r) => (r || document).querySelector(s);
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('kk:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('kk:' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  };
  const ROUTES = ['home', 'add', 'list', 'assets', 'setup'];
  const S = {
    route: 'home', month: K.thisMonth(), baseLocal: null,
    draft: '', files: [], blobs: {}, shots: {}, uploaded: {}, pending: [], aiNote: '', busy: null,
    filter: { q: '', kind: '', cat: '' },
    sheet: null, setup: {},
  };

  // ---------- data access ----------
  const isDemo = () => (store.mode === 'db' || store.mode === 'local') && store.ready && !store.data.assets.length && !store.data.txs.length;
  // Opened as a plain web page: no Claude runtime, so AI needs the owner's own API key (direct.js).
  const plainSite = () => !window.claude;
  const isLoading = () => store.mode === 'loading' || (store.mode === 'db' && !store.ready && !store.data.assets.length && !store.data.txs.length);
  const D = () => (isDemo() ? K.demoData() : store.data);
  const rate = () => Number(D().settings.rate) || K.DEFAULT_RATE;
  const base = () => S.baseLocal || D().settings.base || 'JPY';
  const mode = () => (document.documentElement.getAttribute('data-mode') === 'dark' ? 'dark' : 'light');
  const liveAssets = (cur) => D().assets.filter((a) => !a.archived && (!cur || a.currency === cur));
  const group = (K.group = (n) => Math.round(n).toLocaleString('en-US'));
  const I = K.icon;
  const savePending = () => LS.set('pending', { pending: S.pending, note: S.aiNote });
  const firstMonth = () => {
    let m = K.thisMonth();
    D().txs.forEach((t) => { if (t.date.slice(0, 7) < m) m = t.date.slice(0, 7); });
    D().assets.forEach((a) => { for (const d in a.history || {}) if (d.slice(0, 7) < m) m = d.slice(0, 7); });
    return m;
  };
  const worth = () => {
    const b = base(), r = rate();
    const out = { total: 0, saving: 0, VND: 0, JPY: 0 };
    D().assets.forEach((a) => {
      const v = K.assetBalance(a);
      out[a.currency] += v;
      out.total += K.conv(v, a.currency, b, r);
      if (K.isSaving(a)) out.saving += K.conv(v, a.currency, b, r);
    });
    return out;
  };

  // ---------- tiny UI helpers ----------
  let toastTimer = null;
  function toast(msg) {
    if (!msg) return;
    const root = $('#toast-root');
    const done = /(保存|登録|更新|削除|コピー|消)しました|仕分けました/.test(msg);
    root.innerHTML = `<div class="toast" role="status">${I(done ? 'ok' : 'info')}<span></span></div>`;
    root.querySelector('span').textContent = msg;
    K.fx.toast(root.firstChild);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (root.innerHTML = ''), 5000);
  }
  const opt = (v, label, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(label)}</option>`;
  const curChip = (c) => `<span class="cur ${c}">${K.CUR[c].sym}</span>`;
  const big = (n, cur) => `${n < 0 && Math.round(Math.abs(n)) > 0 ? '−' : ''}<small>${K.CUR[cur].sym}</small><span data-count="${Math.round(Math.abs(n))}">${group(Math.abs(n))}</span>`;
  const h2 = (icon, text, right) => `<h2>${I(icon)}<span>${text}</span>${right ? `<span class="right">${right}</span>` : ''}</h2>`;
  const empty = (icon, text, action) => `<div class="empty">${I(icon)}<p>${text}</p>${action || ''}</div>`;
  const origParts = (o) => {
    const p = [];
    if (o.VND) p.push(K.fmt(o.VND, 'VND'));
    if (o.JPY) p.push(K.fmt(o.JPY, 'JPY'));
    return p.join(' ＋ ') || '記録なし';
  };

  function banners() {
    let h = '';
    if (store.error) h += '<div class="banner err">' + I('warn') + '<p>保存先との接続が切れました。ページを開き直してください。</p></div>';
    if (store.mode === 'memory') {
      h += `<div class="banner">${I('info')}<p><b>サンプル表示中</b>　${store.reason === 'local' ? 'このブラウザでは保存が使えないため、例を表示しています。ここでの変更は保存されません。' : '保存先につながらないため、例を表示しています。Claudeにサインインした状態で開き直してください。'}</p></div>`;
    } else if (isDemo()) {
      h += `<div class="banner">${I('info')}<p><b>サンプル表示中</b>　数字はすべて例です。最初の記録を入れると、あなたの家計簿に切り替わります。${store.mode === 'local' ? '記録はこのブラウザの中に保存されます。' : ''}</p></div>`;
    } else if (store.ready && !D().settings.rateAt) {
      h += `<div class="banner">${I('rate')}<p>為替レートは仮の値（¥1 = ₫${esc(rate())}）です。実際のレートに合わせてください。</p><a class="btn sm" href="#setup">レートを設定</a></div>`;
    }
    if (S.pending.length && S.route !== 'add') {
      h += `<div class="banner todo">${I('inbox')}<p>確認待ちの記録が <b>${S.pending.length}件</b> あります。</p><a class="btn sm" href="#add">確認する</a></div>`;
    }
    return h;
  }
  function loadingCard() {
    return `<div class="card empty"><div class="row" style="justify-content:center"><span class="spinner"></span><span>${store.slow ? '保存先に接続しています。もう少しお待ちください。' : '家計簿を読み込んでいます'}</span></div></div>`;
  }
  function monthbar(extra) {
    return `<div class="monthbar">
      <button class="iconbtn" data-act="prev-month" aria-label="前の月">${I('prev')}</button>
      <h1>${esc(K.monthLabel(S.month))}</h1>
      <button class="iconbtn" data-act="next-month" aria-label="次の月">${I('next')}</button>
      ${S.month !== K.thisMonth() ? '<button class="btn sm ghost" data-act="this-month">今月へ</button>' : ''}
      <span class="spacer"></span>${extra || ''}</div>`;
  }
  function txRow(t, b, r) {
    const a2 = t.currency !== b ? '≒ ' + K.fmt(K.conv(t.amount, t.currency, b, K.txRate(t, r)), b) : '';
    return `<button class="tx" data-act="edit-tx" data-id="${esc(t.id)}">
      <span class="tile ${t.kind === 'inc' ? 'in' : ''}">${I(t.category)}</span>
      <span class="grow"><span class="t1">${esc(t.memo || K.catName(t.category))}</span><span class="t2">${esc(K.catName(t.category) + (t.special ? '・特別な支出' : ''))}</span></span>
      <span><span class="a1 num ${t.kind === 'inc' ? 'in' : ''}">${esc(K.fmt(t.amount, t.currency))}</span><span class="a2 num">${esc(a2)}</span></span>
    </button>`;
  }

  // ---------- HOME ----------
  function budgetBlock(d, s, b, r) {
    const bud = d.settings.budget;
    if (!bud || !(bud.amount > 0)) {
      return empty('budget', '月の予算を決めると、1日にいくら使えるかがここに出ます。', '<a class="btn" href="#setup">予算を決める</a>');
    }
    const limit = K.conv(bud.amount, bud.currency, b, r);
    let special = 0;
    d.txs.forEach((t) => {
      if (t.kind === 'exp' && t.special && t.date.slice(0, 7) === S.month) special += K.conv(t.amount, t.currency, b, K.txRate(t, r));
    });
    const spent = s.expense - special, left = limit - spent;
    const isCur = S.month === K.thisMonth();
    const dim = K.daysIn(S.month), day = isCur ? Number(K.today().slice(8)) : dim;
    const forecast = isCur ? (spent / day) * dim : spent;
    const state = left < 0 || forecast > limit ? ['warn', '使いすぎのペース'] : forecast > limit * 0.9 ? ['', '目安どおり'] : ['ok', '余裕あり'];
    const pc = (v) => Math.max(0, Math.min(100, v * 100)).toFixed(1);
    const days = dim - day + 1;
    let h = `<div class="budget">
      <div class="row wrap"><span>${isCur ? '1日あたり、あと' : '残り'}</span><span class="pill ${state[0]}" style="margin-left:auto">${I(state[0] === 'warn' ? 'warn' : 'ok', 'xs')}${state[1]}</span></div>
      <div class="perday num">${esc(K.fmt(isCur ? Math.max(0, left) / days : left, b))}</div>
      <div class="track"><div class="fill ${left < 0 ? 'over' : ''}" data-grow style="width:${pc(spent / limit)}%"></div>${isCur ? `<div class="today" style="left:${pc(day / dim)}%"><b>今日</b></div>` : ''}</div>
      <dl class="kv num"><dt>つかった額</dt><dd>${esc(K.fmt(spent, b))}（${Math.round((spent / limit) * 100)}%）</dd><dt>予算</dt><dd>${esc(K.fmt(limit, b))}</dd><dt>残り${isCur ? '（あと' + days + '日）' : ''}</dt><dd class="${left < 0 ? 'neg' : ''}">${esc(K.fmt(left, b))}</dd>${isCur ? `<dt>月末の見込み</dt><dd>${esc(K.fmt(forecast, b))}</dd>` : ''}</dl>`;
    if (special > 0) h += `<p class="small muted num" style="margin:2px 0 0">特別な支出 ${esc(K.fmt(special, b))} は予算に含めていません</p>`;
    return h + '</div>';
  }
  function vHome() {
    if (isLoading()) return loadingCard();
    const d = D(), b = base(), r = rate(), cur = K.thisMonth();
    const s = K.monthStats(d.txs, S.month, b, r);
    const end = S.month > cur || S.month < K.addMonths(cur, -5) ? S.month : cur;
    const months = [];
    for (let i = 5; i >= 0; i--) months.push(K.addMonths(end, -i));
    const ser = K.series(d.txs, months, b, r);
    const fm = firstMonth();
    const nwMonths = [];
    for (let i = 11; i >= 0; i--) { const m = K.addMonths(cur, -i); if (m >= fm) nwMonths.push(m); }
    const w = worth();
    const cats = K.EXP.filter((c) => s.exp[c.id] && s.exp[c.id].total > 0).map((c) => ({ c, e: s.exp[c.id] })).sort((x, y) => y.e.total - x.e.total);
    const maxCat = cats.length ? cats[0].e.total : 1;
    const recent = d.txs.filter((t) => t.date.slice(0, 7) === S.month).slice(0, 6);
    const expTot = s.split.exp.VND + s.split.exp.JPY || 1;
    // Fair comparison: the running month is set against the same days of the month before.
    const pm = K.addMonths(S.month, -1), upTo = S.month === cur ? K.today().slice(8) : '31';
    const prev = K.monthStats(d.txs.filter((t) => t.date.slice(8) <= upTo), pm, b, r);
    const diff = s.expense - prev.expense, top = Math.max(s.income, s.expense, 1);
    const cmp = prev.expense > 0 && S.month <= cur ? `<p class="compare num">${I(diff > 0 ? 'out' : 'inn', 's')}<span>支出は${Number(pm.slice(5))}月${S.month === cur ? 'の同じ日まで' : ''}より <b>${esc(K.fmt(Math.abs(diff), b))} ${diff > 0 ? '多い' : '少ない'}</b></span></p>` : '';

    return `${banners()}${monthbar()}
    <div class="stack">
    <div class="quick">
      <a class="btn primary" href="#add">${I('camera')}写真・メモで記録</a>
      <button class="btn" data-act="new" data-kind="exp">${I('out')}支出</button>
      <button class="btn" data-act="new" data-kind="inc">${I('inn')}収入</button>
    </div>
    <div class="grid two">
      <section class="card net">
        ${h2('salary', Number(S.month.slice(5)) + '月の収支')}
        <div class="big num ${s.net < 0 ? 'neg' : ''}">${big(s.net, b)}</div>
        <div class="muted">${s.net < 0 ? '収入より多く使っています' : s.income > 0 ? '収入の ' + Math.round((s.net / s.income) * 100) + '% が残っています' : '収入 − 支出'}</div>
        <div class="inout">
          <div class="line"><span class="tile in">${I('inn')}</span><span class="k">収入</span><span class="v num">${esc(K.fmt(s.income, b))}</span><span class="o"><span class="bar in" data-grow style="display:block;width:${((s.income / top) * 100).toFixed(1)}%"></span><span class="num">${esc(origParts(s.orig.inc))}</span></span></div>
          <div class="line"><span class="tile">${I('out')}</span><span class="k">支出</span><span class="v num">${esc(K.fmt(s.expense, b))}</span><span class="o"><span class="bar out" data-grow style="display:block;width:${((s.expense / top) * 100).toFixed(1)}%"></span><span class="num">${esc(origParts(s.orig.exp))}</span></span></div>
        </div>
        ${cmp}
      </section>
      <section class="card">${h2('budget', '今月つかえるお金')}${budgetBlock(d, s, b, r)}</section>
    </div>
    <div class="grid two">
      <section class="card">${h2('pie', '支出の内訳')}
        ${cats.length ? `<div class="catlist">${cats.map(({ c, e }) => `
          <button class="catrow" data-act="cat" data-cat="${c.id}"><span class="tile">${I(c.id)}</span><span class="name">${esc(c.name)}</span><span class="amt num">${esc(K.fmt(e.total, b))}</span>
          <span class="barcell"><span class="splitbar" data-grow style="width:${Math.max(2, (e.total / maxCat) * 100).toFixed(1)}%">${e.VND > 0 ? `<i class="VND" style="width:${((e.VND / e.total) * 100).toFixed(1)}%"></i>` : ''}${e.JPY > 0 ? `<i class="JPY" style="width:${((e.JPY / e.total) * 100).toFixed(1)}%"></i>` : ''}</span></span>
          <span class="pct num">${Math.round((e.total / s.expense) * 100)}%</span>${I('next', 's')}</button>`).join('')}</div>
        <div class="legend" style="margin-top:20px"><span><i class="VND"></i>ドン払い <b class="num">${esc(K.fmt(s.orig.exp.VND, 'VND'))}</b>（${Math.round((s.split.exp.VND / expTot) * 100)}%）</span><span><i class="JPY"></i>円払い <b class="num">${esc(K.fmt(s.orig.exp.JPY, 'JPY'))}</b>（${Math.round((s.split.exp.JPY / expTot) * 100)}%）</span></div>` : empty('pie', 'この月の支出はまだありません。')}
      </section>
      <section class="card">${h2('list', 'この月の記録', '<a href="#list">すべて見る</a>')}
        ${recent.length ? `<div class="txlist">${recent.map((t) => txRow(t, b, r)).join('')}</div>` : empty('list', 'この月の記録はまだありません。レシートの写真か、ひとことメモから始められます。')}
      </section>
    </div>
    <section class="card">${h2('flow', 'お金の流れ', esc(K.monthLabel(S.month)))}${C.flow(s, b)}</section>
    <div class="grid even">
      <section class="card">${h2('bars', '月ごとの収入と支出')}${C.bars(ser, S.month, b)}</section>
      <section class="card">${h2('assets', '資産の合計', '<a href="#assets">資産を見る</a>')}
        ${d.assets.length ? `<div class="num" style="font-size:28px;font-weight:700">${esc(K.fmt(w.total, b))}</div>
        <div class="legend" style="margin:4px 0 12px"><span><i class="VND"></i><span class="num">${esc(K.fmt(w.VND, 'VND'))}</span></span><span><i class="JPY"></i><span class="num">${esc(K.fmt(w.JPY, 'JPY'))}</span></span><span>うち貯金・投資 <span class="num">${esc(K.fmt(w.saving, b))}</span></span></div>
        ${C.spark(K.netWorthSeries(d.assets, nwMonths, b, r), b)}
        <p class="small muted" style="margin:8px 0 0">登録した残高の合計です。今のレート（¥1 = ₫${esc(r)}）で換算しています。</p>` : empty('assets', '現金・預金・貯金の残高を登録すると、合計と推移がここに出ます。', '<a class="btn" href="#assets">資産を登録する</a>')}
      </section>
    </div>
    </div>`;
  }

  // ---------- ADD ----------
  const DOC_LABEL = { receipt: 'レシート', transfer: '振込・決済', balance: '残高画面', payslip: '給与明細', statement: '取引明細', note: 'メモ', unknown: '不明', quick: 'メモ' };
  const balDiff = (p) => {
    const a = D().assets.find((x) => x.id === p.asset);
    const q = K.parseAmount(p.amountRaw);
    if (!a || !q) return '—';
    return K.fmt(q.amount - K.assetBalance(a), p.currency, { plus: true });
  };
  const DOC_ICON = { receipt: 'list', transfer: 'rate', balance: 'assets', payslip: 'salary', statement: 'csv' };
  // The photo stays next to what was read from it, while this page is open.
  const shot = (p) => {
    const blob = p.fileId && S.blobs[p.fileId];
    if (!blob) return '';
    const u = S.shots[p.fileId] || (S.shots[p.fileId] = URL.createObjectURL(blob));
    return `<a class="shot" href="${esc(u)}" target="_blank" rel="noopener" aria-label="元の写真を大きく見る"><img src="${esc(u)}" alt="読み取った写真"></a>`;
  };
  function pendCard(p) {
    const id = 'p-' + p.pid;
    const head = `<div class="head"><span class="pill">${I(DOC_ICON[p.doc] || 'edit', 'xs')}${esc(DOC_LABEL[p.doc] || 'メモ')}</span>${(p.flags || []).map((f) => `<span class="pill warn">${I('warn', 'xs')}${esc(f)}</span>`).join('')}</div>`;
    if (p.type === 'bal') {
      const list = liveAssets(p.currency);
      const a = list.find((x) => x.id === p.asset);
      const isNew = p.asset === '__new';
      return `<div class="review" data-ctx="pend:${esc(p.pid)}">${head}
        <div class="title">${esc(p.label || '残高')}</div>
        <div class="body">${shot(p)}<div class="mini">
          <div class="field"><label for="${id}-asset">どの資産？</label><select class="input" id="${id}-asset" data-f="asset">${opt('', '選んでください', p.asset || '')}${list.map((x) => opt(x.id, x.name, p.asset)).join('')}${opt('__new', '＋ 新しい資産として追加', p.asset)}</select></div>
          <div class="field"><label for="${id}-amountRaw">画面の残高（${K.CUR[p.currency].sym}）</label><input class="input num" id="${id}-amountRaw" data-f="amountRaw" inputmode="decimal" value="${esc(p.amountRaw)}"></div>
          ${isNew ? `<div class="field"><label for="${id}-name">名前</label><input class="input" id="${id}-name" data-f="name" value="${esc(p.name || '')}"></div>
          <div class="field"><label for="${id}-atype">種類</label><select class="input" id="${id}-atype" data-f="atype">${K.ASSET_TYPES.map((t) => opt(t.id, t.name, p.atype || 'bank')).join('')}</select></div>`
          : `<div class="field"><span class="lab">登録してある残高</span><div class="num" style="padding:12px 0;font-weight:700">${a ? esc(K.fmt(K.assetBalance(a), p.currency)) : '—'}</div></div>
          <div class="field"><span class="lab">差額</span><div class="num" id="${id}-diff" style="padding:12px 0;font-weight:700">${esc(balDiff(p))}</div></div>`}
        </div></div>
        <div class="foot"><button class="btn ghost" data-act="p-drop" data-pid="${esc(p.pid)}">破棄</button><button class="btn primary" data-act="p-save" data-pid="${esc(p.pid)}">${isNew ? '資産に追加' : 'この残高に更新'}</button></div></div>`;
    }
    const cats = p.kind === 'inc' ? K.INC : K.EXP;
    return `<div class="review ${(p.flags || []).length ? 'flag' : ''}" data-ctx="pend:${esc(p.pid)}">${head}
      <div class="body">${shot(p)}<div class="mini">
        <div class="field"><label for="${id}-kind">種類</label><select class="input" id="${id}-kind" data-f="kind">${opt('exp', '支出', p.kind)}${opt('inc', '収入', p.kind)}</select></div>
        <div class="field"><label for="${id}-date">日付</label><input class="input" type="date" id="${id}-date" data-f="date" value="${esc(p.date)}"></div>
        <div class="field"><label for="${id}-amountRaw">金額</label><input class="input num" id="${id}-amountRaw" data-f="amountRaw" inputmode="decimal" value="${esc(p.amountRaw)}"></div>
        <div class="field"><label for="${id}-currency">通貨</label><select class="input" id="${id}-currency" data-f="currency">${opt('VND', '₫ ドン', p.currency)}${opt('JPY', '¥ 円', p.currency)}</select></div>
        <div class="field" style="grid-column:span 2"><label for="${id}-category">カテゴリ</label><select class="input" id="${id}-category" data-f="category">${cats.map((c) => opt(c.id, c.name, p.category)).join('')}</select></div>
        <div class="field" style="grid-column:span 2"><label for="${id}-memo">メモ（店名など）</label><input class="input" id="${id}-memo" data-f="memo" value="${esc(p.memo || '')}"></div>
      </div></div>
      <div class="foot"><button class="btn ghost" data-act="p-drop" data-pid="${esc(p.pid)}">破棄</button><button class="btn primary" data-act="p-save" data-pid="${esc(p.pid)}">${I('check')}登録</button></div></div>`;
  }
  // Own API key: only on the plain site.
  function keyCard(compact) {
    const has = A.hasKey();
    return `<section class="card stack" data-ctx="setup">
      ${h2('key', '写真のAI読み取り', has ? '<span class="pill ok">' + I('ok', 'xs') + '使えます</span>' : '')}
      ${has ? '' : '<p class="small muted" style="margin:0">このサイトで写真を読み取るには、あなたのClaude APIキーが必要です。<a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">Claude Console</a>で作って、ここに貼り付けてください（最初の1回だけ）。利用料はClaude Console側にかかります。</p>'}
      <div class="field"><label for="set-aikey">APIキー</label><div class="row"><input class="input grow" type="password" id="set-aikey" data-f="aikey" autocomplete="off" spellcheck="false" placeholder="${has ? '登録済み（入れ直すときだけ入力）' : 'sk-ant-…'}"><button class="btn primary" data-act="save-key">保存</button></div></div>
      ${compact ? '' : `<div class="field"><label for="set-aimodel">使うAI</label><select class="input" id="set-aimodel" data-f="aimodel">${A.MODELS.map((x) => opt(x.id, x.name, A.model())).join('')}</select></div>`}
      ${has ? '<div><button class="btn sm danger" data-act="drop-key">APIキーをこの端末から消す</button></div>' : ''}
      <p class="small muted" style="margin:0">キーはこのブラウザの中にだけ保存し、写真と一緒にAnthropicのAPIへ直接送ります。共用の端末では登録しないでください。Consoleで利用額の上限を決めておくと安心です。</p>
    </section>`;
  }
  function vAdd() {
    const busy = S.busy;
    const thumbs = S.files.length
      ? `<div class="thumbs">${S.files.map((f) => `<div class="thumb"><img src="${esc(f.url)}" alt="添付した画像"><button data-act="rm-file" data-id="${esc(f.id)}" aria-label="この画像を外す">${I('close', 'xs')}</button></div>`).join('')}</div>`
      : '';
    const n = S.pending.length;
    const plain = plainSite();
    const step = n ? 2 : 1;
    return `${banners()}<div class="monthbar"><h1 class="page">記録する</h1></div>
    <div class="stack">
      <ol class="steps"><li ${step === 1 ? 'aria-current="step"' : ''}>${I('camera', 's')}写真かメモを入れる</li><li ${step === 2 ? 'aria-current="step"' : ''}>${I('edit', 's')}内容を確認する</li><li>${I('ok', 's')}登録する</li></ol>
      ${plain && !A.ready() ? keyCard(true) : ''}
      <div class="drop" id="drop" data-ctx="draft">
        <div class="photo">
          ${I('scan')}
          <h2>写真からAIが記入</h2>
          <p class="muted">レシート、残高の画面、給与明細、振込完了の画面。日付・金額・通貨・カテゴリ・店名を読み取ります。</p>
          ${busy ? `<p class="row" role="status"><span class="spinner"></span><b>読み取り中 ${busy.i}/${busy.n}</b></p>` : `<div class="acts">
            <button class="btn primary only-touch" data-act="pick-camera">${I('camera')}カメラで撮る</button>
            <button class="btn only-touch" data-act="pick-files">${I('photos')}写真を選ぶ</button>
            <button class="btn primary only-mouse" data-act="pick-files">${I('photos')}写真を選ぶ</button></div>
          <p class="small muted only-mouse">ここに貼り付け（⌘V / Ctrl+V）、またはドラッグでも入れられます。一度に8枚まで。</p>`}
        </div>
        ${thumbs}
        <div class="field"><label for="draft">写真がないときは、ひとことメモ</label><span class="small muted">1行に1件ずつ。店や内容と金額を書くと、カテゴリに分けます。</span>
        <textarea class="input" id="draft" data-f="text" rows="3" placeholder="cafe 45k&#10;ランチ 12万ドン&#10;給料 4500万">${esc(S.draft)}</textarea></div>
        <div class="row wrap"><span class="grow"></span>
          <button class="btn" data-act="analyze" ${busy ? 'disabled' : ''}>${S.files.length ? '写真を読み取る' : 'メモを仕分ける'}</button>
        </div>
      </div>
      <div class="row wrap"><span>自分で入力する</span>
        <button class="btn" data-act="new" data-kind="exp">${I('out')}支出</button>
        <button class="btn" data-act="new" data-kind="inc">${I('inn')}収入</button>
      </div>
      <section>
        <div class="sect-h">${I('inbox')}確認待ち ${n ? n + '件' : ''}${n > 1 ? '<span class="right"><button class="btn sm" data-act="p-save-all">すべて登録</button></span>' : ''}</div>
        ${S.aiNote ? `<p class="small muted" style="margin:0 0 10px">${esc(S.aiNote)}</p>` : ''}
        ${n ? `<div class="stack">${S.pending.map(pendCard).join('')}</div>` : '<div class="card">' + empty('inbox', '読み取った内容はここに並びます。確認して「登録」を押すまで、家計簿には入りません。') + '</div>'}
      </section>
    </div>`;
  }

  // ---------- LIST ----------
  function listBody() {
    const d = D(), b = base(), r = rate(), f = S.filter;
    let txs = d.txs.filter((t) => t.date.slice(0, 7) === S.month);
    if (f.kind) txs = txs.filter((t) => t.kind === f.kind);
    if (f.cat) txs = txs.filter((t) => t.category === f.cat);
    if (f.q) {
      const q = f.q.toLowerCase();
      txs = txs.filter((t) => ((t.memo || '') + ' ' + K.catName(t.category)).toLowerCase().includes(q));
    }
    S.shown = txs;
    const cond = [f.q && ['q', '「' + f.q + '」'], f.cat && ['cat', K.catName(f.cat)], f.kind && ['kind', f.kind === 'inc' ? '収入だけ' : '支出だけ']].filter(Boolean);
    const active = cond.length ? `<div class="active">${cond.map(([k, v]) => `<button class="btn sm" data-act="unfilter" data-key="${k}" aria-label="${esc(v)}の条件を外す">${esc(v)}${I('close', 'xs')}</button>`).join('')}</div>` : '';
    if (!txs.length) return active + (cond.length ? empty('search', '条件に合う記録がありません。', '<button class="btn" data-act="unfilter">' + I('clear') + '条件をすべて外す</button>') : empty('list', 'この月の記録はまだありません。', '<a class="btn primary" href="#add">記録する</a>'));
    let inc = 0, exp = 0, h = '', day = '';
    const daySum = {};
    txs.forEach((t) => {
      const v = K.conv(t.amount, t.currency, b, K.txRate(t, r));
      if (t.kind === 'inc') inc += v;
      else { exp += v; daySum[t.date] = (daySum[t.date] || 0) + v; }
    });
    txs.forEach((t) => {
      if (t.date !== day) {
        day = t.date;
        h += `<div class="daysep"><span>${esc(K.dayLabel(day))}</span><span class="right num">${daySum[day] ? '支出 ' + esc(K.fmt(daySum[day], b)) : ''}</span></div>`;
      }
      h += txRow(t, b, r);
    });
    return active + `<p class="num" style="margin:0" role="status">${txs.length}件　収入 ${esc(K.fmt(inc, b))}　支出 ${esc(K.fmt(exp, b))}</p><div class="txlist" id="txlist">${h}</div>`;
  }
  function vList() {
    if (isLoading()) return loadingCard();
    const f = S.filter;
    return `${banners()}${monthbar('<button class="btn sm" data-act="csv">' + I('csv', 's') + 'CSVで書き出す</button>')}
    <section class="card">
      <div class="filters" data-ctx="filter">
        <div class="find">${I('search')}<input class="input" id="f-q" data-f="q" type="search" placeholder="メモ・カテゴリで探す" aria-label="検索" value="${esc(f.q)}"></div>
        <div class="seg" role="group" aria-label="種類">${[['', 'すべて'], ['exp', '支出'], ['inc', '収入']].map(([v, l]) => `<button data-act="f-kind" data-kind="${v}" aria-pressed="${(f.kind || '') === v}">${l}</button>`).join('')}</div>
        <select class="input" id="f-cat" data-f="cat" aria-label="カテゴリ">${opt('', 'すべてのカテゴリ', f.cat)}${K.EXP.concat(K.INC).map((c) => opt(c.id, c.name, f.cat)).join('')}</select>
      </div>
      <div id="listbody">${listBody()}</div>
    </section>`;
  }

  // ---------- ASSETS ----------
  function vAssets() {
    if (isLoading()) return loadingCard();
    const d = D(), b = base(), r = rate(), cur = K.thisMonth(), w = worth();
    const fm = firstMonth();
    const months = [];
    for (let i = 11; i >= 0; i--) { const m = K.addMonths(cur, -i); if (m >= fm) months.push(m); }
    const groups = K.ASSET_TYPES.map((t) => ({ t, list: d.assets.filter((a) => a.type === t.id) })).filter((g) => g.list.length);
    const row = (a) => {
      const v = K.assetBalance(a);
      return `<div class="acct"><span class="tile ${a.currency}">${I(a.type)}</span>
        <div><div class="n">${esc(a.name)}</div><div class="small muted">${K.CUR[a.currency].name}${a.updatedOn ? '・' + esc(K.dayLabel(a.updatedOn)) + 'に更新' : ''}</div></div>
        <div><div class="b num ${v < 0 ? 'neg' : ''}">${esc(K.fmt(v, a.currency))}</div>${a.currency !== b ? `<div class="c num">≒ ${esc(K.fmt(K.conv(v, a.currency, b, r), b))}</div>` : ''}</div>
        <div class="acts"><button class="btn sm" data-act="bal-open" data-id="${esc(a.id)}">残高を更新</button><button class="btn sm ghost" data-act="asset-edit" data-id="${esc(a.id)}">編集</button></div></div>`;
    };
    return `${banners()}<div class="monthbar"><h1 class="page">資産</h1><span class="spacer"></span><button class="btn primary" data-act="asset-new">${I('add')}資産を追加</button></div>
    <div class="stack">
      <div class="totals">
        <div class="card">${h2('assets', '資産の合計')}<div class="v num">${esc(K.fmt(w.total, b))}</div><div class="small muted num">うち貯金・投資 ${esc(K.fmt(w.saving, b))}</div></div>
        <div class="card"><h2>${curChip('VND')} ドンで持っている額</h2><div class="v num">${esc(K.fmt(w.VND, 'VND'))}</div><div class="small muted num">≒ ${esc(K.fmt(K.conv(w.VND, 'VND', 'JPY', r), 'JPY'))}</div></div>
        <div class="card"><h2>${curChip('JPY')} 円で持っている額</h2><div class="v num">${esc(K.fmt(w.JPY, 'JPY'))}</div><div class="small muted num">≒ ${esc(K.fmt(K.conv(w.JPY, 'JPY', 'VND', r), 'VND'))}</div></div>
      </div>
      <p class="small muted" style="margin:0">残高は自分で更新します。銀行アプリなどの残高画面を「記録する」に入れると、読み取った金額で更新できます。日々の収入と支出の記録では、ここの残高は変わりません。</p>
      ${d.assets.length ? `<section class="card">${h2('trend', '合計の推移', '今のレート ¥1 = ₫' + esc(r) + ' で換算')}${C.spark(K.netWorthSeries(d.assets, months, b, r), b, true)}</section>` : ''}
      ${groups.map((g) => `<section class="card">${h2(g.t.id, esc(g.t.name))}${g.list.map(row).join('')}</section>`).join('') || '<div class="card">' + empty('assets', 'まだ登録がありません。「資産を追加」から、財布の現金、預金、貯金などの残高を入れてください。') + '</div>'}
    </div>`;
  }

  // ---------- SETUP ----------
  function vSetup() {
    if (isLoading()) return loadingCard();
    const d = D(), st = d.settings, r = rate(), b = base(), m = mode();
    const rules = Object.entries(d.rules || {});
    const bud = st.budget || {};
    return `${banners()}<div class="monthbar"><h1 class="page">設定</h1></div>
    <div class="grid even" data-ctx="setup">
      <section class="card stack">
        ${h2('rate', '為替レート')}
        <div class="num" style="font-size:28px;font-weight:700">¥1 = ₫${esc(r)}</div>
        <div class="small muted num">₫1,000,000 ≒ ${esc(K.fmt(1000000 / r, 'JPY'))}　／　¥10,000 ≒ ${esc(K.fmt(10000 * r, 'VND'))}</div>
        <div class="field"><label for="set-rate">1円あたりのドン</label>
          <div class="row"><input class="input num" id="set-rate" data-f="rate" inputmode="decimal" value="${esc(S.setup.rate != null ? S.setup.rate : r)}"><button class="btn" data-act="save-rate">保存</button></div></div>
        <div class="row wrap">${plainSite() && !A.ready() ? '' : `<button class="btn sm" data-act="fetch-rate" ${S.rateBusy ? 'disabled' : ''}>${S.rateBusy ? '<span class="spinner"></span>調べています' : 'いまのレートをAIに調べてもらう'}</button>`}
          <span class="small muted">${st.rateAt ? esc(st.rateAt) + ' 時点' : 'まだ設定していません'}${st.rateSource && /^https:\/\//.test(st.rateSource) ? ` ・<a href="${esc(st.rateSource)}" target="_blank" rel="noopener">出典</a>` : ''}</span></div>
        <p class="small muted" style="margin:0">新しい記録にはこのレートが保存されます。過去の記録は、記録した日のレートのまま変わりません。</p>
      </section>
      <section class="card stack">
        ${h2('palette', '画面の色')}
        <div><div class="seg" role="group" aria-label="画面の色"><button data-act="mode" data-mode="light" aria-pressed="${m === 'light'}">ライト（白）</button><button data-act="mode" data-mode="dark" aria-pressed="${m === 'dark'}">ダーク</button></div></div>
        ${h2('rate', '合計を表示する通貨')}
        <div><div class="seg" role="group" aria-label="合計を表示する通貨"><button data-act="base" data-cur="JPY" aria-pressed="${b === 'JPY'}">¥ 円</button><button data-act="base" data-cur="VND" aria-pressed="${b === 'VND'}">₫ ドン</button></div></div>
        <p class="small muted" style="margin:0">明細はいつも払った通貨のまま表示します。合計とグラフだけを、選んだ通貨に換算します。</p>
        ${h2('budget', '月の予算')}
        <div class="row"><input class="input num grow" id="set-budget" data-f="budget" inputmode="decimal" placeholder="例 3000万" value="${esc(S.setup.budget != null ? S.setup.budget : bud.amount ? group(bud.amount) : '')}">
          <select class="input" id="set-budget-cur" data-f="budgetCur" style="width:auto" aria-label="予算の通貨">${opt('VND', '₫', S.setup.budgetCur || bud.currency || 'VND')}${opt('JPY', '¥', S.setup.budgetCur || bud.currency || 'VND')}</select>
          <button class="btn" data-act="save-budget">保存</button></div>
        <p class="small muted" style="margin:0">「特別な支出」に印をつけた記録（一時帰国の航空券など）は、予算の計算から外れます。</p>
      </section>
      ${plainSite() ? keyCard(false) : ''}
      <section class="card">
        ${h2('category', '覚えた仕分け')}
        ${rules.length ? `<div class="rules-list">${rules.map(([k, v]) => `<div class="r"><span class="grow">${esc(k)}</span><span class="pill">${esc(K.catName(v))}</span><button class="btn sm ghost" data-act="rule-del" data-key="${esc(k)}" aria-label="${esc(k)}の仕分けを忘れる">忘れる</button></div>`).join('')}</div>` : '<p class="muted small" style="margin:0">記録を登録すると、店名とカテゴリの組み合わせを覚えます。次に同じ店が出てきたとき、同じカテゴリに仕分けます。</p>'}
      </section>
      <section class="card stack">
        ${h2('data', 'データ')}
        <dl class="kv"><dt>記録</dt><dd class="num">${d.txs.length}件</dd><dt>資産</dt><dd class="num">${d.assets.length}件</dd></dl>
        <div><button class="btn sm" data-act="csv">すべての記録をCSVで書き出す</button></div>
        <p class="small muted" style="margin:0">${store.mode === 'local'
          ? '記録はこのブラウザの中（この端末）にだけ保存されます。外に送るのは、AIに読み取りを頼んだ写真と文章、資産の名前の一覧、覚えた仕分けだけです。写真そのものは保存しません。別の端末や別のブラウザからは見えません。ブラウザの閲覧データを消すと記録も消えるので、ときどきCSVで書き出しておくと安心です。銀行やカードとは連携しません。'
          : '記録はこのページ専用の保存領域に入り、ページの持ち主だけが読み書きできる設定です。銀行やカードとは連携しません。画像と文章の読み取りにはClaudeを使い、添付したレシート画像は記録と一緒に保存されます。'}</p>
      </section>
    </div>`;
  }

  // ---------- render ----------
  const VIEWS = { home: vHome, add: vAdd, list: vList, assets: vAssets, setup: vSetup };
  let rendered = null;
  function render(force) {
    document.querySelectorAll('[data-nav]').forEach((a) => {
      if (a.dataset.nav === S.route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.querySelectorAll('[data-badge]').forEach((el) => { el.hidden = !S.pending.length; el.textContent = S.pending.length; });
    document.querySelectorAll('#topseg button').forEach((bt) => bt.setAttribute('aria-pressed', String(bt.dataset.cur === base())));
    const mb = $('#mode-btn');
    if (mb) mb.setAttribute('aria-label', mode() === 'dark' ? 'ライト（白）に切り替え' : 'ダークに切り替え');
    const view = $('#view');
    const el = document.activeElement;
    if (!force && rendered === S.route && el && view.contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if (S.route === 'setup' && rendered !== 'setup') S.setup = {};
    view.innerHTML = VIEWS[S.route]();
    rendered = S.route;
    if (S.move != null && !isLoading()) { K.fx.screen(view, S.move); S.move = null; }
  }
  function go() {
    const h = location.hash.replace('#', '');
    S.route = ROUTES.includes(h) ? h : 'home';
    S.move = 0;
    render(true);
    window.scrollTo(0, 0);
  }

  // ---------- sheets ----------
  function renderSheet(keep) {
    const root = $('#sheet-root');
    if (!S.sheet) { root.innerHTML = ''; document.body.style.overflow = ''; return; }
    const wasOpen = !!root.firstElementChild;
    let focus = null;
    const el = document.activeElement;
    if (keep && el && root.contains(el) && el.id) focus = { id: el.id, s: el.selectionStart, e: el.selectionEnd };
    root.innerHTML = `<div class="scrim" data-act="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" data-ctx="sheet">${SHEETS[S.sheet.type]()}</div></div>`;
    document.body.style.overflow = 'hidden';
    if (!wasOpen) K.fx.sheet(root.firstElementChild);
    if (focus) {
      const n = document.getElementById(focus.id);
      if (n) { n.focus(); try { n.setSelectionRange(focus.s, focus.e); } catch (e) { /* not a text field */ } }
    }
  }
  const closeSheet = () => { S.sheet = null; renderSheet(); };
  const sheetHead = (title) => `<h2 id="sheet-title">${esc(title)}<button class="iconbtn x" data-act="sheet-close" aria-label="閉じる">${I('close')}</button></h2>`;

  function txHint(f) {
    const p = K.parseAmount(f.amountRaw);
    if (!p || !(p.amount > 0)) return '45k、1tr2、12万、1.250.000 のように書けます';
    const r = Number(f.rate) || rate();
    return `${K.fmt(p.amount, f.currency)} ≒ ${K.fmt(K.conv(p.amount, f.currency, K.other(f.currency), r), K.other(f.currency))}（¥1 = ₫${r}）`;
  }
  function sheetTx() {
    const f = S.sheet.f, orig = S.sheet.orig;
    const cats = f.kind === 'inc' ? K.INC : K.EXP;
    return `${sheetHead(orig ? '記録を編集' : '記録する')}
      <div><div class="seg" role="group" aria-label="種類"><button data-act="sheet-kind" data-kind="exp" aria-pressed="${f.kind === 'exp'}">支出</button><button data-act="sheet-kind" data-kind="inc" aria-pressed="${f.kind === 'inc'}">収入</button></div></div>
      <div class="field"><label for="s-amountRaw">金額</label>
        <div class="amount-row"><input class="input num" id="s-amountRaw" data-f="amountRaw" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(f.amountRaw)}">
        <div class="seg" id="sheet-cur" role="group" aria-label="通貨"><button data-act="sheet-cur" data-cur="VND" aria-pressed="${f.currency === 'VND'}">₫</button><button data-act="sheet-cur" data-cur="JPY" aria-pressed="${f.currency === 'JPY'}">¥</button></div></div>
        <div class="hint num" id="sheet-hint">${esc(txHint(f))}</div></div>
      <div class="field"><span class="lab">カテゴリ</span><div class="chips" id="sheet-cats">${cats.map((c) => `<button class="chip" data-act="sheet-cat" data-cat="${c.id}" aria-pressed="${f.category === c.id}">${I(c.id, 's')}${esc(c.name)}</button>`).join('')}</div></div>
      <div class="formgrid">
        <div class="field"><label for="s-date">日付</label><input class="input" type="date" id="s-date" data-f="date" value="${esc(f.date)}"></div>
        <div class="field"><label for="s-rate">換算レート（1円あたりのドン）</label><input class="input num" id="s-rate" data-f="rate" inputmode="decimal" value="${esc(f.rate)}"></div>
      </div>
      <div class="field"><label for="s-memo">メモ（店名など）</label><input class="input" id="s-memo" data-f="memo" value="${esc(f.memo)}" placeholder="例 Grab、スーパー、家賃"></div>
      ${f.kind === 'exp' ? `<label class="row" for="s-special"><input type="checkbox" id="s-special" data-f="special" ${f.special ? 'checked' : ''}> 特別な支出（月の予算に含めない）</label>` : ''}
      ${f.image ? `<a class="small" href="/_blob/${esc(f.image)}" target="_blank" rel="noopener">添付したレシート画像を開く</a>` : ''}
      <div class="actions">${orig ? `<button class="btn danger left" data-act="sheet-delete">${S.sheet.confirm ? 'もう一度押すと削除' : '削除'}</button>` : ''}<button class="btn" data-act="sheet-close">キャンセル</button><button class="btn primary" data-act="sheet-save">保存</button></div>`;
  }
  function sheetAsset() {
    const f = S.sheet.f, isNew = !f.id;
    return `${sheetHead(isNew ? '資産を追加' : '資産を編集')}
      <div class="field"><label for="a-name">名前</label><input class="input" id="a-name" data-f="name" value="${esc(f.name)}" placeholder="例 財布、ベトナムの銀行、MoMo、日本の貯金"></div>
      <div class="formgrid">
        <div class="field"><label for="a-type">種類</label><select class="input" id="a-type" data-f="type">${K.ASSET_TYPES.map((t) => opt(t.id, t.name, f.type)).join('')}</select></div>
        <div class="field"><label for="a-currency">通貨</label><select class="input" id="a-currency" data-f="currency" ${isNew ? '' : 'disabled'}>${opt('VND', '₫ ドン', f.currency)}${opt('JPY', '¥ 円', f.currency)}</select></div>
      </div>
      <div class="field"><label for="a-balance">いまの残高</label><input class="input num" id="a-balance" data-f="balanceRaw" inputmode="decimal" autocomplete="off" value="${esc(f.balanceRaw)}" placeholder="0">
        <div class="hint">45k、1tr2、12万 のように書けます。カードの未払いや借入はマイナスで入れます。</div></div>
      <div class="actions">${isNew ? '' : `<button class="btn danger left" data-act="asset-delete">${S.sheet.confirm ? 'もう一度押すと削除' : '削除'}</button>`}<button class="btn" data-act="sheet-close">キャンセル</button><button class="btn primary" data-act="asset-save">保存</button></div>`;
  }
  const balHint = (a, raw) => {
    const p = K.parseAmount(raw);
    if (!p) return '';
    const diff = p.amount - K.assetBalance(a);
    return diff === 0 ? '前回と同じです' : '前回から ' + K.fmt(diff, a.currency, { plus: true });
  };
  function sheetBal() {
    const f = S.sheet.f, a = D().assets.find((x) => x.id === f.asset);
    return `${sheetHead(a.name + 'の残高を更新')}
      <dl class="kv"><dt>登録してある残高</dt><dd class="num">${esc(K.fmt(K.assetBalance(a), a.currency))}</dd></dl>
      <div class="field"><label for="b-amountRaw">いまの残高（${K.CUR[a.currency].sym}）</label><input class="input num" id="b-amountRaw" data-f="amountRaw" inputmode="decimal" autocomplete="off" value="${esc(f.amountRaw)}" placeholder="財布の中身や、アプリに出ている残高">
        <div class="hint num" id="sheet-hint">${esc(balHint(a, f.amountRaw))}</div></div>
      <p class="small muted" style="margin:0">更新した日の残高として残り、合計の推移に反映されます。</p>
      <div class="actions"><button class="btn" data-act="sheet-close">キャンセル</button><button class="btn primary" data-act="bal-save">更新</button></div>`;
  }
  function sheetCsv() {
    return `${sheetHead('CSVで書き出す')}
      <p class="small muted" style="margin:0">すべての記録です。コピーして、表計算ソフトやメモに貼り付けられます。</p>
      <textarea class="input num" id="csv-text" rows="10" readonly style="font-size:14px;white-space:pre">${esc(S.sheet.csv)}</textarea>
      <div class="actions"><button class="btn" data-act="sheet-close">閉じる</button><button class="btn primary" data-act="csv-copy">コピー</button></div>`;
  }
  const SHEETS = { tx: sheetTx, asset: sheetAsset, bal: sheetBal, csv: sheetCsv };

  // ---------- actions ----------
  const notReady = () => { if (!store.ready) { toast('まだ読み込み中です。'); return true; } return false; };
  function openTx(t) {
    if (isDemo() && t.id) return toast('これはサンプルです。最初の記録を入れると自分の家計簿になります。');
    if (notReady()) return;
    const orig = t.id ? t : null;
    const kind = t.kind || 'exp';
    const f = {
      kind, currency: t.currency || LS.get('cur', 'VND'), date: t.date || K.today(), memo: t.memo || '',
      amountRaw: t.amount != null ? group(t.amount) : '', category: t.category || '',
      rate: String(t.rate || rate()), special: !!t.special, image: t.image || '', catTouched: !!orig,
    };
    S.sheet = { type: 'tx', f, orig };
    renderSheet();
    if (!orig) { const el = $('#s-amountRaw'); if (el) el.focus(); }
  }
  function buildTx(f, orig) {
    const p = K.parseAmount(f.amountRaw);
    if (!p || !(p.amount > 0)) throw '金額を入れてください。';
    if (!K.validDate(f.date)) throw '日付を確認してください。';
    if (f.currency !== 'VND' && f.currency !== 'JPY') throw '通貨を選んでください。';
    const kind = f.kind === 'inc' ? 'inc' : 'exp';
    const list = kind === 'inc' ? K.INC : K.EXP;
    const tx = {
      id: orig && orig.id, createdAt: orig && orig.createdAt, date: f.date, kind, amount: p.amount, currency: f.currency,
      category: list.some((c) => c.id === f.category) ? f.category : kind === 'inc' ? 'other_in' : 'other',
      memo: (f.memo || '').trim(), rate: Number(String(f.rate).replace(',', '.')) || rate(),
      source: f.source || (orig && orig.source) || 'manual', doc: f.doc || (orig && orig.doc),
      image: f.image || (orig && orig.image), ref: f.ref || (orig && orig.ref),
    };
    if (kind === 'exp' && f.special) tx.special = true;
    return tx;
  }
  async function commit(f, orig) {
    let tx;
    try { tx = buildTx(f, orig); } catch (msg) { toast(String(msg)); return null; }
    try { await store.saveTx(tx, orig); } catch (e) { toast(store.errorText(e)); return null; }
    LS.set('cur', tx.currency);
    if (f.merchant || tx.memo) {
      const key = K.ruleKey(f.merchant || tx.memo);
      if (key.length >= 2 && D().rules[key] !== tx.category) store.setRule(key, tx.category).catch(() => {});
    }
    return tx;
  }
  // Setting a balance also stamps today's value into the asset's history.
  const withBalance = (a, amount) => {
    const today = K.today();
    return Object.assign({}, a, { balance: amount, updatedOn: today, history: Object.assign({}, a.history, { [today]: amount }) });
  };

  // ----- capture -----
  async function addFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name));
    if (!files.length) return toast('画像ファイルを選んでください。PDFは画面を撮った画像にすると読み取れます。');
    for (const f of files.slice(0, 8)) {
      try {
        const blob = await A.toJpeg(f);
        const id = K.uid('f');
        S.files.push({ id, url: URL.createObjectURL(blob) });
        S.blobs[id] = blob;
      } catch (e) { toast('読めない画像がありました。スクリーンショットかJPEGでお試しください。'); }
    }
    if (S.route === 'add') render(true);
    // Photos are read as soon as they arrive.
    if (S.files.length && !S.busy) {
      if (A.ready()) analyze();
      else toast(A.errorText({ code: 'no_ai' }));
    }
  }
  function pendFromEntry(e, doc, fileId) {
    const flags = [];
    const currency = e.currency || LS.get('cur', 'VND');
    if (!e.currency) flags.push('通貨を確認');
    if (!e.date) flags.push('日付を確認');
    if (e.amount == null) flags.push('金額を確認');
    if (e.mismatch) flags.push('合計が合いません');
    const date = e.date || K.today();
    if (e.amount != null && K.findDup(D().txs, { kind: e.kind, currency, amount: e.amount, date })) flags.push('同じ記録があるかも');
    if (e.amount != null && S.pending.some((p) => p.type === 'tx' && p.kind === e.kind && p.currency === currency && p.date === date && (K.parseAmount(p.amountRaw) || {}).amount === e.amount)) flags.push('確認待ちと重複かも');
    return {
      pid: K.uid('p'), type: 'tx', doc, fileId: fileId || '', flags, kind: e.kind, date, currency,
      amountRaw: e.amount != null ? group(e.amount) : '',
      category: e.category || (e.kind === 'inc' ? 'other_in' : 'other'), memo: e.memo || '', merchant: e.merchant || '', ref: e.ref || '',
      source: doc === 'quick' ? 'manual' : 'ai',
    };
  }
  async function analyze() {
    if (S.busy || notReady()) return;
    const text = S.draft.trim(), files = S.files.slice();
    if (!text && !files.length) return toast('メモを書くか、画像を選んでください。');
    const done = (count) => {
      S.draft = ''; LS.set('draft', '');
      savePending(); render(true);
      if (count) {
        toast(count + '件を仕分けました。内容を確認して登録してください。');
        const els = Array.from(document.querySelectorAll('.review')).slice(0, count);
        if (els[0]) els[0].scrollIntoView({ block: 'center' });
        K.fx.arrive(els);
      }
    };
    // One-line notes are parsed on the spot — no waiting.
    if (!files.length) {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      const quick = lines.map((l) => A.quick(l, D().rules));
      if (lines.length <= 12 && quick.every((q) => q && (q.category || q.kind === 'inc' || !A.ready()))) {
        quick.forEach((q) => S.pending.unshift(pendFromEntry({ kind: q.kind, amount: q.amount, currency: q.currency || LS.get('cur', 'VND'), date: K.today(), memo: q.memo, merchant: q.memo, category: q.category || (q.kind === 'inc' ? 'other_in' : null) }, 'quick')));
        S.aiNote = '';
        return done(quick.length);
      }
    }
    if (!A.ready()) return toast(A.errorText({ code: 'no_ai' }));
    const ctx = { assets: liveAssets(), rules: D().rules, today: K.today() };
    const jobs = files.length ? files.map((f) => ({ blob: S.blobs[f.id], fileId: f.id })) : [{ blob: null, fileId: '' }];
    let count = 0;
    const notes = [];
    try {
      for (let i = 0; i < jobs.length; i++) {
        S.busy = { i: i + 1, n: jobs.length };
        render(true);
        const res = await A.read(ctx, text, jobs[i].blob);
        res.entries.forEach((e) => { S.pending.unshift(pendFromEntry(e, res.docType, jobs[i].fileId)); count++; });
        res.balances.forEach((b) => {
          const currency = b.currency || 'VND';
          const match = liveAssets(currency).find((a) => a.id === b.asset);
          S.pending.unshift({
            pid: K.uid('p'), type: 'bal', doc: 'balance', fileId: jobs[i].fileId, flags: b.currency ? [] : ['通貨を確認'], currency, label: b.label,
            asset: match ? match.id : liveAssets(currency).length ? '' : '__new', name: b.label, atype: 'bank',
            amountRaw: group(b.amount),
          });
          count++;
        });
        // This photo is done: a later failure must not read it twice.
        const f = S.files.find((x) => x.id === jobs[i].fileId);
        if (f) { URL.revokeObjectURL(f.url); S.files = S.files.filter((x) => x !== f); }
        if (res.note) notes.push(res.note);
        if (!res.entries.length && !res.balances.length && !res.note) notes.push('記録できる内容が見つかりませんでした。');
      }
      S.aiNote = notes.join(' ');
      S.busy = null;
      done(count);
      if (files.length && S.files.length) analyze(); // photos added while reading
    } catch (e) {
      S.busy = null;
      savePending();
      render(true);
      toast(A.errorText(e));
    }
  }
  async function savePend(pid, quiet) {
    const p = S.pending.find((x) => x.pid === pid);
    if (!p) return false;
    if (p.type === 'bal') {
      const q = K.parseAmount(p.amountRaw);
      if (!q) { toast('残高を確認してください。'); return false; }
      let asset;
      if (p.asset === '__new') {
        if (!(p.name || '').trim()) { toast('資産の名前を入れてください。'); return false; }
        asset = { name: p.name.trim(), type: p.atype || 'bank', currency: p.currency, order: Date.now() };
      } else {
        asset = D().assets.find((a) => a.id === p.asset);
        if (!asset) { toast('どの資産の残高か選んでください。'); return false; }
      }
      try { await store.saveAsset(withBalance(asset, q.amount)); } catch (e) { toast(store.errorText(e)); return false; }
    } else {
      if (p.fileId && S.blobs[p.fileId] && !S.uploaded[p.fileId]) S.uploaded[p.fileId] = (await store.uploadImage(S.blobs[p.fileId])) || 'none';
      const f = Object.assign({}, p, { rate: rate(), image: S.uploaded[p.fileId] && S.uploaded[p.fileId] !== 'none' ? S.uploaded[p.fileId] : '' });
      if (!(await commit(f, null))) return false;
    }
    S.pending = S.pending.filter((x) => x.pid !== pid);
    if (!S.pending.length) S.aiNote = '';
    savePending();
    if (!quiet) { render(true); toast(p.type === 'bal' ? '残高を更新しました。' : '登録しました。'); }
    return true;
  }

  // ----- CSV -----
  function csvText() {
    const b = base(), r = rate();
    const q = (v) => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const rows = [['日付', '種類', '金額', '通貨', 'カテゴリ', 'メモ', 'レート(ドン/円)', b + '換算']];
    D().txs.slice().reverse().forEach((t) => {
      rows.push([t.date, K.KIND[t.kind] || t.kind, t.amount, t.currency, K.catName(t.category), t.memo || '', K.txRate(t, r), Math.round(K.conv(t.amount, t.currency, b, K.txRate(t, r)))]);
    });
    return rows.map((row) => row.map(q).join(',')).join('\n');
  }

  // Slides from the side the month lies on; focus stays on the arrow that was pressed.
  function toMonth(m, act) {
    S.move = m < S.month ? -1 : m > S.month ? 1 : 0;
    S.month = m; render(true);
    const el = act && document.querySelector(`[data-act="${act}"]`);
    if (el) el.focus({ preventScroll: true });
  }
  const ACT = {
    base(el) {
      S.baseLocal = el.dataset.cur;
      if (!isDemo() && store.ready) store.saveSettings({ base: el.dataset.cur }).catch(() => {});
      render(true);
    },
    mode(el) {
      const next = el.dataset.mode || (mode() === 'dark' ? 'light' : 'dark');
      document.documentElement.setAttribute('data-mode', next);
      LS.set('mode', next);
      render(true);
    },
    'prev-month'() { toMonth(K.addMonths(S.month, -1), 'prev-month'); },
    'next-month'() { toMonth(K.addMonths(S.month, 1), 'next-month'); },
    'this-month'() { toMonth(K.thisMonth()); },
    month(el) { toMonth(el.dataset.month); window.scrollTo({ top: 0, behavior: 'auto' }); },
    'f-kind'(el) { S.filter.kind = el.dataset.kind; render(true); },
    unfilter(el) { const k = el.dataset.key; if (k) S.filter[k] = ''; else S.filter = { q: '', kind: '', cat: '' }; render(true); },
    'pick-camera'() { $('#camera-input').click(); },
    cat(el) { S.filter = { q: '', kind: 'exp', cat: el.dataset.cat }; location.hash = '#list'; },
    new(el) { openTx({ kind: el.dataset.kind }); },
    'edit-tx'(el) { const t = D().txs.find((x) => x.id === el.dataset.id); if (t) openTx(t); },
    'pick-files'() { $('#file-input').click(); },
    'rm-file'(el) {
      const f = S.files.find((x) => x.id === el.dataset.id);
      if (f) URL.revokeObjectURL(f.url);
      S.files = S.files.filter((x) => x.id !== el.dataset.id);
      render(true);
    },
    analyze() { analyze(); },
    'p-drop'(el) { S.pending = S.pending.filter((x) => x.pid !== el.dataset.pid); if (!S.pending.length) S.aiNote = ''; savePending(); render(true); },
    'p-save'(el) { savePend(el.dataset.pid); },
    async 'p-save-all'() {
      let ok = 0;
      for (const p of S.pending.slice()) if (await savePend(p.pid, true)) ok++; else break;
      render(true);
      if (ok) toast(ok + '件を登録しました。');
    },
    scrim(el, e) { if (e.target === el) closeSheet(); },
    'sheet-close'() { closeSheet(); },
    'sheet-kind'(el) { S.sheet.f.kind = el.dataset.kind; S.sheet.f.category = ''; S.sheet.f.catTouched = false; renderSheet(); },
    'sheet-cur'(el) { S.sheet.f.currency = el.dataset.cur; renderSheet(); },
    'sheet-cat'(el) {
      S.sheet.f.category = el.dataset.cat; S.sheet.f.catTouched = true;
      document.querySelectorAll('#sheet-cats .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.cat === el.dataset.cat)));
    },
    async 'sheet-save'(el) {
      el.disabled = true;
      const tx = await commit(S.sheet.f, S.sheet.orig);
      if (!tx) { el.disabled = false; return; }
      S.month = tx.date.slice(0, 7);
      closeSheet(); render(true); toast('保存しました。');
    },
    async 'sheet-delete'() {
      if (!S.sheet.confirm) { S.sheet.confirm = true; return renderSheet(); }
      try { await store.deleteTx(S.sheet.orig); } catch (e) { return toast(store.errorText(e)); }
      closeSheet(); render(true); toast('削除しました。');
    },
    'asset-new'() {
      if (notReady()) return;
      S.sheet = { type: 'asset', f: { name: '', type: 'bank', currency: 'VND', balanceRaw: '' } };
      renderSheet();
      const n = $('#a-name'); if (n) n.focus();
    },
    'asset-edit'(el) {
      if (isDemo()) return toast('これはサンプルです。');
      const a = D().assets.find((x) => x.id === el.dataset.id);
      if (!a) return;
      S.sheet = { type: 'asset', f: { id: a.id, name: a.name, type: a.type, currency: a.currency, balanceRaw: group(K.assetBalance(a)) } };
      renderSheet();
    },
    async 'asset-save'() {
      const f = S.sheet.f;
      if (!f.name.trim()) return toast('名前を入れてください。');
      const p = f.balanceRaw.trim() ? K.parseAmount(f.balanceRaw) : { amount: 0 };
      if (!p) return toast('残高を確認してください。');
      const prev = f.id ? D().assets.find((x) => x.id === f.id) : null;
      let next = Object.assign({}, prev || { order: Date.now() }, { name: f.name.trim(), type: f.type, currency: prev ? prev.currency : f.currency });
      if (!prev || K.assetBalance(prev) !== p.amount) next = withBalance(next, p.amount);
      try { await store.saveAsset(next); } catch (e) { return toast(store.errorText(e)); }
      closeSheet(); render(true); toast('保存しました。');
    },
    async 'asset-delete'() {
      if (!S.sheet.confirm) { S.sheet.confirm = true; return renderSheet(); }
      try { await store.deleteAsset(S.sheet.f.id); } catch (e) { return toast(store.errorText(e)); }
      closeSheet(); render(true); toast('削除しました。');
    },
    'bal-open'(el) {
      if (isDemo()) return toast('これはサンプルです。');
      S.sheet = { type: 'bal', f: { asset: el.dataset.id, amountRaw: '' } };
      renderSheet();
      const n = $('#b-amountRaw'); if (n) n.focus();
    },
    async 'bal-save'() {
      const f = S.sheet.f, a = D().assets.find((x) => x.id === f.asset);
      const p = K.parseAmount(f.amountRaw);
      if (!a || !p) return toast('いまの残高を入れてください。');
      try { await store.saveAsset(withBalance(a, p.amount)); } catch (e) { return toast(store.errorText(e)); }
      closeSheet(); render(true); toast('残高を更新しました。');
    },
    'save-key'() {
      const k = String(S.setup.aikey || '').trim();
      if (!A.validKey(k)) return toast('APIキーの形が違うようです。「sk-ant-」で始まるキーを貼り付けてください。');
      if (!A.setKey(k)) return toast('このブラウザに保存できませんでした。');
      S.setup = {}; render(true); toast('APIキーを保存しました。');
      if (S.route === 'add' && S.files.length) analyze();
    },
    'drop-key'() { A.setKey(''); S.setup = {}; render(true); toast('APIキーをこの端末から消しました。'); },
    async 'save-rate'() {
      const r = Number(String(S.setup.rate != null ? S.setup.rate : rate()).replace(',', '.'));
      if (!(r >= 50 && r <= 500)) return toast('1円あたりのドンを数字で入れてください（例 170.5）。');
      try { await store.saveSettings({ rate: r, rateAt: K.today(), rateSource: 'manual' }); } catch (e) { return toast(store.errorText(e)); }
      S.setup = {}; render(true); toast('レートを保存しました。');
    },
    async 'fetch-rate'() {
      if (!A.ready()) return toast(A.errorText({ code: 'no_ai' }));
      S.rateBusy = true; render(true);
      let got = null;
      try { got = await A.fetchRate(); } catch (e) { toast(A.errorText(e)); }
      if (got) {
        try {
          await store.saveSettings({ rate: got.rate, rateAt: got.asOf, rateSource: got.source || 'ai' });
          S.setup = {};
          toast('¥1 = ₫' + got.rate + ' に更新しました。');
        } catch (e) { toast(store.errorText(e)); }
      }
      S.rateBusy = false; render(true);
    },
    async 'save-budget'() {
      const raw = S.setup.budget != null ? S.setup.budget : '';
      const cur = S.setup.budgetCur || (D().settings.budget || {}).currency || 'VND';
      let patch;
      if (!String(raw).trim() && S.setup.budget != null) patch = { budget: null };
      else {
        const p = K.parseAmount(String(raw).trim() ? raw : String((D().settings.budget || {}).amount || ''));
        if (!p || !(p.amount > 0)) return toast('予算の金額を入れてください。空にして保存すると予算をなくせます。');
        patch = { budget: { amount: p.amount, currency: cur } };
      }
      try { await store.saveSettings(patch); } catch (e) { return toast(store.errorText(e)); }
      S.setup = {}; render(true); toast('予算を保存しました。');
    },
    'rule-del'(el) { if (isDemo()) return; store.setRule(el.dataset.key, null).catch((e) => toast(store.errorText(e))); },
    csv() { S.sheet = { type: 'csv', csv: csvText() }; renderSheet(); },
    async 'csv-copy'() {
      try { await navigator.clipboard.writeText(S.sheet.csv); toast('コピーしました。'); }
      catch (e) { const t = $('#csv-text'); t.focus(); t.select(); toast('選択しました。コピーの操作をしてください。'); }
    },
  };

  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = ACT[el.dataset.act];
    if (fn) fn(el, e);
  });
  const ctxObj = (ctx) => {
    if (ctx === 'sheet') return S.sheet && S.sheet.f;
    if (ctx === 'filter') return S.filter;
    if (ctx === 'setup') return S.setup;
    if (ctx.startsWith('pend:')) return S.pending.find((p) => p.pid === ctx.slice(5));
    return null;
  };
  document.addEventListener('input', (e) => {
    const el = e.target, f = el.dataset && el.dataset.f;
    if (!f) return;
    const host = el.closest('[data-ctx]');
    if (!host) return;
    const ctx = host.dataset.ctx;
    const val = el.type === 'checkbox' ? el.checked : el.value;
    if (ctx === 'draft') { S.draft = val; LS.set('draft', val); return; }
    const obj = ctxObj(ctx);
    if (!obj) return;
    obj[f] = val;
    if (ctx === 'setup' && f === 'aimodel') { A.setModel(val); return; }
    if (ctx === 'filter') { $('#listbody').innerHTML = listBody(); return; }
    if (ctx.startsWith('pend:')) {
      if (f === 'kind') obj.category = K.guessCategory(obj.memo, val, D().rules) || (val === 'inc' ? 'other_in' : 'other');
      savePending();
      if (f === 'kind' || f === 'asset') return render(true);
      if (obj.type === 'bal' && f === 'amountRaw') { const d = document.getElementById('p-' + obj.pid + '-diff'); if (d) d.textContent = balDiff(obj); }
      return;
    }
    if (ctx === 'sheet' && S.sheet.type === 'tx') {
      const s = S.sheet.f;
      if (f === 'amountRaw') {
        const p = K.parseAmount(val);
        if (p && p.currency && p.currency !== s.currency) {
          s.currency = p.currency;
          document.querySelectorAll('#sheet-cur button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cur === s.currency)));
        }
      }
      if (f === 'memo' && !s.catTouched) {
        const g = K.guessCategory(val, s.kind, D().rules);
        if (g && g !== s.category) {
          s.category = g;
          document.querySelectorAll('#sheet-cats .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.cat === g)));
        }
      }
      const hint = $('#sheet-hint');
      if (hint) hint.textContent = txHint(s);
      return;
    }
    if (ctx === 'sheet' && S.sheet.type === 'bal') {
      const a = D().assets.find((x) => x.id === S.sheet.f.asset);
      const hint = $('#sheet-hint');
      if (a && hint) hint.textContent = balHint(a, val);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && S.sheet) closeSheet();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('rect[data-act]')) { e.preventDefault(); ACT[e.target.dataset.act](e.target, e); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.id === 'draft') analyze();
  });
  ['#file-input', '#camera-input'].forEach((q) => $(q).addEventListener('change', (e) => { addFiles(Array.from(e.target.files)); e.target.value = ''; }));
  let wide = innerWidth, sizing = null;
  window.addEventListener('resize', () => { // charts are drawn for the width they get
    if (innerWidth === wide) return;
    wide = innerWidth; clearTimeout(sizing); sizing = setTimeout(() => render(false), 150);
  });
  document.addEventListener('dragover', (e) => {
    if (S.route !== 'add') return;
    e.preventDefault();
    const d = $('#drop'); if (d) d.classList.add('over');
  });
  document.addEventListener('dragleave', () => { const d = $('#drop'); if (d) d.classList.remove('over'); });
  document.addEventListener('drop', (e) => {
    if (S.route !== 'add') return;
    e.preventDefault();
    const d = $('#drop'); if (d) d.classList.remove('over');
    if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });
  document.addEventListener('paste', (e) => {
    if (S.route !== 'add' || !e.clipboardData) return;
    const imgs = Array.from(e.clipboardData.files || []).filter((f) => /^image\//.test(f.type));
    if (imgs.length) { e.preventDefault(); addFiles(imgs); }
  });
  window.addEventListener('hashchange', go);
  window.addEventListener('claude:export', (e) => {
    const rows = (S.shown || D().txs).map((t) => ({
      日付: t.date, 種類: K.KIND[t.kind] || t.kind, 金額: K.fmt(t.amount, t.currency), カテゴリ: K.catName(t.category), メモ: t.memo || '',
    }));
    try { e.detail.setRows('#txlist', rows); } catch (err) { /* list not on screen */ }
  });

  // ---------- boot ----------
  function start(saved) {
    saved = saved || {};
    const local = LS.get('pending', {});
    const keep = (p) => p && (p.type === 'bal' ? 'asset' in p : p.kind === 'exp' || p.kind === 'inc');
    S.pending = (Array.isArray(saved.pending) ? saved.pending : Array.isArray(local.pending) ? local.pending : []).filter(keep);
    S.aiNote = saved.note || local.note || '';
    S.draft = saved.draft != null ? saved.draft : LS.get('draft', '');
    if (/^\d{4}-\d{2}$/.test(saved.month || '')) S.month = saved.month;
    store.onChange = () => render(false);
    go();
    store.init();
    A.init();
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ pending: S.pending, note: S.aiNote, draft: S.draft, month: S.month }));
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
})();
