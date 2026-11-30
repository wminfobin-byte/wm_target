(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.prevsheet = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 이전계약 기대값 통합문서에 날짜 시트(MMDD)를 하나 더한다. 마지막 날짜 시트를 복제해 값만 바꾼다.
  const xp = typeof require === 'function' ? require('./xlsxpatch.js') : WMT.xlsxpatch;
  const pc = typeof require === 'function' ? require('./prevcontract.js') : WMT.prevcontract;

  const DAY_MS = 86400000;
  const pad = n => String(n).padStart(2, '0');
  const parseYmd = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) throw new Error('날짜 형식이 잘못됐습니다: ' + s); return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
  const fmtYmd = ms => { const d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
  const serialOf = s => Math.round(parseYmd(s) / DAY_MS) + 25569;

  // 원천 날짜 다음 날(달력 기준). 쉬는 날 목록은 쓰지 않는다.
  // 다음 날이 영업일이 아니면 그 시트는 임시 이름이다. 다음 마감이 들어올 때 밤 작업이 그 마감 날짜로 이름을 바로잡는다(tools/nightly-prev.js).
  // 두 번째 인자는 예전 호출과 맞추려고 받기만 하고 쓰지 않는다.
  function nextDistDay(sourceDate, _unused) {
    return fmtYmd(parseYmd(sourceDate) + DAY_MS);
  }

  const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const nameOf = tag => { const m = /\bname="([^"]*)"/.exec(tag); return m ? unesc(m[1]) : ''; };

  // 이름이 keep에 없는 시트를 파일에서 지운다(새 달 파일을 만들 때). xlsxpatch가 시트를 지우지 못해 여기서 직접 한다.
  async function pruneSheets(zip, keep) {
    let wb = await zip.file('xl/workbook.xml').async('string');
    let rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    let ct = await zip.file('[Content_Types].xml').async('string');
    const relTarget = {};
    for (const m of rels.matchAll(/<Relationship\b[^>]*?\/>/g)) {
      const id = /\bId="([^"]*)"/.exec(m[0]), t = /\bTarget="([^"]*)"/.exec(m[0]);
      if (id && t) relTarget[id[1]] = t[1];
    }
    for (const m of [...wb.matchAll(/<sheet\b[^>]*?\/>/g)]) {
      if (keep.includes(nameOf(m[0]))) continue;
      const rid = (/\b\w+:id="([^"]*)"/.exec(m[0]) || [])[1];
      const target = relTarget[rid];
      wb = wb.replace(m[0], '');
      rels = rels.replace(new RegExp('<Relationship\\b[^>]*\\bId="' + rid + '"[^>]*/>'), '');
      if (!target) continue;
      const p = target[0] === '/' ? target.slice(1) : 'xl/' + target;
      const relsPath = p.replace(/([^/]*)$/, '_rels/$1.rels');
      if (zip.file(relsPath)) {
        const r = await zip.file(relsPath).async('string');
        for (const t of r.matchAll(/Target="([^"]*)"[^>]*?(?:TargetMode="External")?\/>/g)) {
          if (/External/.test(t[0])) continue;
          const parts = ('xl/worksheets/' + t[1]).split('/'); const out = [];
          for (const x of parts) { if (x === '..') out.pop(); else if (x !== '.') out.push(x); }
          const abs = t[1][0] === '/' ? t[1].slice(1) : out.join('/');
          if (zip.file(abs)) { zip.remove(abs); ct = ct.replace(new RegExp('<Override\\b[^>]*PartName="/' + abs.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*/>'), ''); }
        }
        zip.remove(relsPath);
      }
      zip.remove(p);
      ct = ct.replace(new RegExp('<Override\\b[^>]*PartName="/' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*/>'), '');
    }
    // 위치로 가리키는 값은 처음으로 돌리고, 시트에 매인 이름 정의는 지운다
    wb = wb.replace(/\b(activeTab|firstSheet)="\d+"/g, '$1="0"');
    wb = wb.replace(/<definedName\b[^>]*\blocalSheetId="\d+"[^>]*>[\s\S]*?<\/definedName>/g, '');
    wb = wb.replace(/<definedNames>\s*<\/definedNames>/, '');
    zip.file('xl/workbook.xml', wb);
    zip.file('xl/_rels/workbook.xml.rels', rels);
    zip.file('[Content_Types].xml', ct);
  }

  const BRANDS = [
    { keys: ['뇌새김', '뇌새김 영어'], top: 3, name: '뇌새김' },
    { keys: ['제2외국어'], top: 10, name: '제2외국어' },
    { keys: ['톡이즈'], top: 17, name: '톡이즈' },
  ];
  function daysOf(counts) {
    const per = BRANDS.map(b => {
      const k = b.keys.find(x => counts && counts[x]);
      if (!k) throw new Error('counts에 ' + b.name + ' 항목이 없습니다');
      const a = counts[k];
      if (!Array.isArray(a) || a.length !== 3) throw new Error(b.name + ' 항목은 3일치 배열이어야 합니다');
      return a;
    });
    return per; // [뇌새김[3], 제2외국어[3], 톡이즈[3]]
  }

  // prevcontract.countDay 결과 3일치(오래된 순, {counts} 감싼 것도 됨) -> addSheet의 counts 모양
  function toCounts(days) {
    if (!Array.isArray(days) || days.length !== 3) throw new Error('원천은 3일치여야 합니다');
    const out = { 뇌새김: [], 제2외국어: [], 톡이즈: [] };
    for (const d of days) {
      const c = (d && d.counts) || d;
      for (const [k, src] of [['뇌새김', '뇌새김 영어'], ['제2외국어', '제2외국어'], ['톡이즈', '톡이즈']]) {
        const x = c && c[src];
        if (!x) throw new Error('하루치 값에 ' + src + ' 항목이 없습니다');
        out[k].push({ db: x.db, day: x.day });
      }
    }
    return out;
  }

  async function addSheet(buf, opts, deps) {
    const JSZip = deps.JSZip;
    const { sheetName, dates, counts, requested } = opts;
    if (!/^\d{4}$/.test(String(sheetName || ''))) throw new Error('시트 이름은 MMDD 네 자리여야 합니다: ' + sheetName);
    if (!Array.isArray(dates) || dates.length !== 3) throw new Error('원천 날짜는 3개(오래된 순)여야 합니다');
    const per = daysOf(counts);

    let src = buf, fresh = false;
    if (buf == null) {
      if (!opts.templateBuf) throw new Error('새 달 파일을 만들려면 전달 파일(templateBuf)이 필요합니다');
      src = opts.templateBuf; fresh = true;
    }
    {
      const probe = await xp.open(src, { JSZip });
      if (!fresh && probe.sheets[sheetName]) return { buf: src, created: false, exists: true };
      const last = [...probe.order].reverse().find(n => /^\d{4}$/.test(n));
      if (!last) throw new Error('복제할 날짜 시트(MMDD)가 없습니다');
      if (fresh) {
        const zip = await JSZip.loadAsync(src);
        const keep = probe.order.filter(n => n === 'Sheet1' || n === last);
        await pruneSheets(zip, keep);
        src = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
      }
      var lastName = last;
    }
    const book = await xp.open(src, { JSZip });
    if (book.sheets[sheetName]) return { buf: src, created: false, exists: true };
    await xp.cloneSheet(book, lastName, sheetName, { after: book.order[book.order.length - 1] });

    const serials = dates.map(serialOf);
    const cells = [];
    const rate = (db, day) => (db ? day / db : 0);
    const WEIGHTS = [0.1, 0.2, 0.3];
    const sums = [0, 0, 0];
    BRANDS.forEach((b, bi) => {
      for (let i = 0; i < 3; i++) {
        const r = b.top + i, x = per[bi][i];
        const e = rate(x.db, x.day);
        if (bi === 0) cells.push({ ref: 'C' + r, v: serials[i] });
        else cells.push({ ref: 'C' + r, f: 'C' + (3 + i), v: serials[i] });
        cells.push({ ref: 'D' + r, v: x.db });
        cells.push({ ref: 'E' + r, v: e });
        const fv = x.db * e * WEIGHTS[i];
        sums[bi] += fv;
        cells.push({ ref: 'F' + r, f: 'D' + r + '*E' + r + '*B' + r, v: fv });
      }
    });
    cells.push({ ref: 'F6', f: 'SUM(F3:F5)', v: sums[0] });
    cells.push({ ref: 'F13', f: 'SUM(F10:F12)/2', v: sums[1] / 2 });
    cells.push({ ref: 'F20', f: 'SUM(F17:F19)/2', v: sums[2] / 2 });
    cells.push({ ref: 'R4', v: requested });
    // 변경 이전계약(L4:N4)은 수식을 그대로 두고 계산된 캐시값만 갱신한다. 엑셀이 열 때 다시 계산한다.
    const exp = pc.expectation(dates.map((d, i) => ({ date: d, counts: { '뇌새김 영어': per[0][i], '제2외국어': per[1][i], '톡이즈': per[2][i] } })), requested);
    for (const [ref, k] of [['L4', '뇌새김'], ['M4', '제2외국어'], ['N4', '톡이즈']]) {
      const f = await xp.formulaAt(book, sheetName, ref);
      if (f != null) cells.push({ ref, f, v: exp.final[k] });
    }
    await xp.setCells(book, sheetName, cells);
    xp.markFullCalc(book);
    let out = await xp.save(book);
    // 새 달 파일에는 그달 시트만 둔다(실제 월 파일 모양: Sheet1 + 그달 날짜 시트). 복제에 쓴 전달 시트는 지운다.
    if (fresh) {
      const zip = await JSZip.loadAsync(out);
      await pruneSheets(zip, book.order.filter(n => n !== lastName));
      out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    }
    return { buf: out, created: true, exists: false };
  }

  const xmlEsc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const reEsc = t => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 시트 이름만 바꾼다(내용·순서 그대로). 다른 시트 수식과 이름 정의의 'old'! 참조, docProps/app.xml 목록도 같이 바꾼다.
  // 반환 {buf, renamed, reason}. 바꿀 시트가 없거나 새 이름이 이미 있으면 그대로 돌려준다.
  async function renameSheet(buf, oldName, newName, deps) {
    const JSZip = deps.JSZip;
    const zip = await JSZip.loadAsync(buf);
    let wb = await zip.file('xl/workbook.xml').async('string');
    const names = [...wb.matchAll(/<sheet\b[^>]*?\/>/g)].map(m => nameOf(m[0]));
    if (!names.includes(oldName)) return { buf, renamed: false, reason: 'missing' };
    if (names.includes(newName)) return { buf, renamed: false, reason: 'exists' };
    const tag = [...wb.matchAll(/<sheet\b[^>]*?\/>/g)].find(m => nameOf(m[0]) === oldName)[0];
    wb = wb.replace(tag, tag.replace(/\bname="[^"]*"/, 'name="' + xmlEsc(newName) + '"'));
    // 'old'! 또는 old! 참조(앞이 글자·숫자·밑줄이 아닌 곳만)
    const ref = new RegExp("(^|[^A-Za-z0-9_'.])(?:'" + reEsc(oldName) + "'|" + reEsc(oldName) + ")!", 'g');
    const fix = x => x.replace(ref, (m, pre) => pre + "'" + newName + "'!");
    wb = wb.replace(/(<definedName\b[^>]*>)([\s\S]*?)(<\/definedName>)/g, (m, a, body, c) => a + fix(body) + c);
    zip.file('xl/workbook.xml', wb);
    for (const p of Object.keys(zip.files)) {
      if (!/^xl\/worksheets\/[^/]+\.xml$/.test(p)) continue;
      const x = await zip.file(p).async('string');
      const y = x.replace(/(<f\b[^>]*>)([\s\S]*?)(<\/f>)/g, (m, a, body, c) => a + fix(body) + c);
      if (y !== x) zip.file(p, y);
    }
    const app = zip.file('docProps/app.xml');
    if (app) {
      const x = await app.async('string');
      zip.file('docProps/app.xml', x.replace('<vt:lpstr>' + xmlEsc(oldName) + '</vt:lpstr>', '<vt:lpstr>' + xmlEsc(newName) + '</vt:lpstr>'));
    }
    return { buf: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), renamed: true };
  }

  // 시트 하나를 지운다(다른 달 파일로 옮긴 임시 시트). 없으면 그대로.
  async function removeSheet(buf, name, deps) {
    const JSZip = deps.JSZip;
    const probe = await xp.open(buf, { JSZip });
    if (!probe.sheets[name]) return { buf, removed: false };
    const zip = await JSZip.loadAsync(buf);
    await pruneSheets(zip, probe.order.filter(n => n !== name));
    return { buf: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), removed: true };
  }

  // 파일을 열면 맨 끝(가장 최근) 시트가 뜨고 A1이 골라져 있게 한다. 숨긴 시트는 건너뛴다.
  // 다른 시트의 tabSelected는 푼다(두 시트가 같이 골라지면 엑셀이 그룹 편집 상태로 연다).
  async function focusLastSheet(buf, deps) {
    const JSZip = deps.JSZip;
    const book = await xp.open(buf, { JSZip });
    const tags = [...book.wbXml.matchAll(/<sheet\b[^>]*?\/>/g)].map(m => m[0]);
    let idx = -1;
    for (let i = tags.length - 1; i >= 0; i--) if (!/\bstate="(hidden|veryHidden)"/.test(tags[i])) { idx = i; break; }
    if (idx < 0) return buf;
    const zip = book.zip;
    let wb = book.wbXml;
    if (/<workbookView\b/.test(wb)) {
      wb = wb.replace(/<workbookView\b[^>]*?\/?>/, tag => {
        let t = /\bactiveTab="/.test(tag) ? tag.replace(/\bactiveTab="\d+"/, 'activeTab="' + idx + '"') : tag.replace(/<workbookView\b/, '<workbookView activeTab="' + idx + '"');
        t = t.replace(/\bfirstSheet="(\d+)"/, (m, n) => +n > idx ? 'firstSheet="' + idx + '"' : m);
        return t;
      });
    } else {
      wb = wb.replace(/<sheets>/, '<bookViews><workbookView activeTab="' + idx + '"/></bookViews><sheets>');
    }
    zip.file('xl/workbook.xml', wb);
    const target = book.sheets[book.order[idx]];
    for (const name of book.order) {
      const p = book.sheets[name];
      const f = zip.file(p);
      if (!f) continue;
      const x = await f.async('string');
      let y = x.replace(/(<sheetView\b[^>]*?)\s+tabSelected="1"/g, '$1');
      if (p === target) {
        if (/<sheetView\b/.test(y)) {
          y = y.replace(/<sheetView\b([^>]*?)\/>|<sheetView\b([^>]*?)>([\s\S]*?)<\/sheetView>/, (m, a1, a2, body) => {
            let a = (a1 != null ? a1 : a2).replace(/\s+topLeftCell="[^"]*"/, '');
            a += ' tabSelected="1" topLeftCell="A1"';
            const inner = a1 != null ? '' : body;
            const pane = /<pane\b[^>]*?\bactivePane="([^"]+)"/.exec(inner) || /<pane\b/.exec(inner);
            const paneTag = (/<pane\b[^>]*?\/>/.exec(inner) || [''])[0];
            const sel = '<selection' + (pane && pane[1] ? ' pane="' + pane[1] + '"' : '') + ' activeCell="A1" sqref="A1"/>';
            const rest = inner.replace(/<pane\b[^>]*?\/>/g, '').replace(/<selection\b[^>]*?\/>/g, '');
            return '<sheetView' + a + '>' + paneTag + sel + rest + '</sheetView>';
          });
        } else {
          y = y.replace(/(<worksheet\b[^>]*>(?:\s*<sheetPr\b[\s\S]*?(?:\/>|<\/sheetPr>))?(?:\s*<dimension\b[^>]*\/>)?)/, '$1<sheetViews><sheetView tabSelected="1" topLeftCell="A1" workbookViewId="0"><selection activeCell="A1" sqref="A1"/></sheetView></sheetViews>');
        }
      }
      if (y !== x) zip.file(p, y);
    }
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  }

  return { nextDistDay, addSheet, toCounts, serialOf, pruneSheets, renameSheet, removeSheet, focusLastSheet };
});
