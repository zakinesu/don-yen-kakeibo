/* direct.js — image reading when the app is opened as a plain web page.
   The owner enters their own Claude API key in 設定. It is kept in this browser only and is
   sent only to api.anthropic.com. The object built here has the same json() call as the
   `sample` capability, so ai.js works the same way in both places. */
(function () {
  const K = window.K, A = K.ai;
  const KEY = 'kk:aikey', MODEL = 'kk:aimodel';
  A.MODELS = [
    { id: 'claude-opus-5-6', name: '高精度（Opus 5.6）' },
    { id: 'claude-sonnet-5-6', name: '標準（Sonnet 5.6）' },
    { id: 'claude-haiku-5-5', name: '節約（Haiku 5.5）' },
  ];
  const get = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  A.hasKey = () => !!get(KEY);
  A.model = () => (A.MODELS.some((m) => m.id === get(MODEL)) ? get(MODEL) : A.MODELS[0].id);
  A.setModel = (id) => { try { localStorage.setItem(MODEL, id); } catch (e) { /* default stays */ } };
  A.validKey = (k) => /^sk-ant-[\w-]{20,}$/.test(k) && !/^sk-ant-admin/.test(k);

  // ---------- reply shape ----------
  const nul = (t) => ({ anyOf: [t, { type: 'null' }] });
  const str = { type: 'string' }, number = { type: 'number' };
  const one = (...v) => ({ type: 'string', enum: v });
  const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const READ = obj({
    docType: one('receipt', 'transfer', 'balance', 'payslip', 'statement', 'note', 'unknown'),
    entries: { type: 'array', items: obj({
      kind: one('expense', 'income'), date: nul(str), amount: nul(number), currency: nul(one('VND', 'JPY')),
      merchant: nul(str), category: one(...K.EXP.concat(K.INC).map((c) => c.id)), memo: nul(str), ref: nul(str),
      check: one('ok', 'mismatch', 'unverified'),
    }) },
    balances: { type: 'array', items: obj({
      asset: nul(str), label: str, amount: nul(number), currency: nul(one('VND', 'JPY')), date: nul(str),
    }) },
    note: str,
  });

  const toBase64 = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej({ code: 'image_rejected' });
    r.readAsDataURL(blob);
  });

  const fail = (status, body) => {
    const m = (body && body.error && body.error.message) || '';
    if (status === 401) return 'bad_key';
    if (status === 402 || /credit balance|billing/i.test(m)) return 'no_credit';
    if (status === 403 || status === 404) return 'key_denied';
    if (status === 413) return 'image_rejected';
    if (status === 429 || status === 529) return 'api_busy';
    if (status === 400) return /image/i.test(m) ? 'image_rejected' : 'bad_request';
    return 'api_error';
  };

  const json = async (prompt, opts) => {
    opts = opts || {};
    const model = A.model();
    const content = [];
    for (const b of opts.images || []) {
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await toBase64(b) } });
    }
    content.push({ type: 'text', text: prompt });
    const req = { model, max_tokens: 16000, output_config: { effort: 'medium' }, messages: [{ role: 'user', content }] };
    if (opts.webSearch) req.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3 }];
    else req.output_config.format = { type: 'json_schema', schema: READ };
    const headers = {
      'content-type': 'application/json',
      'x-api-key': get(KEY),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true', // the owner's own key, typed by the owner
    };
    // A declined request is retried on another model by the API (not offered for Haiku).
    if (!/haiku/.test(model)) { headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; req.fallbacks = 'default'; }
    let res, msg;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 120000);
    try {
      res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(req), signal: ctl.signal });
      msg = await res.json().catch(() => null);
    } catch (e) {
      throw { code: 'offline' };
    } finally { clearTimeout(timer); }
    if (!res.ok || !msg) throw { code: fail(res.status, msg) };
    if (msg.stop_reason === 'refusal') throw { code: 'refused' };
    if (msg.stop_reason !== 'end_turn') throw { code: 'invalid_json' };
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    try { return JSON.parse(opts.webSearch ? text.slice(text.lastIndexOf('{'), text.lastIndexOf('}') + 1) : text); }
    catch (e) { throw { code: 'invalid_json' }; }
  };

  A.connect = () => {
    if (window.claude) return;
    A.sample = A.hasKey() ? { json } : null;
    A.limits = A.sample ? { images: true } : null;
  };
  A.setKey = (k) => {
    try { if (k) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch (e) { return false; }
    A.connect();
    return true;
  };

  const base = A.errorText;
  const TEXT = {
    no_ai: '写真を読み取るには、設定でAPIキーを登録してください。',
    bad_key: 'APIキーが正しくないか、無効になっています。設定で入れ直してください。',
    key_denied: 'このAPIキーでは、選んだAIを使えません。設定で別のAIを選ぶか、キーを確認してください。',
    api_busy: 'AIが混み合っているか、利用上限に達しました。少し待ってからお試しください。',
    no_credit: 'APIの残高が足りません。Claude Consoleで残高を追加してください。',
    bad_request: 'AIが受け付けませんでした。設定で別のAIを選んでお試しください。',
    offline: 'AIに接続できませんでした。通信を確認してください。',
  };
  A.errorText = (e) => (!window.claude && e && TEXT[e.code]) || base(e);
  A.connect();
})();
