/* store.js — where the ledger lives.
   Published page: the artifact database (owner-only rules).
     assets/{id}              one document per place money sits: { name, type, currency, balance, history }
     ledger/{YYYY-MM}         { items: { txId: tx | null } }   one document per month
     meta/settings            { base, rate, rateAt, rateSource, budget }
     meta/rules               { map: { merchantKey: categoryId | null } }
   Opened as a plain web page (no window.claude): the same data as one JSON value in this
   browser's localStorage, key "kk:data". Nothing leaves the device.
   If neither is available: an in-memory copy of the sample data. */
(function () {
  const K = window.K;
  const store = (K.store = {
    mode: 'loading', // loading | db | local | memory
    reason: '',
    ready: false, // true once writes are safe
    slow: false,
    data: { assets: [], txs: [], settings: {}, rules: {} },
    onChange: () => {},
    assets: null,
  });

  let db = null;
  const fresh = { assets: false, ledger: false, meta: false };
  const monthDocs = new Set();
  const queues = {};
  const emit = () => store.onChange();

  const queue = (key, fn) => {
    const run = (queues[key] || Promise.resolve()).catch(() => {}).then(fn);
    queues[key] = run;
    return run;
  };
  const clean = (o) => {
    const out = {};
    for (const k in o) if (o[k] !== undefined && o[k] !== null && o[k] !== '') out[k] = o[k];
    return out;
  };
  const sortTx = (txs) =>
    txs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));

  store.init = async () => {
    const c = window.claude;
    if (!c || typeof c.use !== 'function') return useLocal();
    const timer = setTimeout(() => {
      if (!store.ready) { store.slow = true; emit(); }
    }, 10000);
    let got = null;
    try { got = await c.use('db'); } catch (e) { got = null; }
    if (!got) { clearTimeout(timer); return useMemory('nodb'); }
    db = got;
    store.mode = 'db';
    c.use('assets').then((a) => { store.assets = a || null; }).catch(() => {});

    const mark = (name, snap) => {
      if (!snap.metadata || !snap.metadata.fromCache) fresh[name] = true;
      if (fresh.assets && fresh.ledger && fresh.meta && !store.ready) {
        store.ready = true; store.slow = false; clearTimeout(timer);
      }
    };
    const fail = (e) => {
      store.error = (e && e.code) || 'unavailable';
      emit();
    };
    db.collection('assets').onSnapshot((snap) => {
      store.data.assets = snap.docs
        .map((d) => Object.assign({}, d.data(), { id: d.id }))
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      mark('assets', snap); emit();
    }, fail);
    db.collection('ledger').onSnapshot((snap) => {
      const txs = [];
      monthDocs.clear();
      snap.docs.forEach((d) => {
        monthDocs.add(d.id);
        const items = (d.data() || {}).items || {};
        for (const id in items) {
          const t = items[id];
          if (t && typeof t === 'object' && K.validDate(t.date) && isFinite(t.amount) && (t.kind === 'exp' || t.kind === 'inc')) txs.push(Object.assign({}, t, { id }));
        }
      });
      store.data.txs = sortTx(txs);
      mark('ledger', snap); emit();
    }, fail);
    db.collection('meta').onSnapshot((snap) => {
      let settings = {};
      const rules = {};
      snap.docs.forEach((d) => {
        if (d.id === 'settings') settings = Object.assign({}, d.data());
        if (d.id === 'rules') {
          const map = (d.data() || {}).map || {};
          for (const k in map) if (map[k]) rules[k] = map[k];
        }
      });
      store.data.settings = settings;
      store.data.rules = rules;
      store.hasRules = snap.docs.some((d) => d.id === 'rules');
      mark('meta', snap); emit();
    }, fail);
  };

  function useMemory(reason) {
    store.mode = 'memory';
    store.reason = reason;
    store.ready = true;
    const demo = K.demoData();
    store.data = {
      assets: demo.assets.map((a) => Object.assign({}, a)),
      txs: demo.txs.map((t) => Object.assign({}, t)),
      settings: Object.assign({}, demo.settings),
      rules: {},
    };
    emit();
  }

  // ---------- this browser's own storage ----------
  const LOCAL_KEY = 'kk:data';
  const readLocal = () => {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); } catch (e) { raw = null; }
    const o = raw && typeof raw === 'object' ? raw : {};
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    return {
      assets: (Array.isArray(o.assets) ? o.assets : [])
        .filter((a) => a && typeof a === 'object' && a.id && (a.currency === 'VND' || a.currency === 'JPY'))
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
      txs: sortTx((Array.isArray(o.txs) ? o.txs : []).filter(
        (t) => t && typeof t === 'object' && t.id && K.validDate(t.date) && isFinite(t.amount) && (t.kind === 'exp' || t.kind === 'inc')
      )),
      settings: obj(o.settings),
      rules: obj(o.rules),
    };
  };
  function useLocal() {
    try {
      const probe = 'kk:probe';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
    } catch (e) {
      return useMemory('local'); // storage is switched off in this browser
    }
    store.mode = 'local';
    store.ready = true;
    store.data = readLocal();
    // Another tab of the same site changed the ledger: pick it up.
    window.addEventListener('storage', (e) => {
      if (e.key !== LOCAL_KEY) return;
      store.data = readLocal();
      emit();
    });
    emit();
  }
  // In-memory modes change store.data directly; "local" then writes the whole ledger back.
  const inMem = () => store.mode === 'memory' || store.mode === 'local';
  const commit = () => {
    if (store.mode === 'local') {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(Object.assign({ v: 1 }, store.data)));
      } catch (e) {
        emit();
        throw { code: 'local_full', message: 'browser storage refused the write' };
      }
    }
    emit();
  };

  const guard = () => {
    if (!store.ready) throw { code: 'not_ready', message: 'still loading' };
  };

  // Write items into a month document without touching the other entries in it.
  const ledgerWrite = (month, items) =>
    queue('ledger/' + month, async () => {
      const ref = db.doc('ledger/' + month);
      if (monthDocs.has(month)) return ref.update({ items });
      const snap = await ref.get();
      if (snap.exists) return ref.update({ items });
      if (snap.metadata && snap.metadata.fromCache && !fresh.ledger) throw { code: 'unavailable', message: 'offline' };
      const live = {};
      for (const k in items) if (items[k]) live[k] = items[k];
      return ref.set({ items: live });
    });

  store.saveTx = async (tx, prev) => {
    guard();
    const t = clean(tx);
    if (!t.id) t.id = K.uid('t');
    if (!t.createdAt) t.createdAt = Date.now();
    const id = t.id;
    if (inMem()) {
      store.data.txs = sortTx(store.data.txs.filter((x) => x.id !== id).concat([t]));
      commit();
      return t;
    }
    const body = Object.assign({}, t);
    delete body.id;
    const month = t.date.slice(0, 7);
    if (prev && prev.date.slice(0, 7) !== month) await ledgerWrite(prev.date.slice(0, 7), { [id]: null });
    await ledgerWrite(month, { [id]: body });
    return t;
  };

  store.deleteTx = async (tx) => {
    guard();
    if (inMem()) {
      store.data.txs = store.data.txs.filter((x) => x.id !== tx.id);
      return commit();
    }
    await ledgerWrite(tx.date.slice(0, 7), { [tx.id]: null });
  };

  store.saveAsset = async (acc) => {
    guard();
    const a = clean(acc);
    if (!a.id) a.id = K.uid('a');
    a.balance = Number(a.balance) || 0;
    if (inMem()) {
      store.data.assets = store.data.assets.filter((x) => x.id !== a.id).concat([a]).sort((x, y) => (x.order || 0) - (y.order || 0));
      commit();
      return a;
    }
    const body = Object.assign({}, a);
    delete body.id;
    await queue('assets/' + a.id, () => db.doc('assets/' + a.id).set(body));
    return a;
  };

  store.deleteAsset = async (id) => {
    guard();
    if (inMem()) {
      store.data.assets = store.data.assets.filter((x) => x.id !== id);
      return commit();
    }
    await queue('assets/' + id, () => db.doc('assets/' + id).delete());
  };

  store.saveSettings = async (patch) => {
    guard();
    const next = clean(Object.assign({}, store.data.settings, patch));
    if (inMem()) {
      store.data.settings = next;
      return commit();
    }
    await queue('meta/settings', () => db.doc('meta/settings').set(next));
  };

  store.setRule = async (key, category) => {
    guard();
    if (!key) return;
    if (inMem()) {
      if (category) store.data.rules[key] = category;
      else delete store.data.rules[key];
      return commit();
    }
    await queue('meta/rules', async () => {
      const ref = db.doc('meta/rules');
      if (store.hasRules) return ref.update({ map: { [key]: category || null } });
      const snap = await ref.get();
      if (snap.exists) return ref.update({ map: { [key]: category || null } });
      return ref.set({ map: category ? { [key]: category } : {} });
    });
  };

  // Receipt images go to the artifact's asset store; the record keeps only the id.
  store.uploadImage = async (blob) => {
    if (!store.assets || store.mode !== 'db') return null;
    try {
      const r = await store.assets.upload(blob);
      return r && r.id ? r.id : null;
    } catch (e) {
      return null;
    }
  };

  store.errorText = (e) => {
    const code = e && e.code;
    if (code === 'not_ready') return 'まだ読み込み中です。少し待ってからもう一度お試しください。';
    if (code === 'local_full') return 'このブラウザに保存できませんでした。ブラウザの保存領域がいっぱいか、保存が止められています。';
    if (code === 'quota_exceeded') return '保存できる量の上限に達しました。古い記録を整理してください。';
    if (code === 'invalid_argument') return '保存できませんでした。このページの持ち主だけが記録できます。';
    if (code === 'revoked' || code === 'not_granted') return '保存先につながっていません。ページを開き直してください。';
    return '保存できませんでした。通信を確認してもう一度お試しください。';
  };
})();
