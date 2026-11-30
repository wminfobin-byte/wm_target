(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.classify = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const has = (code, kw) => String(code == null ? '' : code).toLowerCase().includes(kw.toLowerCase());
  const firstOf = (code, rules, fallback) => {
    for (const [kws, val] of rules) if (kws.some(k => has(code, k))) return val;
    return fallback;
  };

  // 엑셀 Q열(매체)
  const MEDIA_RULES = [
    [['hp_in', 'hp2_in'], '홈페이지'],
    [['brand'], '브검'],
    [['gfa'], 'gfa'],
    [['facebook', 'insta', 'meta'], '메타'],
    [['kakao'], '카카오'],
    [['gdn'], 'gdn'],
    [['tiktok'], '틱톡'],
    [['daan'], '당근'],
  ];
  // 엑셀 R열(패키지)
  const PACKAGE_RULES = [
    [['talkis'], '톡이즈'],
    [['hp_in', 'hp2_in'], '홈페이지'],
    [['brand'], '브검'],
    [['tw'], '더위크'],
    [['japer'], '일본어'],
    [['cnper', 'esper', 'frper'], '제2외국어'],
  ];
  const MEDIA_LABEL = { gfa: 'GFA', gdn: 'GDN' };

  function mediaOf(code) { return firstOf(code, MEDIA_RULES, ''); }
  function packageOf(code) { return firstOf(code, PACKAGE_RULES, '결합'); }
  function priceKey(brand, code) {
    const m = mediaOf(code);
    const media = MEDIA_LABEL[m] || m;
    const pkg = packageOf(code);
    return pkg === '톡이즈' ? '톡이즈' + media + '톡이즈' : '뇌새김' + media + pkg;
  }

  // 패키지별 계약율 DB수 C2 수식 (순서 그대로. 엑셀의 두 번째 fhp_in은 오타라 shp_in으로 고침)
  const PACKAGE_NAME_RULES = [
    ['mati', '메타 AI'], ['L2E', '습관새김챌린지(L2E)'], ['V5Via', '비아지오 V5'], ['srobo', '삼성 AI 청소기'],
    ['talkis', '톡이즈'], ['frper', '프랑스어 더위크'], ['fhp_in', '프랑스어'], ['shp_in', '스페인어'],
    ['esper', '스페인어 더위크'], ['shp_in', '스페인어'], ['cnper', '중국어 더위크'], ['chn', '중국어'],
    ['chp', '중국어'], ['japer', '일본어 더위크'], ['jp', '일본어'], ['jhp_in', '일본어'],
    ['lggo', 'LG 스탠바이미 고'], ['trans23', 'AI 통번역기'], ['HXPRO5', '비아지오 HX5 프로'],
    ['galaxyb', '삼성 갤럭시북'], ['plus2', '삼성 노트북'], ['JBL', 'JBL 스피커'], ['Marsh', '마샬 스피커'],
    ['beam', 'LG 시네마빔'], ['Ultra', '애플 애플워치 울트라'], ['macmi', '애플 맥 미니'],
    ['GWUL', '삼성 갤럭시워치 울트라'], ['airmax', '애플 에어팟 맥스'], ['airpods24', '애플 에어팟4'],
    ['ipad', '애플 아이패드'], ['smarttv', '삼성 스마트 TV'], ['tj24', '더주니어'], ['TW', '더위크'],
  ];
  function packageName(code) {
    for (const [kw, name] of PACKAGE_NAME_RULES) if (has(code, kw)) return name;
    return '기타';
  }

  // §6.4b 브랜드 분류 키워드
  const OTHER_KW = ['mati', 'L2E', 'V5Via', 'srobo'];
  const LANG_KW = ['frper', 'fhp_in', 'esper', 'shp_in', 'cnper', 'chn', 'chp', 'japer', 'jp', 'jhp_in'];
  function brandCategory(text) {
    if (OTHER_KW.some(k => has(text, k))) return '기타';
    if (has(text, 'talkis')) return '톡이즈';
    if (LANG_KW.some(k => has(text, k))) return '제2외국어';
    return '뇌새김 영어';
  }

  function dbCategory(productType, code) {
    const t = String(productType == null ? '' : productType).trim();
    if (t.startsWith('뇌새김')) return { cat: '뇌새김 영어', unknown: false };
    if (t === '제2외국어') return { cat: '제2외국어', unknown: false };
    if (t === '톡이즈') return { cat: '톡이즈', unknown: false };
    const b = brandCategory(code);
    return { cat: b === '기타' ? '뇌새김 영어' : b, unknown: packageName(code) === '기타' && mediaOf(code) !== '홈페이지' };
  }

  return { mediaOf, packageOf, priceKey, packageName, brandCategory, dbCategory };
});
