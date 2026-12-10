(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.outputs = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 결과 파일 두 개를 만든다. 올린 엑셀의 시트 XML만 고치므로 서식과 다른 수식은 그대로 남는다.
  // - buildStatusAd: `DB 분배 현황표_YYYY_MM_DD_광고비_MM월 누적.xlsx`
  // - buildRawAd: `로우 광고비_계산양식_YYYY_MM_DD_MM월 누적.xlsx` (고객 열이 들어간다. 공용폴더에만 저장한다)
  // 개인정보: RAW·톡이즈 행의 `_src`(원래 행 값)에는 고객 이름·전화번호가 들어 있다.
  // 이 행들은 화면 메모리에서만 넘기고 IDB·localStorage·로그·경고 문구 어디에도 남기지 않는다.
  // 경고에는 건수·상담원 ID·칸 주소만 쓴다.
  const xp = typeof require === 'function' ? require('./xlsxpatch.js') : WMT.xlsxpatch;
  const coeff = typeof require === 'function' ? require('./coeff.js') : WMT.coeff;
  const layout = typeof require === 'function' ? require('./layout.js') : WMT.layout;

  const BUNDLES = ['일반', '제2외국어', '톡이즈', '홈쇼핑'];
  const STATUS = '기준표', STATUS_COPY = '기준표 (2)';
  // 센터 손입력 칸: [행, 일계약 열, 이전계약 열]. 행·열은 11/27 기준 논리 주소이고, 쓸 때 layout으로 실제 칸(센터 이름 행, 밀린 열)으로 바꾼다.
  const TYPED = { 대전: [102, 'CF', 'CG'], 유성: [103, 'CF', 'CG'], 당산: [98, 'CO', 'CP'], 강동: [99, 'CO', 'CP'], 송내: [100, 'CX', 'CY'], 인천: [101, 'CX', 'CY'] };
  const PREV_CELLS = { 뇌새김: 'BY104', 제2외국어: 'CK104', 톡이즈: 'CT104' };

  const sum = a => a.reduce((s, x) => s + x, 0);
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const fmtK = k => String(+Number(k).toFixed(6));
  // c: 논리 열 → 실제 열(layout.col)
  const K_FORMULA = { CB: (c, r, k) => c('CA') + r + '*' + k + '+' + c('CG') + r, CJ: (c, r, k) => c('CI') + r + '*' + k, CP: (c, r, k) => c('CO') + r + '*' + k };

  // ---------- 엑셀 Q·R(톡이즈 자동은 AP·AQ) 수식 ----------
  // 규칙 표 하나로 엑셀 수식과 JS 판정을 같이 만든다. SEARCH는 대소문자를 가리지 않는다.
  const MEDIA = [[['hp_in', 'hp2_in'], '홈페이지'], [['brand'], '브검'], [['gfa'], 'gfa'], [['facebook', 'insta', 'meta'], '메타'],
    [['kakao'], '카카오'], [['GDN'], 'gdn'], [['tiktok'], '틱톡'], [['daan'], '당근']];
  const PACKAGE = [[['talkis'], '톡이즈'], [['HP_in', 'HP2_in'], '홈페이지'], [['brand'], '브검'], [['tw'], '더위크'], [['japer'], '일본어'],
    [['cnper'], '제2외국어'], [['esper'], '제2외국어'], [['frper'], '제2외국어']];
  const judge = (rules, fallback) => code => {
    const s = String(code == null ? '' : code).toLowerCase();
    for (const [kws, v] of rules) if (kws.some(k => s.includes(k.toLowerCase()))) return v;
    return fallback;
  };
  const excelMedia = judge(MEDIA, '');
  const excelPackage = judge(PACKAGE, '결합');
  function ruleFormula(rules, fallback, ref) {
    const test = kws => {
      const parts = kws.map(k => 'ISNUMBER(SEARCH("' + k + '",' + ref + '))');
      return parts.length > 1 ? 'OR(' + parts.join(',') + ')' : parts[0];
    };
    let f = '"' + fallback + '"';
    for (let i = rules.length - 1; i >= 0; i--) f = 'IF(' + test(rules[i][0]) + ',"' + rules[i][1] + '",' + f + ')';
    return f;
  }
  const mediaFormula = ref => ruleFormula(MEDIA, '', ref);
  const packageFormula = ref => ruleFormula(PACKAGE, '결합', ref);

  // ---------- 스타일 ----------
  // 양식 styles.xml에서 숫자 서식(id 또는 서식 문자열)이 같은 첫 cellXfs 번호. 없으면 null(서식 없이 쓴다).
  function xfOf(book, ids, code) {
    const st = book.styles || '';
    const want = new Set(ids.map(String));
    const unq = s => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    for (const m of st.matchAll(/<numFmt\b[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)) if (code && unq(m[2]) === code) want.add(m[1]);
    const cx = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st);
    if (!cx) return null;
    const xfs = [...cx[1].matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map(m => m[0]);
    const i = xfs.findIndex(x => want.has((/numFmtId="(\d+)"/.exec(x) || [])[1]));
    return i < 0 ? null : String(i);
  }
  const DATE_FMT = 'm/d/yy h:mm';
  const ACCT_FMT = '_-* #,##0_-;\\-* #,##0_-;_-* "-"_-;_-@_-';

  // 원래 행 값 -> 셀 값. Date는 엑셀 일련번호로.
  function cellValue(v) {
    if (v instanceof Date) return isNaN(v) ? null : (Date.UTC(v.getFullYear(), v.getMonth(), v.getDate(), v.getHours(), v.getMinutes(), v.getSeconds()) / 86400000) + 25569;
    return v === undefined ? null : v;
  }
  const srcOf = (row, rawSheetRows) => (Array.isArray(row._src) ? row._src : rawSheetRows && row._src != null ? rawSheetRows[row._src] : null) || [];

  // ---------- 광고비 현황표 ----------
  // 사람마다 네 묶음을 0으로 먼저 채운다. 광고비 시트에 없는 사람이 올린 파일의 예전 금액(CE/CF/CH/CN)을 쓰지 않게 한다.
  function adsFromSheets(sheets, persons) {
    const ads = {};
    for (const p of persons || []) { ads[p.id] = {}; for (const b of BUNDLES) ads[p.id][b] = 0; }
    for (const b of BUNDLES) for (const [id, v] of (sheets && sheets[b]) || []) (ads[id] = ads[id] || {})[b] = num(v);
    return ads;
  }
  function centerCells(targets, L) {
    const out = [];
    for (const [n, [r, dc, pc]] of Object.entries(TYPED)) {
      const t = targets && targets[n];
      if (!t) continue;
      const rr = L.row(r); // 센터 이름으로 찾은 실제 행
      out.push({ ref: L.col(dc) + rr, v: num(t.day) }, { ref: L.col(pc) + rr, v: num(t.prev) });
    }
    return out;
  }
  const prevCells = (vals, L) => Object.entries(PREV_CELLS).map(([b, ref]) => ({ ref: L.ref(ref), v: num(vals && vals[b]) }));

  async function buildStatusAd(planBuf, opts, deps) {
    opts = opts || {};
    const book = await xp.open(planBuf, deps);
    for (const b of BUNDLES) if (!book.sheets[b + ' 광고비']) throw new Error('시트를 찾을 수 없습니다: ' + b + ' 광고비');
    if (!book.sheets[STATUS]) throw new Error('시트를 찾을 수 없습니다: ' + STATUS);
    const sheets = opts.sheets || {};
    const persons = opts.persons || [];
    // 쓰기 전에 배치를 확인한다: 머리글·센터 표 머리글이 밀린 자리에 있고, 사람 행마다 그 행의 상담원 ID가 같은 사람이어야 한다.
    const checked = async name => {
      const L = await layout.fromBook(book, xp, name);
      L.requireHeaders();
      L.requireCenterHeader();
      const bad = persons.filter(p => L.text(p.row, L.idCol) !== String(p.id).trim());
      if (bad.length) {
        throw new Error(name + ' 시트의 사람 행이 계수 화면에서 읽은 분배표와 다릅니다(' + bad.length + '명, 예: ' + L.col('BY') + bad[0].row +
          '에 ' + bad[0].id + '이 없음). 같은 분배표를 다시 올려 주세요.');
      }
      return L;
    };
    const L = await checked(STATUS);

    // 광고비 시트: 1행 합계, 2행부터 ID·금액(export.toTsv와 같은 순서)
    for (const b of BUNDLES) {
      const rows = (sheets[b] || []).map(r => [String(r[0]), num(r[1])]);
      await xp.replaceRows(book, b + ' 광고비', 1, [['합계', sum(rows.map(r => r[1]))]].concat(rows));
    }

    const prev = opts.prev || {};
    const finalVals = prev.final || {}, baseVals = prev.base || {};
    const ads = adsFromSheets(sheets, persons);
    const calc = vals => coeff.compute(persons, { k: opts.k || null, talkisClass: opts.talkisClass, ads, prev: vals });
    const centersFor = (vals, requested) => coeff.roundCenters(calc(vals).centers, requested);
    const res = calc(finalVals);

    // 계수: k를 모르는 사람(null)이나 숫자 상수 칸은 건드리지 않는다. 계산 값(새 광고비 기준)도 함께 적는다.
    const kCellsFor = L => {
      const out = [];
      persons.forEach((p, i) => {
        for (const col of ['CB', 'CJ', 'CP']) {
          const k = coeff.kOf(p, col, opts.k, opts.talkisClass);
          if (k === null) continue;
          out.push({ ref: L.col(col) + p.row, f: K_FORMULA[col](L.col, p.row, fmtK(k)), v: res.persons[i][col] });
        }
      });
      return out;
    };
    const ct = opts.centerTargets || centersFor(finalVals, Math.round(sum(Object.values(finalVals).map(num))));
    const ctBase = opts.centerTargetsBase || centersFor(baseVals);
    // 오늘 일하지 않는 사람의 이전계약 비율·비중 칸을 0으로(coeff.readSheet가 고른 칸)
    const zeroCellsFor = L => [].concat(...persons.map(p => (p.zeroShare || []).map(c => ({ ref: L.col(c) + p.row, v: 0 }))));

    await xp.setCells(book, STATUS, kCellsFor(L).concat(zeroCellsFor(L), prevCells(finalVals, L), centerCells(ct, L)));
    // 기준표 (2): 기준표를 복사하고 이전계약에 원래 기대값(base)을 넣는다
    if (!book.sheets[STATUS_COPY]) {
      await xp.cloneSheet(book, STATUS, STATUS_COPY, { after: STATUS });
      await xp.setCells(book, STATUS_COPY, prevCells(baseVals, L).concat(centerCells(ctBase, L)));
    } else {
      // 이미 있던 기준표 (2)는 열 배치를 따로 확인한다
      const L2 = await checked(STATUS_COPY);
      await xp.setCells(book, STATUS_COPY, kCellsFor(L2).concat(zeroCellsFor(L2), prevCells(baseVals, L2), centerCells(ctBase, L2)));
    }
    xp.markFullCalc(book);
    return xp.save(book);
  }

  // ---------- 로우 광고비 ----------
  // 톡이즈 자동 A~AM 열 이름(원천 파일은 앞에 근태 열이 있어 이름으로 옮긴다)
  const TZ_COLS = ['번호', '꼬리표', 'DB계열', 'DB포인트', '특별프로모션', '제품(코드)타입', '고객키', 'OB명', '분배일', '유입일', '고객명', '연령대',
    '고객전화번호1', '고객전화번호2', '고객전화번호3', 'DB정보', 'DB신청제품', '언어', '매체그룹명', '매체코드', '패키지', '최종통화시간', '통화예약시간',
    '오더일', '체류시간', '고객리뷰', '접수제품', '대표사은품', '상담상태', '고객상태', '고객타입', '회원번호', '브레인키전화번호', '브레인키구독여부',
    '브레인키계정', '체류시간(초)', 'ML스코어(분배후)', 'ML스코어', 'ML계열'];
  const amount = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  // 일반·제2외국어 한 행. which: 'target' | 'actual'. formulas: P~R을 수식으로(일반) 또는 값으로(제2외국어)
  function rawRowSpec(row, rn, which, formulas, st, rawSheetRows) {
    const src = srcOf(row, rawSheetRows);
    const out = [];
    for (let j = 0; j < 14; j++) out[j] = cellValue(src[j]);
    if (out[8] != null && st.date != null) out[8] = { v: out[8], s: st.date };
    out[14] = amount(row[which]);
    const code = src[11], q = excelMedia(code), r = excelPackage(code);
    const key = String(src[13] == null ? '' : src[13]) + q + r;
    if (formulas) {
      out[15] = { f: 'N' + rn + '&Q' + rn + '&R' + rn, v: key };
      out[16] = { f: mediaFormula('L' + rn), v: q };
      out[17] = { f: packageFormula('L' + rn), v: r };
    } else {
      out[15] = key; out[16] = q; out[17] = r;
    }
    return out;
  }
  // 오후 예상 행: C ID, D 수량, E 단가, O 금액
  function aftRowSpec(row, which) {
    const v = amount(row[which]), q = num(row.qty);
    const out = [];
    out[2] = row.consultantId;
    out[3] = q || null;
    out[4] = q && v !== null ? v / q : null;
    out[14] = v;
    return out;
  }

  function tzRowSpec(row, rn, st, colMap) {
    const src = srcOf(row);
    const map = colMap(row._cols);
    const out = [];
    for (let j = 0; j < TZ_COLS.length; j++) out[j] = cellValue(map ? (map[j] < 0 ? undefined : src[map[j]]) : src[j]);
    out[39] = { v: amount(row.target), s: st.acct };
    const q = excelMedia(out[19]), r = excelPackage(out[19]);
    out[40] = { f: 'F' + rn + '&AP' + rn + '&AQ' + rn, v: String(out[5] == null ? '' : out[5]) + q + r };
    out[41] = { f: mediaFormula('T' + rn), v: q };
    out[42] = { f: packageFormula('T' + rn), v: r };
    return out;
  }
  // RAW에 함께 쌓은 톡이즈 행 → '톡이즈' 시트 한 행(2026-12-01 사용자 요청, 주말처럼 톡이즈 파일 없이 RAW 하나로 올린 날).
  // 톡이즈 시트: B 번호, C 유입일시, D 이름, E 연령대, F·G 전화, I 코드, M 제품(코드)타입, N 상담원(이름), O 광고비, P 고유값·Q 매체 수식.
  // RAW: A 차수, B 순번, C 아이디, D 고객명, E 연령대, F~H 전화, I 유입일, K 제품(코드)타입, L 코드, N 브랜드.
  // 톡이즈 시트 Q열(매체): 12월 양식에 든 수식 그대로(홈페이지·브검 없이 gfa·메타·카카오·gdn·당근·틱톡)
  const TZ_MEDIA = [['gfa', ['gfa']], ['메타', ['facebook', 'insta', 'meta']], ['카카오', ['kakao']], ['gdn', ['gdn']], ['당근', ['daan']], ['틱톡', ['tiktok']]];
  const tzSheetMedia = code => { const c = String(code == null ? '' : code).toLowerCase(); const hit = TZ_MEDIA.find(([, ks]) => ks.some(k => c.includes(k))); return hit ? hit[0] : ''; };
  function tzSheetMediaFormula(ref) {
    let f = '""';
    for (let i = TZ_MEDIA.length - 1; i >= 0; i--) {
      const [name, ks] = TZ_MEDIA[i];
      const cond = ks.length === 1 ? 'COUNTIF(' + ref + ',"*' + ks[0] + '*")' : 'OR(' + ks.map(k => 'COUNTIF(' + ref + ',"*' + k + '*")').join(',') + ')';
      f = 'IF(' + cond + ',"' + name + '",' + f + ')';
    }
    return f;
  }
  // 유입일 칸 값(엑셀 날짜 숫자·Date·글자) → 'YYYY-MM-DD'(고유값 미리 계산용, 엑셀이 다시 계산한다)
  function ymdText(v) {
    let d = null;
    if (v instanceof Date) d = v;
    else if (typeof v === 'number' && isFinite(v)) d = new Date(Math.round((v - 25569) * 86400000));
    else if (v) { const m = /(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(String(v)); if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); }
    if (!d || isNaN(d)) return '';
    const p2 = n => String(n).padStart(2, '0');
    return typeof v === 'number' ? d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) : d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }
  function tzRawSpec(row, rn, st, name, rawSheetRows) {
    const src = srcOf(row, rawSheetRows);
    const out = [];
    out[1] = cellValue(src[1]);
    out[2] = src[8] != null && st.date != null ? { v: cellValue(src[8]), s: st.date } : cellValue(src[8]);
    out[3] = cellValue(src[3]); out[4] = cellValue(src[4]); out[5] = cellValue(src[5]); out[6] = cellValue(src[6]);
    out[8] = cellValue(src[11]);
    out[12] = cellValue(src[10]);
    out[13] = name;
    out[14] = amount(row.target);
    const q = tzSheetMedia(src[11]);
    out[15] = { f: 'TEXT(C' + rn + ',"yyyy-mm-dd")&"톡이즈"&Q' + rn + '&"톡이즈"', v: ymdText(src[8]) + '톡이즈' + q + '톡이즈' };
    out[16] = { f: tzSheetMediaFormula('I' + rn), v: q };
    return out;
  }
  // 톡이즈 오후 예상 행: H OB명, T 단가, AM 수량, AN 금액(11/27 손입력 모양)
  function tzAftSpec(row, name, st) {
    const v = amount(row.target), q = num(row.qty);
    const out = [];
    out[7] = name;
    out[19] = q && v !== null ? v / q : null;
    out[38] = q || null;
    out[39] = { v, s: st.acct };
    return out;
  }

  // opts.warnings(배열)를 주면 문제를 거기에 넣는다(afternoon의 ctx.warnings와 같은 방식). 반환은 파일 바이트.
  async function buildRawAd(templateBuf, opts, deps) {
    opts = opts || {};
    const warnings = Array.isArray(opts.warnings) ? opts.warnings : [];
    const book = await xp.open(templateBuf, deps);
    for (const n of ['일반', '제2외국어', '톡이즈 자동']) if (!book.sheets[n]) throw new Error('양식에 시트가 없습니다: ' + n);
    const bundleOf = opts.bundleOf || (() => '일반');
    const names = new Map((opts.idMap || []).map(e => [e.id, e.name]));
    const st = { date: xfOf(book, [22], DATE_FMT), acct: xfOf(book, [41], ACCT_FMT) };
    if (st.date === null) warnings.push('양식에 날짜 서식(m/d/yy h:mm)이 없어 유입일(I열)을 서식 없이 넣었습니다.');
    if (st.acct === null) warnings.push('양식에 회계 서식이 없어 톡이즈 자동 단가(AN열)를 서식 없이 넣었습니다.');
    if (!book.sheets['제2외국어 실제']) await xp.cloneSheet(book, '제2외국어', '제2외국어 실제', { after: '제2외국어' });

    const raw = { 일반: [], 제2외국어: [] }, aft = { 일반: [], 제2외국어: [], 톡이즈: [] };
    // K열·N열이 톡이즈인 RAW 행과 소속이 톡이즈인 상담원의 RAW 행은 톡이즈 시트로(2026-12-01 사용자 요청)
    const rawTalkis = [];
    for (const r of opts.raw || []) {
      const b = bundleOf(r);
      if (r.brand === '톡이즈' || b === '톡이즈') { rawTalkis.push(r); continue; }
      raw[b === '제2외국어' ? '제2외국어' : '일반'].push(r);
    }
    const noName = (opts.talkis || []).filter(r => bundleOf(r) === null).length;
    if (noName) warnings.push('톡이즈 행 ' + noName + '건은 OB명으로 상담원을 찾지 못했습니다. 톡이즈 자동 AN열에는 넣었지만 광고비 집계에서는 빠집니다.');
    for (const r of opts.afternoon || []) {
      if (amount(r.target) === null) continue; // 금액을 못 정한 오후 행은 넣지 않는다
      const b = bundleOf(r);
      aft[b === '제2외국어' || b === '톡이즈' ? b : '일반'].push(r);
    }

    const fill = async (sheet, rows, aftRows, which, formulas) => {
      const specs = rows.map((r, i) => rawRowSpec(r, 2 + i, which, formulas, st, opts.rawSheetRows));
      for (const r of aftRows) specs.push(aftRowSpec(r, which));
      await xp.replaceRows(book, sheet, 2, specs, { keepCols: ['T', 'U'] });
    };
    await fill('일반', raw.일반, aft.일반, 'target', true);
    await fill('제2외국어', raw.제2외국어, aft.제2외국어, 'target', false);
    await fill('제2외국어 실제', raw.제2외국어, aft.제2외국어, 'actual', false);

    const maps = new Map(), missingCols = new Set();
    const colMap = cols => {
      if (!Array.isArray(cols)) return null;
      if (!maps.has(cols)) {
        const m = TZ_COLS.map(n => cols.indexOf(n));
        m.forEach((x, j) => { if (x < 0) missingCols.add(TZ_COLS[j]); });
        maps.set(cols, m);
      }
      return maps.get(cols);
    };
    const tz = (opts.talkis || []).map((r, i) => tzRowSpec(r, 2 + i, st, colMap));
    if (missingCols.size) warnings.push('톡이즈 원천 파일에 없는 열은 비워 두었습니다: ' + [...missingCols].join(', '));
    const noAftName = new Set();
    for (const r of aft.톡이즈) {
      const name = names.get(r.consultantId);
      if (!name) noAftName.add(r.consultantId);
      tz.push(tzAftSpec(r, name || r.consultantId, st));
    }
    if (noAftName.size) warnings.push('오후 예상 톡이즈 이름 없음: ' + [...noAftName].join(', ') + ' (H열에 ID를 넣었습니다. AS 합계 SUMIFS에 잡히지 않습니다)');
    await xp.replaceRows(book, '톡이즈 자동', 2, tz, { keepCols: ['AS', 'AT', 'AU', 'AV'] });

    // RAW에 함께 쌓은 톡이즈 행은 '톡이즈' 시트에. 상담원 이름은 그 시트 T(이름)·V(ID) 목록에서 찾고, 없으면 ID 매핑 이름.
    let tzSheetSum = false;
    if (rawTalkis.length) {
      if (!book.sheets['톡이즈']) throw new Error('양식에 시트가 없습니다: 톡이즈');
      const texts = await xp.sheetTexts(book, '톡이즈');
      const listName = new Map();
      texts.forEach((r, i) => { if (i >= 1 && r[19] && r[21]) listName.set(String(r[21]).trim(), String(r[19]).trim()); });
      const notInList = new Set();
      const specs = rawTalkis.map((r, i) => {
        let name = listName.get(String(r.consultantId || '').trim());
        if (!name) { notInList.add(r.consultantId || '(ID 없음)'); name = names.get(r.consultantId) || r.consultantId || ''; }
        return tzRawSpec(r, 2 + i, st, name, opts.rawSheetRows);
      });
      await xp.replaceRows(book, '톡이즈', 2, specs, { keepCols: ['T', 'U', 'V', 'W'] });
      tzSheetSum = true;
      warnings.push('RAW에 함께 올린 톡이즈 행 ' + rawTalkis.length + '건을 톡이즈 시트에 넣었습니다.');
      if (notInList.size) warnings.push('톡이즈 시트 오른쪽 상담원 목록(T·V열)에 없는 ID: ' + [...notInList].join(', ') + ' (N열에 ID 매핑 이름을 넣었습니다. W 합계에 잡히지 않을 수 있습니다)');
    }

    // 상담원별 합계 목록: 라벨이 있는 행의 수식이 정해진 모양과 다르면 고쳐 쓴다(같은 칸은 그대로 둔다).
    // 11월 양식 톡이즈 자동 AV25에는 SUMIF($N:$N,AS25,$O:$O) 오타가 있다. 손작업 파일에서는 SUMIFS로 고쳐 쓴다.
    const sumList = async (sheet, labelCol, col, mk) => {
      const fix = [];
      for (const r of await xp.rowsWith(book, sheet, labelCol)) {
        if (r < 2) continue;
        const want = mk(r);
        if ((await xp.formulaAt(book, sheet, col + r)) !== want) fix.push({ ref: col + r, f: want });
      }
      if (fix.length) {
        await xp.setCells(book, sheet, fix);
        warnings.push('양식 합계 수식을 고쳤습니다: ' + sheet + ' ' + fix.map(x => x.ref).join(', ') + ' (' + fix.length + '칸)');
      }
    };
    for (const n of ['일반', '제2외국어', '제2외국어 실제']) await sumList(n, 'T', 'U', r => 'SUMIF($C:$C,T' + r + ',$O:$O)');
    await sumList('톡이즈 자동', 'AS', 'AV', r => 'SUMIFS($AN:$AN,$H:$H,$AS' + r + ')');
    if (tzSheetSum) await sumList('톡이즈', 'T', 'W', r => 'SUMIF($N:$N,T' + r + ',$O:$O)');

    xp.markFullCalc(book);
    return xp.save(book);
  }

  return { buildStatusAd, buildRawAd, adsFromSheets, excelMedia, excelPackage, mediaFormula, packageFormula, TYPED, PREV_CELLS };
});
