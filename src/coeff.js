(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.coeff = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const reports = typeof require === 'function' ? require('./reports.js') : WMT.reports;
  const layout = typeof require === 'function' ? require('./layout.js') : WMT.layout;

  const SHEET = '기준표';
  // 사람 행(11/27은 4~92)과 이전계약 합계 행(11/27은 104)은 layout이 이름·데이터로 찾는다.
  // 브랜드별 센터와 열. 센터 이름은 사람 행 A열이다.
  const BRAND_CENTERS = { 뇌새김: ['대전', '유성'], 제2외국어: ['당산', '강동'], 톡이즈: ['송내', '인천'] };
  const BRAND_COLS = { 뇌새김: ['CB', 'BZ'], 제2외국어: ['CJ', 'CM'], 톡이즈: ['CP', 'CS'] };
  const CENTERS = ['대전', '유성', '당산', '강동', '송내', '인천'];
  const DEFAULTS = {
    뇌새김: { A: 1.35, B: 1, C: 0.65, D: 0.4, H: 0.4 },
    제2외국어: { 제2외국어1: 1.3, 제2외국어2: 1.05, 제2외국어3: 0.7, 제2외국어4: 0.35 },
    톡이즈: { fixed: 0.4, group: 1.1, rest: 1.06 },
  };
  const BRAND_GROUPS = { 뇌새김: Object.keys(DEFAULTS.뇌새김), 제2외국어: Object.keys(DEFAULTS.제2외국어) };

  const txt = v => (v == null ? '' : String(v).trim());
  // 오늘 일하는 근태(오전·오후 반차 포함). 이 밖의 근태(연차·장기공석 등)는 이전계약을 받지 않는다.
  const WORKING = /출근|지각|오전|오후|조퇴/;
  const numOf = c => (c && c.t === 'n' && typeof c.v === 'number' && isFinite(c.v) ? c.v : 0);

  // 열마다 식 모양. 계수는 두 번째 캡처이고, 원래 식이면 1이다.
  // 열 글자는 논리 열(11/27 기준)이고, 실제 시트 열로 바꿔(L.col) 식을 맞춘다.
  function formsOf(L) {
    const c = x => L.col(x); // 열 글자는 A~Z뿐이라 그대로 정규식에 넣어도 된다
    const R = (...parts) => new RegExp('^' + parts.map(p => (p instanceof RegExp ? p.source : p)).join('') + '$');
    const K = /(\d+)\*(\d+(?:\.\d+)?)/;
    return {
      CB: { k: R(c('CA'), K, /\+/, c('CG'), /\1/), base: R(c('CA'), /(\d+)\+/, c('CG'), /\1/) },
      CJ: { k: R(c('CI'), K), base: R(/IFERROR\(/, c('CH'), /(\d+)\/400000,0\)/) },
      CP: { k: R(c('CO'), K), base: R(/IFERROR\(/, c('CN'), /(\d+)\/300000,0\)/) },
    };
  }

  // col: 논리 열, at: 경고에 쓸 실제 칸 주소
  function parseK(col, cell, row, warnings, forms, at) {
    if (!cell || cell.v == null || cell.v === '') {
      if (!cell || !cell.f) {
        warnings.push(at + ' 칸이 비어 있습니다');
        return { k: null, kind: 'blank', cached: 0 };
      }
    }
    const f = cell && cell.f ? String(cell.f).replace(/^=/, '').replace(/\s+/g, '') : '';
    if (!f) return { k: null, kind: 'const', cached: numOf(cell) };
    const F = forms[col];
    let m = F.k.exec(f);
    if (m && +m[1] === row) return { k: parseFloat(m[2]), kind: 'k', cached: numOf(cell) };
    m = F.base.exec(f);
    if (m && +m[1] === row) return { k: 1, kind: 'base', cached: numOf(cell) };
    warnings.push(at + ' 수식을 읽지 못했습니다: ' + f);
    return { k: null, kind: 'unknown', cached: numOf(cell) };
  }

  function readSheet(wb, sheetName) {
    const ws = wb && wb.Sheets && wb.Sheets[sheetName || SHEET];
    if (!ws) throw new Error('시트를 찾을 수 없습니다: ' + (sheetName || SHEET));
    const L = layout.fromSheet(ws);
    L.requireHeaders();      // 광고비·계수·비중 열이 밀린 자리에 있는지
    L.requireCenterHeader(); // 이전계약 합계 열(BY104 등)이 밀린 자리에 있는지
    const forms = formsOf(L);
    // 화면·경고에 보일 실제 열 글자(논리 열 → 실제 열)
    const cols = {};
    for (const c of ['CA', 'CB', 'CG', 'CI', 'CJ', 'CO', 'CP']) cols[c] = L.col(c);
    const at = ref => ws[L.ref(ref)];       // 논리 칸 주소 → 실제 칸
    const n = ref => numOf(at(ref));
    // 사람 행은 실제 행 번호 그대로(열만 밀림). L.ref는 98~104를 센터 표 행으로 바꾸므로 사람이 98행까지 늘면 엉뚱한 칸을 읽는다(2026-12-08)
    const pref = (c, r) => L.col(c) + r, pat = (c, r) => ws[pref(c, r)], pn = (c, r) => numOf(pat(c, r));
    const warnings = [], persons = [], zeroed = [], blankAtt = [];
    const zeroOut = (p, why) => {
      const z = Object.keys(p.share).filter(c => p.share[c]);
      if (!z.length) return;
      p.zeroShare = z;
      p.shareOrig = Object.assign({}, p.share);
      for (const c of z) p.share[c] = 0;
      zeroed.push({ id: p.id, att: why, refs: z.map(c => pref(c, p.row)) });
    };
    for (let r = L.firstRow; r <= L.lastRow; r++) {
      const id = txt(pat('BY', r) && pat('BY', r).v);
      if (!id) continue;
      const att = txt(ws['G' + r] && ws['G' + r].v);
      const p = {
        row: r, id, att,
        group: txt(ws['I' + r] && ws['I' + r].v),
        center: txt(ws['A' + r] && ws['A' + r].v),
        team: txt(ws['B' + r] && ws['B' + r].v),
        ad: { CE: pn('CE', r), CF: pn('CF', r), CH: pn('CH', r), CN: pn('CN', r) },
        share: { BZ: pn('BZ', r), CM: pn('CM', r), CS: pn('CS', r) },
        k: {}, kind: {}, cached: {}, cols,
      };
      // 오늘 일하지 않는 사람(근태가 출근·지각·오전·오후·조퇴가 아님)은 이전계약 비율·비중을 0으로(2026-12-01 사용자 규칙)
      // 근태가 빈칸이면 건드리지 않고 알린다(사용자가 판단, 2026-12-01)
      if (!att) {
        const z = Object.keys(p.share).filter(c => p.share[c]);
        if (z.length) blankAtt.push(id + '(' + z.map(c => pref(c, r) + ' ' + p.share[c]).join(', ') + ')');
      } else if (!WORKING.test(att)) {
        zeroOut(p, att);
      } else if (!pn('BW', r)) {
        // 출근했지만 받은 DB(개인당 총계)가 0인 사람도 0(2026-12-01 사용자 규칙). 아무도 DB가 없는 분배표면 아래에서 되돌린다.
        zeroOut(p, att + ', 받은 DB 0');
        p.zeroByNoDb = true;
      }
      for (const col of ['CB', 'CJ', 'CP']) {
        const x = parseK(col, pat(col, r), r, warnings, forms, pref(col, r));
        p.k[col] = x.k; p.kind[col] = x.kind; p.cached[col] = x.cached;
      }
      persons.push(p);
    }
    // 아직 분배 전인 분배표(모두 개인당 총계 0)면 '받은 DB 0' 규칙은 쓰지 않는다
    if (!persons.some(p => pn('BW', p.row))) {
      for (const p of persons.filter(x => x.zeroByNoDb)) {
        p.share = p.shareOrig; delete p.zeroShare; delete p.shareOrig; delete p.zeroByNoDb;
        zeroed.splice(zeroed.findIndex(z => z.id === p.id), 1);
      }
    }
    const prevTotals = { BY104: n('BY104'), CK104: n('CK104'), CT104: n('CT104') };
    // blankAtt: 근태가 빈칸인데 비율·비중이 있는 사람('ID(칸 값, …)'). 화면에서 사용자에게 판단을 묻는다.
    return { persons, prevTotals, warnings, offset: L.offset, cols, zeroed, blankAtt };
  }

  function mode(values) {
    const cnt = new Map();
    for (const v of values) cnt.set(v, (cnt.get(v) || 0) + 1);
    let best = null, bestN = 0;
    for (const [v, n] of cnt) if (n > bestN) { best = v; bestN = n; }
    return best;
  }

  // 그룹 안에서 가장 흔한 계수를 기본값으로 쓴다. 사람이 없으면 고정 기본값이다.
  function groupDefaults(persons) {
    const out = { 뇌새김: {}, 제2외국어: {}, 톡이즈: {}, talkisClass: {} };
    for (const [brand, col] of [['뇌새김', 'CB'], ['제2외국어', 'CJ']]) {
      for (const g of BRAND_GROUPS[brand]) {
        const ks = persons.filter(p => p.group === g && typeof p.k[col] === 'number').map(p => p.k[col]);
        out[brand][g] = ks.length ? mode(ks) : DEFAULTS[brand][g];
      }
    }
    const rest = [];
    for (const p of persons) {
      if (p.group !== '톡이즈') continue;
      const k = p.k.CP;
      if (k === 0.4) out.talkisClass[p.id] = 'fixed';
      else if (k === 1.1) out.talkisClass[p.id] = 'group';
      else { out.talkisClass[p.id] = 'rest'; if (typeof k === 'number') rest.push(k); }
    }
    out.톡이즈 = { fixed: 0.4, group: 1.1, rest: rest.length ? mode(rest) : DEFAULTS.톡이즈.rest };
    return out;
  }

  // 등급 비율은 그대로 두고 전체에 곱할 배수
  function fitScale(sumTarget, sumCurrent) {
    if (!isFinite(sumCurrent) || !sumCurrent || !isFinite(sumTarget)) return null; // 맞출 수 없음
    return sumTarget / sumCurrent;
  }

  // 1단계 reports의 반올림을 그대로 쓰고 total만 붙인다.
  function roundCenters(centers, requested) {
    const rc = reports.roundCenters(centers, requested);
    const out = {};
    for (const n of Object.keys(rc)) out[n] = { day: rc[n].day, prev: rc[n].prev, total: rc[n].tot };
    Object.defineProperty(out, 'warning', { value: rc.warning || '', enumerable: false });
    return out;
  }

  // 사람·열마다 쓸 계수. k.personal = {ID: {CB|CJ|CP: 계수}}는 그 사람만 등급 계수 대신 쓴다.
  // 반환: {k} 계수 / {} 숫자 상수 칸(시트 값 그대로) / {unresolved} 계수를 모름
  // k(그룹 계수표)가 없으면 사람마다 시트에서 읽은 계수를 쓴다.
  function pickK(p, col, k, cls) {
    cls = cls || {};
    const own = () => (typeof p.k[col] === 'number' ? { k: p.k[col] } : { unresolved: true });
    if (p.kind && p.kind[col] === 'const') return {};
    // 읽지 못한 수식은 계수표가 있어도 건드리지 않는다(시트 값을 쓰고 결과 파일에서도 그대로 둔다)
    if (p.kind && p.kind[col] === 'unknown') return { unresolved: true };
    if (k) {
      // 등급 계수와 다른 개인 계수(k.personal[ID][열])가 있으면 그 값을 쓴다
      const own1 = k.personal && k.personal[p.id] && k.personal[p.id][col];
      if (typeof own1 === 'number') return { k: own1 };
      const table = col === 'CB' ? k.뇌새김 : col === 'CJ' ? k.제2외국어 : null;
      if (table) {
        if (!BRAND_GROUPS[col === 'CB' ? '뇌새김' : '제2외국어'].includes(p.group)) return own(); // 이 표에 없는 묶음
        return typeof table[p.group] === 'number' ? { k: table[p.group] } : { unresolved: true };
      }
      if (p.group !== '톡이즈') return own();
      const v = (k.톡이즈 || DEFAULTS.톡이즈)[cls[p.id] || 'rest'];
      return typeof v === 'number' ? { k: v } : { unresolved: true };
    }
    return own();
  }
  // 수식에 넣을 계수. 숫자 상수 칸이나 계수를 모르면 null(그 칸은 건드리지 않는다).
  function kOf(p, col, k, talkisClass) {
    const x = pickK(p, col, k || null, talkisClass);
    return typeof x.k === 'number' ? x.k : null;
  }

  // 엑셀 수식을 그대로 따라 계산한다.
  // opts.k(그룹 계수표)를 주면 그것을 쓰고, 없으면 사람마다 시트에서 읽은 계수를 쓴다.
  function compute(persons, opts) {
    opts = opts || {};
    const k = opts.k || null, cls = opts.talkisClass || {}, ads = opts.ads || {};
    const prev = opts.prev || (opts.prevTotals
      ? { 뇌새김: opts.prevTotals.BY104, 제2외국어: opts.prevTotals.CK104, 톡이즈: opts.prevTotals.CT104 }
      : { 뇌새김: 0, 제2외국어: 0, 톡이즈: 0 });

    const pick = (p, col) => pickK(p, col, k, cls);
    const warnings = [];

    const rows = persons.map(p => {
      const a = ads[p.id] || {};
      const CE = a.일반 != null ? a.일반 : p.ad.CE;
      const CF = a.홈쇼핑 != null ? a.홈쇼핑 : p.ad.CF;
      const CH = a.제2외국어 != null ? a.제2외국어 : p.ad.CH;
      const CN = a.톡이즈 != null ? a.톡이즈 : p.ad.CN;
      const CA = CE / 600000, CG = CF / 700000, CI = CH / 400000, CO = CN / 300000;
      const row = { id: p.id, CA, CI, CO };
      const unresolved = [];
      for (const [col, calc] of [['CB', kk => CA * kk + CG], ['CJ', kk => CI * kk], ['CP', kk => CO * kk]]) {
        const x = pick(p, col);
        if (typeof x.k === 'number') row[col] = calc(x.k);
        else {
          row[col] = p.cached[col] || 0;
          if (x.unresolved) { unresolved.push(col); warnings.push(((p.cols && p.cols[col]) || col) + p.row + ' 계수를 알 수 없어 시트 값을 그대로 썼습니다'); }
        }
      }
      if (unresolved.length) row.unresolved = unresolved;
      return row;
    });

    // 이전계약: 합계 / (여섯 센터의 비중 합) x 사람 비중
    const shareSum = col => persons.reduce((s, p) => s + (CENTERS.includes(p.center) ? p.share[col] : 0), 0);
    const den = { 뇌새김: shareSum('BZ'), 제2외국어: shareSum('CM'), 톡이즈: shareSum('CS') };
    const prevOf = (brand, share) => (den[brand] ? prev[brand] / den[brand] * share : 0);
    persons.forEach((p, i) => {
      rows[i].CC = prevOf('뇌새김', p.share.BZ);
      rows[i].CK = prevOf('제2외국어', p.share.CM);
      rows[i].CQ = prevOf('톡이즈', p.share.CS);
    });

    const sums = { CA: 0, CB: 0, CI: 0, CJ: 0, CO: 0, CP: 0 };
    for (const r of rows) for (const c of Object.keys(sums)) sums[c] += r[c];

    const centers = {};
    for (const [brand, names] of Object.entries(BRAND_CENTERS)) {
      const [col, shareCol] = BRAND_COLS[brand];
      for (const n of names) {
        let day = 0, sh = 0;
        persons.forEach((p, i) => { if (p.center === n) { day += rows[i][col]; sh += p.share[shareCol]; } });
        centers[n] = { day, prev: prevOf(brand, sh) };
      }
    }
    return { persons: rows, sums, centers, warnings };
  }

  // 휴일 근무 이전계약(2026-12-01 사용자 규칙): 브랜드마다 그날 출근자 수 ÷ 2. 출근자 = 근태가 출근·지각·오전·오후·조퇴인 사람(센터로 브랜드를 정함).
  // 반환 {final: {브랜드: 값}, counts: {브랜드: 명}, total: 세 브랜드 합(반올림 전)}
  function holidayPrev(persons) {
    const counts = { 뇌새김: 0, 제2외국어: 0, 톡이즈: 0 };
    for (const p of persons || []) {
      if (!WORKING.test(p.att || '')) continue;
      for (const b of Object.keys(BRAND_CENTERS)) if (BRAND_CENTERS[b].includes(p.center)) counts[b]++;
    }
    const final = {};
    for (const b of Object.keys(counts)) final[b] = counts[b] / 2;
    return { final, counts, total: (counts.뇌새김 + counts.제2외국어 + counts.톡이즈) / 2 };
  }

  return { readSheet, groupDefaults, compute, fitScale, roundCenters, kOf, holidayPrev, DEFAULTS, BRAND_CENTERS };
});
