(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.post = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // wm_dash/index.html acParseReport 계열 이식 (전역 없음)
  function acNum(s) {
    if (s == null) return null;
    const t = String(s).trim();
    if (!t || t === '-' || t === '–' || t === '—') return null;
    const n = Number(t.replace(/[,\s원]/g, ''));
    return isNaN(n) ? null : n;
  }
  function acFullYear(y) { y = +y; return y < 100 ? 2000 + y : y; }
  function acYmd(y, m, d) { return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
  function acAddDays(d, n) {
    const dt = new Date(d + 'T00:00:00'); dt.setDate(dt.getDate() + n);
    return acYmd(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  function parseReport(text) {
    const lines = String(text || '').replace(/[\u00a0\u200b]/g, ' ').split(/\r?\n/);
    const warns = [];
    let start = null, end = null, hy = null;
    for (const ln of lines) {
      if (!/\d{2,4}년\s*\d{1,2}월\s*\d{1,2}일/.test(ln)) continue;
      if (/누적/.test(ln)) continue;
      const ms = [...ln.matchAll(/(?:(\d{2,4})년\s*)?(\d{1,2})월\s*(\d{1,2})일/g)];
      if (!ms.length) continue;
      hy = acFullYear(ms[0][1] || new Date().getFullYear());
      start = acYmd(hy, ms[0][2], ms[0][3]);
      if (ms.length > 1) { const b = ms[1]; end = acYmd(b[1] ? acFullYear(b[1]) : (+b[2] < +ms[0][2] ? hy + 1 : hy), b[2], b[3]); }
      else end = start;
      break;
    }
    if (!start) return { ok: false, error: '보고 일자를 찾지 못했습니다. (예: 26년 8월 27일(목) …)' };
    if (end < start) { const t = start; start = end; end = t; }
    const dates = []; { let d = start, guard = 0; while (d <= end && guard++ < 70) { dates.push(d); d = acAddDays(d, 1); } }
    const ey = +end.slice(0, 4), em = +end.slice(5, 7);

    const METRIC = /광고비\s*([\d,]+|[-–—])\s*원?\s*\/\s*DB\s*수\s*([\d,]+|[-–—])\s*\/\s*DB\s*단가\s*([\d,]+|[-–—])/;
    const DAYLINE = /^[-–]\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*(?:\([^)]*\))?\s*(?:광고비\s*)?([\d,]+|[-–—])\s*원?\s*\/\s*DB\s*수\s*([\d,]+|[-–—])\s*\/\s*DB\s*단가\s*([\d,]+|[-–—])/;
    const CUMLINE = /^[-–]\s*(\d{1,2})\s*월\s*누적\s*DB\s*단가\s*([\d,]+|[-–—])/;
    const PKGLINE = /^([A-Za-z])\s*[.)]\s*([^:：]+?)\s*[:：]\s*(.*)$/;
    const MEDLINE = /^([^:：\-–\s][^:：]{0,24}?)\s*[:：]\s*(.*)$/;
    const dailyMap = new Map(), mediaMap = new Map(), cumMap = new Map(), pkgTot = new Map(), medTot = new Map();
    const mediaOrder = [], pkgOrder = [], pkgOrderBy = {};
    let curMedia = null, curPkg = null;
    const dayOf = (mm, dd) => dates.find(x => +x.slice(5, 7) === +mm && +x.slice(8, 10) === +dd) || acYmd(hy, mm, dd);

    for (const raw of lines) {
      const ln = raw.trim();
      if (!ln || /^[─—–\-=_]{4,}$/.test(ln)) continue;
      let m;
      if ((m = ln.match(CUMLINE))) {
        if (!curMedia) continue;
        const mo = +m[1], y = (mo > em ? ey - 1 : ey), ym = `${y}-${String(mo).padStart(2, '0')}`;
        const pkg = curPkg || '전체';
        cumMap.set(`${ym}|${curMedia}|${pkg}`, { ym, media: curMedia, pkg, cpa: acNum(m[2]), asOf: end });
        continue;
      }
      if ((m = ln.match(DAYLINE))) {
        if (!curMedia) continue;
        const d = dayOf(m[1], m[2]);
        const rec = { d, media: curMedia, cost: acNum(m[3]), db: acNum(m[4]), cpa: acNum(m[5]) };
        if (curPkg) { rec.pkg = curPkg; dailyMap.set(`${d}|${curMedia}|${curPkg}`, rec); }
        else mediaMap.set(`${d}|${curMedia}`, rec);
        continue;
      }
      if ((m = ln.match(PKGLINE)) && /광고비/.test(m[3])) {
        curPkg = m[2].trim();
        if (!pkgOrder.includes(curPkg)) pkgOrder.push(curPkg);
        if (curMedia) {
          if (!pkgOrderBy[curMedia]) pkgOrderBy[curMedia] = [];
          if (pkgOrderBy[curMedia].indexOf(curPkg) < 0) pkgOrderBy[curMedia].push(curPkg);
        }
        const mm = m[3].match(METRIC);
        if (mm && curMedia) {
          const v = { cost: acNum(mm[1]), db: acNum(mm[2]), cpa: acNum(mm[3]) };
          pkgTot.set(`${curMedia}|${curPkg}`, v);
          if (dates.length === 1) dailyMap.set(`${start}|${curMedia}|${curPkg}`, { d: start, media: curMedia, pkg: curPkg, cost: v.cost, db: v.db, cpa: v.cpa });
        }
        continue;
      }
      if ((m = ln.match(MEDLINE)) && /광고비/.test(m[2])) {
        curMedia = m[1].trim(); curPkg = null;
        if (!mediaOrder.includes(curMedia)) mediaOrder.push(curMedia);
        const mm = m[2].match(METRIC);
        if (mm) {
          const v = { cost: acNum(mm[1]), db: acNum(mm[2]), cpa: acNum(mm[3]) };
          medTot.set(curMedia, v);
          if (dates.length === 1) mediaMap.set(`${start}|${curMedia}`, { d: start, media: curMedia, cost: v.cost, db: v.db, cpa: v.cpa });
        }
        continue;
      }
    }

    const daily = [...dailyMap.values()], media = [...mediaMap.values()], cum = [...cumMap.values()];
    if (!daily.length) return { ok: false, error: '매체·패키지 데이터를 찾지 못했습니다. 원문 형식을 확인해 주세요.' };

    for (const [k, v] of pkgTot) {
      if (v.cost == null || dates.length === 1) continue;
      const md = k.split('|')[0], pk = k.slice(md.length + 1);
      const sum = daily.filter(r => r.media === md && r.pkg === pk).reduce((a, r) => a + (r.cost || 0), 0);
      if (Math.abs(sum - v.cost) > 1) warns.push(`${md} ${pk}: 일자별 합계 ${Math.round(sum).toLocaleString()} ≠ 보고 합계 ${v.cost.toLocaleString()}`);
    }
    for (const [md, v] of medTot) {
      if (v.cost == null) continue;
      let sum = 0, has = false;
      for (const [k, x] of pkgTot) { if (k.split('|')[0] === md && x.cost != null) { sum += x.cost; has = true; } }
      if (has && Math.abs(sum - v.cost) > 1) warns.push(`${md}: 패키지 합계 ${Math.round(sum).toLocaleString()} ≠ 매체 합계 ${v.cost.toLocaleString()}`);
    }

    return { ok: true, report: { id: `${start}_${end}`, start, end, dates, savedAt: Date.now(), text: String(text || ''),
      daily, media, cum, mediaOrder, pkgOrder, pkgOrderBy, warns } };
  }

  // 키 규칙은 classify.priceKey와 같다(gfa/gdn만 대문자 표기, 나머지 매체는 글 표기 그대로)
  function normMedia(m) {
    const t = String(m || '').trim();
    const l = t.toLowerCase();
    return l === 'gfa' ? 'GFA' : l === 'gdn' ? 'GDN' : t;
  }
  function keyOf(media, pkg) {
    const md = normMedia(media);
    return pkg === '톡이즈' ? '톡이즈' + md + '톡이즈' : '뇌새김' + md + pkg;
  }

  // 그 달 누적이 '-'(그 달 광고 없음)인 매체·패키지는 바로 전 달 누적을 쓴다(2026-12-09: 카카오 결합 12월 '-' → 11월 8,066,
  // 사용자 누적 단가 시트와 같은 값). 두 달 이상 거슬러 가지는 않는다. map.fallback = [{ key, ym, cpa }]
  function cumPriceMap(report, ym) {
    const map = new Map(), fallback = [];
    const cum = (report && report.cum) || [];
    for (const c of cum) {
      if (c.ym !== ym || c.cpa == null) continue;
      map.set(keyOf(c.media, c.pkg), c.cpa);
    }
    if (ym) {
      const [y, m] = ym.split('-').map(Number);
      const prevYm = m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0');
      for (const c of cum) {
        if (c.ym !== prevYm || c.cpa == null) continue;
        const key = keyOf(c.media, c.pkg);
        if (map.has(key)) continue;
        map.set(key, c.cpa);
        fallback.push({ key, ym: prevYm, cpa: c.cpa });
      }
    }
    map.fallback = fallback;
    map.set('뇌새김브검브검', 6500);
    map.set('톡이즈브검톡이즈', 6500);
    map.set('뇌새김홈페이지홈페이지', 0);
    map.set('톡이즈홈페이지톡이즈', 0);
    return map;
  }

  // distDate의 2일 전까지 끝난 글 중 end가 가장 늦은 글(같으면 savedAt 늦은 글)
  function pickPost(reports, distDate) {
    const limit = acAddDays(distDate, -2);
    let best = null;
    for (const r of reports || []) {
      if (!r || !r.end || r.end > limit) continue;
      if (!best || r.end > best.end || (r.end === best.end && (r.savedAt || 0) > (best.savedAt || 0))) best = r;
    }
    return best;
  }

  // 누적 단가 달 = 글에 나온 'N월 누적' 줄 중 가장 최근 달(파일명 '_N월 누적'도 이 달). 누적 줄이 없으면 글 끝 날짜의 달.
  // 예: 12/31~1/1 묶음 글에 '12월 누적'만 있으면 12월 (2026-11-30 사용자 규칙)
  function ymForPick(report) {
    const yms = ((report && report.cum) || []).map(c => c && c.ym).filter(Boolean).sort();
    return yms.length ? yms[yms.length - 1] : report.end.slice(0, 7);
  }

  return { parseReport, cumPriceMap, pickPost, ymForPick };
});
