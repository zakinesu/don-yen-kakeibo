/* ai.js — turning scribbles and photos into ledger entries.
   One-line notes ("cafe 45k") are parsed locally and instantly.
   Images and longer text go to Claude through the page's `sample` capability. */
(function () {
  const K = window.K;
  const A = (K.ai = { sample: null, limits: null });

  A.init = async () => {
    const c = window.claude;
    if (!c || typeof c.use !== 'function') return;
    try {
      const s = await c.use('sample');
      if (!s) return;
      A.sample = s;
      A.limits = await s.limits().catch(() => null);
    } catch (e) { /* stays unavailable */ }
  };
  A.ready = () => !!A.sample;
  A.canImages = () => !!(A.sample && A.limits && A.limits.images);

  // ---------- local one-line parser ----------
  const AMOUNT_RE = /[¥₫]?\s*\d[\d.,]*\s*(?:tr\d*|triệu|trieu|củ|k(?![a-z])|nghìn|ngàn|億(?:\s*[\d.,]+\s*万)?|万\s*[\d.,]*|円|ドン|₫|đ(?![a-zà-ỹ])|vnd|jpy|yen)?/gi;
  A.quick = (line, rules) => {
    const src = String(line || '').trim();
    if (!src) return null;
    const hits = [];
    let m;
    AMOUNT_RE.lastIndex = 0;
    while ((m = AMOUNT_RE.exec(src))) {
      if (!m[0].trim()) { AMOUNT_RE.lastIndex++; continue; }
      hits.push({ text: m[0], index: m.index, unit: /[^\d.,\s]/.test(m[0]) });
    }
    if (!hits.length) return null;
    const hit = hits.filter((h) => h.unit).pop() || hits[hits.length - 1];
    const parsed = K.parseAmount(hit.text.trim());
    if (!parsed || !(parsed.amount > 0)) return null;
    const memo = (src.slice(0, hit.index) + ' ' + src.slice(hit.index + hit.text.length))
      .replace(/^\s*[+＋]/, '').replace(/\s+/g, ' ').replace(/^[\s:：、,]+|[\s:：、,]+$/g, '');
    const kind = K.looksIncome(src) ? 'inc' : 'exp';
    return {
      kind, amount: parsed.amount, currency: parsed.currency, memo,
      category: K.guessCategory(memo, kind, rules) || null,
    };
  };

  // ---------- images ----------
  // Re-encode whatever the phone gives us as a JPEG no larger than `max` px a side.
  A.toJpeg = async (file, max) => {
    max = max || 2000;
    let bmp;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (e) {
      bmp = await new Promise((res, rej) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); res(img); };
        img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('decode')); };
        img.src = url;
      });
    }
    const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, max / Math.max(w, h));
    const cv = document.createElement('canvas');
    cv.width = Math.round(w * k);
    cv.height = Math.round(h * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', 0.85));
  };

  // ---------- the intake prompt ----------
  const prompt = (ctx, text, hasImage) => {
    const assets = ctx.assets.map((a) => `- ${a.id}: ${a.name} (${K.typeName(a.type)}, ${a.currency})`).join('\n') || '- (none yet)';
    const exp = K.EXP.map((c) => `- ${c.id}: ${c.name} — ${c.hint}`).join('\n');
    const inc = K.INC.map((c) => `- ${c.id}: ${c.name} — ${c.hint}`).join('\n');
    const rules = Object.entries(ctx.rules || {}).slice(0, 60).map(([k, v]) => `- "${k}" -> ${v}`).join('\n');
    return `You are the intake clerk for one person's household ledger. The owner is Japanese, lives in Vietnam, and earns and spends in both Vietnamese dong (VND) and Japanese yen (JPY).
${hasImage ? 'Read the attached image.' : 'Read the note below.'} Decide what kind of document it is, then extract ledger entries. Today is ${ctx.today}.

Document kinds:
- "receipt": a shop or restaurant receipt or invoice. Produce ONE expense entry for the grand total actually paid (not one per line item).
- "transfer": a bank or e-wallet payment/transfer confirmation screen. Payment to a shop or another person = expense. Money arriving from someone else = income. A move between the owner's own accounts, an e-wallet top-up, an ATM withdrawal or a currency exchange is neither income nor expense: produce NO entry for it and say so in "note". If such a screen shows a fee, produce one expense entry for the fee only, category "fee".
- "balance": a screen that shows how much money is held (bank balance, wallet balance, savings, investments). Produce no entries; fill "balances".
- "payslip": a salary statement. Produce ONE income entry whose amount is the NET take-home pay, category "salary" (or "bonus"). Put gross pay and each deduction (BHXH, BHYT, personal income tax, 社会保険, 所得税 ...) in "memo" in Japanese, e.g. "総支給 52,000,000 / 社会保険 4,160,000 / 所得税 3,200,000".
- "statement": a list of several transactions (bank history, card statement). One entry per income or expense row; ignore running-balance figures and moves between the owner's own accounts.
- "note": typed or pasted text. One entry per line or item described.
- "unknown": anything else. Produce no entries and explain in "note".

Reading rules:
- Vietnamese documents write thousands with dots ("1.250.000"), dates as dd/mm/yyyy, and prices as "45k" (thousand) or "1tr2" (1,200,000). Japanese documents use yyyy/mm/dd or 令和 years and commas for thousands.
- currency is "VND" or "JPY" only. đ, ₫, VND, k, tr mean VND; ¥, 円, JPY mean JPY. If the document is in another currency, set currency to null and say so in "note".
- Never invent a value. If the date, amount or currency cannot be read, use null for that field.
- "merchant": the shop, payee or payer name exactly as written (keep Vietnamese accents). null if absent.
- "memo": a short Japanese description of what it was (10 words at most), or null.
- "check": "ok" if the numbers are consistent (subtotal + tax = total; gross − deductions = net), "mismatch" if they are not, "unverified" if there was nothing to check.
- "ref": a transaction or receipt number if printed, else null.
- In "balances", set "asset" to an id from the owner's list below ONLY when the screen clearly shows that same place (same bank or wallet name and currency). Otherwise null.

Expense categories:
${exp}
Income categories:
${inc}
${rules ? 'The owner has already filed these payees — follow them:\n' + rules + '\n' : ''}
Places where the owner keeps money (for "balances" only):
${assets}

Reply with ONLY one JSON object, no other text:
{"docType":"receipt|transfer|balance|payslip|statement|note|unknown","entries":[{"kind":"expense|income","date":"YYYY-MM-DD","amount":0,"currency":"VND|JPY","merchant":null,"category":"<category id>","memo":null,"ref":null,"check":"ok|mismatch|unverified"}],"balances":[{"asset":null,"label":"<name shown on screen>","amount":0,"currency":"VND|JPY","date":"YYYY-MM-DD"}],"note":"<one short Japanese sentence for the owner, or empty>"}
${text ? '\nNote from the owner:\n<note>\n' + text.slice(0, 6000) + '\n</note>' : ''}`;
  };

  const num = (v) => {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v === 'string') { const p = K.parseAmount(v); return p ? p.amount : null; }
    return null;
  };
  const cur = (v) => (v === 'VND' || v === 'JPY' ? v : null);
  const KIND = { expense: 'exp', income: 'inc' };
  const DOCS = ['receipt', 'transfer', 'balance', 'payslip', 'statement', 'note', 'unknown'];

  // Ask Claude, then check every field ourselves — the reply is data, never trusted as-is.
  A.read = async (ctx, text, blob) => {
    if (!A.sample) throw { code: 'no_ai' };
    if (blob && !A.canImages()) throw { code: 'images_unavailable' };
    const opts = { cache: false };
    if (blob) opts.images = [blob];
    const out = await A.sample.json(prompt(ctx, text, !!blob), opts);
    const ids = new Set(ctx.assets.map((a) => a.id));
    const o = out && typeof out === 'object' ? out : {};
    const docType = DOCS.includes(o.docType) ? o.docType : 'unknown';
    const raw = (Array.isArray(o.entries) ? o.entries : []).slice(0, 60).filter((e) => e && typeof e === 'object');
    const entries = raw.filter((e) => KIND[e.kind]).map((e) => {
      const kind = KIND[e.kind];
      const merchant = typeof e.merchant === 'string' ? e.merchant.trim().slice(0, 80) : '';
      const memo = typeof e.memo === 'string' ? e.memo.trim().slice(0, 120) : '';
      const label = merchant && memo && !memo.includes(merchant) ? merchant + '（' + memo + '）' : merchant || memo;
      const list = kind === 'inc' ? K.INC : K.EXP;
      let category = list.some((c) => c.id === e.category) ? e.category : null;
      const learned = K.guessCategory(merchant || memo, kind, ctx.rules);
      if (merchant && ctx.rules && ctx.rules[K.ruleKey(merchant)] && learned) category = learned;
      if (!category) category = learned || (kind === 'inc' ? 'other_in' : 'other');
      const amount = num(e.amount);
      return {
        kind,
        date: K.validDate(e.date) ? e.date : null,
        amount: amount != null && amount > 0 ? Math.round(amount) : null,
        currency: cur(e.currency),
        merchant, memo: label, category,
        ref: typeof e.ref === 'string' ? e.ref.slice(0, 40) : '',
        mismatch: e.check === 'mismatch',
      };
    });
    const balances = (Array.isArray(o.balances) ? o.balances : []).slice(0, 10).map((b) => {
      b = b && typeof b === 'object' ? b : {};
      return {
        asset: ids.has(b.asset) ? b.asset : null,
        label: typeof b.label === 'string' ? b.label.slice(0, 60) : '',
        amount: num(b.amount),
        currency: cur(b.currency),
        date: K.validDate(b.date) ? b.date : null,
      };
    }).filter((b) => b.amount != null);
    let note = typeof o.note === 'string' ? o.note.slice(0, 200) : '';
    if (raw.length > entries.length && !note) note = '自分のお金の移動は、収入にも支出にも入れていません。';
    return { docType, entries, balances, note };
  };

  // Look up today's yen-dong rate with Claude's web search. No personal data is sent.
  A.fetchRate = async () => {
    if (!A.sample) throw { code: 'no_ai' };
    const out = await A.sample.json(
      'Search the web for the current mid-market exchange rate between the Japanese yen and the Vietnamese dong. ' +
        'Reply with ONLY this JSON object: {"vndPerJpy": <number: how many VND one JPY buys, e.g. 170.2>, "asOf": "YYYY-MM-DD", "source": "<https URL of the page you used>"}',
      { webSearch: true, cache: false }
    );
    const r = out && Number(out.vndPerJpy);
    if (!r || r < 50 || r > 500) throw { code: 'bad_rate' };
    return {
      rate: Math.round(r * 100) / 100,
      asOf: K.validDate(out.asOf) ? out.asOf : K.today(),
      source: typeof out.source === 'string' && /^https:\/\//.test(out.source) ? out.source.slice(0, 300) : '',
    };
  };

  A.errorText = (e) => {
    const code = e && e.code;
    if (code === 'no_ai') return 'AIの読み取りはこの画面では使えません。手入力で記録できます。';
    if (code === 'not_granted' || code === 'sampling_disabled' || code === 'not_declared') return 'AIの利用が許可されていません。手入力で記録できます。';
    if (code === 'images_unavailable') return 'この画面では画像を読み取れません。内容を文字で入力してください。';
    if (code === 'image_rejected') return 'この画像は読み取れませんでした。スクリーンショットかJPEGでお試しください。';
    if (code === 'rate_limited') return 'AIの利用上限に達しました。しばらくしてからお試しください。';
    if (code === 'session_expired') return 'サインインし直してから、もう一度お試しください。';
    if (code === 'refused') return 'この内容はAIが読み取りを見送りました。手入力で記録してください。';
    if (code === 'invalid_json' || code === 'empty_completion') return 'うまく読み取れませんでした。もう一度試すか、手入力で記録してください。';
    if (code === 'bad_rate') return 'レートを取得できませんでした。数値を手で入力してください。';
    if (code === 'cancelled') return '';
    return 'AIに接続できませんでした。もう一度お試しください。';
  };
})();
