(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.reports = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const layout = typeof require === 'function' ? require('./layout.js') : WMT.layout;
  const SHEET = '기준표';
  const CENTER_ORDER = ['당산', '강동', '송내', '인천', '대전', '유성'];
  const BRAND_CENTERS = [
    ['뇌새김', '뇌새김', ['대전', '유성']],
    ['제2외국어', '뇌새김 제2외국어', ['당산', '강동']],
    ['톡이즈', '톡이즈', ['송내', '인천']],
  ];
  const TIE_ORDER = ['대전', '유성', '당산', '강동', '송내', '인천']; // 소수부가 같을 때 조정 순서
  const BRANDS = ['뇌새김', '제2외국어', '톡이즈'];
  // 11/27 기준 열. 상담원 ID는 머리글로 실제 열을 찾는다(layout).
  // 오전·오후 블록은 날마다 분류명 행으로 찾는다(parsePersons). BW offset은 두 블록 너비 변화의 합이라 경계를 알려 주지 못한다.
  const COL_G = 6, COL_I = 8, COL_AM = 9, COL_BW = 74;
  // 사람 행(11/27은 4~92)·분류명 행(96)·센터 머리글(97)·센터 행(98~103)은 layout이 찾은 사람 행 아래에서 찾는다.

  const txt = v => (v == null ? '' : String(v).trim());
  const num = v => (typeof v === 'number' ? (isFinite(v) ? v : 0) : (parseFloat(String(v == null ? '' : v).replace(/,/g, '')) || 0));
  const sum = a => a.reduce((s, x) => s + x, 0);
  const comma = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  function colIndex(letters) {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  // 시트 → 2차원 배열(셀 캐시 값). 빈 칸은 undefined.
  // 색칠한 칸(단색 채우기, 흰색 제외). 회차 제목 표시로 쓴다(2026-12-07 사용자 요청). 읽을 때 cellStyles가 켜져 있어야 보인다
  function isFilled(cell) {
    const st = cell && cell.s;
    if (!st || st.patternType !== 'solid' || !st.fgColor) return false;
    const fc = st.fgColor;
    if (fc.rgb) return !/^(FF)?FFFFFF$/i.test(fc.rgb);
    return !(fc.theme === 0 && !fc.tint);
  }
  function sheetRows(ws) {
    const rows = [], fills = {};
    Object.defineProperty(rows, 'fills', { value: fills, enumerable: false });
    for (const key of Object.keys(ws)) {
      const m = /^([A-Z]+)(\d+)$/.exec(key);
      if (!m) continue;
      const r = +m[2] - 1, c = colIndex(m[1]);
      if (isFilled(ws[key])) (fills[r] = fills[r] || new Set()).add(c);
      if (ws[key].t === 'e') continue;
      (rows[r] = rows[r] || [])[c] = ws[key].v;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }

  // 사람 행 아래 표 영역(0-based [from, to)): 사람 행 다음부터 첫 센터 행까지(센터가 없으면 시트 끝까지)
  function belowPersons(rows, L) {
    // 0-based 끝(제외)은 첫 센터 행의 0-based 번호(centerTop - 1). 센터 행 자체는 넣지 않는다.
    const to = L.centerTop ? L.centerTop - 1 : rows.length;
    return [L.lastRow, Math.min(rows.length, to)];
  }

  // 센터 일계약·이전계약 열. 헤더 행(사람 행 아래 ~ 첫 센터 행 중 '일계약' 바로 옆이 '이전계약'인 쌍이 3개 이상인 행)에서
  // 같은 행에 있는 브랜드 라벨('뇌새김 영어', '제2외국어', '톡이즈')을 기준으로 삼는다. 각 라벨 왼쪽에서 가장 가까운 쌍이 그 브랜드의 열이다.
  // (맨 앞 '합계' 쌍은 뇌새김 값과 같아서 합이 맞는지로는 검증할 수 없다.) 라벨이 없으면 위치 추측 대신 오류를 낸다.
  function findPairCols(rows, L) {
    const [from, to] = belowPersons(rows, L);
    for (let r = from; r < to; r++) {
      const row = rows[r] || [];
      const pairs = [];
      row.forEach((v, c) => { if (txt(v) === '일계약' && txt(row[c + 1]) === '이전계약') pairs.push(c); });
      if (pairs.length < 3) continue;
      const out = {};
      for (const brand of BRANDS) {
        const lc = row.findIndex(v => txt(v).startsWith(brand));
        if (lc < 0) throw new Error('기준표 헤더에서 브랜드 라벨을 찾을 수 없습니다: ' + brand);
        const left = pairs.filter(p => p < lc);
        if (!left.length) throw new Error('기준표 헤더에서 브랜드 열을 찾을 수 없습니다: ' + brand);
        out[brand] = left[left.length - 1];
      }
      if (new Set(Object.values(out)).size !== 3) throw new Error('기준표 헤더의 브랜드 열이 겹칩니다');
      return out;
    }
    throw new Error('기준표에서 센터 일계약/이전계약 헤더를 찾을 수 없습니다');
  }

  // 11/27 오전 블록 분류명(J=0). ITEMS 번호가 이 순서를 따른다.
  const AM_LABELS = ['O_HP_IN', 'jauni', '일TB 상위', '일TB 하위', 'JLPT', 'shp_in', 'esper 상위', 'esper 하위', 'CHP_IN',
    '중국어 상위', '중국어 하위', 'fhp_in', 'frper 상위', 'frper 하위', 'jhp_in', 'japer 상위', 'japer 하위',
    'ML 0계열', 'ML 1계열', 'ML 2계열', 'ML 3계열', 'ML 4계열', 'ML 5계열', 'ML 6계열'];
  // 보고 항목은 없지만 날에 따라 오전에 있는 분류명(경고하지 않는다). 톡이즈 그룹 줄은 오전 첫 열 값을 쓴다.
  const AM_QUIET = ['톡이즈'];
  const nk = v => txt(v).replace(/\s+/g, '');
  // 분류명 맞추기: 공백 무시, '0계열' = 'ML0계열', 'JLPT 상위'·'JLPT 하위' = 'JLPT'
  const canon = v => { const x = nk(v); return /^JLPT/.test(x) ? 'JLPT' : x.replace(/^ML(?=\d계열$)/, ''); };
  const AM_CANON = AM_LABELS.map(canon);
  // 11/27 번호 → 실제 오전 열 번호들. 그날 없는 분류명은 빈 목록(0으로 센다).
  function amMapOf(names) {
    const keys = names.map(canon);
    return AM_CANON.map(k => keys.reduce((a, x, j) => (x === k ? a.concat(j) : a), []));
  }
  // 보고 이름표: 분류명 행 글자 → 보고에 쓰는 이름(2026-12-01 사용자 결정). 같은 이름을 준 열은 그룹마다 더해 한 항목으로 쓴다.
  // 순서도 이 표 순서(처음 나오는 자리)를 따른다. ⑤ 설정의 '보고 이름'이 같은 글자를 덮어쓰거나 새 글자를 더한다.
  // 표에 없는 글자는 보고에 넣지 않고 경고한다(이상한 코드가 보고에 그대로 나가지 않게). 'N시 …' 오후 슬롯 열은 글자 그대로 쓴다.
  const DEFAULT_NAMES = [
    ['O_HP_IN', '홈페이지'], ['shp_in', '홈페이지'], ['CHP_IN', '홈페이지'], ['fhp_in', '홈페이지'], ['jhp_in', '홈페이지'],
    ['hp_in', '홈페이지'], ['홈페이지', '홈페이지'], ['제2외 홈피', '홈페이지'],
    ['esper 상위', '스페인어 상위(0~2계열)'], ['esper 하위', '스페인어 하위(3~5계열)'],
    ['중국어 상위', '중국어 상위(0~2계열)'], ['중국어 하위', '중국어 하위(3~5계열)'],
    ['frper 상위', '프랑스어 상위(0~2계열)'], ['frper 하위', '프랑스어 하위(3~5계열)'],
    ['japer 상위', '일본어 상위(0~2계열)'], ['일TB 상위', '일본어 상위(0~2계열)'],
    ['japer 하위', '일본어 하위(3~5계열)'], ['일TB 하위', '일본어 하위(3~5계열)'],
    ['jauni', '유니클로'], ['JLPT', 'JLPT'], ['JLPT 상위', 'JLPT'], ['JLPT 하위', 'JLPT'],
    ['브검', '브랜드 검색'], ['브랜드 검색 + ML 0계열', '브랜드 검색+0계열'], ['브검 + ML 0계열', '브랜드 검색+0계열'],
    ['ML 0계열', '0계열'], ['0계열', '0계열'], ['ML 1계열', '1계열'], ['1계열', '1계열'], ['ML 2계열', '2계열'], ['2계열', '2계열'],
    ['ML 2-5계열', '2~5계열'], ['ML 3계열', '3계열'], ['3계열', '3계열'], ['ML 4계열', '4계열'], ['4계열', '4계열'],
    ['ML 5계열', '5계열'], ['5계열', '5계열'], ['ML 6계열', '6계열'], ['6계열', '6계열'],
    ['더위크 타임보드', '더위크 타임보드'], // 일반 줄 맨 뒤 항목
    ['톡이즈', '톡이즈'], ['오후 일반', '오후 일반'],
  ];
  const nameKey = v => txt(v).replace(/\s+/g, '').toLowerCase();
  // extra: [[글자, 보고 이름]] (설정). 반환 {get(글자) → 이름|null, rank(이름) → 순서}
  function nameTable(extra) {
    const map = new Map(), order = [];
    // 기본표 자리에 덮어쓴 표로 만든다(이름을 바꾼 항목도 원래 분류명 자리 순서를 따른다)
    for (const [k, v] of effectiveNames(extra)) {
      const name = txt(v);
      if (!nameKey(k) || !name) continue;
      map.set(nameKey(k), name);
      if (!order.includes(name)) order.push(name);
    }
    return { get: k => map.get(nameKey(k)) || null, rank: n => { const i = order.indexOf(n); return i < 0 ? order.length : i; } };
  }
  // '분류명 | 보고 이름' 줄 글 → {pairs, bad}
  function parseNames(text) {
    const pairs = [], bad = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const bar = line.indexOf('|');
      const k = bar < 0 ? '' : line.slice(0, bar).trim(), v = bar < 0 ? '' : line.slice(bar + 1).trim();
      if (!k || !v) { bad.push(line); continue; }
      pairs.push([k, v]);
    }
    return { pairs, bad };
  }
  // 설정 화면용: 기본표에 저장값을 덮어쓴 전체 표(기본 순서, 새 글자는 뒤)
  function effectiveNames(saved) {
    const out = DEFAULT_NAMES.map(p => p.slice());
    for (const [k, v] of saved || []) {
      const i = out.findIndex(p => nameKey(p[0]) === nameKey(k));
      if (i < 0) out.push([k, v]); else out[i] = [out[i][0], v];
    }
    return out;
  }
  // 저장용: 기본표와 다른 줄만(기본표가 바뀌어도 사용자가 고친 줄만 남는다)
  const savedNames = pairs => (pairs || []).filter(([k, v]) => !DEFAULT_NAMES.some(([dk, dv]) => nameKey(dk) === nameKey(k) && dv === v));
  const formatNames = pairs => (pairs || []).map(([k, v]) => k + ' | ' + v).join('\n');
  const colLetter = i => layout.colLetter(i);
  const label = v => (typeof v === 'string' ? v.trim() : ''); // 분류명은 글자만(96행 BV·BW의 합계 숫자는 뺀다)

  // 사람 행(오전·오후 벡터, ID)과 분류명 행. 오후 예상(afternoon.js)도 같은 파싱을 쓴다.
  // 블록은 날마다 분류명 행으로 정한다(날마다 항목이 바뀐다: 11/21 토요는 톡이즈·'0계열', 11/23~25는 JLPT 없음, 11/30은 JLPT 상위/하위).
  //   오전 = J부터 첫 빈 칸 앞까지(+ 그 빈 칸 하나, 11/27과 같은 25칸 모양)
  //   오후 = 그 뒤 빈 칸(하나 이상)을 지나 첫 분류명부터 개인당 총계(논리 BW, 실제 열) 앞 마지막 분류명까지. 없으면 빈 블록
  // 모르는 분류명은 합계에만 넣고 경고한다. 분류명 행이나 개인당 총계 머리글이 없을 때만 오류.
  // 반환 warnings: 모르는 오전 분류명, 분류명 없는 열의 값
  function parsePersons(rows) {
    const L = layout.fromRows(rows);
    const colId = L.idCol;
    const bw = L.idx(COL_BW); // 개인당 총계(실제 열). 분배 블록은 그 앞까지
    if (nk(L.text(L.headerRow, bw)) !== '개인당총계') {
      throw new Error("기준표 " + L.headerRow + "행 " + colLetter(bw) + "열에 '개인당 총계' 머리글이 없어요. 분배 열 끝을 정할 수 없어요.");
    }

    // 분류명 행(11/27은 96행): 사람 행 아래 ~ 센터 표 위에서 J열이 글자이고, J~개인당 총계 앞 글자 칸이 가장 많은 행.
    // (11/21 토요는 95행 J열에 메모가 있어 'J열이 글자인 첫 행'으로는 메모 행을 잡는다)
    let nameRow = null, nameIdx = -1, best = 0;
    const [from, to] = belowPersons(rows, L);
    for (let r = from; r < to; r++) {
      const row = rows[r] || [];
      if (!label(row[COL_AM])) continue;
      let n = 0;
      for (let c = COL_AM; c < bw; c++) if (label(row[c])) n++;
      if (n > best) { best = n; nameRow = row; nameIdx = r; }
    }
    if (!nameRow) throw new Error('기준표 사람 행 아래에서 분류명 행(J열이 글자인 행, 11/27은 96행)을 찾지 못했어요.');
    const name = c => label(nameRow[c]);

    // 오전 블록: J부터 첫 빈 칸 앞까지
    let amEnd = COL_AM;
    while (amEnd + 1 < bw && name(amEnd + 1) !== '') amEnd++;
    const amN = Math.min(amEnd + 1, bw - 1) - COL_AM + 1; // 빈 칸 하나까지
    const amNames = [];
    for (let c = COL_AM; c <= amEnd; c++) amNames.push(name(c));
    const amMap = amMapOf(amNames);
    const warnings = []; // 보고 이름표에 없는 분류명은 reportIssues가 알린다(설정 이름표를 알아야 해서)

    // 오후 블록: 빈 칸 뒤 첫 분류명부터 개인당 총계 앞 마지막 분류명까지
    let colPm = -1, pmEnd = -1;
    for (let c = amEnd + 1; c < bw; c++) if (name(c) !== '') { if (colPm < 0) colPm = c; pmEnd = c; }
    if (colPm < 0) { colPm = amEnd + 2; pmEnd = colPm - 1; } // 오후 분류명 없음(빈 블록)
    const pmN = pmEnd - colPm + 1;
    // 분류명이 없는 열(오전 뒤 빈 칸 ~ 오후 앞, 오후 뒤 ~ 개인당 총계 앞)
    const unlabeled = [];
    for (let c = COL_AM + amN; c < colPm; c++) unlabeled.push(c);
    for (let c = pmEnd + 1; c < bw; c++) unlabeled.push(c);

    const persons = [];
    const stray = new Set(), strayAm = new Set();
    const amBlank = COL_AM + amN - 1; // 오전 블록에 넣는 빈 칸(분류명 없음)
    for (let r = L.firstRow - 1; r <= L.lastRow - 1; r++) {
      const row = rows[r] || [];
      const group = txt(row[COL_I]);
      if (!group) continue;
      const am = [], pm = [];
      for (let i = 0; i < amN; i++) am.push(num(row[COL_AM + i]));
      for (let i = 0; i < pmN; i++) pm.push(num(row[colPm + i]));
      for (const c of unlabeled) if (num(row[c])) stray.add(c);
      if (amBlank > amEnd && num(row[amBlank])) {
        // 12/01처럼 빈 칸에 그 사람 오전 합계를 적어 둔 칸이면 분배가 아니라서 0으로 둔다(두 번 세지 않게)
        if (num(row[amBlank]) === sum(am.slice(0, amN - 1))) am[amN - 1] = 0;
        else strayAm.add(amBlank);
      }
      persons.push({ group, att: txt(row[COL_G]), id: txt(row[colId]), am, pm });
    }
    if (strayAm.size) warnings.push('분류명이 없는 ' + [...strayAm].map(colLetter).join(', ') + '열(오전 블록 끝 빈 칸)에 분배 값이 있어 오전 그룹 합계에만 들어갔어요(항목 줄에는 없음).');
    if (stray.size) warnings.push('분류명이 없는 ' + [...stray].sort((a, b) => a - b).map(colLetter).join(', ') + '열에 분배 값이 있어 오후 예상·보고에서 빠졌어요.');
    // 분배 현황 보고가 ITEMS 번호를 실제 열로 바꿀 때 쓴다
    Object.defineProperty(persons, 'amMap', { value: amMap, enumerable: false });

    const colNames = { am: [], pm: [] };
    for (let i = 0; i < amN; i++) colNames.am.push(name(COL_AM + i));
    for (let i = 0; i < pmN; i++) colNames.pm.push(name(colPm + i));
    // 보고 문구가 분류명 행 글자로 항목을 만들 때 쓴다(열 글자는 경고용)
    const cols = {
      am: colNames.am.map((label, i) => ({ label, col: colLetter(COL_AM + i) })),
      pm: colNames.pm.map((label, i) => ({ label, col: colLetter(colPm + i) })),
    };
    Object.defineProperty(persons, 'cols', { value: cols, enumerable: false });
    // 오후 회차: 분류명 행에서 색칠한 칸 = 회차 제목, 그 칸부터 다음 색칠한 칸 앞까지가 한 회차(2026-12-07 사용자 요청).
    // 첫 색칠 칸 앞의 오후 열은 첫 회차에 넣는다. 색칠이 없으면 오후 전체가 한 회차(예전과 같음)
    const fillRow = (rows.fills && rows.fills[nameIdx]) || new Set();
    const marks = [];
    for (let c = colPm; c <= pmEnd; c++) if (fillRow.has(c) && name(c)) marks.push(c);
    if (marks.length && marks[0] > colPm) marks.unshift(colPm);   // 오후 일반은 안 칠하고 오후 2차만 칠해도 나뉘게
    const pmRounds = marks.length
      ? marks.map((c, k) => {
        const b = k + 1 < marks.length ? marks[k + 1] : pmEnd + 1;
        return { title: name(c), idx: Array.from({ length: b - c }, (_, i) => c - colPm + i) };
      })
      : [{ title: '', idx: Array.from({ length: pmN }, (_, i) => i) }];
    Object.defineProperty(persons, 'pmRounds', { value: pmRounds, enumerable: false });
    return { persons, colNames, pmFirst: colPm, warnings };
  }

  function sheetOf(wb) {
    const ws = wb && wb.Sheets && wb.Sheets[SHEET];
    if (!ws) throw new Error('시트를 찾을 수 없습니다: ' + SHEET);
    return ws;
  }

  // 센터 헤더 없이 사람·분류명만 읽는다(오후 예상용)
  // 반환: {persons, colNames, pmFirst(오후 블록 첫 열 번호, 0-based), warnings}
  function readBlock(wb) {
    return parsePersons(sheetRows(sheetOf(wb)));
  }

  function readStatus(wb) {
    const rows = sheetRows(sheetOf(wb));
    const L = layout.fromRows(rows);
    const pairCols = findPairCols(rows, L);

    const centers = {}, missing = [];
    for (const [brand, , names] of BRAND_CENTERS) {
      for (const name of names) {
        const found = L.centerRow[name] ? rows[L.centerRow[name] - 1] : null; // 사람 행 아래 I열 센터 이름
        if (found) centers[name] = { day: num(found[pairCols[brand]]), prev: num(found[pairCols[brand] + 1]) };
        else missing.push(name);
      }
    }
    const { persons, colNames, warnings } = parsePersons(rows);
    return { centers, missing, persons, colNames, warnings };
  }

  // ROUND(x,-5)/10000 과 같다: 원 → 만원(숫자). 24,315,916 → 2430
  function formatManwon(won) { return Math.round(won / 1e5) * 10; }

  function adsTotalText(total) {
    if (total >= 10000) {
      const q = Math.floor(total / 10000), m = total % 10000;
      return q + '억' + (m === 0 ? '원' : ' ' + comma(m) + '만원');
    }
    return comma(total) + '만원';
  }

  // 센터마다 실계약(일계약+이전계약 계산값의 합)을 반올림하고, 이전계약을 반올림·조정한 뒤 일계약 = 실계약 − 이전계약. 브랜드 합 = 센터 합들의 합
  // requested를 주면 이전계약 반올림 값의 합이 requested가 되도록 최대잔여법으로 1씩 조정한다(센터마다 한 번까지, 그래도 안 되면 더).
  // 넘치면 올림된 센터 중 소수부가 작은 곳부터 1 빼고, 모자라면 내림된 센터 중 소수부가 큰 곳부터 1 더한다.
  // 소수부가 같으면 TIE_ORDER(대전, 유성, 당산, 강동, 송내, 인천)를 따른다.
  // 이미 정수인 센터(손으로 적은 값 등)는 바꾸지 않는다. 그래도 합이 안 맞으면 값은 그대로 두고
  // 반환 객체의 warning(열거되지 않는 속성)에 이유를 적는다. 맞으면 warning은 ''.
  function roundCenters(centers, requested) {
    const miss = CENTER_ORDER.filter(n => !centers || !centers[n]);
    if (miss.length) throw new Error('현황표에서 센터를 찾지 못함: ' + miss.join(', '));
    const out = {};
    for (const name of CENTER_ORDER) {
      const c = centers[name];
      const day = Math.round(num(c.day)), prev = Math.round(num(c.prev));
      out[name] = { day, prev, tot: day + prev };
    }
    let warning = '';
    const rawTot = {};
    for (const n of CENTER_ORDER) rawTot[n] = Math.round(num(centers[n].day) + num(centers[n].prev));
    if (requested != null && isFinite(requested)) {
      const raw = {};
      for (const n of CENTER_ORDER) raw[n] = num(centers[n].prev);
      const frac = n => raw[n] - Math.floor(raw[n]);
      const done = new Set();
      const total = () => sum(CENTER_ORDER.map(n => out[n].prev));
      for (let guard = 0; guard < CENTER_ORDER.length; guard++) {
        const diff = total() - requested;
        if (diff === 0) break;
        const over = diff > 0;
        // 넘치면 올림된 센터만, 모자라면 내림된 센터만(정수였던 센터는 후보가 아니다)
        const cand = TIE_ORDER.filter(n => !done.has(n) && (over ? out[n].prev > raw[n] : out[n].prev < raw[n]));
        if (!cand.length) break;
        // 안정 정렬: 같은 소수부는 센터 고정 순서 유지
        cand.sort((a, b) => (over ? frac(a) - frac(b) : frac(b) - frac(a)));
        const n = cand[0];
        out[n].prev += over ? -1 : 1;
        done.add(n);
      }
      // 이전계약은 무조건 요청 건수(60)로 맞춘다(2026-12-01 사용자 규칙). 위에서 못 맞추면 정수였던 센터도 포함해
      // 넘치면 이전계약이 큰 센터부터 1 빼고(0 밑으로는 안 감), 모자라면 이전계약 소수부가 큰 센터부터 1 더한다.
      // 한 센터에 몰리지 않게 덜 바꾼 센터부터 고른다.
      const bumps = {};
      for (const n of done) bumps[n] = 1;
      for (let guard = 0; guard < 1000 && total() !== requested; guard++) {
        const over = total() > requested;
        const cand = TIE_ORDER.filter(n => !over || out[n].prev > 0);
        if (!cand.length) break;
        const b = n => bumps[n] || 0;
        cand.sort((x, y) => b(x) - b(y) || (over ? out[y].prev - out[x].prev : frac(y) - frac(x)));
        out[cand[0]].prev += over ? -1 : 1;
        bumps[cand[0]] = b(cand[0]) + 1;
      }
      const got = total();
      if (got !== requested) warning = '이전계약 센터 합이 ' + got + '건이라 요청 ' + requested + '건에 맞추지 못했어요.';
    }
    // 실계약(일계약+이전계약)은 센터마다 합을 먼저 반올림하고, 일계약 = 실계약 − 이전계약으로 맞춘다(2026-12-01 사용자 규칙)
    for (const n of CENTER_ORDER) {
      const day = Math.max(0, rawTot[n] - out[n].prev);
      out[n].day = day; out[n].tot = day + out[n].prev;
    }
    Object.defineProperty(out, 'warning', { value: warning, enumerable: false });
    return out;
  }

  function targetReport({ centers, ads, slotLabel, requested }) {
    const rc = roundCenters(centers, requested);
    const man = { 뇌새김: formatManwon(num(ads && ads.뇌새김)), 제2외국어: formatManwon(num(ads && ads.제2외국어)), 톡이즈: formatManwon(num(ads && ads.톡이즈)) };
    const total = man.뇌새김 + man.제2외국어 + man.톡이즈;
    const L = [];
    L.push(slotLabel
      ? '금일 오후 분배될 ' + slotLabel + ' + 일반 DB 포함 분배 현황 및 목표 공유 드립니다.'
      : '금일 오후 분배될 일반 DB 포함 분배 현황 및 목표 공유 드립니다.');
    L.push('');
    L.push('광고비는 총 ' + adsTotalText(total) + '으로 추정됩니다.');
    L.push('');
    L.push('뇌새김 : ' + comma(man.뇌새김) + '만원');
    L.push('뇌새김 제2외국어 : ' + comma(man.제2외국어) + '만원');
    L.push('톡이즈 : ' + comma(man.톡이즈) + '만원');
    L.push('');
    let allDay = 0, allPrev = 0;
    for (const [, label, names] of BRAND_CENTERS) {
      const day = sum(names.map(n => rc[n].day)), prev = sum(names.map(n => rc[n].prev));
      allDay += day; allPrev += prev;
      L.push('* ' + label + ' 목표 : ' + (day + prev) + '건(일계약 ' + day + '건, 이전계약 ' + prev + '건)');
      for (const n of names) L.push(n + ' ' + rc[n].tot + '(' + rc[n].day + '/' + rc[n].prev + ')');
      L.push('');
    }
    L.push('합계 ' + (allDay + allPrev) + '건(일계약 ' + allDay + '건, 이전계약 ' + allPrev + '건)입니다.');
    return L.join('\n');
  }

  function boardBlock(centers, requested) {
    const rc = roundCenters(centers, requested);
    const L = ['[현황판 목표]'];
    let total = 0;
    for (const n of CENTER_ORDER) { L.push(n + '\t' + rc[n].tot); total += rc[n].tot; }
    L.push('합계\t' + total);
    return L.join('\n');
  }

  // ---- 분배 현황 ----
  const GROUPS = [
    { key: 'A', label: 'A등급', brand: '뇌새김' }, { key: 'B', label: 'B등급', brand: '뇌새김' },
    { key: 'C', label: 'C등급', brand: '뇌새김' }, { key: 'D', label: 'D등급', brand: '뇌새김' },
    { key: '제2외국어1', label: '상위', brand: '제2외국어' }, { key: '제2외국어2', label: '중위', brand: '제2외국어' },
    { key: '제2외국어3', label: '하위', brand: '제2외국어' }, { key: '제2외국어4', label: '점프업', brand: '제2외국어' },
    { key: '제2외국어5', label: '기타', brand: '제2외국어' }, // 제2외국어 센터 기타 인원(2026-12-09 사용자 설명)
    { key: '톡이즈', label: '톡이즈', brand: '톡이즈' },
  ];
  // ⑤ 설정 「추가 보고 그룹」(2026-12-09): 분배표 I열 그룹 글자 | 보고 이름 | 브랜드. 같은 글자가 기본에 있으면 설정이 이긴다.
  let extraGroups = [];
  function setGroups(list) { extraGroups = (list || []).filter(g => g && g.key && g.label && BRANDS.includes(g.brand)); }
  const activeGroups = () => GROUPS.map(g => extraGroups.find(e => e.key === g.key) || g).concat(extraGroups.filter(e => !GROUPS.some(g => g.key === e.key)));
  function parseGroups(text) {
    const list = [], bad = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const ln = raw.trim();
      if (!ln) continue;
      const m = ln.split('|').map(x => x.trim());
      if (m.length !== 3 || !m[0] || !m[1] || !BRANDS.includes(m[2])) { bad.push(ln); continue; }
      list.push({ key: m[0], label: m[1], brand: m[2] });
    }
    return { list, bad };
  }
  const formatGroups = list => (list || []).map(g => g.key + ' | ' + g.label + ' | ' + g.brand).join('\n');
  const baseGroupList = () => GROUPS.map(g => ({ key: g.key, label: NEW_GROUP_LABEL[g.key] || g.label, brand: g.brand }));
  const BASE_GROUPS = () => GROUPS.map(g => g.key + ' → ' + (NEW_GROUP_LABEL[g.key] || g.label)).join(' · ');
  function brandOf(group) {
    if (group === 'H') return '뇌새김';
    const g = activeGroups().find(x => x.key === group);
    return g ? g.brand : null;
  }

  // 12/01 분배표부터 뇌새김 영어 그룹 글자 A·B·C를 보고에서는 W·N·H그룹으로 부른다(2026-12-01 사용자 결정)
  const NEW_GROUP_FROM = '2026-12-01';
  const NEW_GROUP_LABEL = { A: 'W그룹', B: 'N그룹', C: 'H그룹' };
  const groupLabel = (g, distDate) => (distDate && distDate >= NEW_GROUP_FROM && NEW_GROUP_LABEL[g.group || g.key]) || g.label;

  // 열 목록: persons.cols(분류명 행에서 읽음). 직접 만든 사람 목록이면 11/27 모양(오전 AM_LABELS, 오후는 모두 '오후 일반')
  function colsOf(persons) {
    if (persons.cols) return persons.cols;
    const n = f => Math.max(0, ...persons.map(p => (p[f] || []).length));
    return {
      am: Array.from({ length: n('am') }, (_, i) => ({ label: AM_LABELS[i] || '', col: colLetter(COL_AM + i) })),
      pm: Array.from({ length: n('pm') }, () => ({ label: '오후 일반', col: '' })),
    };
  }
  // 한 열의 보고 이름. 오후 슬롯('13시 …')은 글자 그대로. 이름표에 없으면 null.
  const reportName = (table, label, pm) => table.get(label) || (pm && /^\s*\d{1,2}\s*시/.test(label) ? txt(label) : null);

  // 벡터를 보고 이름별로 더한다. 반환 [[이름, 개수]](이름표 순서, 0은 뺀다)
  function itemsOf(vec, list, table, pm) {
    const m = new Map();
    list.forEach((c, i) => {
      const v = (vec || [])[i] || 0;
      if (!v) return;
      const nm = reportName(table, c.label, pm);
      if (!nm) return;
      m.set(nm, (m.get(nm) || 0) + v);
    });
    return [...m.entries()].map(([k, v], i) => ({ k, v, i })).sort((a, b) => table.rank(a.k) - table.rank(b.k) || a.i - b.i).map(x => [x.k, x.v]);
  }

  // 보고에서 빠지는 열: 이름표에 없는 분류명인데 값이 있는 열. 반환 경고 문구 목록
  function reportIssues({ persons, names }) {
    const table = nameTable(names), cols = colsOf(persons), out = [];
    for (const f of ['am']) { // 오후 줄은 항목을 안 쓰니 오전 열만 본다
      cols[f].forEach((c, i) => {
        if (!c.label || reportName(table, c.label, f === 'pm')) return;
        if (!persons.some(p => (p[f] || [])[i])) return;
        out.push("분류명 '" + c.label + "'(" + c.col + "열)의 보고 이름이 없어 보고 항목에서 빠졌어요(합계에는 들어가요). ⑤ 설정 > 보고 이름에 '" + c.label + " | 보고 이름'으로 적어 주세요.");
      });
    }
    // 보고 그룹에 없는 그룹(I열)인데 DB를 받은 사람: 줄과 총합에서 빠지므로 알린다
    const lost = new Map();
    for (const p of persons) {
      if (!p.group || brandOf(p.group)) continue;
      const n = sum(p.am || []) + sum(p.pm || []);
      if (!n) continue;
      const e = lost.get(p.group) || { people: 0, n: 0 }; e.people++; e.n += n; lost.set(p.group, e);
    }
    for (const [g, e] of lost) out.push("그룹 '" + g + "' " + e.people + '명 ' + comma(e.n) + "개가 보고와 총합에서 빠졌어요. ⑤ 설정 > 추가 보고 그룹에 '" + g + " | 보고 이름 | 브랜드'로 넣어 주세요.");
    return out;
  }

  // 출근자 중 가장 흔한 벡터(같은 빈도면 합이 큰 쪽). 대표가 없으면 null.
  function representative(list, field) {
    const map = new Map();
    for (const p of list) {
      if (p.att !== '출근') continue;
      const v = p[field] || [];
      const key = v.join(',');
      const e = map.get(key) || { v, n: 0, s: sum(v) };
      e.n++; map.set(key, e);
    }
    let best = null;
    for (const e of map.values()) if (!best || e.n > best.n || (e.n === best.n && e.s > best.s)) best = e;
    return best ? best.v : null;
  }

  // 화면용: 그룹별 대표 오전·오후 벡터와 대표와 다른 사람 수(출근이거나 오전 배분이 있는데 벡터가 다른 사람)
  function groupSummary(persons) {
    return activeGroups().map(g => {
      const list = persons.filter(p => p.group === g.key);
      // 대표값이 0인데 그룹에 DB가 있으면(기타처럼 한두 명만 받는 그룹, 2026-12-09) 그룹 합계를 쓴다
      const total = f => { const out = []; for (const p of list) (p[f] || []).forEach((v, i) => { out[i] = (out[i] || 0) + (v || 0); }); return out; };
      const orSum = (v, f) => (v && sum(v) > 0) || !list.some(p => sum(p[f] || []) > 0) ? v : total(f);
      const rep = orSum(representative(list, 'am'), 'am');
      const repPm = orSum(representative(list, 'pm'), 'pm');
      const repKey = rep ? rep.join(',') : null;
      const outliers = rep ? list.filter(p => (p.att === '출근' || sum(p.am) > 0) && p.am.join(',') !== repKey).length : 0;
      return { group: g.key, label: g.label, brand: g.brand, rep, repPm, outliers };
    }).filter(s => s.rep || s.repPm);
  }

  // 오전 그룹 줄. 항목은 분류명 행 글자를 보고 이름으로 바꿔 더한 것.
  // 타임보드도 일반 줄 안의 항목으로 쓴다('W그룹 일반 24개 → …, 더위크 타임보드 : 8개', 2026-12-01 사용자 확인)
  function groupLine(s, cols, table, distDate) {
    const total = sum(s.rep), lab = groupLabel(s, distDate);
    // 톡이즈는 어느 열에 써도 합계를 '계열 랜덤'으로(예전엔 첫 열만 읽어 다른 열에 쓴 날 0개가 됐음, 2026-12-03)
    if (s.brand === '톡이즈') return lab + ' 일반 ' + total + '개 → 톡이즈 : 계열 랜덤 ' + total + '개';
    const parts = itemsOf(s.rep, cols.am, table, false).map(([k, v]) => k + ' : ' + v + '개');
    return lab + ' 일반 ' + total + '개' + (parts.length ? ' → ' + parts.join(', ') : '');
  }

  function brandTotals(persons, field) {
    const t = { 뇌새김: 0, 제2외국어: 0, 톡이즈: 0 };
    for (const p of persons) {
      const b = brandOf(p.group);
      if (b) t[b] += sum(p[field] || []);
    }
    return t;
  }
  const brandText = t => '뇌새김 ' + comma(t.뇌새김) + '개 / 제2외국어 ' + comma(t.제2외국어) + '개 / 톡이즈 ' + comma(t.톡이즈) + '개';
  const brandSum = t => t.뇌새김 + t.제2외국어 + t.톡이즈;

  // 오전 분배 현황 보고. 오후 배분이 있으면 '추가 예정'과 최종 예상만 붙이고, 그룹별 오후 줄은 추가 분배 보고로 뺀다.
  // names: 설정의 보고 이름 [[분류명, 보고 이름]], distDate: 분배일(그룹 이름 W·N·H 전환)
  // slotLabel: ④ 오후 슬롯 이름(예: '13시 타임보드(영어)'). 있으면 '추가로 오후에 13시 타임보드(영어) + 일반 DB 분배 예정입니다.'(2026-12-02 사용자 요청)
  function distributionReport({ persons, names, distDate, slotLabel }) {
    const sums = groupSummary(persons), cols = colsOf(persons), table = nameTable(names);
    const L = ['금일 분배 현황 보고 드립니다.', ''];
    for (const brand of BRANDS) {
      L.push('[' + brand + ']');
      for (const s of sums) if (s.brand === brand && s.rep && sum(s.rep) > 0) L.push(groupLine(s, cols, table, distDate));
      L.push('');
    }
    const am = brandTotals(persons, 'am'), pm = brandTotals(persons, 'pm');
    L.push('총 ' + comma(brandSum(am)) + '개(' + brandText(am) + ') 분배 완료 되었습니다.');
    if (brandSum(pm) > 0) {
      L.push('', '추가로 오후에 ' + (slotLabel ? slotLabel + ' + ' : '') + '일반 DB 분배 예정입니다.', '');
      const fin = { 뇌새김: am.뇌새김 + pm.뇌새김, 제2외국어: am.제2외국어 + pm.제2외국어, 톡이즈: am.톡이즈 + pm.톡이즈 };
      L.push('금일 최종 예상 : ' + comma(brandSum(fin)) + '개(' + brandText(fin) + ') 입니다.');
    }
    return L.join('\n');
  }

  // 오후 추가 분배 보고 두 개: added(그룹별 오후 줄 + 추가 총량), recap(그룹별 오전+오후와 하루 총량). 오후 배분이 없으면 null.
  // 오후 줄은 그룹마다 한 줄, 항목 없이 'W그룹 오후 일반 8개'만 쓴다. 오후 열에 계열 같은 분류명이 있어도 나누지 않는다(2026-12-01 사용자 양식).
  // 12/01부터 뇌새김 영어·톡이즈는 사람마다 다르게(차등) 분배해서 오후 줄은 오후 DB를 받은 사람들의 평균(반올림)으로 쓴다(2026-12-01 사용자 결정).
  // 제2외국어는 그대로 대표값(출근자 최빈).
  const AVG_PM_FROM = '2026-12-01';
  const usesAvgPm = (s, distDate) => !!distDate && distDate >= AVG_PM_FROM && (s.brand === '뇌새김' || s.brand === '톡이즈');
  // 오후 받은 사람들의 오후 합 평균(반올림). 받은 사람이 없으면 0
  function avgPm(list) {
    const got = list.map(p => sum(p.pm || [])).filter(v => v > 0);
    return got.length ? Math.round(got.reduce((t, v) => t + v, 0) / got.length) : 0;
  }
  // 그룹의 오후 줄 개수
  const pmOf = (s, persons, distDate) => usesAvgPm(s, distDate) ? avgPm(persons.filter(p => p.group === s.group)) : sum(s.repPm || []);

  // slotLabels: 브랜드별 오후 슬롯 이름 {뇌새김: '13시 타임보드(영어)', 제2외국어: '13시 타임보드(일본어)'}.
  // 그 브랜드 그룹이 오후 슬롯 DB도 받았으면 'W그룹 13시 타임보드(영어) + 오후 일반 8개'(2026-12-02 사용자 요청, 영어 슬롯은 영어 그룹에만).
  // 받았는지: 그룹 사람 중 누가 'N시 …' 분류명 오후 열에 값이 있으면. 오후 열에 'N시' 분류명이 하나도 없으면 오후 DB를 받은 그룹이면 받은 것으로 본다.
  const HOUR_LABEL = /\d{1,2}\s*시/;
  function gotSlot(s, persons) {
    const pmCols = colsOf(persons).pm;
    const idx = pmCols.map((c, i) => (HOUR_LABEL.test(c.label || '') ? i : -1)).filter(i => i >= 0);
    const list = persons.filter(p => p.group === s.group);
    if (!idx.length) return list.some(p => sum(p.pm || []) > 0);
    return list.some(p => idx.some(i => (p.pm || [])[i] > 0));
  }
  // 추가 분배 보고에 쓰는 슬롯 이름: 'W그룹 12시 타임보드 + 오후 일반 10개'처럼 언어 괄호는 뺀다(2026-12-02 사용자 요청).
  // ④에서 고른 이름이 있으면 그걸, 없으면 그룹이 받은 오후 'N시' 열 이름에서 'N시 타임보드'(스페셜이면 'N시 스페셜')를 만든다.
  const stripLang = t => String(t).replace(/\s*\([^)]*\)/g, '').trim();
  function slotName(s, persons, slotLabels) {
    const sl = slotLabels && slotLabels[s.brand];
    if (sl) return gotSlot(s, persons) ? [...new Set(String(sl).split(/\s*,\s*(?![^()]*\))/).map(stripLang).filter(Boolean))].join(', ') : '';
    const pmCols = colsOf(persons).pm, list = persons.filter(p => p.group === s.group), out = [];
    pmCols.forEach((c, i) => {
      const m = HOUR_LABEL.exec(c.label || '');
      if (!m || !list.some(p => ((p.pm || [])[i] || 0) > 0)) return;
      const nm = m[0].replace(/\s+/g, '') + ' ' + (/스페셜|special/i.test(c.label) ? '스페셜' : '타임보드');
      if (!out.includes(nm)) out.push(nm);
    });
    return out.join(', ');
  }
  // 오후 열 일부(idx)만 남긴 사람 목록. 회차별 보고에 쓴다
  function pmView(persons, idx) {
    const v = persons.map(p => ({ ...p, pm: idx.map(i => (p.pm || [])[i] || 0) }));
    const c = colsOf(persons);
    Object.defineProperty(v, 'cols', { value: { am: c.am, pm: idx.map(i => c.pm[i]).filter(Boolean) }, enumerable: false });
    if (persons.amMap) Object.defineProperty(v, 'amMap', { value: persons.amMap, enumerable: false });
    return v;
  }
  // 두 번째 회차부터(오후 2차 등): 'W그룹 오후 2차 2개' 줄 + 'N개(…) 추가 분배 완료 되었습니다.'(2026-12-07 사용자 양식)
  function roundReport(P, title, distDate) {
    const pm = brandTotals(P, 'pm');
    if (brandSum(pm) <= 0) return '';
    const L = [];
    for (const s of groupSummary(P)) { const n = pmOf(s, P, distDate); if (n > 0) L.push(groupLabel(s, distDate) + ' ' + title + ' ' + n + '개'); }
    L.push('', comma(brandSum(pm)) + '개(' + brandText(pm) + ') 추가 분배 완료 되었습니다.');
    return L.join('\n');
  }
  function afternoonReports({ persons, distDate, slotLabels }) {
    const am = brandTotals(persons, 'am'), pmAll = brandTotals(persons, 'pm');
    if (brandSum(pmAll) <= 0) return null;
    const rounds = persons.pmRounds || [{ title: '', idx: (colsOf(persons).pm || []).map((_, i) => i) }];
    // 두 번째 회차부터는 회차마다 따로(제목 = 색칠한 칸 글자, 앞 날짜·언어 괄호는 뺌)
    const extra = rounds.slice(1).map(r => {
      const title = stripLang(String(r.title).replace(/^\d{1,2}\s*\/\s*\d{1,2}\s*/, '')) || '추가 분배';
      return { title, text: roundReport(pmView(persons, r.idx), title, distDate) };
    }).filter(r => r.text);
    // 첫 회차는 예전 양식('W그룹 12시 타임보드 + 오후 일반 10개')
    const P0 = rounds.length > 1 ? pmView(persons, rounds[0].idx) : persons;
    const pm = brandTotals(P0, 'pm');
    const A = [];
    if (brandSum(pm) > 0) {
      for (const s of groupSummary(P0)) {
        const n = pmOf(s, P0, distDate);
        if (n <= 0) continue;
        const sl = slotName(s, P0, slotLabels);
        A.push(groupLabel(s, distDate) + ' ' + (sl ? sl + ' + ' : '') + '오후 일반 ' + n + '개');
      }
      A.push('', comma(brandSum(pm)) + '개(' + brandText(pm) + ') 추가 분배 완료 되었습니다.');
    }
    const R = ['추가 분배로 인한 금일 분배 현황 재보고 드립니다.', ''];
    for (const s of groupSummary(persons)) { const n = sum(s.rep || []) + pmOf(s, persons, distDate); if (n > 0) R.push(groupLabel(s, distDate) + ' ' + n + '개'); }
    const fin = { 뇌새김: am.뇌새김 + pmAll.뇌새김, 제2외국어: am.제2외국어 + pmAll.제2외국어, 톡이즈: am.톡이즈 + pmAll.톡이즈 };
    R.push('', '총 ' + comma(brandSum(fin)) + '개(' + brandText(fin) + ') 분배 완료 되었습니다.');
    return { added: A.join('\n'), recap: R.join('\n'), extra };
  }

  return { readStatus, readBlock, roundCenters, formatManwon, targetReport, boardBlock, distributionReport, afternoonReports, groupSummary,
    reportIssues, setGroups, parseGroups, formatGroups, BASE_GROUPS, baseGroupList, parseNames, formatNames, effectiveNames, savedNames, DEFAULT_NAMES };
});
