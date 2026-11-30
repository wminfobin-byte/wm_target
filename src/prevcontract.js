(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.prevcontract = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const classify = typeof require === 'function' ? require('./classify.js') : WMT.classify;
  const inputs = typeof require === 'function' ? require('./inputs.js') : WMT.inputs;

  const CATS = ['뇌새김 영어', '제2외국어', '톡이즈'];
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dayOf = v => { const d = inputs.toDate(v); return d ? ymd(d) : ''; };
  const txt = v => (v == null ? '' : String(v));
  const hasAny = (v, kws) => kws.some(k => txt(v).includes(k));

  // 오늘보다 앞선 WM_고객관리_YYYY-MM-DD.xlsx 날짜 중 최근 3개(오래된 순)
  function pickSourceDates(fileNames, today) {
    const set = new Set();
    for (const n of fileNames) {
      const m = /WM_고객관리_(\d{4}-\d{2}-\d{2})/.exec(n);
      if (m && m[1] < today) set.add(m[1]);
    }
    return [...set].sort().slice(-3);
  }

  // 한 날짜의 브랜드별 DB 수·일계약. unknown은 코드·타입만(고객정보 없음).
  function countDay(dbRows, contractRows, date) {
    const out = { unknown: [] };
    for (const c of CATS) out[c] = { db: 0, day: 0 };
    for (const r of dbRows) {
      if (dayOf(r['분배일']) !== date) continue;
      if (hasAny(r['OB명'], ['관리자', '군자', '보관'])) continue;
      if (hasAny(r['DB정보'], ['재콜', '특가판매', 'IN'])) continue;
      const code = txt(r['매체코드']), type = txt(r['제품(코드)타입']);
      const k = classify.dbCategory(type, code);
      out[k.cat].db++;
      if (k.unknown) out.unknown.push({ code, productType: type });
    }
    for (const r of contractRows) {
      if (dayOf(r['분배일']) !== date || dayOf(r['신청일']) !== date) continue;
      if (hasAny(r['코드번호'], ['재콜', '특가판매'])) continue;
      if (hasAny(r['담당자'], ['군자', '관리자'])) continue;
      const b = classify.brandCategory(txt(r['분류']));
      out[b === '기타' ? '뇌새김 영어' : b].day++;
    }
    return out;
  }

  const WEIGHTS = [0.1, 0.2, 0.3]; // 오래된 날부터
  function expectation(days, requested) {
    if (requested == null) requested = 60;
    const keys = { '뇌새김 영어': '뇌새김', '제2외국어': '제2외국어', '톡이즈': '톡이즈' };
    const base = {};
    for (const c of CATS) {
      let s = 0;
      days.forEach((d, i) => {
        const x = d.counts[c];
        s += x.db ? x.db * (x.day / x.db) * WEIGHTS[i] : 0;
      });
      base[keys[c]] = c === '뇌새김 영어' ? s : s / 2;
    }
    const sum = Object.values(base).reduce((a, b) => a + b, 0);
    const final = {};
    for (const k of Object.keys(base)) final[k] = sum ? base[k] + (requested - sum) * base[k] / sum : 0;
    return { base, final };
  }

  return { pickSourceDates, countDay, expectation };
});
