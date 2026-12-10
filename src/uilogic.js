(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.uilogic = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 화면이 쓰는 순수 로직(브라우저 API 없음). node 테스트 대상.
  const naver = typeof require === 'function' ? require('./naver.js') : WMT.naver;
  const post = typeof require === 'function' ? require('./post.js') : WMT.post;
  const pricing = typeof require === 'function' ? require('./pricing.js') : WMT.pricing;
  const afternoon = typeof require === 'function' ? require('./afternoon.js') : WMT.afternoon;
  const exporter = typeof require === 'function' ? require('./export.js') : WMT.export;
  const coeff = typeof require === 'function' ? require('./coeff.js') : WMT.coeff;
  const outputs = typeof require === 'function' ? require('./outputs.js') : WMT.outputs;

  // 설정 기본값. 화면 ⑤에 모두 보여 준다.
  const SETTINGS_DEFAULTS = {
    listPriceRate: 0.7, freeRate: 0.5, holidays: [],
    agencyRateTb: 0.8, agencyRateSp: 0.85, langTargetDivisor: 1.5,
    bulkPriceNoesaegim: 45000, bulkPriceTalkis: 30000, brandSearchPrice: 6500, homepagePrice: 0,
    afternoonCutoffHour: 11, afternoonLastHour: 16, afternoonGeneralPrice: 25000, afternoonGeneralPriceTalkis: 15000,
    requestedPrev: 60,
    productLabels: { tw: '영어', japer: '일본어' },
  };

  const isEmpty = v => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (typeof v === 'number' && !Number.isFinite(v));

  // 빈 값(undefined, null, '', NaN)을 뺀 사본. 객체는 한 단계 더 들어가서 뺀다(productLabels).
  function stripEmpty(obj) {
    const out = {};
    for (const k of Object.keys(obj || {})) {
      const v = obj[k];
      if (isEmpty(v)) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const inner = stripEmpty(v);
        if (Object.keys(inner).length) out[k] = inner;
        continue;
      }
      out[k] = v;
    }
    return out;
  }

  // 기본값 위에 저장값을 얹는다. 빈 값은 기본값을 지우지 못한다. productLabels는 키별로 합친다.
  function mergeSettings(saved) {
    const s = stripEmpty(saved);
    const out = Object.assign({}, SETTINGS_DEFAULTS, s);
    out.productLabels = Object.assign({}, SETTINGS_DEFAULTS.productLabels, s.productLabels || {});
    out.holidays = Array.isArray(s.holidays) ? s.holidays.slice() : [];
    return out;
  }

  // 입력칸 문자열 → 숫자. 빈칸이나 숫자가 아니면 undefined(=저장하지 않음).
  function parseNum(text) {
    if (text === undefined || text === null) return undefined;
    const t = String(text).replace(/[,\s원%]/g, '');
    if (t === '') return undefined;
    const n = Number(t);
    return Number.isFinite(n) ? n : undefined;
  }

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function addDays(date, n) { const d = new Date(date + 'T00:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  function prevYm(ym) { const [y, m] = ym.split('-').map(Number); return m === 1 ? (y - 1) + '-12' : y + '-' + pad(m - 1); }

  // 슬롯 표 기본 범위: 분배일의 이번 달과 지난달
  function inCurPrevMonth(date, distDate) {
    const ym = distDate.slice(0, 7);
    const d = String(date || '').slice(0, 7);
    return d === ym || d === prevYm(ym);
  }

  const slotId = (date, hour, kind) => date + '|' + (+hour) + '|' + kind;

  // RAW 행 → 슬롯 id와 상품(pricing과 같은 자정 규칙). 네이버 슬롯 코드가 아니면 null.
  function slotRefOfRow(row) {
    const nc = naver.parseNaverCode(row && row.code);
    if (!nc || !row.inflowAt) return null;
    const dt = new Date(new Date(row.inflowAt).getTime());
    if (isNaN(dt)) return null;
    if (nc.hour >= 20 && dt.getHours() < 6) dt.setDate(dt.getDate() - 1);
    return { slotId: slotId(ymd(dt), nc.hour, nc.kind), date: ymd(dt), hour: nc.hour, kind: nc.kind, product: nc.product };
  }

  // 슬롯 id → 상품 → RAW 분배 수(참고용)
  function countRawBySlot(rows) {
    const out = {};
    for (const r of rows || []) {
      const ref = slotRefOfRow(r);
      if (!ref) continue;
      const m = out[ref.slotId] || (out[ref.slotId] = {});
      m[ref.product] = (m[ref.product] || 0) + 1;
    }
    return out;
  }

  // 보고 첫 줄의 슬롯 이름: "13시 타임보드(영어)". 상품이 여럿이면 "영어, 일본어".
  function slotLabel(slot, products, productLabels) {
    const kindName = slot.kind === 'sp' ? '스페셜' : '타임보드';
    const labels = productLabels || SETTINGS_DEFAULTS.productLabels;
    const names = [];
    for (const p of products || []) {
      const n = labels[String(p).toLowerCase()] || p;
      if (!names.includes(n)) names.push(n);
    }
    return (+slot.hour) + '시 ' + kindName + (names.length ? '(' + names.join(', ') + ')' : '');
  }

  // 같은 키끼리 묶기: [{key, items}] (처음 나온 순서)
  function groupBy(list, keyFn) {
    const map = new Map();
    for (const x of list) {
      const k = keyFn(x);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(x);
    }
    return [...map.entries()].map(([key, items]) => ({ key, items }));
  }

  // 규칙별 행 수·금액(목표 기준)
  const RULES = ['전일 예상 반영', '슬롯', '특수수기', '누적단가', '고정', '일괄', '수기', '미매칭'];
  function ruleSummary(priced) {
    const out = {};
    for (const r of RULES) out[r] = { count: 0, target: 0 };
    for (const p of priced || []) {
      const e = out[p.rule] || (out[p.rule] = { count: 0, target: 0 });
      e.count++;
      if (p.target != null && Number.isFinite(+p.target)) e.target += +p.target;
    }
    return out;
  }

  // 파일 이름에서 날짜: WM_고객관리_2026-11-25.xlsx → 2026-11-25, 신청자관리_261125.xlsx → 2026-11-25
  function dateFromName(name) {
    let m = /WM_고객관리_(\d{4}-\d{2}-\d{2})/.exec(name);
    if (m) return { kind: 'db', date: m[1] };
    m = /신청자관리_(\d{2})(\d{2})(\d{2})/.exec(name);
    if (m) return { kind: 'ct', date: '20' + m[1] + '-' + m[2] + '-' + m[3] };
    return null;
  }

  // 공용폴더(Y:\700_영업관리실) 기준 상대 경로
  const PERF = '04_영업관리실 성과/09_WM_데일리 성과 RAW';
  const paths = {
    dbDir: ym => PERF + '/1-2 고객관리 DB수/' + ym,
    ctDir: ym => PERF + '/1-5 신청자관리(일마감)/' + ym,
    dbFile: date => PERF + '/1-2 고객관리 DB수/' + date.slice(0, 7) + '/WM_고객관리_' + date + '.xlsx',
    ctFile: date => PERF + '/1-5 신청자관리(일마감)/' + date.slice(0, 7) + '/신청자관리_' + date.slice(2).replace(/-/g, '') + '.xlsx',
    rosterDir: () => PERF + '/2-8 그룹표기엑셀',
    rosterPattern: ym => new RegExp('^WM_근태보고_그룹_' + ym.replace('-', '') + '\\.xlsx?$'),
    dailyDir: date => '00_2023년 이전자료/10000_고객사업팀/00 DB_분배/' + date.slice(2).replace(/-/g, ''),
  };

  // 오늘 폴더 파일 목록에서 종류별 후보 이름
  const DAILY_PATTERNS = {
    raw: /^일반 DB 분배 RAW_.*\.xlsx$/,
    plan: /^DB 분배 현황표_.*\.xlsx$/,
    status: /^DB 분배 현황표_.*광고비.*\.xlsx$/,
    booking: /^네이버_부킹_현황_.*\.xlsx$/,
    talkis: /(톡이즈_DB분배_|로우 광고비).*\.xlsx$/,
  };
  function pickDaily(names, kind) {
    const re = DAILY_PATTERNS[kind];
    return (names || []).filter(n => re.test(n) && !/^~\$/.test(n)).sort();
  }

  // 비율 설정(정가 반영·무상·대행비): 1보다 크면 %로 보고 100으로 나눈다. 0~100 밖이면 오류.
  const RATE_KEYS = ['listPriceRate', 'freeRate', 'agencyRateTb', 'agencyRateSp'];
  function normalizeRate(v) {
    if (v === undefined) return { value: undefined };
    if (!Number.isFinite(v) || v < 0 || v > 100) return { error: '0~1 사이 비율이나 0~100 사이 %로 넣어 주세요.' };
    return { value: v > 1 ? Math.round(v * 1e6) / 1e8 : v };
  }

  // 화면 비중 입력(%) → 저장값(0~1). 빈칸은 null(=100%로 계산).
  function shareFromPercent(v) { return v === undefined || v === null ? null : v / 100; }

  // 분배일에 쓸 성과 글과 누적 단가 Map. chosenId가 있으면 그 글.
  function pickCum(posts, chosenId, distDate) {
    let p = chosenId ? (posts || []).find(x => x.id === chosenId) : null;
    if (!p) p = post.pickPost(posts || [], distDate);
    return { post: p || null, cumMap: p ? post.cumPriceMap(p, post.ymForPick(p)) : null };
  }

  // 화면 계산 묶음(순수): RAW·톡이즈 단가 → 오후 예상 → 상담원 집계.
  // overrides는 행 키(row._k) → 단가. selectedRounds가 없으면 RAW 전체를 쓴다.
  function computeChain(inp) {
    const st = mergeSettings(inp.settings);
    const sel = inp.selectedRounds ? new Set(inp.selectedRounds) : null;
    const raw = (inp.rawRows || []).filter(r => !sel || sel.has(r.round));
    const rows = raw.concat(inp.talkisRows || []);
    const ctx = { slots: inp.slots || [], allocs: inp.allocs || [], cumMap: inp.cumMap || null, manualPrices: inp.manualPrices || [], settings: st, distDate: inp.distDate, carriedSlotIds: inp.carriedSlotIds };
    const base = pricing.priceRows(rows, ctx);
    let priced = base;
    const ovs = inp.overrides;
    if (ovs && ovs.size) {
      const ov = new Map();
      rows.forEach((r, i) => { if (r._k !== undefined && ovs.has(r._k)) ov.set(i, ovs.get(r._k)); });
      if (ov.size) priced = pricing.priceRows(rows, Object.assign({}, ctx, { overrides: ov }));
    }
    // 신규 입사자(ID 매핑·기준표에 없는 RAW 상담원) 행은 미매칭으로 센다(목표 산정을 멈춤)
    const blocked = inp.blockedIds && inp.blockedIds.length ? new Set(inp.blockedIds) : null;
    if (blocked) priced = priced.map(r => (r.consultantId && blocked.has(r.consultantId) ? Object.assign({}, r, { rule: '미매칭', reason: NEW_HIRE_REASON, target: null, actual: null }) : r));
    const aftWarnings = [];
    const aftRows = inp.plan ? afternoon.expectedRows(inp.plan, { slots: ctx.slots, allocs: ctx.allocs, settings: st, distDate: inp.distDate, expectedCounts: inp.expectedCounts || {}, warnings: aftWarnings }) : [];
    const idMap = inp.idMap || [], roster = inp.roster || [];
    const can = idMap.length > 0;
    return {
      settings: st, rows, base, priced, aftRows, aftWarnings,
      afternoonSlotIds: afternoon.carriedSlotIdsOf(aftRows),
      agg: can ? exporter.aggregate(priced.concat(aftRows), roster, idMap) : null,
      aggBase: can ? exporter.aggregate(priced, roster, idMap) : null,
      aggAft: can ? exporter.aggregate(aftRows, roster, idMap) : null,
    };
  }

  // 신규 입사자 멈춤: 고른 차수 RAW 상담원 ID 중 ID 매핑이나 (올린 분배표) 기준표에 없는 ID. sheetIds가 없으면 ID 매핑만 본다.
  const NEW_HIRE_REASON = '신규 입사자(기준표에 없음)';
  function newHireBlock(o) {
    const sel = o.selectedRounds ? new Set(o.selectedRounds) : null;
    const known = new Set((o.idMap || []).map(e => String(e.id).trim()));
    const sheet = o.sheetIds ? new Set([...o.sheetIds].map(x => String(x).trim())) : null;
    const ids = [];
    for (const r of o.rawRows || []) {
      if (sel && !sel.has(r.round)) continue;
      const id = r.consultantId ? String(r.consultantId).trim() : '';
      if (!id || ids.includes(id)) continue;
      if (!known.has(id) || (sheet && !sheet.has(id))) ids.push(id);
    }
    ids.sort();
    // 기준표에는 있는데 ID 매핑에만 없는 ID는 기준표를 고칠 일이 아니라 ID 매핑 [반영]만 하면 된다
    const mapOnly = sheet ? ids.filter(id => sheet.has(id)) : [];
    const notInSheet = ids.filter(id => !mapOnly.includes(id));
    const parts = [];
    if (notInSheet.length) parts.push(sheet ? '신규 입사자 ID — 기준표에 넣고 다시 불러와 주세요: ' + notInSheet.join(', ')
      : 'ID 매핑에 없는 ID — ⑤ 설정에서 사용자 파일(WM_사용자_….xls)이나 현황표로 채워 주세요: ' + notInSheet.join(', '));
    if (mapOnly.length) parts.push('ID 매핑에 없는 ID — 기준표에는 있습니다. 위 "기준표가 바뀌었습니다" 띠에서 [반영]을 눌러 주세요(띠가 없으면 ⑤ 설정에서 ID 매핑을 다시 만들어 주세요): ' + mapOnly.join(', '));
    return { blocked: ids.length > 0, ids, mapOnly, text: parts.join(' / ') };
  }

  // 분배일 전 가장 최근 days 기록(주말이면 2~3일 전). 그 기록에 afternoonSlotIds가 있어야 전일 슬롯 0원 판정을 한다.
  function pickPrevDay(days, distDate) {
    let best = null;
    for (const d of days || []) if (d && d.date < distDate && (!best || d.date > best.date)) best = d;
    if (!best) return null;
    return { date: best.date, carried: Array.isArray(best.afternoonSlotIds) ? best.afternoonSlotIds.slice() : undefined };
  }

  // ID 매핑 비교(ID 기준): 추가·변경(이름·그룹)·빠짐·순서
  function diffIdMap(oldList, newList) {
    const o = new Map((oldList || []).map(e => [e.id, e]));
    const n = new Map((newList || []).map(e => [e.id, e]));
    let added = 0, changed = 0, removed = 0;
    for (const [id, e] of n) {
      const x = o.get(id);
      if (!x) added++;
      else if (x.name !== e.name || String(x.group || '') !== String(e.group || '')) changed++;
    }
    for (const id of o.keys()) if (!n.has(id)) removed++;
    const oi = (oldList || []).map(e => e.id).filter(id => n.has(id)), ni = (newList || []).map(e => e.id).filter(id => o.has(id));
    const reordered = oi.join('\u0001') !== ni.join('\u0001');
    return { added, changed, removed, reordered, same: !added && !changed && !removed && !reordered };
  }
  // 사용자 파일로 ID 매핑 보강: 있는 사람은 순서·이름·그룹을 그대로 두고(현황표 기준표 값), 없는 ID만 뒤에 붙인다. 퇴사(Y)는 뺀다.
  function mergeUsersIntoIdMap(idMap, users) {
    const byId = new Map(users.map(u => [u.id, u]));
    let removed = 0, kept = 0, added = 0;
    const list = [];
    for (const e of idMap || []) {
      const u = byId.get(e.id);
      if (u && u.retired) { removed++; continue; }
      list.push(Object.assign({}, e)); kept++;
    }
    const have = new Set(list.map(e => e.id));
    let order = list.reduce((m, e) => Math.max(m, e.order || 0), -1);
    for (const u of users) {
      if (u.retired || have.has(u.id)) continue;
      list.push({ name: u.name, id: u.id, group: u.group || '', order: ++order }); have.add(u.id); added++;
    }
    return { list, added, removed, kept };
  }
  function idMapBanner(d) {
    return '기준표가 바뀌었습니다: ' + d.added + '명 추가, ' + d.changed + '명 변경' + (d.removed ? ', ' + d.removed + '명 빠짐' : '') +
      (d.reordered && !d.added && !d.changed && !d.removed ? ' (순서 바뀜)' : '');
  }

  // 미매칭 행 수·원인별(오후 예상 미매칭은 '오후: ' 접두)
  function unmatchedSummary(priced, aftRows) {
    const m = new Map();
    const add = k => m.set(k, (m.get(k) || 0) + 1);
    for (const r of priced || []) if (r.rule === '미매칭') add(r.reason || '사유 없음');
    for (const r of aftRows || []) if (r.rule === '미매칭') add('오후: ' + (r.reason || '사유 없음'));
    const byReason = [...m.entries()];
    const count = byReason.reduce((s, x) => s + x[1], 0);
    return { count, byReason, text: count ? '미매칭 ' + count + '행 (원인별: ' + byReason.map(([k, v]) => k + ' ' + v).join(', ') + ')' : '' };
  }
  const unmatchedConfirmText = (n, what) => '미매칭 ' + n + '행이 금액에서 빠졌습니다. 그래도 ' + what + '하시겠습니까?';

  // 슬롯별 비중 합(%)이 100이 아닌 슬롯 → 합. 빈칸은 100%.
  function shareProblems(allocs) {
    const sums = new Map();
    for (const a of allocs || []) {
      const v = a.share === null || a.share === undefined || a.share === '' || !Number.isFinite(Number(a.share)) ? 1 : Number(a.share);
      sums.set(a.slotId, (sums.get(a.slotId) || 0) + v);
    }
    const out = {};
    for (const [id, s] of sums) { const p = Math.round(s * 10000) / 100; if (Math.abs(p - 100) > 0.01) out[id] = p; }
    return out;
  }
  // 비중 입력칸(%) 검사: 0~100만, 빈칸은 null
  function validShareText(text) {
    const v = parseNum(text);
    if (v === undefined) return { value: null };
    if (v < 0 || v > 100) return { error: '비중은 0~100% 사이로 넣어 주세요.' };
    return { value: shareFromPercent(v) };
  }

  // 창에 다시 들어왔을 때 오늘 날짜로 바꿀지 물을지
  function shouldOfferToday(o) {
    return !o.userChanged && o.today !== o.loadDate && o.distDate !== o.today;
  }


  // ================= 2단계: 계수·목표, 결과 파일 =================
  // 브랜드별 [광고비 일계약 열, 계수 적용 열]. 계수 화면 합계 줄과 [합계 맞추기]가 쓴다.
  const COEFF_PAIRS = [['뇌새김', 'CA', 'CB'], ['제2외국어', 'CI', 'CJ'], ['톡이즈', 'CO', 'CP']];
  const f2 = x => (Number.isFinite(x) ? x.toFixed(2) : '-');
  // 'CA 49.50 ↔ CB 49.53 (차이 +0.03)'. 차이는 b - a.
  function sumLine(la, a, lb, b) {
    const d = b - a;
    const ds = !Number.isFinite(d) ? '-' : (Math.abs(d) < 0.005 ? '+0.00' : (d > 0 ? '+' : '-') + Math.abs(d).toFixed(2));
    return la + ' ' + f2(a) + ' ↔ ' + lb + ' ' + f2(b) + ' (차이 ' + ds + ')';
  }

  // 톡이즈 갈래: 분배표에서 읽은 갈래 위에 저장해 둔 갈래를 얹는다(분배표에 있는 사람만)
  const TALKIS_CLASSES = ['fixed', 'group', 'rest'];
  function mergeTalkisClass(fromSheet, saved) {
    const out = Object.assign({}, fromSheet || {});
    for (const [id, c] of Object.entries(saved || {})) if (id in out && TALKIS_CLASSES.includes(c)) out[id] = c;
    return out;
  }

  // 계수 계산에 쓸 사람별 광고비. ② 집계에 행이 있으면 그 값(결과 파일에 들어갈 값과 같다), 없으면 null(분배표 값).
  function coeffAds(agg, persons, hasRows) {
    if (!agg || !hasRows) return null;
    return outputs.adsFromSheets(agg.sheets, persons);
  }

  // 계수 화면 한 번 계산: 합계 줄, 반올림한 센터 목표(요청 건수에 맞춤), 계수 모름 목록
  function coeffView(inp) {
    const persons = inp.persons || [];
    const res = coeff.compute(persons, { k: inp.k || null, talkisClass: inp.talkisClass || {}, ads: inp.ads || undefined, prev: inp.prev });
    // 글자는 실제 열(readSheet가 사람마다 붙인 cols, 11/30은 CB ↔ CC). 없으면 논리 열.
    const cols = (persons[0] && persons[0].cols) || {};
    const lab = c => cols[c] || c;
    const lines = COEFF_PAIRS.map(([brand, a, b]) => ({ brand, a: res.sums[a], b: res.sums[b], diff: res.sums[b] - res.sums[a], text: sumLine(lab(a), res.sums[a], lab(b), res.sums[b]) }));
    let centers = null, centerError = '';
    try { centers = coeff.roundCenters(res.centers, inp.requested); } catch (e) { centerError = e.message; }
    const unresolved = [];
    // cols: 논리 열, refs: 화면에 보일 실제 칸 주소
    res.persons.forEach((r, i) => {
      if (!r.unresolved) return;
      const pc = persons[i].cols || {};
      unresolved.push({ row: persons[i].row, id: r.id, cols: r.unresolved.slice(), refs: r.unresolved.map(c => (pc[c] || c) + persons[i].row) });
    });
    let total = null;
    if (centers) {
      total = { day: 0, prev: 0, total: 0 };
      for (const c of Object.values(centers)) { total.day += c.day; total.prev += c.prev; total.total += c.total; }
    }
    return { res, lines, centers, centerError, centerWarning: centers ? centers.warning || '' : '', total, unresolved, warnings: res.warnings.slice() };
  }

  // 등급 계수와 다른 사람: 분배표에서 읽은 개인 계수가 등급 계수표 값과 다르면 개인 계수로 남긴다.
  // 반환 {ID: {열: 계수}}. 등급 계수를 바꿔도 이 사람들은 그대로다(kOf가 personal을 먼저 본다).
  const BRAND_COL = { 뇌새김: 'CB', 제2외국어: 'CJ', 톡이즈: 'CP' };
  function personalDefaults(persons, k, talkisClass) {
    const out = {};
    const table = Object.assign({}, k, { personal: null });
    for (const p of persons || []) {
      for (const col of ['CB', 'CJ', 'CP']) {
        const own = p.k && p.k[col];
        if (typeof own !== 'number') continue;
        const g = coeff.kOf(p, col, table, talkisClass);
        if (typeof g === 'number' && Math.abs(g - own) > 1e-12) (out[p.id] = out[p.id] || {})[col] = own;
      }
    }
    return out;
  }
  // '등급 계수와 다른 사람 N명은 개인 계수 유지 (ID: 칸 값, …)'
  function personalLine(personal, persons) {
    const rowOf = new Map((persons || []).map(p => [p.id, p.row]));
    const colOf = new Map((persons || []).map(p => [p.id, p.cols || {}]));
    const ids = Object.keys(personal || {}).filter(id => Object.keys(personal[id]).length);
    if (!ids.length) return '';
    return '등급 계수와 다른 사람 ' + ids.length + '명은 개인 계수 유지 (' +
      ids.map(id => id + ': ' + Object.entries(personal[id]).map(([c, v]) => ((colOf.get(id) || {})[c] || c) + (rowOf.get(id) || '') + ' ' + v).join(', ')).join(' · ') + ')';
  }

  // [합계 맞추기]: 그 브랜드 계수표 전체에 같은 배수를 곱해 계수 열 합계를 광고비 일계약 합계에 맞춘다.
  // 계수표를 쓰지 않는 몫(홈쇼핑 CG, 계수 모름, 숫자 상수 칸, 표에 없는 묶음)은 고정 몫으로 본다. 맞출 수 없으면 null.
  const round4 = x => Math.round(x * 10000) / 10000;
  function fitBrand(persons, opts, brand) {
    const pair = COEFF_PAIRS.find(p => p[0] === brand);
    if (!pair || !opts || !opts.k || !opts.k[brand]) return null;
    const [, a, b] = pair;
    const base = { k: opts.k, talkisClass: opts.talkisClass || {}, ads: opts.ads || undefined, prev: opts.prev };
    const cur = coeff.compute(persons, base).sums;
    const col = BRAND_COL[brand];
    // 개인 계수도 같은 배수로(등급 사이·사람 사이 비율을 그대로 둔다)
    const personal = opts.k.personal || {};
    const zeroP = {}, scaledP = {};
    for (const [id, m] of Object.entries(personal)) { zeroP[id] = Object.assign({}, m); scaledP[id] = Object.assign({}, m); if (typeof m[col] === 'number') zeroP[id][col] = 0; }
    const zero = Object.assign({}, opts.k, { [brand]: {}, personal: zeroP });
    for (const g of Object.keys(opts.k[brand])) zero[brand][g] = 0;
    const fixed = coeff.compute(persons, Object.assign({}, base, { k: zero })).sums[b];
    const scale = coeff.fitScale(cur[a] - fixed, cur[b] - fixed);
    if (scale === null || !(scale > 0) || !Number.isFinite(scale)) return null;
    const table = {};
    for (const [g, v] of Object.entries(opts.k[brand])) table[g] = typeof v === 'number' ? round4(v * scale) : v;
    for (const m of Object.values(scaledP)) if (typeof m[col] === 'number') m[col] = round4(m[col] * scale);
    const next = Object.assign({}, opts.k, { [brand]: table });
    if (opts.k.personal) next.personal = scaledP;
    return { scale, k: next };
  }

  // 결과 파일 이름·경로(공용폴더 Y:\700_영업관리실 기준). 실제 00 DB_분배/2026년 파일 이름 기준.
  // 평일: DB 분배 현황표_YYYY_MM_DD_광고비_{M}월 누적.xlsx, 로우 광고비_계산양식_YYYY_MM_DD_{M}월 누적.xlsx
  //   {M}은 실제로 쓴 누적 단가의 달(그 분배에 고른 성과 글의 post.ymForPick)이고 앞 0이 없다. 분배일 달이 아니다(1/2 분배 → 12월 누적).
  // 토요일(날짜가 토요일이거나 폴더가 YYMMDD_토요): DB 분배 현황표_YYYY_MM_DD_토요_광고비.xlsx, 로우 광고비_계산양식_YYYY_MM_DD_토요.xlsx
  // o.cumYm: 누적 단가 달 'YYYY-MM'(없으면 분배일 달), o.folder: 실제로 쓸 일자 폴더 이름
  const DIST_DIR = '00_2023년 이전자료/10000_고객사업팀/00 DB_분배';
  const isSaturday = date => new Date(date + 'T00:00:00Z').getUTCDay() === 6;
  function outputPaths(distDate, o) {
    o = o || {};
    const [Y, M, D] = distDate.split('-');
    const mon = String(+M);
    const yymmdd = distDate.slice(2).replace(/-/g, '');
    const sat = isSaturday(distDate) || /_토요$/.test(o.folder || '');
    const cum = String(+String(o.cumYm || distDate).slice(5, 7)) + '월 누적';
    const day = Y + '_' + M + '_' + D;
    return {
      distDir: DIST_DIR,
      saturday: sat,
      dayFolder: o.folder || (sat ? yymmdd + '_토요' : yymmdd),
      cumLabel: sat ? '' : cum,
      statusName: sat ? 'DB 분배 현황표_' + day + '_토요_광고비.xlsx' : 'DB 분배 현황표_' + day + '_광고비_' + cum + '.xlsx',
      rawName: sat ? '로우 광고비_계산양식_' + day + '_토요.xlsx' : '로우 광고비_계산양식_' + day + '_' + cum + '.xlsx',
      templateName: '로우 광고비_계산양식_' + Y + '_' + M + '_.xlsx',
      templateRe: new RegExp('^로우 광고비_계산양식_' + Y + '_0?' + mon + '_\\.xlsx$'),
      // 월 파일 이름은 앞 0이 없다(26년_1월). 찾을 때는 '01월'도 받는다. 지난 달 파일은 '이전계약 기대값/YYYY년/' 보관 폴더에 있을 수 있다.
      prevName: '이전계약 기대값_' + Y.slice(2) + '년_' + mon + '월.xlsx',
      prevArchiveDir: ym => DIST_DIR + '/이전계약 기대값/' + ym.slice(0, 4) + '년',
      prevRe: ym => { const [y, m] = ym.split('-'); return new RegExp('^이전계약 기대값_' + y.slice(2) + '년_0?' + (+m) + '월\\.xlsx$'); },
      sheetName: M + D,
      backupDir: DIST_DIR + '/_자동백업',
    };
  }
  // 일자 폴더: 토요일은 'YYMMDD_토요'가 먼저, 평일은 'YYMMDD'가 먼저. 그다음 'YYMMDD_꼬리표' 폴더. 없으면 null(새로 만들 이름은 outputPaths.dayFolder)
  function pickDayFolder(dirNames, distDate) {
    const yymmdd = distDate.slice(2).replace(/-/g, '');
    const list = (dirNames || []).filter(n => n === yymmdd || n.startsWith(yymmdd + '_')).sort();
    const first = isSaturday(distDate) ? [yymmdd + '_토요', yymmdd] : [yymmdd];
    for (const n of first) if (list.includes(n)) return n;
    return list[0] || null;
  }

  // 쓰기 전 백업 이름(밤 작업과 같은 모양): <이름>.<YYYYMMDD-HHmmss>.xlsx, 같으면 _1, _2 …
  function backupName(fileName, now, existing) {
    const base = String(fileName).replace(/\.xlsx$/i, '');
    const stamp = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds());
    const have = new Set(existing || []);
    let name = base + '.' + stamp + '.xlsx';
    for (let n = 1; have.has(name); n++) name = base + '.' + stamp + '_' + n + '.xlsx';
    return name;
  }
  // 파일마다 최근 keep개(기본 7)만 남길 때 지울 백업 이름(오래된 것부터)
  function backupsToPrune(fileName, names, keep) {
    const base = String(fileName).replace(/\.xlsx$/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('^' + base + '\\.\\d{8}-\\d{6}(?:_\\d+)?\\.xlsx$');
    const list = (names || []).filter(n => re.test(n)).sort();
    return list.slice(0, Math.max(0, list.length - (keep == null ? 7 : keep)));
  }

  // 보고 문구에 쓸 센터 값: 계수 화면 계산(coeff)과 올린 현황표(status) 중 prefer를 먼저, 없으면 다른 쪽
  // ④ 센터 값 고르기. coeffStale이면(③ 계산이 ② 광고비·이전계약으로 새로 하지 않은 분배표 값) 계수 계산 값은 쓰지 않는다.
  function reportCenters(o) {
    const fromCoeff = o.coeffCenters && !o.coeffStale ? { src: 'coeff', centers: o.coeffCenters } : null;
    const fromStatus = o.statusCenters ? { src: 'status', centers: o.statusCenters } : null;
    if (o.prefer === 'status') return fromStatus || fromCoeff;
    return fromCoeff || fromStatus;
  }

  // ③ 계산이 오늘 ② 값으로 된 것인지: ② 광고비 행이 있고 이전계약도 ②에서 계산했어야 한다
  // 이전계약은 ② 계산 값이거나 휴일 근무(출근자 ÷ 2)여야 새 값이다
  const prevFresh = v => !!(v && v.prev && (v.prev.src === 'calc' || v.prev.src === 'holiday'));
  function coeffFresh(v) { return !!(v && v.hasRows && prevFresh(v)); }
  function coeffStaleText(v) {
    const why = [];
    if (!v.hasRows) why.push('광고비(RAW·톡이즈)');
    if (!prevFresh(v)) why.push('이전계약');
    return '③ 계산 값을 쓰려면 ②에서 먼저 계산해 주세요: ' + why.join(', ') + '. 지금 ③ 값은 분배표에 붙어 있던 지난 값이라 이 값으로는 보고 문구를 만들지 않았습니다.';
  }

  // 분배표 파일 이름의 날짜(DB 분배 현황표_YYYY_MM_DD…)가 분배일과 다르면 확인 문구. 같으면 ''.
  function planDateFromName(name) {
    const m = /(\d{4})_(\d{2})_(\d{2})/.exec(String(name || ''));
    return m ? m[1] + '-' + m[2] + '-' + m[3] : null;
  }
  function planDateWarning(name, distDate) {
    const d = planDateFromName(name);
    if (!d) return '분배표 파일 이름에서 날짜를 찾지 못했습니다(' + name + '). 분배일 ' + distDate + ' 분배표가 맞습니까?';
    if (d !== distDate) return '분배표 파일 날짜(' + d + ')가 분배일(' + distDate + ')과 다릅니다. 이 분배표로 만드시겠습니까?';
    return '';
  }

  // 결과 파일(광고비 현황표·로우 광고비)을 쓰기 전 확인을 한곳에서. o.status·o.raw: 만들 파일.
  // errors: 멈출 까닭(처음 것만 보여 줘도 된다), asks: 한 번에 물을 확인 문구. 오늘 작업은 두 파일을 한 번만 묻고 쓴다.
  function outputChecks(o) {
    const errors = [], asks = [];
    if (o.status && !o.hasPlan) errors.push('오늘 분배표를 먼저 올려 주세요.');
    if (!o.idMapCount) errors.push('ID 매핑이 없습니다. ⑤ 설정에서 만들어 주세요.');
    if (!o.hasRows) errors.push(o.status ? '②에서 RAW·톡이즈를 올려 광고비를 계산해 주세요. 광고비 시트에 넣을 값이 없습니다.' : '①에서 RAW·톡이즈를 먼저 올려 주세요.');
    if (o.status && o.hasPlan) {
      if (!o.prevCalc) errors.push('②에서 이전계약을 먼저 계산해 주세요. 기준표와 기준표 (2)에 넣을 값이 필요합니다.');
      if (!o.centers) errors.push('센터 목표를 만들지 못했습니다: ' + (o.centerError || ''));
    }
    if (o.raw && !o.connected) errors.push('공용폴더를 연결해야 로우 광고비를 만들 수 있습니다. 로우 광고비 파일에는 고객 정보가 들어 있어 내려받기로는 만들지 않습니다.');
    if (o.status) {
      if (o.planDate) asks.push(o.planDate);
      if (o.centerWarning) asks.push(o.centerWarning);
      if (o.unresolved) asks.push('계수를 알 수 없는 칸 ' + o.unresolved + '명은 분배표 수식을 그대로 둡니다.');
    }
    if (o.rawDate) asks.push(o.rawDate);
    if (o.talkisDate) asks.push(o.talkisDate);
    if (o.unmatched) asks.push('미매칭 ' + o.unmatched + '행이 금액에서 빠졌습니다.');
    if (!o.saturday && !o.cumKnown) asks.push('쓸 온마 광고비 글이 없어 누적 단가 달을 모릅니다. 파일 이름을 분배일 달(' + o.cumLabel + ')로 합니다.');
    return { errors, asks };
  }
  // 공휴일 칸: 한 줄에 'YYYY-MM-DD | 쉬는 까닭'(까닭은 없어도 됨). 날짜만 여러 개를 공백·쉼표로 이어 써도 받는다.
  // { dates:[…], notes:{날짜:까닭}, bad:[읽지 못한 줄] }
  function parseHolidays(text) {
    const dates = [], notes = {}, bad = [];
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const bar = line.indexOf('|');
      const head = (bar < 0 ? line : line.slice(0, bar)).trim(), note = bar < 0 ? '' : line.slice(bar + 1).trim();
      const ds = head.split(/[\s,]+/).filter(Boolean);
      if (!ds.length || !ds.every(d => /^\d{4}-\d{2}-\d{2}$/.test(d))) { bad.push(line); continue; }
      for (const d of ds) { if (!dates.includes(d)) dates.push(d); if (note) notes[d] = note; }
    }
    dates.sort();
    return { dates, notes, bad };
  }
  // 공휴일 API(공용 파일 {날짜: 이름}) → ⑤ 설정에 바로 넣기(2026-12-03 사용자 요청). 오늘 이후 평일만, 설정에 없는 날만.
  // { saved: 새 설정(바뀐 게 없으면 원래 객체), added: [넣은 날짜] }
  function addApiHolidays(saved, items, today) {
    const have = new Set((saved && saved.holidays) || []);
    const added = Object.keys(items || {}).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= today && !have.has(d) && ![0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay())).sort();
    if (!added.length) return { saved, added };
    const notes = Object.assign({}, (saved && saved.holidayNotes) || {});
    for (const d of added) if (items[d]) notes[d] = items[d];
    return { saved: Object.assign({}, saved, { holidays: [...have, ...added].sort(), holidayNotes: notes }), added };
  }
  const formatHolidays = (dates, notes) => (dates || []).slice().sort().map(d => (notes && notes[d] ? d + ' | ' + notes[d] : d)).join('\n');

  const outputConfirmText = asks => '결과 파일을 만들기 전에 확인해 주세요.\n\n' + asks.map(a => '· ' + a).join('\n') + '\n\n그대로 만드시겠습니까?';

  return {
    outputChecks, outputConfirmText,
    coeffFresh, coeffStaleText, planDateFromName, planDateWarning,
    newHireBlock, NEW_HIRE_REASON, COEFF_PAIRS, sumLine, TALKIS_CLASSES, personalDefaults, personalLine, mergeTalkisClass, coeffAds, coeffView, fitBrand,
    outputPaths, pickDayFolder, backupName, backupsToPrune, reportCenters, DIST_DIR,
    pickPrevDay, diffIdMap, mergeUsersIntoIdMap, idMapBanner, unmatchedSummary, unmatchedConfirmText, shareProblems, validShareText, shouldOfferToday,
    RATE_KEYS, normalizeRate, shareFromPercent, pickCum, computeChain,
    parseHolidays, formatHolidays, addApiHolidays,
    SETTINGS_DEFAULTS, stripEmpty, mergeSettings, parseNum, addDays, prevYm, inCurPrevMonth, slotId,
    slotRefOfRow, countRawBySlot, slotLabel, groupBy, RULES, ruleSummary, dateFromName, paths, pickDaily, ymd,
  };
});
