(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.booking = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // settings 키: listPriceRate(정가 반영, 기본 0.7), freeRate(무상 반영, 기본 0.5)
  const DEFAULTS = { listPriceRate: 0.7, freeRate: 0.5, holidays: [] };
  const SHEET = '월별 부킹현황';
  const AI = 34;
  const pad = n => String(n).padStart(2, '0');
  const round = n => Math.round(n);
  const isWeekend = (dateStr, holidays) => { const d = new Date(dateStr + 'T00:00:00Z').getUTCDay(); return d === 0 || d === 6 || (holidays || []).includes(dateStr); };
  const BOLD = /^(medium|thick)$/;
  const ymOf = date => date.slice(0, 7);

  // 슬롯 필드: freeBase = 그 시간대 평일 정가(무상 계산용). listPrice = 그날(평일/주말) 정가.
  function slotCost(slot, settings) {
    const st = Object.assign({}, DEFAULTS, settings || {});
    if (slot.manualCost != null && Number.isFinite(Number(slot.manualCost))) return round(Number(slot.manualCost));
    switch (slot.class) {
      case '정가': return round(slot.listPrice * st.listPriceRate);
      case '미판':
        if (slot.cellAmount != null) return round(slot.cellAmount);
        if (slot.discountPct != null) return round(slot.listPrice * (1 - slot.discountPct / 100));
        return null;
      case '무상': return round((slot.freeBase != null ? slot.freeBase : slot.listPrice) * st.freeRate);
      default: return null;
    }
  }

  function computeCheck(s) {
    if (s.class === '정가') return s.check === true; // 파일 정가 칸은 parseBooking에서 정가표와 대조해 정한다
    if (s.class === '미판') {
      if (s.cellAmount === s.listPrice) return true;
      if (s.discountPct != null && s.cellAmount != null &&
          Math.abs(s.cellAmount - s.listPrice * (1 - s.discountPct / 100)) > 1) return true;
      return false;
    }
    return s.class === '특수';
  }

  function makeSlot(o, settings) {
    const s = Object.assign({
      kind: 'tb', cellAmount: null, discountPct: null, cost: null,
      source: 'file', note: '', check: false, freeBase: null,
    }, o);
    s.cost = slotCost(s, settings);
    return s;
  }

  function makeManualSlot(inp, rateCards, settings) {
    const holidays = (settings && settings.holidays) || [];
    const weekendDay = inp.holiday === true || isWeekend(inp.date, holidays);
    const rc = (rateCards || {})[ymOf(inp.date)];
    const hour = +inp.hour;
    const wk = rc ? rc.weekday[hour] : 0;
    const list = inp.listPrice != null ? +inp.listPrice : (rc ? (weekendDay ? rc.weekend[hour] : wk) : 0);
    const s = makeSlot({
      date: inp.date, hour, kind: inp.kind || 'tb', class: inp.class || '정가',
      listPrice: list, freeBase: wk || null,
      cellAmount: inp.amount != null ? +inp.amount : null,
      discountPct: inp.discountPct != null ? +inp.discountPct : null,
      source: 'manual',
      manualCost: inp.class === '특수' && inp.amount != null && Number.isFinite(+inp.amount) ? +inp.amount : null,
    }, settings);
    const baseKnown = s.class === '무상' ? wk > 0 : list > 0;
    const amountKept = (s.class === '미판' && s.cellAmount != null) || s.manualCost != null;
    if (!baseKnown && !amountKept) { s.cost = null; s.check = true; }
    else s.check = s.cost == null || (s.class === '특수' && s.manualCost == null);
    return s;
  }

  // 같은 date+hour+kind면 파일 값이 이긴다. 겹친 수기 건은 목록에서 빠지고 파일 슬롯 note 뒤에 '파일에 반영됨'이 덧붙는다.
  function mergeSlots(fileSlots, manualSlots) {
    const key = s => s.date + ' ' + s.hour + ' ' + s.kind;
    const manual = manualSlots || [];
    const manualKeys = new Set(manual.map(key));
    const fileKeys = new Set(fileSlots.map(key));
    const manualByKey = new Map(manual.map(m => [key(m), m]));
    const out = fileSlots.map(s => {
      if (!manualKeys.has(key(s))) return s;
      if (s.class === '특수' || s.check) return Object.assign({}, manualByKey.get(key(s)), { source: 'manual', note: '파일 슬롯 대체' });
      return Object.assign({}, s, { note: s.note ? s.note + ' / 파일에 반영됨' : '파일에 반영됨' });
    });
    for (const m of manual) if (!fileKeys.has(key(m))) out.push(m);
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.hour - b.hour) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0)));
  }

  // styles.xml → cellXfs 인덱스별 테두리 {left,top,right,bottom}
  function parseBorders(stylesXml) {
    const bs = (stylesXml.match(/<borders[^>]*>([\s\S]*?)<\/borders>/) || [])[1] || '';
    const borders = [...bs.matchAll(/<border(?:\s[^>]*)?\/>|<border(?:\s[^>]*)?>[\s\S]*?<\/border>/g)].map(m => {
      const side = t => { const x = m[0].match(new RegExp('<' + t + '(?:\\s[^>]*?style="([^"]+)")?')); return (x && x[1]) || ''; };
      return { left: side('left'), top: side('top'), right: side('right'), bottom: side('bottom') };
    });
    const xs = (stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    return [...xs.matchAll(/<xf\s[^>]*?(?:\/>|>)/g)].map(m => {
      const b = m[0].match(/borderId="(\d+)"/);
      return borders[b ? +b[1] : 0] || {};
    });
  }

  async function readStyleMap(data, JSZip) {
    const zip = await JSZip.loadAsync(data);
    const wbx = await zip.file('xl/workbook.xml').async('string');
    const rels = await zip.file('xl/_rels/workbook.xml.rels').async('string');
    const sh = [...wbx.matchAll(/<sheet\s[^>]*>/g)].map(m => m[0]).find(t => t.includes('name="' + SHEET + '"'));
    if (!sh) return { sheetStyle: {}, xfBorders: [] };
    const rid = (sh.match(/r:id="([^"]+)"/) || [])[1];
    const relTag = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map(m => m[0]).find(t => t.includes('Id="' + rid + '"'));
    const target = (relTag.match(/Target="([^"]+)"/) || [])[1].replace(/^\/?(xl\/)?/, '');
    const xml = await zip.file('xl/' + target).async('string');
    const styles = zip.file('xl/styles.xml') ? await zip.file('xl/styles.xml').async('string') : '';
    const sheetStyle = {};
    for (const m of xml.matchAll(/<c\s([^>]*?)\/?>/g)) {
      const r = m[1].match(/\br="([A-Z]+\d+)"/); const s = m[1].match(/\bs="(\d+)"/);
      if (r && s) sheetStyle[r[1]] = +s[1];
    }
    return { sheetStyle, xfBorders: parseBorders(styles) };
  }

  async function parseBooking(buf, libs, settings) {
    const holidays = (settings && settings.holidays) || [];
    const { XLSX, JSZip } = libs;
    const data = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
    const wb = XLSX.read(data, { cellFormula: false });
    const ws = wb.Sheets[SHEET];
    if (!ws) return { rateCards: {}, slots: [], warnings: ['"' + SHEET + '" 시트를 찾을 수 없음'] };
    const warnings = [];
    const { sheetStyle, xfBorders } = await readStyleMap(data, JSZip);
    const addr = (r, c) => XLSX.utils.encode_cell({ r, c });
    const cell = (r, c) => ws[addr(r, c)];
    const range = XLSX.utils.decode_range(ws['!ref']);
    const rateCards = {}, slots = [];

    for (let t = range.s.r; t <= range.e.r; t++) {
      const title = cell(t, AI);
      if (!title || typeof title.v !== 'string' || !/^\s*\d{1,2}월/.test(title.v)) continue;
      const cols = {};
      for (let c = AI; c < AI + 31; c++) {
        const x = cell(t + 1, c);
        if (x && typeof x.v === 'number') {
          const d = XLSX.SSF.parse_date_code(x.v);
          if (d && d.y > 2000) cols[c] = d.y + '-' + pad(d.m) + '-' + pad(d.d);
        }
      }
      const firstDate = Object.values(cols)[0];
      if (!firstDate) { warnings.push((t + 1) + '행 "' + title.v.trim() + '" 블록의 날짜 헤더를 읽지 못함'); continue; }
      const weekday = [], weekend = [];
      for (let h = 0; h < 24; h++) {
        const b = cell(t + 2 + h, 1), w = cell(t + 2 + h, 2);
        weekday.push(b && typeof b.v === 'number' ? b.v : 0);
        weekend.push(w && typeof w.v === 'number' ? w.v : 0);
      }
      rateCards[ymOf(firstDate)] = { weekday, weekend };

      for (let h = 0; h < 24; h++) {
        const r = t + 2 + h;
        for (const c in cols) {
          const a = addr(r, +c); const x = ws[a];
          if (!x) continue;
          const date = cols[c];
          if (typeof x.v === 'string') { if (x.v.trim()) warnings.push(date + ' ' + h + '시 텍스트 칸 건너뜀: ' + x.v.trim()); continue; }
          if (typeof x.v !== 'number' || !x.v) continue;
          const memo = (x.c || []).map(m => m.t || '').join('\n');
          const bd = xfBorders[sheetStyle[a] || 0] || {};
          const box = BOLD.test(bd.left) && BOLD.test(bd.top) && BOLD.test(bd.right);
          const base = {
            date, hour: h, kind: 'tb', listPrice: isWeekend(date, holidays) ? weekend[h] : weekday[h],
            freeBase: weekday[h], source: 'file', note: memo.replace(/\s+/g, ' ').trim(),
          };
          const pm = memo.match(/미판\s*(\d+)\s*%/);
          let extra;
          if (x.v < 100) extra = { class: '무상', listPrice: weekday[h] };
          else if (pm) extra = { class: '미판', cellAmount: x.v, discountPct: +pm[1] };
          else if (/프로모션|보상/.test(memo)) extra = { class: '특수', cellAmount: x.v };
          else if (box) extra = { class: '미판', cellAmount: x.v };
          else if (x.v === weekday[h]) extra = { class: '정가', cellAmount: x.v, listPrice: weekday[h], check: false };
          else if (x.v === weekend[h]) extra = { class: '정가', cellAmount: x.v, listPrice: weekend[h], check: false };
          else extra = { class: '정가', cellAmount: x.v, check: true };
          const s = makeSlot(Object.assign(base, extra), settings);
          s.check = computeCheck(s);
          slots.push(s);
        }
      }
    }
    slots.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.hour - b.hour));
    return { rateCards, slots, warnings };
  }

  return { parseBooking, slotCost, makeManualSlot, mergeSlots, isWeekend, DEFAULTS };
});
