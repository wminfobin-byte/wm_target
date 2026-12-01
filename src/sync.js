(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.sync = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 설정 동기화(2026-12-01 사용자 요청): 이 PC에서 [설정 올리기]를 누르면 공용폴더 00 DB_분배/_자동백업/에 파일 하나로 저장하고,
  // 다른 PC는 공용폴더를 연결할 때 그 파일이 자기가 마지막으로 받은 것보다 새것이면 저절로 가져온다(내려받기 없음).
  // 담는 것: 브라우저 저장소 전부(온마 광고비 글, 정가표, 부킹 슬롯, 슬롯 상품·비중·유입 DB, 수기 단가, ID 매핑, 설정, 날짜별 기록).
  // 상담원 이름·ID는 들어가지만 고객 정보는 저장소에 없어서 들어가지 않는다. 사내 공용폴더에만 둔다.
  const DIR = '_자동백업'; // 백업과 같은 폴더(2026-12-01 사용자 요청). 백업 정리는 날짜 붙은 .xlsx만 지워서 이 파일은 안전하다
  const FILE = '일일목표_설정.json';
  const STORES = ['posts', 'rateCards', 'slots', 'allocs', 'manualPrices', 'idMap', 'settings', 'days'];
  const META_KEY = 'syncMeta'; // settings 저장소 안 이 PC의 동기화 기록(파일에는 넣지 않는다)

  // dump: {저장소: [기록…]}. 반환 파일 객체
  function pack(dump, savedAt, by) {
    const stores = {};
    for (const s of STORES) {
      const rows = (dump && dump[s]) || [];
      stores[s] = s === 'settings' ? rows.filter(r => r && r.key !== META_KEY) : rows;
    }
    return { app: 'wm_target', version: 1, savedAt, by: by || '', stores };
  }

  // 파일 글 → 파일 객체. 모양이 다르면 오류.
  function parse(text) {
    const o = JSON.parse(text);
    if (!o || o.app !== 'wm_target' || !o.stores || typeof o.savedAt !== 'number') throw new Error('일일 목표 도구 설정 파일이 아니에요');
    for (const s of STORES) if (!Array.isArray(o.stores[s] || [])) throw new Error(s + ' 값이 목록이 아니에요');
    return o;
  }

  // 가져올지: 이 PC가 마지막으로 올리거나 받은 시각보다 파일이 새것일 때만
  function shouldApply(file, meta) {
    if (!file) return false;
    const last = meta && typeof meta.at === 'number' ? meta.at : 0;
    return file.savedAt > last;
  }

  // 파일 → {저장소: 기록들}. settings에는 이 PC의 동기화 기록을 다시 얹는다.
  function unpack(file, meta) {
    const out = {};
    for (const s of STORES) out[s] = (file.stores[s] || []).slice();
    out.settings = out.settings.filter(r => r && r.key !== META_KEY);
    if (meta) out.settings.push(Object.assign({}, meta, { key: META_KEY }));
    return out;
  }

  const counts = file => STORES.reduce((o, s) => (o[s] = (file.stores[s] || []).length, o), {});

  return { DIR, FILE, STORES, META_KEY, pack, parse, shouldApply, unpack, counts };
});
