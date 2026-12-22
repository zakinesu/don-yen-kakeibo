/* core.js — constants, formatting, amount parsing, and ledger maths. No DOM, no storage. */
(function () {
  const K = (window.K = {});

  K.DEFAULT_RATE = 170; // VND per 1 JPY, a placeholder until the user sets the real one
  K.CUR = {
    VND: { sym: '₫', name: 'ドン' },
    JPY: { sym: '¥', name: '円' },
  };

  K.EXP = [
    { id: 'food', name: '食料品', ico: '食', hint: 'groceries, supermarket, market, convenience store food' },
    { id: 'eatout', name: '外食・カフェ', ico: '外', hint: 'restaurants, cafes, street food, delivery, bars' },
    { id: 'transport', name: '交通・Grab', ico: '交', hint: 'Grab/Be/Xanh SM rides, taxi, fuel, parking, bike rental, bus, train' },
    { id: 'housing', name: '家賃・住居', ico: '住', hint: 'rent, deposit, management fee, furniture, repairs, cleaning service' },
    { id: 'utilities', name: '光熱・通信', ico: '光', hint: 'electricity (EVN), water, gas, internet, mobile phone' },
    { id: 'daily', name: '日用品・買い物', ico: '買', hint: 'household goods, clothes, electronics, online shopping' },
    { id: 'health', name: '医療・美容', ico: '医', hint: 'clinic, pharmacy, dental, gym, haircut, cosmetics' },
    { id: 'social', name: '娯楽・交際', ico: '遊', hint: 'entertainment, subscriptions, gifts, parties, Tet, weddings' },
    { id: 'travel', name: '旅行・一時帰国', ico: '旅', hint: 'flights, hotels, trips, trips back to Japan' },
    { id: 'official', name: 'ビザ・税・保険', ico: '公', hint: 'visa, work permit, TRC, taxes paid directly, insurance premiums, pension' },
    { id: 'fee', name: '手数料', ico: '手', hint: 'bank fees, remittance fees, ATM fees, exchange fees' },
    { id: 'other', name: 'その他', ico: '他', hint: 'anything else' },
  ];
  K.INC = [
    { id: 'salary', name: '給与', ico: '給', hint: 'monthly salary, net pay' },
    { id: 'bonus', name: '賞与', ico: '賞', hint: 'bonus, 13th month salary' },
    { id: 'side', name: '副業', ico: '副', hint: 'freelance, side jobs' },
    { id: 'windfall', name: '臨時収入', ico: '臨', hint: 'gifts received, refunds, sales of belongings, one-off income' },
    { id: 'interest', name: '利息・配当', ico: '利', hint: 'bank interest, dividends' },
    { id: 'other_in', name: 'その他の収入', ico: '他', hint: 'any other income' },
  ];
  K.CAT = {};
  K.EXP.forEach((c) => (K.CAT[c.id] = c));
  K.INC.forEach((c) => (K.CAT[c.id] = c));
  K.catName = (id) => (K.CAT[id] ? K.CAT[id].name : '未分類');
  K.catIco = (t) => (K.CAT[t.category] ? K.CAT[t.category].ico : '？');

  // Places where money sits. Balances are typed in (or read from a balance screenshot), never linked to a bank.
  K.ASSET_TYPES = [
    { id: 'cash', name: '現金' },
    { id: 'bank', name: '銀行預金' },
    { id: 'ewallet', name: '電子マネー' },
    { id: 'savings', name: '貯金' },
    { id: 'invest', name: '投資' },
    { id: 'debt', name: 'カード・借入（マイナス）' },
  ];
  K.typeName = (id) => (K.ASSET_TYPES.find((t) => t.id === id) || { name: 'その他' }).name;
  K.isSaving = (a) => !!a && (a.type === 'savings' || a.type === 'invest');
  K.KIND = { exp: '支出', inc: '収入' };

  // ---------- small utils ----------
  K.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  K.uid = (p) => (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad = (n) => String(n).padStart(2, '0');
  K.ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  K.today = () => K.ymd(new Date());
  K.thisMonth = () => K.today().slice(0, 7);
  K.addMonths = (ym, n) => {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  };
  K.daysIn = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  };
  K.monthLabel = (ym) => {
    const [y, m] = ym.split('-').map(Number);
    return y + '年' + m + '月';
  };
  K.dayLabel = (ymd) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return m + '月' + d + '日（' + '日月火水木金土'[new Date(y, m - 1, d).getDay()] + '）';
  };
  K.validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00').getTime());
  K.dayDiff = (a, b) => Math.round((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 86400000);

  // ---------- money formatting ----------
  K.fmt = (n, cur, o) => {
    n = Number(n) || 0;
    const v = Math.round(Math.abs(n)).toLocaleString('en-US');
    const sign = n < 0 && Math.round(Math.abs(n)) > 0 ? '−' : o && o.plus && n > 0 ? '+' : '';
    return sign + K.CUR[cur].sym + v;
  };
  // Compact Japanese units for chart labels: 1,250,000 -> 125万
  K.short = (n, cur) => {
    n = Number(n) || 0;
    const a = Math.abs(n);
    let s;
    if (a >= 1e8) s = (a / 1e8).toFixed(a >= 1e9 ? 1 : 2).replace(/\.?0+$/, '') + '億';
    else if (a >= 1e4) s = (a / 1e4).toFixed(a >= 1e6 ? 0 : 1).replace(/\.0$/, '') + '万';
    else s = Math.round(a).toLocaleString('en-US');
    return (n < 0 ? '−' : '') + (cur ? K.CUR[cur].sym : '') + s;
  };
  K.conv = (amt, from, to, rate) => {
    if (from === to) return amt;
    rate = Number(rate) || K.DEFAULT_RATE;
    return from === 'JPY' ? amt * rate : amt / rate;
  };
  K.other = (cur) => (cur === 'VND' ? 'JPY' : 'VND');

  // ---------- amount parsing ----------
  // Accepts 1.250.000 / 1,250,000 / 45k / 1tr2 / 1,25tr / 2 củ / 12万 / 1万2000 / 3億 / ¥1,480 / 85.000đ
  const toAscii = (s) =>
    String(s || '')
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[，]/g, ',')
      .replace(/[．]/g, '.')
      .replace(/[￥]/g, '¥');
  const plainNumber = (s) => {
    s = s.replace(/\s/g, '');
    if (!/^\d[\d.,]*$/.test(s)) return NaN;
    if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, '')); // grouped thousands
    const lastDot = s.lastIndexOf('.');
    const lastCom = s.lastIndexOf(',');
    if (lastDot >= 0 && lastCom >= 0) {
      const dec = Math.max(lastDot, lastCom);
      return Number(s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1));
    }
    return Number(s.replace(',', '.'));
  };
  K.currencyHint = (s) => {
    s = toAscii(s).toLowerCase();
    if (/円|¥|jpy|yen/.test(s)) return 'JPY';
    if (/₫|vnd|ドン|dong|đồng|đ(?![a-zà-ỹ])|\d\s*(k|tr|triệu|trieu|củ|nghìn|ngàn)(?![a-zà-ỹ])/.test(s)) return 'VND';
    return null;
  };
  K.parseAmount = (input) => {
    const raw = toAscii(input).trim();
    if (!raw) return null;
    const currency = K.currencyHint(raw);
    let s = raw.toLowerCase().replace(/[¥₫]|vnd|jpy|yen|円|ドン|dong|đồng|đ$/g, '').trim();
    const neg = /^[-−]/.test(s);
    s = s.replace(/^[-−+]/, '').trim();
    let m, v = NaN;
    if ((m = s.match(/^([\d.,]+)\s*(?:tr|triệu|trieu|củ|cu)\s*(\d*)$/))) {
      v = plainNumber(m[1]) * 1e6 + (m[2] ? Number('0.' + m[2]) * 1e6 : 0);
    } else if ((m = s.match(/^([\d.,]+)\s*(?:k|nghìn|nghin|ngàn|ngan)$/))) {
      v = plainNumber(m[1]) * 1e3;
    } else if ((m = s.match(/^([\d.,]+)\s*億\s*(?:([\d.,]+)\s*万)?$/))) {
      v = plainNumber(m[1]) * 1e8 + (m[2] ? plainNumber(m[2]) * 1e4 : 0);
    } else if ((m = s.match(/^([\d.,]+)\s*万\s*([\d.,]*)$/))) {
      v = plainNumber(m[1]) * 1e4 + (m[2] ? plainNumber(m[2]) : 0);
    } else {
      v = plainNumber(s);
    }
    if (!isFinite(v)) return null;
    v = Math.round(v);
    return { amount: neg ? -v : v, currency };
  };

  // ---------- ledger maths ----------
  K.txRate = (t, rate) => Number(t.rate) || Number(rate) || K.DEFAULT_RATE;

  K.assetBalance = (a) => Number(a.balance) || 0;
  // Latest balance recorded on or before a date; null when nothing was recorded yet.
  K.assetAt = (a, ymd) => {
    const h = a.history || {};
    let best = null;
    for (const d in h) if (d <= ymd && (best === null || d > best)) best = d;
    return best === null ? null : Number(h[best]) || 0;
  };

  // Past flows use the rate saved on each record, so old months never shift when the rate moves.
  K.monthStats = (txs, month, base, rate) => {
    const s = {
      month, income: 0, expense: 0, net: 0, savedIn: 0, savedOut: 0, count: 0,
      exp: {}, inc: {},
      orig: { exp: { VND: 0, JPY: 0 }, inc: { VND: 0, JPY: 0 } },
      split: { exp: { VND: 0, JPY: 0 }, inc: { VND: 0, JPY: 0 } },
    };
    const add = (map, cat, cur, v) => {
      const e = map[cat] || (map[cat] = { VND: 0, JPY: 0, total: 0 });
      e[cur] += v;
      e.total += v;
    };
    for (const t of txs) {
      if (t.date.slice(0, 7) !== month || (t.kind !== 'exp' && t.kind !== 'inc')) continue;
      s.count++;
      const k = t.kind;
      const v = K.conv(t.amount, t.currency, base, K.txRate(t, rate));
      s[k === 'exp' ? 'expense' : 'income'] += v;
      s.orig[k][t.currency] += t.amount;
      s.split[k][t.currency] += v;
      add(s[k], t.category || (k === 'exp' ? 'other' : 'other_in'), t.currency, v);
    }
    s.net = s.income - s.expense;
    return s;
  };

  K.series = (txs, months, base, rate) => months.map((m) => K.monthStats(txs, m, base, rate));

  // Net worth at each month end from the recorded balances, valued at the current rate.
  K.netWorthSeries = (assets, months, base, rate) => {
    const today = K.today();
    const out = [];
    months.forEach((m) => {
      let end = m + '-' + String(K.daysIn(m)).padStart(2, '0');
      if (end > today) end = today;
      let total = 0, any = false;
      assets.forEach((a) => {
        const v = K.assetAt(a, end);
        if (v === null) return;
        any = true;
        total += K.conv(v, a.currency, base, rate);
      });
      if (any) out.push({ month: m, value: total });
    });
    return out;
  };

  K.findDup = (txs, c) =>
    txs.find(
      (t) =>
        t.kind === c.kind && t.currency === c.currency && Math.round(t.amount) === Math.round(c.amount) &&
        Math.abs(K.dayDiff(t.date, c.date)) <= 1
    );

  K.ruleKey = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[.$\/\[\]#"'`\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);

  // Built-in keyword guesses, used before any learned rule exists.
  const KW = [
    ['transport', /grab(?!food|mart)|be ?bike|xanh ?sm|taxi|タクシー|バイク|ガソリン|xăng|gửi xe|駐輪|駐車|電車|バス|vinbus/i],
    ['eatout', /grabfood|shopeefood|highlands|phúc long|phuc long|starbucks|cà phê|ca phe|cafe|coffee|カフェ|コーヒー|phở|pho |bún|cơm|quán|nhà hàng|ランチ|昼|夕食|ディナー|居酒屋|レストラン|飲み|bia|ビール|trà sữa/i],
    ['food', /winmart|co\.?op|bách hóa|bach hoa|lotte ?mart|aeon|イオン|スーパー|siêu thị|chợ|市場|食材|circle ?k|familymart|ministop|7-?eleven|コンビニ/i],
    ['utilities', /evn|điện|電気|nước|水道|ガス|viettel|vnpt|fpt|mobifone|vinaphone|internet|ネット|wifi|sim|携帯|スマホ代|通信/i],
    ['housing', /thuê nhà|tiền nhà|家賃|rent|敷金|管理費|家具|掃除|修理/i],
    ['health', /pharmacity|long châu|an khang|薬|nhà thuốc|病院|bệnh viện|クリニック|歯|ジム|gym|美容|散髪|cắt tóc|spa|マッサージ/i],
    ['daily', /shopee(?!food)|lazada|tiki|uniqlo|無印|muji|日用品|洗剤|服|衣類|家電|amazon/i],
    ['social', /netflix|spotify|youtube|cgv|映画|カラオケ|プレゼント|ギフト|飲み会|tết|ご祝儀|mừng cưới|ゲーム|サブスク/i],
    ['travel', /vietjet|vietnam airlines|bamboo|ana|jal|航空|フライト|agoda|booking|ホテル|khách sạn|旅行|帰国|ツアー/i],
    ['official', /visa|ビザ|work permit|労働許可|trc|thuế|税|bảo hiểm|保険|年金|住民税/i],
    ['fee', /phí|手数料|fee/i],
  ];
  const KW_INC = [
    ['salary', /給料|給与|lương|luong|salary|payroll/i],
    ['bonus', /賞与|ボーナス|bonus|thưởng/i],
    ['side', /副業|フリーランス|freelance|報酬/i],
    ['interest', /利息|配当|lãi|interest|dividend/i],
    ['windfall', /臨時|返金|refund|お祝い|売却|メルカリ|還付/i],
  ];
  K.guessCategory = (text, kind, rules) => {
    const key = K.ruleKey(text);
    if (!key) return null;
    if (rules) {
      if (rules[key] && K.CAT[rules[key]]) return rules[key];
      for (const k in rules) if (k.length >= 3 && key.includes(k) && K.CAT[rules[k]]) return rules[k];
    }
    for (const [cat, re] of kind === 'inc' ? KW_INC : KW) if (re.test(text)) return cat;
    return null;
  };
  K.looksIncome = (text) => /^\s*\+/.test(text) || KW_INC.some(([, re]) => re.test(text)) || /収入|入金/.test(text);

  // ---------- clearly marked sample data ----------
  let demoCache = null;
  K.demoData = () => {
    if (demoCache && demoCache.day === K.today()) return demoCache.data;
    let seed = 20261222;
    const rnd = () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const between = (a, b, step) => Math.round((a + rnd() * (b - a)) / step) * step;
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const today = K.today();
    const cur = K.thisMonth();
    const first = K.addMonths(cur, -5);
    const txs = [];
    let n = 0;
    const ends = [];
    for (let i = 0; i < 6; i++) {
      const m = K.addMonths(first, i);
      const last = m === cur ? Number(today.slice(8)) : K.daysIn(m);
      ends.push(m + '-' + pad(last));
      const rate = 167 + i;
      const put = (day, kind, amount, currency, category, memo, extra) => {
        if (day > last) return;
        txs.push(Object.assign({ id: 'd' + ++n, date: m + '-' + pad(day), kind, amount, currency, category, memo, rate, source: 'sample' }, extra));
      };
      put(5, 'inc', 46000000, 'VND', 'salary', '給与');
      put(25, 'inc', 30000, 'JPY', 'side', '翻訳の副業');
      put(3, 'exp', 13000000, 'VND', 'housing', '家賃');
      put(10, 'exp', between(900000, 1500000, 1000), 'VND', 'utilities', 'EVN 電気代');
      put(12, 'exp', 250000, 'VND', 'utilities', 'インターネット');
      put(15, 'exp', 1480, 'JPY', 'social', '動画サブスク');
      for (let j = 0; j < 13; j++) put(1 + Math.floor(rnd() * 28), 'exp', between(45000, 320000, 1000), 'VND', 'eatout', pick(['Phở', 'Cà phê', 'ランチ', 'Bún chả', 'カフェ', 'Cơm tấm']));
      put(1 + Math.floor(rnd() * 27), 'exp', between(550000, 900000, 1000), 'VND', 'eatout', '居酒屋');
      for (let j = 0; j < 7; j++) put(1 + Math.floor(rnd() * 28), 'exp', between(180000, 620000, 1000), 'VND', 'food', 'スーパー');
      for (let j = 0; j < 10; j++) put(1 + Math.floor(rnd() * 28), 'exp', between(22000, 95000, 1000), 'VND', 'transport', 'Grab');
      for (let j = 0; j < 2; j++) put(1 + Math.floor(rnd() * 28), 'exp', between(150000, 900000, 1000), 'VND', 'daily', 'ネット通販');
      if (i % 2 === 0) put(18, 'exp', between(300000, 700000, 1000), 'VND', 'health', '薬局');
      if (i % 2 === 1) put(20, 'exp', 110000, 'VND', 'fee', '日本への送金手数料');
      if (i === 3) put(8, 'exp', 68000, 'JPY', 'travel', '一時帰国の航空券', { special: true });
      if (i === 4) put(14, 'inc', 50000, 'JPY', 'windfall', 'お祝い');
      if (i === 2) put(22, 'exp', 3600000, 'VND', 'official', 'ビザ更新');
    }
    txs.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const asset = (id, name, type, currency, values, order) => {
      const history = {};
      values.forEach((v, i) => (history[ends[i]] = v));
      return { id, name, type, currency, balance: values[5], history, updatedOn: ends[5], order };
    };
    const assets = [
      asset('d_cash', '財布', 'cash', 'VND', [1500000, 2300000, 1800000, 2600000, 2100000, 2400000], 1),
      asset('d_vn', 'ベトナムの銀行', 'bank', 'VND', [38000000, 51000000, 58000000, 66000000, 79000000, 86000000], 2),
      asset('d_wallet', '電子マネー', 'ewallet', 'VND', [500000, 800000, 650000, 900000, 700000, 1100000], 3),
      asset('d_jp', '日本の銀行', 'bank', 'JPY', [420000, 448000, 477000, 437000, 515000, 543000], 4),
      asset('d_sav', '貯金（円）', 'savings', 'JPY', [1200000, 1258000, 1258000, 1316000, 1316000, 1374000], 5),
    ];
    const data = { assets, txs, settings: { base: 'JPY', rate: 172, budget: { amount: 30000000, currency: 'VND' } }, rules: {} };
    demoCache = { day: today, data };
    return data;
  };
})();
