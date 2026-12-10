(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.inputs = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const layout = typeof require === 'function' ? require('./layout.js') : WMT.layout;
  const pad = n => String(n).padStart(2, '0');

  // 숫자(엑셀 일련번호, 1899-12-30 기준) · 문자열('2026-11-26 09:00') · Date → 로컬 시각 Date. 빈 값/해석 불가는 null.
  function toDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    if (typeof v === 'number') {
      const t = new Date(Math.round(v * 86400) * 1000 + Date.UTC(1899, 11, 30));
      return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds());
    }
    const s = String(v).trim();
    const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    const d = new Date(s);
    return isNaN(d) ? null : d;
  }
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

  function colIndex(letters) {
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }
  // 시트 → 2차원 배열(빈 칸은 undefined). XLSX 없이 셀 키로 직접 읽는다.
  function sheetRows(ws) {
    const rows = [];
    for (const key of Object.keys(ws)) {
      const m = /^([A-Z]+)(\d+)$/.exec(key);
      if (!m) continue;
      const r = +m[2] - 1, c = colIndex(m[1]);
      (rows[r] = rows[r] || [])[c] = ws[key].v;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }
  function getSheet(wb, name) {
    const ws = wb && wb.Sheets && wb.Sheets[name];
    if (!ws) throw new Error('시트를 찾을 수 없습니다: ' + name);
    return ws;
  }
  // 시트 이름을 공백·밑줄을 빼고 맞춘다('분배수량_누적' ≈ '분배수량 누적'). 없으면 null.
  const sheetKey = s => String(s == null ? '' : s).replace(/[\s_]+/g, '');
  function findSheetName(wb, name) {
    const names = (wb && wb.SheetNames) || [];
    if (names.includes(name)) return name;
    const k = sheetKey(name);
    return names.find(n => sheetKey(n) === k) || null;
  }
  const txt = v => (v == null ? '' : String(v).trim());

  // 앞쪽 maxScan행 안에서 필요한 헤더 이름이 모두 있는 행을 찾는다. {row, cols:{이름:열번호}}
  function findHeader(rows, names, maxScan = 15) {
    for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
      const cols = {};
      (rows[i] || []).forEach((v, j) => { const t = txt(v); if (t && !(t in cols)) cols[t] = j; });
      if (names.every(n => n in cols)) return { row: i, cols };
    }
    throw new Error('헤더 행을 찾을 수 없습니다: ' + names.join(', '));
  }

  function readRaw(wb) {
    const rows = sheetRows(getSheet(wb, '뇌새김'));
    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const code = txt(r[11]);
      if (!code) continue;
      // _src: 원래 행 값(로우 광고비 파일 A~N열). 화면 메모리에서만 쓰고 저장하지 않는다.
      // K열 제품(코드)타입이나 N열 브랜드에 '톡이즈'가 있으면 톡이즈 행(누적 단가가 없을 때 톡이즈 기본 단가, 2026-12-01 사용자 요청)
      const brand = /톡이즈/.test(txt(r[10]) + ' ' + txt(r[13])) ? '톡이즈' : '뇌새김';
      out.push({ src: 'raw', round: txt(r[0]), consultantId: txt(r[2]), inflowAt: toDate(r[8]), code, brand, _src: r });
    }
    return out;
  }

  const roundNo = s => { const m = /\d+/.exec(s); return m ? +m[0] : Infinity; };
  function listRounds(rows) {
    const map = new Map();
    for (const r of rows) {
      let e = map.get(r.round);
      if (!e) map.set(r.round, e = { round: r.round, count: 0, minInflow: null, maxInflow: null });
      e.count++;
      const t = r.inflowAt;
      if (t) {
        if (!e.minInflow || t < e.minInflow) e.minInflow = t;
        if (!e.maxInflow || t > e.maxInflow) e.maxInflow = t;
      }
    }
    return [...map.values()].sort((a, b) => roundNo(a.round) - roundNo(b.round));
  }

  function readTalkis(wb, sheetName, distDate) {
    sheetName = sheetName || '분배수량_누적';
    const rows = sheetRows(getSheet(wb, findSheetName(wb, sheetName) || sheetName));
    const h = findHeader(rows, ['OB명', '분배일', '유입일', '매체코드']);
    const c = h.cols;
    const hdr = rows[h.row].map(txt);
    const out = [];
    for (let i = h.row + 1; i < rows.length; i++) {
      const r = rows[i];
      const dd = toDate(r[c['분배일']]);
      if (!dd || ymd(dd) !== distDate) continue;
      // _src: 원래 행 값, _cols: 헤더(열 이름으로 톡이즈 자동 시트에 옮긴다). 저장하지 않는다.
      out.push({ src: 'talkis', round: '', obName: txt(r[c['OB명']]), inflowAt: toDate(r[c['유입일']]), code: txt(r[c['매체코드']]), brand: '톡이즈', consultantId: null, _src: r, _cols: hdr });
    }
    return out;
  }

  function readRoster(wb) {
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = sheetRows(ws);
    const h = findHeader(rows, ['담당', '그룹', '센터', '팀', '이름']);
    const c = h.cols;
    const out = [];
    for (let i = h.row + 1; i < rows.length; i++) {
      const r = rows[i];
      const name = txt(r[c['이름']]);
      if (!name) continue;
      out.push({ name, dept: txt(r[c['담당']]), group: txt(r[c['그룹']]), center: txt(r[c['센터']]), team: txt(r[c['팀']]) });
    }
    return out;
  }

  // 기준표 사람 행(11/27은 4~92행, layout이 찾는다): C 이름, 상담원 ID(11/27은 BY), I 그룹
  function readIdMapFromStatus(wb) {
    const rows = sheetRows(getSheet(wb, '기준표'));
    const L = layout.fromRows(rows);
    const idCol = L.idCol;
    const out = [];
    for (let i = L.firstRow - 1; i <= L.lastRow - 1 && i < rows.length; i++) {
      const r = rows[i];
      const name = txt(r[colIndex('C')]), id = txt(r[idCol]);
      if (!name || !id) continue;
      out.push({ name, id, group: txt(r[colIndex('I')]) });
    }
    // 같은 이름(앞 (R_센터) 접두와 공백을 뗀 이름) 경고. 둘 다 남긴다(ID로 저장).
    const norm = s => s.replace(/^\s*\([^)]*\)\s*/, '').replace(/\s+/g, '');
    const seen = new Map(), dup = new Set();
    for (const e of out) { const n = norm(e.name); if (seen.has(n)) dup.add(n); else seen.set(n, e.id); }
    Object.defineProperty(out, 'warnings', { enumerable: false, value: dup.size ? ['기준표에 같은 이름이 둘 이상 있습니다: ' + [...dup].join(', ') + ' (ID로 구분해 저장합니다)'] : [] });
    return out;
  }

  // WM_사용자_YYYYMMDD_HHMMSS.xls (CMS 사용자 목록): 아이디·이름·분류·성과그룹·퇴사여부
  const USERS_HEAD = ['아이디', '이름', '퇴사여부'];
  function usersHeader(wb) {
    for (const n of wb.SheetNames) {
      const rows = sheetRows(wb.Sheets[n]);
      for (let i = 0; i < Math.min(5, rows.length); i++) {
        const h = (rows[i] || []).map(txt);
        if (USERS_HEAD.every(k => h.includes(k))) return { rows, i, c: Object.fromEntries(h.map((k, j) => [k, j])) };
      }
    }
    return null;
  }
  function isUsersBook(wb) { return !!usersHeader(wb); }
  // 그룹: 제2외국어 → '제2외국어', 톡이즈 → '톡이즈', 뇌새김영어 → 성과그룹 글자(A그룹 → A), 그 밖은 ''.
  // ID 모양(글자+숫자)이 아닌 계정은 뺀다.
  function readIdMapFromUsers(wb) {
    const hd = usersHeader(wb);
    if (!hd) throw new Error('사용자 파일이 아닙니다(아이디·이름·퇴사여부 열이 없습니다)');
    const { rows, i, c } = hd, out = [];
    for (let r = i + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const id = txt(row[c['아이디']]), name = txt(row[c['이름']]);
      if (!id || !name || !/^[A-Za-z]+\d+$/.test(id)) continue;
      const kind = txt(row[c['분류']]), grade = txt(row[c['성과그룹']]);
      const group = kind === '제2외국어' ? '제2외국어' : kind === '톡이즈' ? '톡이즈' : kind === '뇌새김영어' ? grade.replace(/그룹$/, '') : '';
      out.push({ id, name, group, retired: txt(row[c['퇴사여부']]).toUpperCase() === 'Y' });
    }
    return out;
  }

  return { toDate, readRaw, listRounds, readTalkis, readRoster, readIdMapFromStatus, readIdMapFromUsers, isUsersBook, findSheetName };
});
