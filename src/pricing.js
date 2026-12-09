(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.pricing = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const classify = typeof require === 'function' ? require('./classify.js') : WMT.classify;
  const naver = typeof require === 'function' ? require('./naver.js') : WMT.naver;
  const booking = typeof require === 'function' ? require('./booking.js') : WMT.booking;

  const DEFAULTS = { bulkPriceNoesaegim: 45000, bulkPriceTalkis: 30000, brandSearchPrice: 6500, homepagePrice: 0, afternoonCutoffHour: 11 };

  const pad = n => String(n).padStart(2, '0');
  const localYmd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const blank = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v));

  const NO_PREV = '전일 오후 예상 기록 없음 — 확인';

  function priceNaver(row, nc, ctx, st) {
    if (row.inflowAt == null || row.inflowAt === '' || isNaN(new Date(row.inflowAt).getTime()))
      return { target: null, actual: null, rule: '미매칭', reason: '유입 시각 없음' };
    const dt = new Date(new Date(row.inflowAt).getTime());
    if (nc.hour >= 20 && dt.getHours() < 6) dt.setDate(dt.getDate() - 1); // 자정 넘어 들어온 늦은 시간대 슬롯
    const date = localYmd(dt);
    const slotId = date + '|' + nc.hour + '|' + nc.kind;
    if (ctx.distDate && date < ctx.distDate) {
      const carried = ctx.carriedSlotIds;
      // 전일 오후 예상 기록이 없으면 0원으로 만들지 않고 정상 단가로 매긴 뒤 확인 표시
      if (carried === undefined || carried === null) {
        const r = slotPrice(date, slotId, nc, ctx, st);
        r.noPrevRecord = true;
        if (r.rule !== '미매칭') r.reason = NO_PREV;
        return r;
      }
      // 전날 오후 예상 행에 광고비가 실제로 들어간 슬롯만 0원. 저녁 슬롯·예상에 없던 슬롯은 정상 단가.
      const has = typeof carried.has === 'function' ? carried.has(slotId) : [].concat(carried).includes(slotId);
      if (has) return { target: 0, actual: 0, rule: '전일 예상 반영', reason: '전일 오후 예상에 광고비 반영됨' };
    }
    return slotPrice(date, slotId, nc, ctx, st);
  }

  function slotPrice(date, slotId, nc, ctx, st) {
    const slot = (ctx.slots || []).find(s => s.date === date && +s.hour === nc.hour && s.kind === nc.kind);
    if (!slot) return { target: null, actual: null, rule: '미매칭', reason: '슬롯 없음' };
    if (slot.check && !slot.confirmed) return { target: null, actual: null, rule: '미매칭', reason: '슬롯 확인 필요' };
    const alloc = (ctx.allocs || []).find(a => a.slotId === slotId && String(a.product).toLowerCase() === nc.product);
    if (!alloc || blank(alloc.inflowDb) || Number(alloc.inflowDb) === 0)
      return { target: null, actual: null, rule: '미매칭', reason: '유입 DB 미입력' };
    const cost = booking.slotCost(slot, st);
    if (cost === null || cost === undefined) return { target: null, actual: null, rule: '미매칭', reason: '슬롯 광고비 없음' };
    const p = naver.slotUnitPrices({ cost, kind: nc.kind, product: nc.product, share: alloc.share, inflowDb: alloc.inflowDb }, st);
    if (!p) return { target: null, actual: null, rule: '미매칭', reason: '유입 DB 미입력' };
    const dup = ctx.distDate && date === ctx.distDate && nc.hour >= st.afternoonCutoffHour;
    return { target: p.target, actual: p.actual, rule: '슬롯', reason: dup ? '(오후 예상 시간대 — 중복 확인)' : '' };
  }

  // 코드의 상품 토큰(영문+연도 두 자리, 예: Japer26) 중 첫 번째로 언어 판정(naver.isLangProduct와 같은 ja|cn|es|fr)
  function isLangCode(code) {
    for (const tok of String(code || '').split('_')) {
      const m = /^([A-Za-z]+)\d{2}$/.exec(tok);
      if (m) return naver.isLangProduct(m[1]);
    }
    return false;
  }

  function priceOne(row, ctx, st) {
    const code = row.code == null ? '' : String(row.code);
    const nc = naver.parseNaverCode(code);
    if (nc) return priceNaver(row, nc, ctx, st);
    if (naver.isNaverSlotCode(code)) return { target: null, actual: null, rule: '미매칭', reason: '코드 시각 해석 실패' };

    const lower = code.toLowerCase();
    const mp = (ctx.manualPrices || []).find(m => m.pattern && lower.includes(String(m.pattern).toLowerCase()));
    if (mp) {
      // 언어 코드(Japer26, cnper26 …)는 목표만 ÷ langTargetDivisor, 실제는 입력값 그대로
      const lang = isLangCode(code);
      const t = lang && Number.isFinite(Number(mp.target)) ? Number(mp.target) / st.langTargetDivisor : mp.target;
      return { target: t, actual: mp.actual, rule: '특수수기', reason: mp.pattern + (lang ? ' (언어 코드: 목표 ÷' + st.langTargetDivisor + ')' : '') };
    }

    const key = classify.priceKey(row.brand, code, st.mediaKeywords);
    const media = classify.mediaOf(code, st.mediaKeywords);
    const cum = ctx.cumMap && ctx.cumMap.get(key);
    if (cum !== undefined && cum !== null) return { target: cum, actual: cum, rule: '누적단가', reason: key };

    if (media === '홈페이지') return { target: st.homepagePrice, actual: st.homepagePrice, rule: '고정', reason: '홈페이지' };
    if (media === '브검') return { target: st.brandSearchPrice, actual: st.brandSearchPrice, rule: '고정', reason: '브검' };

    const bulk = row.brand === '톡이즈' ? st.bulkPriceTalkis : st.bulkPriceNoesaegim;
    return { target: bulk, actual: bulk, rule: '일괄', reason: '누적 단가 없음' + (media === '' ? ' (매체 없음)' : ': ' + key) };
  }

  function priceRows(rows, ctx) {
    ctx = ctx || {};
    const st = Object.assign({}, booking.DEFAULTS, naver.DEFAULTS, DEFAULTS, ctx.settings || {});
    return rows.map((row, i) => {
      const r = Object.assign({}, row, priceOne(row, ctx, st));
      const ov = ctx.overrides && ctx.overrides.get(i);
      if (ov !== undefined && ov !== null && !blank(ov)) {
        r.target = Number(ov); r.actual = Number(ov); r.rule = '수기'; r.reason = '수기 입력';
      }
      return r;
    });
  }

  return { priceRows, isLangCode, DEFAULTS, NO_PREV };
});
