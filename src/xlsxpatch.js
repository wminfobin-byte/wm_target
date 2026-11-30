(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.xlsxpatch = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // JSZip 기반 시트 XML 패치. 건드린 셀·행만 다시 쓰고 나머지(스타일·수식·공유 문자열)는 그대로 둔다.
  // JSZip은 open()에 주입한다. 문자열 처리는 모두 선형(정규식 + 문자열 이어붙이기)이다.
  //
  // 알려진 한계(쓰는 쪽이 피해야 한다):
  // - 병합(mergeCells): 행을 채우거나 지워도 병합 범위는 고치지 않는다.
  // - 조건부 서식·데이터 유효성: 범위를 옮기지 않는다. 행 수가 바뀌어도 예전 범위 그대로다.
  // - autoFilter·표(table): 범위를 고치지 않는다. 표나 피벗이 붙은 시트는 cloneSheet가 거절한다.
  // - 배열 수식(t="array")·데이터 표: 펼치거나 옮기지 않는다. 그런 칸을 덮어쓰면 엑셀이 복구를 물을 수 있다.
  // - 새로 만든 칸에는 스타일이 없다. spec.s(cellXfs 번호)를 주어야 서식이 붙는다. 있던 칸을 덮어쓰면 그 칸의 s를 쓴다.
  // - 수식 칸의 계산 값은 spec.v를 함께 줄 때만 적는다. 나머지는 markFullCalc로 엑셀이 열 때 다시 계산하게 한다.
  // - 시트 이름을 바꾸거나 지우지 않는다. 다른 시트를 가리키는 수식·이름 정의는 손대지 않는다.

  const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  // ---------- 작은 도구 ----------
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escAttr = s => esc(s).replace(/"/g, '&quot;');
  const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const stripCtl = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

  function colToNum(col) { let n = 0; for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64); return n; }
  function numToCol(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - 1 - m) / 26; } return s; }
  function parseRef(ref) {
    const m = /^([A-Z]+)(\d+)$/.exec(String(ref));
    if (!m) throw new Error('셀 주소가 잘못됐습니다: ' + ref);
    return { col: colToNum(m[1]), row: +m[2] };
  }
  const attrOf = (attrs, name) => { const m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(attrs); return m ? m[1] : null; };

  // ---------- 공유 수식 펼치기 ----------
  // 마스터 수식을 (dc, dr)만큼 옮긴다. 큰따옴표 문자열·작은따옴표 시트 이름은 건드리지 않는다.
  function shiftFormula(f, dc, dr) {
    const re = /"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![A-Za-z0-9_.$])(\$?)([A-Z]{1,3}):(\$?)([A-Z]{1,3})(?![A-Za-z0-9_(!])|(?<![A-Za-z0-9_.$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(!])/g;
    return f.replace(re, (m, a1, a2, a3, a4, b1, b2, b3, b4) => {
      if (m[0] === '"' || m[0] === "'") return m;
      if (a2 !== undefined) {
        const c1 = a1 ? a2 : numToCol(colToNum(a2) + dc);
        const c2 = a3 ? a4 : numToCol(colToNum(a4) + dc);
        return a1 + c1 + ':' + a3 + c2;
      }
      const col = b1 ? b2 : numToCol(colToNum(b2) + dc);
      const row = b3 ? b4 : String(+b4 + dr);
      return b1 + col + b3 + row;
    });
  }

  // ---------- 시트 모델 ----------
  const ROW_RE = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

  function parseSheet(xml) {
    const i = xml.indexOf('<sheetData');
    if (i < 0) throw new Error('sheetData가 없는 시트입니다');
    const j = xml.indexOf('>', i);
    let head, body, tail;
    if (xml[j - 1] === '/') { head = xml.slice(0, i); body = ''; tail = xml.slice(j + 1); }
    else {
      const k = xml.lastIndexOf('</sheetData>');
      head = xml.slice(0, i); body = xml.slice(j + 1, k); tail = xml.slice(k + '</sheetData>'.length);
    }
    const rows = [];
    let last = 0;
    ROW_RE.lastIndex = 0;
    let m;
    while ((m = ROW_RE.exec(body))) {
      const rn = attrOf(m[1], 'r');
      const row = { r: rn ? +rn : last + 1, attrs: m[1], raw: m[0], cells: [], dirty: false };
      last = row.r;
      if (m[2]) {
        CELL_RE.lastIndex = 0;
        let c, prev = 0;
        const inner = m[2];
        while ((c = CELL_RE.exec(inner))) {
          const ref = attrOf(c[1], 'r');
          const col = ref ? colToNum(/^[A-Z]+/.exec(ref)[0]) : prev + 1;
          prev = col;
          row.cells.push({ col, xml: c[0], attrs: c[1], inner: c[2] || '' });
        }
      }
      rows.push(row);
    }
    return { head, tail, rows, dirty: false };
  }

  const findRow = (sh, r) => {
    let lo = 0, hi = sh.rows.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; const v = sh.rows[mid].r; if (v === r) return { idx: mid, found: true }; if (v < r) lo = mid + 1; else hi = mid - 1; }
    return { idx: lo, found: false };
  };
  const findCell = (row, col) => {
    let lo = 0, hi = row.cells.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; const v = row.cells[mid].col; if (v === col) return { idx: mid, found: true }; if (v < col) lo = mid + 1; else hi = mid - 1; }
    return { idx: lo, found: false };
  };
  const stripSpans = attrs => attrs.replace(/\s+spans="[^"]*"/, '');
  const touch = row => { row.dirty = true; row.attrs = stripSpans(row.attrs); };

  function serializeRow(row) {
    if (!row.dirty) return row.raw;
    const attrs = / r="/.test(' ' + row.attrs) ? row.attrs : ' r="' + row.r + '"' + row.attrs;
    if (!row.cells.length) return '<row' + attrs + '/>';
    return '<row' + attrs + '>' + row.cells.map(c => c.xml).join('') + '</row>';
  }

  function dimensionOf(sh) {
    let minC = Infinity, maxC = 0, minR = Infinity, maxR = 0;
    for (const r of sh.rows) {
      if (!r.cells.length) continue;
      if (r.r < minR) minR = r.r; if (r.r > maxR) maxR = r.r;
      if (r.cells[0].col < minC) minC = r.cells[0].col;
      const lc = r.cells[r.cells.length - 1].col; if (lc > maxC) maxC = lc;
    }
    if (!maxC) return 'A1';
    const a = numToCol(minC) + minR, b = numToCol(maxC) + maxR;
    return a === b ? a : a + ':' + b;
  }

  function serializeSheet(sh) {
    let head = sh.head;
    const dim = '<dimension ref="' + dimensionOf(sh) + '"/>';
    if (/<dimension\b[^>]*\/>/.test(head)) head = head.replace(/<dimension\b[^>]*\/>/, dim);
    else {
      const m = /<(sheetViews|sheetFormatPr|cols)\b/.exec(head);
      if (m) head = head.slice(0, m.index) + dim + head.slice(m.index);
      else head += dim;
    }
    const parts = [head, '<sheetData>'];
    for (const r of sh.rows) parts.push(serializeRow(r));
    parts.push('</sheetData>', sh.tail);
    return parts.join('');
  }

  // 셀 XML 만들기. s: 스타일 인덱스(문자열 또는 null)
  function buildCell(ref, s, spec) {
    const sAttr = s != null && s !== '' ? ' s="' + s + '"' : '';
    const head = '<c r="' + ref + '"' + sAttr;
    if (spec.f != null && spec.f !== '') {
      const f = '<f>' + esc(stripCtl(String(spec.f).replace(/^=/, ''))) + '</f>';
      // v를 같이 주면 계산된 값으로 함께 적는다(엑셀은 다시 계산하고, SheetJS는 v가 없는 수식 칸을 버린다)
      const cv = spec.v;
      if (cv == null || cv === '') return head + '>' + f + '</c>';
      if (typeof cv === 'number') return Number.isFinite(cv) ? head + '>' + f + '<v>' + cv + '</v></c>' : head + '>' + f + '</c>';
      if (typeof cv === 'boolean') return head + ' t="b">' + f + '<v>' + (cv ? 1 : 0) + '</v></c>';
      return head + ' t="str">' + f + '<v>' + esc(stripCtl(cv)) + '</v></c>';
    }
    const v = spec.v;
    if (v == null || v === '') return head + '/>';
    const t = spec.t || (typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : 's');
    if (t === 'n') {
      const n = Number(v);
      if (!Number.isFinite(n)) return head + '/>';
      return head + '><v>' + n + '</v></c>';
    }
    if (t === 'b') return head + ' t="b"><v>' + (v ? 1 : 0) + '</v></c>';
    return head + ' t="inlineStr"><is><t xml:space="preserve">' + esc(stripCtl(v)) + '</t></is></c>';
  }

  function toCell(col, xml) {
    const m = /^<c\b([^>]*?)(?:\/>|>([\s\S]*)<\/c>)$/.exec(xml);
    return { col, xml, attrs: m[1], inner: m[2] || '' };
  }

  // 공유 수식 마스터(si)를 가리키는 셀을 모두 일반 수식으로 바꾼다.
  function expandShared(sh, si) {
    let master = null, mrow = 0;
    for (const row of sh.rows) for (const c of row.cells) {
      if (c.inner.indexOf('si="' + si + '"') < 0) continue;
      const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(c.inner);
      if (fm && attrOf(fm[1], 't') === 'shared' && attrOf(fm[1], 'si') === si && fm[2] != null && attrOf(fm[1], 'ref')) { master = { c, text: unesc(fm[2]) }; mrow = row.r; }
    }
    if (!master) return;
    for (const row of sh.rows) for (const c of row.cells) {
      if (c.inner.indexOf('si="' + si + '"') < 0) continue;
      const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(c.inner);
      if (!fm || attrOf(fm[1], 't') !== 'shared' || attrOf(fm[1], 'si') !== si) continue;
      const text = c === master.c ? master.text : shiftFormula(master.text, c.col - master.c.col, row.r - mrow);
      const inner = c.inner.replace(fm[0], '<f>' + esc(text) + '</f>');
      c.inner = inner;
      c.xml = '<c' + c.attrs + '>' + inner + '</c>';
      touch(row);
      sh.dirty = true;
    }
  }
  // 셀이 공유 수식 마스터면 그 그룹을 펼친다.
  function releaseShared(sh, cell) {
    if (cell.inner.indexOf('t="shared"') < 0) return;
    const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(cell.inner);
    if (fm && attrOf(fm[1], 't') === 'shared' && attrOf(fm[1], 'ref')) expandShared(sh, attrOf(fm[1], 'si'));
  }

  // ---------- Book ----------
  async function open(buf, { JSZip }) {
    const zip = await JSZip.loadAsync(buf);
    const read = async n => (zip.file(n) ? zip.file(n).async('string') : null);
    const book = { JSZip, zip, wbXml: await read('xl/workbook.xml'), relsXml: await read('xl/_rels/workbook.xml.rels'), ctXml: await read('[Content_Types].xml'), styles: (await read('xl/styles.xml')) || '', sheets: {}, order: [], _sh: {}, _meta: false };
    if (!book.wbXml || !book.relsXml) throw new Error('xlsx 파일이 아닙니다');
    refreshSheets(book);
    return book;
  }

  function sheetTags(book) { return [...book.wbXml.matchAll(/<sheet\b[^>]*?\/>/g)].map(m => ({ tag: m[0], index: m.index })); }
  const relTags = book => [...book.relsXml.matchAll(/<Relationship\b[^>]*?\/>/g)].map(m => m[0]);
  function refreshSheets(book) {
    book.sheets = {}; book.order = [];
    const rels = {};
    for (const t of relTags(book)) rels[attrOf(t, 'Id')] = attrOf(t, 'Target');
    for (const { tag } of sheetTags(book)) {
      const name = unesc(attrOf(tag, 'name'));
      const rid = (/\b[\w]+:id="([^"]*)"/.exec(tag) || [])[1];
      const target = rels[rid];
      if (!target) continue;
      book.sheets[name] = target[0] === '/' ? target.slice(1) : 'xl/' + target;
      book.order.push(name);
    }
  }

  async function loadSheet(book, name) {
    const p = book.sheets[name];
    if (!p) throw new Error('시트를 찾을 수 없습니다: ' + name);
    if (!book._sh[p]) {
      const xml = await book.zip.file(p).async('string');
      book._sh[p] = parseSheet(xml);
    }
    return book._sh[p];
  }

  function getRow(sh, r) {
    const f = findRow(sh, r);
    if (f.found) return sh.rows[f.idx];
    const row = { r, attrs: ' r="' + r + '"', raw: '', cells: [], dirty: true };
    sh.rows.splice(f.idx, 0, row);
    return row;
  }

  async function setCells(book, sheetName, cells) {
    const sh = await loadSheet(book, sheetName);
    for (const spec of cells) {
      const { col, row: rn } = parseRef(spec.ref);
      const row = getRow(sh, rn);
      const f = findCell(row, col);
      let s = spec.s != null ? spec.s : null;
      if (f.found) {
        const old = row.cells[f.idx];
        releaseShared(sh, old);
        if (old.inner.indexOf('<f') >= 0 && !(spec.f != null && spec.f !== '')) book._calcStale = true; // 수식 칸이 값으로 바뀜
        const cur = row.cells[f.idx];
        if (s == null) s = attrOf(cur.attrs, 's');
      }
      const xml = buildCell(spec.ref, s, spec);
      const cell = { col, xml, attrs: /<c\b([^>]*?)\/?>/.exec(xml)[1], inner: xml.endsWith('/>') && xml.indexOf('><') < 0 ? '' : xml.slice(xml.indexOf('>') + 1, -4) };
      if (f.found) row.cells[f.idx] = cell; else row.cells.splice(f.idx, 0, cell);
      touch(row);
    }
    sh.dirty = true;
  }

  // 셀 명세 -> {col, xml}. 배열 칸 번호가 기본 열이고, spec.c(열 글자)가 있으면 그것이 우선이다.
  function specCell(spec, idx, rowNum) {
    if (spec == null) return null;
    const o = typeof spec === 'object' ? spec : { v: spec };
    const col = o.c ? colToNum(o.c) : idx + 1;
    const ref = numToCol(col) + rowNum;
    const xml = buildCell(ref, o.s, o);
    return { col, xml, attrs: /<c\b([^>]*?)\/?>/.exec(xml)[1], inner: '' };
  }

  async function replaceRows(book, sheetName, fromRow, rows, opts) {
    const sh = await loadSheet(book, sheetName);
    const keep = new Set(((opts && opts.keepCols) || []).map(colToNum));
    const kept = sh.rows.filter(r => r.r < fromRow);
    const removed = sh.rows.filter(r => r.r >= fromRow);
    // 지워지는 행의 공유 수식 마스터는 남는 쪽을 위해 먼저 펼친다.
    for (const r of removed) for (const c of r.cells) { if (c.inner.indexOf('<f') >= 0) book._calcStale = true; if (c.inner.indexOf('t="shared"') >= 0) releaseShared(sh, c); }
    const old = new Map(removed.map(r => [r.r, r]));
    const out = [];
    rows.forEach((spec, i) => {
      const rn = fromRow + i;
      const prev = old.get(rn);
      const byCol = new Map();
      (spec || []).forEach((cs, idx) => { const c = specCell(cs, idx, rn); if (c) byCol.set(c.col, c); });
      if (prev) for (const c of prev.cells) if (keep.has(c.col)) byCol.set(c.col, c);
      const cells = [...byCol.values()].sort((a, b) => a.col - b.col);
      out.push({ r: rn, attrs: prev ? stripSpans(prev.attrs) : ' r="' + rn + '"', raw: '', cells, dirty: true });
    });
    for (const prev of removed) {
      if (prev.r < fromRow + rows.length) continue;
      const cells = prev.cells.filter(c => keep.has(c.col));
      if (cells.length) out.push({ r: prev.r, attrs: stripSpans(prev.attrs), raw: '', cells, dirty: true });
    }
    sh.rows = kept.concat(out);
    sh.dirty = true;
  }

  // 그 열에 값이나 수식이 있는 행 번호(오름차순). 스타일만 있는 빈 칸은 뺀다.
  async function rowsWith(book, sheetName, colLetters) {
    const sh = await loadSheet(book, sheetName);
    const col = colToNum(colLetters);
    const out = [];
    for (const row of sh.rows) {
      const f = findCell(row, col);
      if (f.found && /<(v|is|f)[\s>\/]/.test(row.cells[f.idx].inner)) out.push(row.r);
    }
    return out;
  }

  // 칸의 수식 글자(앞 = 없이). 공유 수식 자식이면 그 그룹을 먼저 펼친다. 수식이 없으면 null.
  async function formulaAt(book, sheetName, ref) {
    const sh = await loadSheet(book, sheetName);
    const { col, row: rn } = parseRef(ref);
    const fr = findRow(sh, rn);
    if (!fr.found) return null;
    const row = sh.rows[fr.idx];
    let f = findCell(row, col);
    if (!f.found) return null;
    let fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(row.cells[f.idx].inner);
    if (!fm) return null;
    if (attrOf(fm[1], 't') === 'shared') {
      expandShared(sh, attrOf(fm[1], 'si'));
      f = findCell(row, col);
      fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(row.cells[f.idx].inner);
    }
    return fm && fm[2] != null ? unesc(fm[2]) : null;
  }

  // 공유 문자열 표(읽기 전용, 한 번만 읽는다). 서식 있는 글자(<r>)는 이어 붙이고 윗주(<rPh>)는 뺀다.
  async function sharedStrings(book) {
    if (book._sst) return book._sst;
    const rel = relTags(book).find(t => /\/sharedStrings"?$/.test(attrOf(t, 'Type') || ''));
    const target = rel ? attrOf(rel, 'Target') : 'sharedStrings.xml';
    const p = target[0] === '/' ? target.slice(1) : 'xl/' + target;
    const xml = book.zip.file(p) ? await book.zip.file(p).async('string') : '';
    book._sst = [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m =>
      [...m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(t => unesc(t[1])).join(''));
    return book._sst;
  }
  const cellText = (cell, sst) => {
    const t = attrOf(cell.attrs, 't');
    if (t === 'inlineStr') return [...cell.inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => unesc(x[1])).join('');
    const v = /<v>([\s\S]*?)<\/v>/.exec(cell.inner);
    if (!v) return '';
    return t === 's' ? (sst[+v[1]] || '') : unesc(v[1]);
  };
  // 한 행의 칸 글자(캐시 값). 0-based 열 번호 → 글자. 빈 칸은 undefined.
  async function rowTexts(book, sheetName, r) {
    const sh = await loadSheet(book, sheetName);
    const fr = findRow(sh, r);
    const out = [];
    if (!fr.found) return out;
    const sst = await sharedStrings(book);
    for (const c of sh.rows[fr.idx].cells) out[c.col - 1] = cellText(c, sst);
    return out;
  }

  // 시트 전체 칸 글자. 0-based [행][열] → 글자(빈 칸은 undefined). layout(기준표 배치 찾기)이 쓴다.
  async function sheetTexts(book, sheetName) {
    const sh = await loadSheet(book, sheetName);
    const sst = await sharedStrings(book);
    const out = [];
    for (const row of sh.rows) {
      const a = [];
      for (const c of row.cells) a[c.col - 1] = cellText(c, sst);
      out[row.r - 1] = a;
    }
    for (let i = 0; i < out.length; i++) if (!out[i]) out[i] = [];
    return out;
  }

  // 칸의 스타일 번호(s). 칸이 없거나 스타일이 없으면 null.
  async function styleAt(book, sheetName, ref) {
    const sh = await loadSheet(book, sheetName);
    const { col, row: rn } = parseRef(ref);
    const fr = findRow(sh, rn);
    if (!fr.found) return null;
    const f = findCell(sh.rows[fr.idx], col);
    return f.found ? attrOf(sh.rows[fr.idx].cells[f.idx].attrs, 's') : null;
  }

  // ---------- 시트 복제 ----------
  const INVALID_NAME = /[\[\]:*?\/\\]/;
  const dirOf = p => p.slice(0, p.lastIndexOf('/') + 1);
  function resolvePath(baseDir, target) {
    if (target[0] === '/') return target.slice(1);
    const parts = (baseDir + target).split('/');
    const out = [];
    for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); }
    return out.join('/');
  }
  const nextFreeName = (zip, dir, prefix, ext) => {
    let max = 0;
    for (const n of Object.keys(zip.files)) {
      if (!n.startsWith(dir + prefix) || !n.endsWith(ext)) continue;
      const mid = n.slice((dir + prefix).length, n.length - ext.length);
      if (/^\d+$/.test(mid)) max = Math.max(max, +mid);
    }
    return dir + prefix + (max + 1) + ext;
  };
  const COPY_TYPES = /\/(printerSettings|drawing|vmlDrawing|comments)$/;
  const NO_CLONE_TYPES = /\/(table|pivotTable|slicer|chartsheet)$/;

  async function cloneSheet(book, srcName, newName, opts) {
    if (!book.sheets[srcName]) throw new Error('시트를 찾을 수 없습니다: ' + srcName);
    if (book.sheets[newName]) throw new Error('이미 있는 시트 이름입니다: ' + newName);
    if (!newName || newName.length > 31 || INVALID_NAME.test(newName) || /^'|'$/.test(newName)) throw new Error('시트 이름이 올바르지 않습니다: ' + newName);
    const after = opts && opts.after;
    if (after != null && !book.sheets[after]) throw new Error('시트를 찾을 수 없습니다: ' + after);
    const zip = book.zip;
    const srcPath = book.sheets[srcName];
    const sh = await loadSheet(book, srcName);
    let xml = serializeSheet(sh).replace(/\stabSelected="1"/, '');

    const num = nextFreeName(zip, 'xl/worksheets/', 'sheet', '.xml');
    const newPath = num;

    // 시트 자체 rels
    const srcRelsPath = dirOf(srcPath) + '_rels/' + srcPath.slice(srcPath.lastIndexOf('/') + 1) + '.rels';
    const newOps = []; // 지연 쓰기: 검증 통과 뒤에만 zip을 바꾼다
    let newRels = null;
    if (zip.file(srcRelsPath)) {
      let rels = await zip.file(srcRelsPath).async('string');
      for (const tag of [...rels.matchAll(/<Relationship\b[^>]*?\/>/g)].map(m => m[0])) {
        if (/TargetMode="External"/.test(tag)) continue;
        const type = attrOf(tag, 'Type') || '';
        if (NO_CLONE_TYPES.test(type)) throw new Error('복제할 수 없는 시트입니다(표·피벗 포함): ' + srcName);
        if (!COPY_TYPES.test(type)) continue;
        const target = attrOf(tag, 'Target');
        const abs = resolvePath(dirOf(srcPath), target);
        const src = zip.file(abs);
        if (!src) continue;
        const m = /^(.*\/)([^\/]*?)(\d*)(\.[A-Za-z0-9]+)$/.exec(abs);
        const dst = nextFreeName(zip, m[1], m[2], m[4]);
        // 같은 실행에서 이미 잡은 이름과 겹치지 않게 한다
        let dst2 = dst, bump = 0;
        while (newOps.some(o => o.path === dst2)) { bump++; const mm = /^(.*?)(\d+)(\.[A-Za-z0-9]+)$/.exec(dst); dst2 = mm[1] + (+mm[2] + bump) + mm[3]; }
        newOps.push({ path: dst2, data: await src.async('uint8array'), from: abs });
        const newTarget = target.slice(0, target.lastIndexOf('/') + 1) + dst2.slice(dst2.lastIndexOf('/') + 1);
        rels = rels.replace(tag, tag.replace(/Target="[^"]*"/, 'Target="' + newTarget + '"'));
        // 그 부품의 rels(예: drawing의 이미지)도 그대로 복사한다
        const sub = dirOf(abs) + '_rels/' + abs.slice(abs.lastIndexOf('/') + 1) + '.rels';
        if (zip.file(sub)) newOps.push({ path: dirOf(dst2) + '_rels/' + dst2.slice(dst2.lastIndexOf('/') + 1) + '.rels', data: await zip.file(sub).async('uint8array') });
      }
      newRels = rels;
    }

    // workbook.xml: sheetId, r:id, 위치
    const tags = sheetTags(book);
    const ids = tags.map(t => +attrOf(t.tag, 'sheetId') || 0);
    const sheetId = Math.max(0, ...ids) + 1;
    const relIds = relTags(book).map(t => attrOf(t, 'Id'));
    const rid = 'rId' + (Math.max(0, ...relIds.map(i => +(/^rId(\d+)$/.exec(i) || [0, 0])[1])) + 1);
    const srcTag = tags.find(t => unesc(attrOf(t.tag, 'name')) === srcName).tag;
    const prefix = (/\b([\w]+):id="/.exec(srcTag) || [0, 'r'])[1];
    const entry = '<sheet name="' + escAttr(newName) + '" sheetId="' + sheetId + '" ' + prefix + ':id="' + rid + '"/>';
    const afterIdx = after != null ? book.order.indexOf(after) : tags.length - 1;
    const at = tags[afterIdx];
    const insertAt = at.index + at.tag.length;
    const insertIndex = afterIdx + 1; // 새 시트가 서는 0 기준 위치
    let wb = book.wbXml.slice(0, insertAt) + entry + book.wbXml.slice(insertAt);
    // 위치로 매기는 값은 한 칸씩 민다(definedName 안의 내용은 건드리지 않는다)
    wb = wb.replace(/\blocalSheetId="(\d+)"/g, (m, n) => +n >= insertIndex ? 'localSheetId="' + (+n + 1) + '"' : m);
    wb = wb.replace(/\b(activeTab|firstSheet)="(\d+)"/g, (m, k, n) => +n >= insertIndex ? k + '="' + (+n + 1) + '"' : m);

    // 여기부터 쓰기
    zip.file(newPath, xml);
    for (const o of newOps) zip.file(o.path, o.data);
    if (newRels != null) zip.file(dirOf(newPath) + '_rels/' + newPath.slice(newPath.lastIndexOf('/') + 1) + '.rels', newRels);
    let ct = book.ctXml;
    const addOverride = (partName, ctype) => { ct = ct.replace('</Types>', '<Override PartName="/' + partName + '" ContentType="' + ctype + '"/></Types>'); };
    const ctOf = p => { const m = new RegExp('<Override\\b[^>]*PartName="/' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*/>').exec(ct); return m ? attrOf(m[0], 'ContentType') : null; };
    addOverride(newPath, ctOf(srcPath) || 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml');
    for (const o of newOps) if (o.from) { const t = ctOf(o.from); if (t) addOverride(o.path, t); }
    book.ctXml = ct;
    book.relsXml = book.relsXml.replace('</Relationships>', '<Relationship Id="' + rid + '" Type="' + REL_NS + '/worksheet" Target="' + newPath.replace(/^xl\//, '') + '"/></Relationships>');
    book.wbXml = wb;
    refreshSheets(book);
    // 새 시트는 이미 직렬화된 XML이므로 모델은 다음 접근 때 다시 읽는다
  }

  // ---------- 전체 재계산 ----------
  function markFullCalc(book) {
    let wb = book.wbXml;
    if (/<calcPr\b/.test(wb)) {
      wb = wb.replace(/<calcPr\b([^>]*?)(\/?)>/, (m, attrs, slash) => /fullCalcOnLoad=/.test(attrs)
        ? '<calcPr' + attrs.replace(/fullCalcOnLoad="[^"]*"/, 'fullCalcOnLoad="1"') + slash + '>'
        : '<calcPr' + attrs + ' fullCalcOnLoad="1"' + slash + '>');
    } else {
      const m = /<(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/workbook>/.exec(wb);
      wb = wb.slice(0, m.index) + '<calcPr fullCalcOnLoad="1"/>' + wb.slice(m.index);
    }
    book.wbXml = wb;
    if (book.zip.file('xl/calcChain.xml')) book.zip.remove('xl/calcChain.xml');
    book.ctXml = book.ctXml.replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/g, '');
    book.relsXml = book.relsXml.replace(/<Relationship\b[^>]*\/calcChain"[^>]*\/>|<Relationship\b[^>]*Target="[^"]*calcChain\.xml"[^>]*\/>/g, '');
  }

  // 수식 칸이 사라졌는데 calcChain이 남아 있으면 엑셀이 파일을 열지 못한다. 그런 편집이 있었으면 저장 때 자동으로 정리한다.
  async function save(book) {
    if (book._calcStale) markFullCalc(book);
    const zip = book.zip;
    zip.file('xl/workbook.xml', book.wbXml);
    zip.file('xl/_rels/workbook.xml.rels', book.relsXml);
    zip.file('[Content_Types].xml', book.ctXml);
    for (const p of Object.keys(book._sh)) if (book._sh[p].dirty) zip.file(p, serializeSheet(book._sh[p]));
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  return { open, setCells, replaceRows, rowsWith, formulaAt, styleAt, rowTexts, sheetTexts, cloneSheet, markFullCalc, save, shiftFormula, colToNum, numToCol };
});
