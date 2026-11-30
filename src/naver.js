(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.naver = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = { agencyRateTb: 0.8, agencyRateSp: 0.85, langTargetDivisor: 1.5 };

  // naver_tb / naver_sp 코드: 종류, 상품, 시간(AM/PM)
  const NAVER_RE = /naver_(tb|sp)_([A-Za-z]+)\d*_.*?_(\d{1,2})(AM|PM)(?![A-Za-z])/i;
  const isNaverSlotCode = code => code != null && /naver_(tb|sp)_/i.test(String(code));

  function parseNaverCode(code) {
    if (code == null) return null;
    const m = NAVER_RE.exec(String(code));
    if (!m) return null;
    const h = Number(m[3]);
    const ampm = m[4].toUpperCase();
    let hour = h % 12;
    if (ampm === 'PM') hour += 12;
    return { kind: m[1].toLowerCase(), product: m[2].toLowerCase(), hour };
  }

  // 엑셀 K열과 같은 언어 판정
  function isLangProduct(product) {
    const p = String(product == null ? '' : product).toLowerCase();
    return /ja|cn|es|fr/.test(p);
  }

  const isBlank = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v));

  function slotUnitPrices(slot, settings) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    const { cost, product, share, inflowDb } = slot || {};
    const kind = String((slot && slot.kind) || '').toLowerCase();
    if (isBlank(cost) || isBlank(inflowDb) || Number(inflowDb) <= 0) return null;
    const sh = isBlank(share) ? 1 : Number(share);
    const rate = kind === 'sp' ? s.agencyRateSp : s.agencyRateTb;
    const net = Number(cost) * rate;
    const actual = net * sh / Number(inflowDb);
    const target = isLangProduct(product) ? actual / s.langTargetDivisor : actual;
    return { target, actual };
  }

  return { parseNaverCode, isNaverSlotCode, isLangProduct, slotUnitPrices, DEFAULTS };
});
