(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.special = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 00 DB_분배\1. WM 특수매체 광고비 단가.xlsx '소재별 단가' 시트에 네이버 타임보드·스페셜 슬롯 묶음을 채운다.
  // 손으로 일하는 대무자가 이 시트를 보기 때문에 도구가 쓴 슬롯 값을 매일 넣어 둔다(2026-11-30 사용자 요청).
  // 묶음(사람이 채운 10~11월 줄과 같은 모양):
  //   · 상품마다 한 줄(H 상품 코드, I 비중, M 유입 DB). 언어 상품(ja·cn·es·fr)은 실제 단가용 줄을 하나 더(H 빈칸, 같은 I·M).
  //   · 데이터 줄이 하나뿐이면 빈 줄을 하나 더 둔다. B는 데이터 줄 1, 마지막 데이터 줄 2, 합계 줄 3. 묶음 뒤 한 줄 비움.
  //   · 합계 줄: H '합계', I = SUM(데이터 줄), M = 상품 줄 M의 합. J(광고비)는 묶음 모든 줄에 같은 값.
  //   · C 집행일(날짜 일련번호), E 시각('8', 스페셜은 '13-14'). D·F·G·K·L·N·O·P는 시트의 수식 그대로.
  // 이미 그 날짜·시각 묶음이 있으면 모양은 건드리지 않고 비어 있는 유입 DB(M)만 채운다.
  const SHEET = '소재별 단가';
  const serialOf = ymd => { const [y, m, d] = ymd.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; };
  const isLang = p => /ja|cn|es|fr/i.test(String(p || ''));
  const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const hourText = s => (s.kind === 'sp' ? s.hour + '-' + (s.hour + 1) : String(s.hour));

  // 광고비 칸: 사람이 쓰던 모양(정가×0.7, 무상×0.5)은 수식으로, 그 밖은 값으로
  function costCell(slot, settings) {
    const st = Object.assign({ listPriceRate: 0.7, freeRate: 0.5 }, settings || {});
    if (slot.manualCost != null && num(slot.manualCost) != null) return { v: Math.round(num(slot.manualCost)) };
    if (slot.class === '정가' && num(slot.listPrice)) return { f: slot.listPrice + '*' + st.listPriceRate, v: slot.cost };
    if (slot.class === '무상') { const b = num(slot.freeBase) || num(slot.listPrice); if (b) return { f: b + '*' + st.freeRate, v: slot.cost }; }
    return { v: slot.cost == null ? null : slot.cost };
  }

  // 한 슬롯의 데이터 줄: [{H, I, M}]. 언어 상품 먼저, 그다음 나머지(사람이 쓰던 순서).
  function blockRows(allocs) {
    const list = (allocs || []).filter(a => a && a.product).slice()
      .sort((a, b) => (isLang(b.product) ? 1 : 0) - (isLang(a.product) ? 1 : 0));
    const rows = [];
    for (const a of list) {
      // 비중은 0~1. 1보다 크면 %로 들어온 값(12/03 tw 50 → 5000%로 찍힌 일)이라 100으로 나눈다
      const sh = num(a.share), I = sh == null ? 1 : sh > 1 ? sh / 100 : sh, M = num(a.inflowDb);
      rows.push({ H: String(a.product).toLowerCase(), I, M, main: true });
      if (isLang(a.product)) rows.push({ H: '', I, M, main: false });
    }
    if (rows.length === 1) rows.push({ H: '', I: null, M: null, main: false });
    return rows;
  }

  function dataFormulas(r, sumRow) {
    return {
      D: 'C' + r,
      F: 'IF(ISNUMBER(FIND("-", E' + r + ')), "naver_sp", "naver_tb")',
      G: 'IF(ISNUMBER(SEARCH("-",E' + r + ')),TEXT(TIMEVALUE(LEFT(E' + r + ',FIND("-",E' + r + ')-1)&":00"),"ham/pm"),TEXT(TIMEVALUE(E' + r + '&":00"),"ham/pm"))',
      K: 'IF(OR(ISNUMBER(SEARCH("ja",H' + r + ')),ISNUMBER(SEARCH("cn",H' + r + ')),ISNUMBER(SEARCH("es",H' + r + ')),ISNUMBER(SEARCH("fr",H' + r + '))),\n' +
        'IF(ISNUMBER(SEARCH("sp",F' + r + ')),J' + r + '*0.85/1.5,\nIF(ISNUMBER(SEARCH("tb",F' + r + ')),J' + r + '*0.8/1.5,"")),\n' +
        'IF(ISNUMBER(SEARCH("sp",F' + r + ')),J' + r + '*0.85,\nIF(ISNUMBER(SEARCH("tb",F' + r + ')),J' + r + '*0.8,"")))',
      L: 'IFERROR(K' + r + '*I' + r + ',"0")',
      N: 'K' + r + '*I' + r + '/M' + r,
      O: 'IF($D$1-D' + r + '>=1,"광고종료",IF($D$1<D' + r + ',"광고예정","광고중"))',
      P: sumRow ? 'P' + sumRow + '*I' + r : null,
    };
  }

  // 서식(2026-12-09 서식 꼬임 고침): 새 칸에는 서식이 없고, 있던 칸은 그 자리 서식(파일 끝 5줄 빈 양식 등)이 남아
  // 줄 역할과 어긋났다. 시트의 멀쩡한 묶음에서 줄 역할별(첫 줄·다음 줄·합계) 칸 서식 번호를 읽어 모든 칸에 직접 준다.
  // styles = {first:{B:s,…}, mid:{…}, sum:{…}} (없으면 예전처럼 그 자리 서식). 비우는 줄은 서식도 기본(0)으로.
  const COLS = 'BCDEFGHIJKLMNOP'.split('');
  const BLANK_S = '0';
  // 서식을 읽을 본보기 묶음 후보(최근 것부터): 합계 줄과 바로 위 데이터 줄 2개가 같은 날짜·시각
  function refBlocks(values) {
    const V = (r, c) => { const row = values[r - 1]; return row ? row[c.charCodeAt(0) - 65] : undefined; };
    const out = [];
    for (let r = values.length; r >= 6 && out.length < 30; r--) {
      if (String(V(r, 'H') || '').trim() !== '합계') continue;
      const d = V(r, 'C');
      if (!(typeof d === 'number' && d > 40000) || V(r - 1, 'C') !== d || V(r - 2, 'C') !== d) continue;
      if (String(V(r - 2, 'H') || '').trim() === '' || String(V(r - 3, 'H') || '').trim() !== '' && V(r - 3, 'C') === d) continue; // 데이터 줄 2개짜리만
      out.push({ first: r - 2, mid: r - 1, sum: r });
    }
    return out;
  }

  // 한 묶음의 칸 목록. start = 첫 데이터 줄 번호. 반환 {cells, next(다음 묶음 시작 줄)}
  function blockCells(slot, allocs, start, settings, styles) {
    const rows = blockRows(allocs);
    const sumRow = start + rows.length, date = serialOf(slot.date), E = hourText(slot), J = costCell(slot, settings);
    const cells = [];
    const roleOf = r => (r === sumRow ? 'sum' : r === start ? 'first' : 'mid');
    const put = (c, r, spec) => {
      const st = styles && styles[roleOf(r)] && styles[roleOf(r)][c];
      cells.push(Object.assign({ ref: c + r }, spec, st != null && st !== '' ? { s: st } : {}));
    };
    rows.forEach((x, i) => {
      const r = start + i, fm = dataFormulas(r, sumRow);
      put('B', r, { v: i === rows.length - 1 ? 2 : 1 }); put('C', r, { v: date }); put('E', r, { v: E, t: 's' });
      put('H', r, { v: x.H }); put('I', r, { v: x.I }); put('J', r, J); put('M', r, { v: x.M });
      for (const c of ['D', 'F', 'G', 'K', 'L', 'N', 'O', 'P']) put(c, r, { f: fm[c] });
    });
    const fm = dataFormulas(sumRow, null);
    const mains = rows.map((x, i) => (x.main ? 'M' + (start + i) : null)).filter(Boolean);
    put('B', sumRow, { v: 3 }); put('C', sumRow, { v: date }); put('E', sumRow, { v: E, t: 's' }); put('H', sumRow, { v: '합계' });
    put('I', sumRow, { f: 'SUM(I' + start + ':I' + (sumRow - 1) + ')' }); put('J', sumRow, J);
    put('M', sumRow, { f: (mains.length ? mains : ['M' + start]).join('+') });
    for (const c of ['D', 'F', 'G', 'K', 'L', 'N', 'O']) put(c, sumRow, { f: fm[c] });
    put('P', sumRow, { v: null });
    return { cells, next: sumRow + 2, rows: rows.length };
  }

  // values: 시트 값 2차원 배열(0부터, raw). 반환 {cells, added:[slot 이름], filled:[…], skipped:[…]}
  // slots: 부킹 슬롯 {date, hour, kind, class, listPrice, freeBase, cost, manualCost}, allocs: {slotId, product, share, inflowDb}
  function planSpecial(values, { slots, allocs, dates, settings, styles }) {
    const V = (r, c) => { const row = values[r - 1]; return row ? row[c.charCodeAt(0) - 65] : undefined; };
    const isDate = v => typeof v === 'number' && v > 40000 && v < 80000;
    let lastDated = 3;
    for (let r = 4; r <= values.length; r++) if (isDate(V(r, 'C'))) lastDated = r;
    // 이미 있는 묶음: 날짜|시각 → 줄 번호들
    const have = new Map();
    for (let r = 4; r <= lastDated; r++) {
      if (!isDate(V(r, 'C'))) continue;
      const k = V(r, 'C') + '|' + String(V(r, 'E') == null ? '' : V(r, 'E')).trim();
      if (!have.has(k)) have.set(k, []);
      have.get(k).push(r);
    }
    let free = lastDated + 2;
    const cells = [], added = [], filled = [], skipped = [];
    const name = s => s.date.slice(5) + ' ' + hourText(s) + '시';
    const want = (slots || []).filter(s => (dates || []).includes(s.date) && (s.kind === 'tb' || s.kind === 'sp'))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.hour - b.hour));
    for (const s of want) {
      const id = s.date + '|' + (+s.hour) + '|' + s.kind;
      const al = (allocs || []).filter(a => a.slotId === id && a.product);
      const rowsHere = have.get(serialOf(s.date) + '|' + hourText(s));
      if (rowsHere) {
        // 모양은 그대로, 빈 유입 DB만
        for (const a of al) {
          const n = num(a.inflowDb);
          if (n == null) continue;
          const p = String(a.product).toLowerCase();
          const i = rowsHere.findIndex(r => String(V(r, 'H') || '').trim().toLowerCase() === p);
          if (i < 0) continue;
          const targets = [rowsHere[i]];
          const nx = rowsHere[i + 1];
          if (isLang(p) && nx && !String(V(nx, 'H') || '').trim()) targets.push(nx);
          let did = false;
          for (const r of targets) if (num(V(r, 'M')) == null) { cells.push({ ref: 'M' + r, v: n }); did = true; }
          if (did) filled.push(name(s) + ' ' + p);
        }
        continue;
      }
      if (!al.length) { skipped.push(name(s) + ' (상품을 넣지 않음)'); continue; }
      if (s.cost == null && s.manualCost == null) { skipped.push(name(s) + ' (광고비 없음)'); continue; }
      const b = blockCells(s, al, free, settings, styles);
      cells.push(...b.cells);
      added.push(name(s));
      free = b.next;
      clearRow(free - 1); // 묶음 사이 빈 줄(빈 양식 줄 위에 써도 양식 글·서식이 남지 않게)
    }
    // 마지막 묶음 뒤: 다음 빈 양식 묶음(B열 1로 시작) 앞까지 남은 양식 줄을 비운다(합계만 덩그러니 남지 않게)
    if (added.length) {
      const hasAny = r => COLS.some(c => { const v = V(r, c); return v !== undefined && v !== null && String(v).trim() !== ''; });
      for (let r = free; r <= values.length && r < free + 12; r++) {
        if (String(V(r, 'B')).trim() === '1' || !hasAny(r)) break;
        clearRow(r);
      }
    }
    return { cells, added, filled, skipped };
    function clearRow(r) { for (const c of COLS) cells.push({ ref: c + r, v: null, s: BLANK_S }); }
  }

  return { SHEET, planSpecial, blockRows, blockCells, refBlocks, costCell, serialOf, COLS };
});
