(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.layout = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 기준표 배치. 코드 안의 칸 주소(BY, CB, CF102, BY104 …)는 11/27 파일 기준의 '논리 주소'다.
  // 열: 날마다 BW 앞 분배 열이 늘거나 줄어 BW부터 오른쪽이 통째로 밀린다(11/30은 +1).
  //   '상담원 ID' 머리글이 실제로 있는 열 - BY = offset. 논리 열이 BW 이상이면 실제 열 = 논리 열 + offset, A~BV는 그대로.
  // 행: 사람 수가 바뀌면 사람 행과 아래 센터 표가 위아래로 움직인다.
  //   사람 행 = 머리글 다음 행부터 C(이름)·I(그룹)·상담원 ID가 모두 빈 첫 행 앞까지.
  //   센터 행 = 사람 행 아래 센터 표(여섯 센터가 붙어 있는 7행) 안의 I열 센터 이름, 합계 행 = 마지막 센터 바로 아래 I열 '종합'.
//   읽고 쓰기 전에 3행 머리글과 센터 표 머리글을 밀린 열에서 확인한다(requireHeaders·requireCenterHeader).
  //   논리 행 98~103(당산~유성)·104(종합)는 이 이름으로 실제 행에 맞춘다.
  // 무엇이든 못 찾으면 11/27 위치로 추측하지 않고 오류를 낸다.
  const ANCHOR = 74;         // BW (0-based). 이 열부터 밀린다
  const ID_COL = 76;         // BY: 상담원 ID
  const PREV_RATIO_COL = 77; // BZ: 이전계약 비율(확인용)
  const COL_C = 2, COL_I = 8;
  const MAX_HEADER_ROW = 10;
  const CENTER_ROWS = { 98: '당산', 99: '강동', 100: '송내', 101: '인천', 102: '대전', 103: '유성' }; // 11/27 행
  const TOTAL_ROW = 104, TOTAL_LABEL = '종합';
  // 11/27 3행 머리글(논리 열 → 글자). 공백은 무시하고 맞춘다.
  const HEAD3 = { BW: '개인당 총계', CA: '광고비일계약', CB: '일계약', CE: '로우광고비', CF: '홈쇼핑 별도', CG: '홈쇼핑 일계약',
    CH: '일본어 별도', CI: '일본어 일계약', CJ: '일계약', CM: '이전계약 비중', CN: '톡이즈 별도', CO: '톡이즈 일계약', CP: '일계약', CS: '이전계약 비중' };
  // 11/27 센터 표 머리글(97행): 이전계약 합계 열(BY·CK·CT, 104행 손입력)과 브랜드 라벨(CF·CO·CX, 센터 일계약 손입력 열)
  const CENTER_HEAD = { BY: '이전계약', CF: '뇌새김 영어', CK: '이전계약', CO: '제2외국어', CT: '이전계약', CX: '톡이즈' };
  const CENTERS = Object.values(CENTER_ROWS);

  function colIndex(letters) {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  function colLetter(index) {
    let n = index + 1, s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  const txt = v => (v == null ? '' : String(v).trim());
  const norm = v => txt(v).replace(/\s+/g, '');

  // rows: 0-based 2차원 배열(칸 값). 반환 L의 행 번호는 모두 1-based(엑셀 행).
  function fromRows(rows) {
    rows = rows || [];
    const cell = (r1, c) => (rows[r1 - 1] || [])[c];
    // 1) 머리글 행·상담원 ID 열
    let headerRow = 0, at = -1;
    for (let r = 1; r <= Math.min(rows.length, MAX_HEADER_ROW) && at < 0; r++) {
      const row = rows[r - 1] || [];
      for (let c = 0; c < row.length; c++) if (norm(row[c]) === '상담원ID') { headerRow = r; at = c; break; }
    }
    if (at < 0) throw new Error("기준표에서 '상담원 ID' 머리글을 찾지 못했습니다(1~" + MAX_HEADER_ROW + "행). 기준표 모양이 바뀌었는지 확인해 주세요.");
    if (at < ANCHOR) throw new Error("기준표 '상담원 ID' 머리글이 " + colLetter(at) + "열에 있습니다. BW열보다 왼쪽이라 열 위치를 정할 수 없습니다.");
    const offset = at - ID_COL;
    const idx = i => (i >= ANCHOR ? i + offset : i);
    const p = idx(PREV_RATIO_COL);
    if (norm(cell(headerRow, p)) !== '이전계약비율') {
      throw new Error("기준표 '상담원 ID'(" + colLetter(at) + "열) 오른쪽 " + colLetter(p) + "열에 '이전계약 비율' 머리글이 없습니다. 기준표 모양을 확인해 주세요.");
    }

    // 2) 사람 행: 머리글 다음부터 C·I·ID가 모두 빈 첫 행 앞까지
    const filled = r => txt(cell(r, COL_C)) !== '' || txt(cell(r, COL_I)) !== '' || txt(cell(r, at)) !== '';
    const firstRow = headerRow + 1;
    let lastRow = headerRow;
    while (lastRow + 1 <= rows.length && filled(lastRow + 1)) lastRow++;

    // 3) 센터 표: 사람 행 아래에서 I열이 센터 이름인 첫 행부터 7행 안에 여섯 센터가 모여 있어야 한다
    //    (사람 행과 센터 표 사이에 이름·그룹이 있는 행이 있으면 아래 빈 행 확인에서 멈춘다).
    //    종합은 마지막 센터 바로 아래(2행 안). 더 아래(팀·그룹 표, 11/27은 133행 당산 등)에 같은 이름이 또 있어
    //    표 밖에서 찾으면 엉뚱한 행을 읽는다. 표 안에 없으면 그 센터는 없는 것으로 본다(쓸 때 오류).
    const centerRow = {};
    let totalRow = 0, centerTop = 0;
    for (let r = lastRow + 1; r <= rows.length; r++) {
      if (CENTERS.includes(txt(cell(r, COL_I)))) { centerTop = r; break; }
    }
    if (centerTop) {
      for (let r = centerTop; r <= Math.min(rows.length, centerTop + CENTERS.length); r++) {
        const v = txt(cell(r, COL_I));
        if (CENTERS.includes(v) && !centerRow[v]) centerRow[v] = r;
      }
      const bottom = Math.max(...Object.values(centerRow));
      for (let r = bottom + 1; r <= Math.min(rows.length, bottom + 2); r++) if (txt(cell(r, COL_I)) === TOTAL_LABEL) { totalRow = r; break; }
    }
    const missingCenters = CENTERS.filter(n => !centerRow[n]);
    const blockTop = centerTop || rows.length + 1;

    // 사람 행 아래에 빈 행을 건너 사람(이름·그룹)이 또 있으면 멈춘다(빈 행 뒤 사람을 조용히 빼지 않는다)
    for (let r = lastRow + 2; r < blockTop; r++) {
      if (txt(cell(r, COL_C)) !== '' || txt(cell(r, COL_I)) !== '') {
        throw new Error('기준표 사람 행 중간(' + (lastRow + 1) + '행)에 빈 행이 있습니다. ' + r + '행 사람을 빼먹지 않도록 빈 행을 지우고 다시 올려 주세요.');
      }
    }

    const where = centerTop ? '(' + centerTop + '행부터 센터 표 안 I열)' : '(사람 행 아래 I열)';
    const row = logical => {
      if (CENTER_ROWS[logical]) {
        const n = CENTER_ROWS[logical];
        if (!centerRow[n]) throw new Error("기준표에서 '" + n + "' 센터 행을 찾지 못했습니다" + where + '. 기준표 모양을 확인해 주세요.');
        return centerRow[n];
      }
      if (logical === TOTAL_ROW) {
        if (!totalRow) throw new Error("기준표에서 센터 바로 아래 '" + TOTAL_LABEL + "' 행을 찾지 못했습니다" + where + '. 기준표 모양을 확인해 주세요.');
        return totalRow;
      }
      return logical;
    };
    const col = letters => colLetter(idx(colIndex(letters)));
    const ref = r => {
      const m = /^([A-Z]+)(\d+)$/.exec(r);
      if (!m) throw new Error('칸 주소가 아닙니다: ' + r);
      return col(m[1]) + row(+m[2]);
    };
    const text = (r1, c) => txt(cell(r1, c));
    // 머리글 확인: 논리 열마다 기대 글자가 밀린 실제 열에 있어야 한다. 사이에 열이 더해지거나 빠지면 여기서 멈춘다.
    const expect = (r1, table, what) => {
      for (const [lc, want] of Object.entries(table)) {
        const c = idx(colIndex(lc));
        if (norm(cell(r1, c)) !== norm(want)) {
          throw new Error('기준표 ' + what + '(' + r1 + '행) ' + colLetter(c) + "열이 '" + want + "'이어야 하는데 '" + text(r1, c) +
            "'입니다. 상담원 ID 오른쪽(BW~DC) 사이에 열이 더해지거나 빠졌는지 확인해 주세요.");
        }
      }
    };
    // 3행 머리글(광고비·계수·비중 열)
    const requireHeaders = () => expect(headerRow, HEAD3, '머리글');
    // 센터 표 머리글(첫 센터 바로 위 행): 브랜드 라벨(센터 일계약 열)과 이전계약 합계 열
    const requireCenterHeader = () => {
      if (!centerTop) row(98); // 센터 표가 없다는 오류
      expect(centerTop - 1, CENTER_HEAD, '센터 표 머리글');
    };
    return { offset, idCol: at, headerRow, firstRow, lastRow, centerRow, centerTop, missingCenters, totalRow, idx, col, row, ref, text, requireHeaders, requireCenterHeader };
  }

  function sheetRowsOf(ws) {
    const rows = [];
    for (const key of Object.keys(ws || {})) {
      const m = /^([A-Z]+)(\d+)$/.exec(key);
      if (!m) continue;
      (rows[+m[2] - 1] = rows[+m[2] - 1] || [])[colIndex(m[1])] = ws[key].v;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }
  // SheetJS 시트
  function fromSheet(ws) { return fromRows(sheetRowsOf(ws)); }
  // xlsxpatch 책(결과 파일 쓰기)
  async function fromBook(book, xp, sheetName) { return fromRows(await xp.sheetTexts(book, sheetName)); }

  return { fromSheet, fromRows, fromBook, colIndex, colLetter, ANCHOR, ID_COL, CENTER_ROWS, TOTAL_ROW, HEAD3, CENTER_HEAD };
});
