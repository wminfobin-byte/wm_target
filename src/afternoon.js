(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.afternoon = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const reports = typeof require === 'function' ? require('./reports.js') : WMT.reports;
  const booking = typeof require === 'function' ? require('./booking.js') : WMT.booking;
  const naver = typeof require === 'function' ? require('./naver.js') : WMT.naver;
  const pricing = typeof require === 'function' ? require('./pricing.js') : WMT.pricing;

  const DEFAULTS = {
    afternoonCutoffHour: pricing.DEFAULTS.afternoonCutoffHour, // 이 시각 이상 슬롯만 오후 예상
    afternoonLastHour: 16,                                      // 이 시각 이하 슬롯만 오후 예상
    afternoonGeneralPrice: 25000,                               // 오후 일반 건당(뇌새김 영어, 제2외국어)
    afternoonGeneralPriceTalkis: 15000,                         // 오후 일반 건당(톡이즈)
    productLabels: { tw: '영어', japer: '일본어' },
  };

  const sum = a => a.reduce((s, x) => s + x, 0);
  const isBlank = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v));

  function colLetter(index) {
    let n = index + 1, s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  // 라벨 → 상품 코드. (영), (영어), (일본어) 같은 괄호 안 글자로 productLabels를 뒤집어 찾는다.
  function productOf(label, productLabels) {
    const m = /[(（]([^)）]+)[)）]/.exec(label);
    if (!m) return null;
    const p = m[1].trim();
    for (const code of Object.keys(productLabels)) {
      const full = String(productLabels[code]);
      if (p && full.startsWith(p)) return code;
    }
    return null;
  }
  // 괄호 안에 상품이 여럿이면('12시(영, 일)') 모두. 하나라도 모르면 null.
  function productsOf(label, productLabels) {
    const m = /[(（]([^)）]+)[)）]/.exec(label);
    if (!m) return null;
    const out = [];
    for (const tok of m[1].split(/[,，/·+]/).map(s => s.trim()).filter(Boolean)) {
      const code = Object.keys(productLabels).find(c => String(productLabels[c]).startsWith(tok));
      if (!code) return null;
      if (!out.includes(code)) out.push(code);
    }
    return out.length ? out : null;
  }
  // 한 열을 여러 상품이 나눌 때 사람 몫: 상품 브랜드(일본어 등 언어 → 제2외국어, talkis → 톡이즈, 나머지 → 뇌새김)와 사람 그룹 브랜드가 같아야 한다
  const brandOfProduct = p => (/talkis/i.test(p) ? '톡이즈' : naver.isLangProduct(p) ? '제2외국어' : '뇌새김');
  const brandOfGroup = g => (g === '톡이즈' ? '톡이즈' : /^제2외국어/.test(g || '') ? '제2외국어' : '뇌새김');
  const fits = (col, p) => !col.brand || brandOfGroup(p.group) === col.brand;
  const keyOf = col => col.key || col.col;

  // 분배표(오늘자) 기준표의 오후 블록(11/27 AI~AW, 열이 밀린 날은 readBlock이 찾은 위치)을 열 정보와 사람별 수량으로 읽는다. 사람 행 파싱은 reports.readBlock을 쓴다.
  function readPlan(wb, settings) {
    const st = Object.assign({}, DEFAULTS, settings || {});
    const labels = Object.assign({}, DEFAULTS.productLabels, (settings && settings.productLabels) || {});
    const { persons: raw, colNames, pmFirst, warnings: blockWarnings } = reports.readBlock(wb);
    const first = pmFirst;
    const PM_N = colNames.pm.length; // 오후 블록 너비(분류명으로 정해진다)
    // 분류명 없는 열의 값은 알린다(오전 분류명 경고는 오후 예상과 상관없어 뺀다)
    const warnings = (blockWarnings || []).filter(w => !/^오전 분류명/.test(w));
    const columns = [];
    const keys = [];
    for (let i = 0; i < PM_N; i++) keys.push(colLetter(first + i));

    const hasValues = i => raw.some(p => p.pm[i] > 0);

    for (let i = 0; i < PM_N; i++) {
      const label = colNames.pm[i];
      const col = keys[i];
      if (!label) { if (hasValues(i)) warnings.push(col + '열에 분류명 없이 값이 있어 건너뜁니다.'); continue; }
      const hm = /^\s*(\d{1,2})\s*시/.exec(label);
      if (/오후/.test(label)) {
        if (hm) warnings.push(col + '열 "' + label + '"은 슬롯과 오후 일반이 합쳐진 이름입니다. 오후 일반으로 계산합니다.');
        columns.push({ col, label, kind: 'general' });
      } else if (hm) {
        const hour = +hm[1];
        if (hour < st.afternoonCutoffHour || hour > st.afternoonLastHour) {
          warnings.push(col + '열 "' + label + '"은 오후 예상 시간대(' + st.afternoonCutoffHour + '시~' + st.afternoonLastHour + '시)가 아니어서 건너뜁니다.');
          continue;
        }
        const products = productsOf(label, labels);
        if (!products) { warnings.push(col + '열 "' + label + '"의 상품을 알 수 없어 건너뜁니다.'); continue; }
        const slotKind = /스페셜/.test(label) ? 'sp' : 'tb';
        if (products.length === 1) columns.push({ col, label, kind: 'slot', hour, product: products[0], slotKind });
        // 12시(영, 일)처럼 한 열에 두 상품(2026-12-02 사용자 설명): 상품마다 열 하나로 나누고 그 브랜드 그룹 사람 몫만 센다. 비중은 ①에서 손으로 넣는다.
        else for (const product of products) columns.push({ col, key: col + ':' + product, tag: label + ' · ' + (labels[product] || product), label, kind: 'slot', hour, product, slotKind, brand: brandOfProduct(product) });
      } else if (hasValues(i)) {
        // 11/30처럼 오후에 '홈페이지'·'ML 6계열' 같은 일반 DB 열을 따로 둔 날: 오후 일반과 같은 건당 단가로 센다
        columns.push({ col, label, kind: 'general' });
      }
    }

    const used = new Set(columns.map(c => c.col));
    const persons = [];
    let noId = 0;
    for (const p of raw) {
      const counts = {};
      for (let i = 0; i < PM_N; i++) if (p.pm[i] > 0 && used.has(keys[i])) counts[keys[i]] = p.pm[i];
      if (!p.id) { if (Object.keys(counts).length) noId++; continue; }
      persons.push({ id: p.id, group: p.group, counts });
    }
    if (noId) warnings.push('상담원 ID가 없는 사람 ' + noId + '명의 오후 예상은 건너뜁니다.');
    return { columns, persons, warnings };
  }

  // 오후 예상 광고비 행. 슬롯 열은 슬롯 광고비 x 대행비 / 예상 수량 = 단가, 일반 열은 25,000(톡이즈 15,000) x 수량.
  function expectedRows(plan, ctx) {
    ctx = ctx || {};
    const st = Object.assign({}, booking.DEFAULTS, naver.DEFAULTS, DEFAULTS, ctx.settings || {});
    const expected = ctx.expectedCounts || {};
    const warnings = Array.isArray(ctx.warnings) ? ctx.warnings : [];
    const allocs = ctx.allocs || [];
    const rows = [];
    const mk = (person, col, target, actual, rule, reason, slotId) => {
      const r = { src: 'afternoon', consultantId: person.id, group: person.group, code: '오후예상:' + (col.tag || col.label), qty: person.counts[col.col], target, actual, rule, reason };
      if (slotId) r.slotId = slotId;
      return r;
    };
    const slotIdOf = col => ctx.distDate + '|' + col.hour + '|' + col.slotKind;
    const shareOf = col => {
      const a = allocs.find(x => x.slotId === slotIdOf(col) && String(x.product).toLowerCase() === col.product);
      return a && !isBlank(a.share) ? Number(a.share) : null;
    };
    // 한 슬롯을 두 열(상품)이 나누는데 비중이 빠졌으면 경고
    const bySlot = new Map();
    for (const col of plan.columns) if (col.kind === 'slot') {
      const id = slotIdOf(col);
      if (!bySlot.has(id)) bySlot.set(id, []);
      bySlot.get(id).push(col);
    }
    for (const [id, cols] of bySlot) {
      if (cols.length > 1 && cols.some(c => shareOf(c) === null))
        warnings.push(cols.map(c => c.col + '열 "' + c.label + '"').join(', ') + ': 한 슬롯을 두 상품이 나눔 — 비중 입력 필요 (① RAW 단가의 슬롯 상품·비중 ' + id + ')');
    }
    for (const col of plan.columns) {
      const people = plan.persons.filter(p => p.counts[col.col] > 0 && fits(col, p));
      if (!people.length) continue;
      if (col.kind === 'general') {
        for (const p of people) {
          const price = p.group === '톡이즈' ? st.afternoonGeneralPriceTalkis : st.afternoonGeneralPrice;
          const v = p.counts[col.col] * price;
          rows.push(mk(p, col, v, v, '오후예상', ''));
        }
        continue;
      }
      const slot = (ctx.slots || []).find(s => s.date === ctx.distDate && +s.hour === col.hour && s.kind === col.slotKind);
      const cost = slot && !(slot.check && !slot.confirmed) ? booking.slotCost(slot, st) : null;
      if (cost === null || cost === undefined) {
        const reason = !slot ? '오후 슬롯 없음' : slot.check && !slot.confirmed ? '오후 슬롯 확인 필요' : '오후 슬롯 광고비 없음';
        for (const p of people) rows.push(mk(p, col, null, null, '미매칭', reason));
        continue;
      }
      const given = expected[keyOf(col)];
      const n = given === undefined || given === null ? sum(people.map(p => p.counts[col.col] || 0)) : Number(given);
      const share = shareOf(col);
      // 한 열을 두 상품이 나누는데 비중이 없으면 광고비를 두 번 세게 되니 계산하지 않는다
      if (col.brand && share === null) {
        for (const p of people) rows.push(mk(p, col, null, null, '미매칭', '비중 미입력(① 슬롯 상품·비중)'));
        continue;
      }
      const u = naver.slotUnitPrices({ cost, kind: col.slotKind, product: col.product, share: share === null ? 1 : share, inflowDb: n }, st);
      if (!u) {
        for (const p of people) rows.push(mk(p, col, null, null, '미매칭', '오후 예상 수량 없음'));
        continue;
      }
      for (const p of people) {
        const k = p.counts[col.col];
        rows.push(mk(p, col, k * u.target, k * u.actual, '오후예상', '', slotIdOf(col)));
      }
    }
    return rows;
  }

  // 오후 예상 행 중 광고비가 실제로 들어간 슬롯 ID(date|hour|kind). 다음 분배일의 전일 슬롯 0원 판정에 쓴다.
  function carriedSlotIdsOf(rows) {
    const out = new Set();
    for (const r of rows || []) if (r.slotId && r.rule === '오후예상' && r.target !== null && r.target !== undefined) out.add(r.slotId);
    return [...out].sort();
  }

  return { readPlan, expectedRows, carriedSlotIdsOf, fits, keyOf, productsOf, DEFAULTS };
});
