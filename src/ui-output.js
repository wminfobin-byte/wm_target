// ② 광고비·이전계약(오후 예상 포함), ④ 보고
'use strict';

// ================= ② 근태 명단 =================
function onRoster(buf, name) {
  S.roster = M.inputs.readRoster(readBook(buf));
  S.rosterName = name;
  toast('근태 명단 ' + S.roster.length + '명을 읽었습니다');
}
async function loadRosterFromFolder() {
  if (!S.fsRoot) return false;
  const ym = S.distDate.slice(0, 7);
  const names = await M.fsaccess.listFiles(S.fsRoot, U.paths.rosterDir());
  const name = names.find(n => U.paths.rosterPattern(ym).test(n));
  if (!name) return false;
  onRoster(await M.fsaccess.readFile(S.fsRoot, U.paths.rosterDir() + '/' + name), name);
  document.querySelector('#fb-roster .name').textContent = name + ' (공용폴더)';
  return true;
}

// ================= ② 오후 예상 =================
function onPlan(buf, name) {
  const wb = readBook(buf);
  const plan = M.afternoon.readPlan(wb, cfg());
  S.planWb = wb; S.planName = name; S.plan = plan; S.expectedCounts = {}; S.planBuf = buf;
  if (!plan.columns.length) toast('오후 예상 열을 찾지 못했습니다');
  checkIdMapFrom(wb);
}
function renderPlan(c) {
  if (!S.plan) { $('#planBox').innerHTML = '<p class="help">분배표를 올리지 않으면 오후 예상 없이 RAW와 톡이즈만 집계합니다.</p>'; return; }
  const plan = S.plan;
  const rows = plan.columns.map(col => {
    // 한 열을 두 상품이 나누면(12시(영, 일)) 상품마다 그 브랜드 사람 몫만(afternoon.fits), 예상 수량 칸도 상품마다(afternoon.keyOf)
    const fit = p => M.afternoon.fits(col, p), key = M.afternoon.keyOf(col);
    const colSum = plan.persons.reduce((s, p) => s + (fit(p) ? p.counts[col.col] || 0 : 0), 0);
    const people = plan.persons.filter(p => p.counts[col.col] > 0 && fit(p)).length;
    const mine = c.aftRows.filter(r => r.code === '오후예상:' + (col.tag || col.label));
    const ok = mine.filter(r => r.rule !== '미매칭');
    const tTarget = ok.reduce((s, r) => s + r.target, 0), tActual = ok.reduce((s, r) => s + r.actual, 0);
    const n = col.kind === 'slot' && S.expectedCounts[key] != null ? S.expectedCounts[key] : colSum;
    const countOf = id => (plan.persons.find(p => p.id === id) || { counts: {} }).counts[col.col] || 0;
    const assigned = ok.reduce((s, r) => s + countOf(r.consultantId), 0);
    const unitT = assigned ? tTarget / assigned : null, unitA = assigned ? tActual / assigned : null;
    const bad = mine.find(r => r.rule === '미매칭');
    const kindTxt = col.kind === 'slot' ? col.hour + '시 ' + (col.slotKind === 'sp' ? '스페셜' : '타임보드') + ' ' + col.product : '오후 일반';
    return '<tr class="' + (bad ? 'check' : '') + '"><td>' + esc(col.col) + '</td><td>' + esc(col.label) + '</td><td>' + esc(kindTxt) + '</td>' +
      '<td class="n">' + colSum + ' (' + people + '명)</td>' +
      '<td>' + (col.kind === 'slot' ? '<input type="text" class="narrow" data-expcol="' + esc(key) + '" value="' + esc(S.expectedCounts[key] != null ? S.expectedCounts[key] : '') + '" placeholder="' + colSum + '">' : '') + '</td>' +
      '<td class="n">' + won(unitT) + '</td><td class="n">' + (col.kind === 'slot' ? won(unitA) : '') + '</td><td class="n">' + won(tTarget) + '</td>' +
      '<td>' + (bad ? '<span class="tag bad">' + esc(bad.reason) + '</span>' : '') + (col.kind === 'slot' && n !== colSum ? ' <span class="tag">예상 ' + n + '건으로 계산</span>' : '') + '</td></tr>';
  });
  $('#planBox').innerHTML = (c.aftWarnings && c.aftWarnings.length ? '<div class="msg warn">' + c.aftWarnings.map(esc).join('<br>') + '</div>' : '') +
    (plan.warnings.length ? '<details open><summary>분배표 경고 ' + plan.warnings.length + '건</summary><ul>' + plan.warnings.map(w => '<li>' + esc(w) + '</li>').join('') + '</ul></details>' : '') +
    (rows.length ? table(['열', '분류명', '종류', { t: '열 합계', cls: 'n' }, '예상 수량', { t: '단가(목표)', cls: 'n' }, { t: '단가(실제)', cls: 'n' }, { t: '합계(목표)', cls: 'n' }, ''], rows) : '<div class="msg warn">오후 예상 열이 없습니다.</div>');
}

// ================= ② 광고비 집계 =================
const BUNDLES = ['일반', '제2외국어', '톡이즈', '홈쇼핑'];
function renderExport() {
  const c = compute();
  renderPlan(c);
  if (!S.idMap.length) {
    $('#exportBox').innerHTML = '<div class="msg bad">ID 매핑이 없습니다. ⑤ 설정에서 현황표를 읽어 ID 매핑을 먼저 만들어 주세요.</div>';
    $('#noIdBox').innerHTML = ''; renderPrev(); return;
  }
  const a = c.agg, b = c.aggBase;
  const card = (k, v, sub) => '<div class="card"><div class="k">' + esc(k) + '</div><div class="v">' + won(v) + '</div>' + (sub ? '<div class="k">' + sub + '</div>' : '') + '</div>';
  const aftOf = k => a.totals[k] - b.totals[k];
  const sub = k => 'RAW·톡이즈 ' + won(b.totals[k]) + ' + 오후 ' + won(aftOf(k));
  let html = (S.roster.length ? '' : '<div class="msg warn">근태 명단이 없어 현황표 기준표 그룹으로 소속을 정합니다.</div>') +
    '<div class="cards">' + card('일반', a.totals.일반, sub('일반')) + card('제2외국어 (목표)', a.totals.제2외국어목표, sub('제2외국어목표')) +
    card('제2외국어 (실제, 보고용)', a.totals.제2외국어실제, sub('제2외국어실제')) + card('톡이즈', a.totals.톡이즈, sub('톡이즈')) + '</div>';
  const off = S.newHireBlocked ? ' disabled' : '';
  html += '<div class="row">' + BUNDLES.map(k => {
    const s = a.sheets[k], n = s.filter(r => r[1]).length;
    return '<button data-copy="' + k + '"' + off + '>' + k + ' 광고비 복사 (' + n + '명)</button>';
  }).join('') + '<button class="ghost" id="btnXlsx"' + off + '>xlsx 내려받기</button></div>';
  if (S.newHireBlocked) html += '<div class="msg bad">신규 입사자 ID가 있어 광고비 복사·내려받기를 막아 두었습니다. 위 빨간 띠의 안내대로 처리해 주세요.</div>';
  // 상담원별 표: 맨 위 줄이 합계(복사 시트와 같은 값)
  {
    const nameOf = new Map(S.idMap.map(e => [e.id, e.name]));
    const per = new Map();
    for (const k of BUNDLES) for (const [id, v] of a.sheets[k]) { const o = per.get(id) || {}; o[k] = (o[k] || 0) + (Number(v) || 0); per.set(id, o); }
    const tot = {}; for (const k of BUNDLES) tot[k] = a.sheets[k].reduce((s, r) => s + (Number(r[1]) || 0), 0);
    const sumOf = o => BUNDLES.reduce((s, k) => s + (o[k] || 0), 0);
    const ppl = [...per].filter(([, o]) => sumOf(o));
    const tr = (cells, bold) => '<tr' + (bold ? ' style="font-weight:700;background:var(--pri-soft)"' : '') + '>' + cells.map((x, i) => '<td' + (i > 1 ? ' class="n"' : '') + '>' + x + '</td>').join('') + '</tr>';
    const rows = [tr(['합계', ppl.length + '명'].concat(BUNDLES.map(k => won(tot[k]))).concat([won(sumOf(tot))]), true)]
      .concat(ppl.map(([id, o]) => tr([esc(id), esc(nameOf.get(id) || '')].concat(BUNDLES.map(k => o[k] ? won(o[k]) : '')).concat([won(sumOf(o))]))));
    html += '<h4>상담원별 광고비</h4>' + table(['ID', '이름'].concat(BUNDLES.map(k => ({ t: k, cls: 'n' }))).concat([{ t: '합계', cls: 'n' }]), rows, { maxh: '50vh' });
  }
  const um = U.unmatchedSummary(c.priced, c.aftRows);
  if (um.count) html += '<div class="msg bad">' + esc(um.text) + '</div>';
  if (a.warnings.length) html += '<div class="msg warn">' + a.warnings.map(esc).join('<br>') + '</div>';
  if (!c.rows.length) html += '<div class="msg warn">①에서 RAW나 톡이즈 파일을 아직 올리지 않았습니다.</div>';
  $('#exportBox').innerHTML = html;
  // 미매칭 행이 있으면 복사·내려받기 전에 한 번 묻는다
  const okUnmatched = what => {
    if (S.newHireBlocked) { alert('신규 입사자 ID가 있어 ' + what + '를 막아 두었습니다. 위 빨간 띠를 확인해 주세요.'); return false; }
    return !um.count || confirm(U.unmatchedConfirmText(um.count, what));
  };
  $('#btnXlsx').onclick = () => { if (okUnmatched('내려받기')) downloadBlob(M.export.toXlsx(a, XLSX), '상담원별_광고비_' + S.distDate.slice(2).replace(/-/g, '') + '.xlsx'); };
  for (const btn of $$('#exportBox [data-copy]')) btn.onclick = () => { if (okUnmatched('복사')) copyText(M.export.toTsv(a.sheets[btn.dataset.copy]), btn.dataset.copy + ' 광고비'); };
  // 입력이 없을 때 0 합계로 좋은 기록을 덮어쓰지 않는다. 오후 예상 슬롯 ID는 분배표를 올렸을 때만 저장(다음 분배일의 전일 슬롯 0원 판정).
  if (c.rows.length || c.aftRows.length) {
    const rec = { totals: a.totals, totalsBase: b.totals };
    if (S.plan) rec.afternoonSlotIds = c.afternoonSlotIds;
    saveDay(rec).catch(console.error);
  }

  // 톡이즈 OB명 중 ID 매핑에 없는 이름
  const known = new Set(S.idMap.map(e => M.export.norm(e.name)));
  const miss = U.groupBy(c.priced.filter(r => r.obName && !known.has(M.export.norm(r.obName)) && r.rule !== '미매칭'), r => M.export.norm(r.obName));
  $('#noIdBox').innerHTML = miss.length
    ? '<h4>ID를 찾지 못한 톡이즈 상담원 ' + miss.length + '명</h4><p class="help">ID를 넣으면 ID 매핑에 저장됩니다.</p>' +
      table(['이름', { t: '행 수', cls: 'n' }, 'ID'], miss.map(g => '<tr><td>' + esc(g.key) + '</td><td class="n">' + g.items.length + '</td><td><input type="text" data-newid="' + esc(g.key) + '" placeholder="상담원 ID"></td></tr>'))
    : '';
  renderPrev();
}

// ================= ② 이전계약 =================
const sheetObjs = buf => { const wb = readBook(buf); return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: null }); };
// forDate: 계산을 시작할 때의 분배일. 다 읽었을 때 분배일이 바뀌었으면 결과를 버리고 false.
async function prevFromSources(dates, getDb, getCt, forDate) {
  if (dates.length < 3) throw new Error('고객관리 파일이 3일치 필요합니다. 찾은 날짜: ' + (dates.join(', ') || '없음'));
  const days = [];
  for (const d of dates) {
    const counts = M.prevcontract.countDay(sheetObjs(await getDb(d)), sheetObjs(await getCt(d)), d);
    days.push({ date: d, counts });
  }
  if (S.distDate !== forDate) return false;
  S.prev = { days };
  renderPrev();
  return true;
}
async function prevFromFolder() {
  if (!S.fsRoot) { alert('공용폴더가 연결돼 있지 않습니다. 위쪽 "공용폴더 연결"을 누르거나 파일로 계산해 주세요.'); return false; }
  const forDate = S.distDate;
  const ym = forDate.slice(0, 7);
  const names = (await M.fsaccess.listFiles(S.fsRoot, U.paths.dbDir(U.prevYm(ym)))).concat(await M.fsaccess.listFiles(S.fsRoot, U.paths.dbDir(ym)));
  const dates = M.prevcontract.pickSourceDates(names, forDate);
  $('#prevBox').innerHTML = '<p class="help">' + esc(dates.join(', ')) + ' 파일을 읽는 중…</p>';
  return prevFromSources(dates, d => M.fsaccess.readFile(S.fsRoot, U.paths.dbFile(d)), d => M.fsaccess.readFile(S.fsRoot, U.paths.ctFile(d)), forDate);
}
async function prevFromFiles() {
  const forDate = S.distDate;
  const db = {}, ct = {};
  for (const f of $('#prevDbFiles').files) { const x = U.dateFromName(f.name); if (x && x.kind === 'db') db[x.date] = f; }
  for (const f of $('#prevCtFiles').files) { const x = U.dateFromName(f.name); if (x && x.kind === 'ct') ct[x.date] = f; }
  const dates = M.prevcontract.pickSourceDates(Object.keys(db).map(d => 'WM_고객관리_' + d), forDate);
  const miss = dates.filter(d => !ct[d]);
  if (miss.length) throw new Error('신청자관리 파일이 없는 날짜: ' + miss.join(', '));
  return prevFromSources(dates, d => db[d].arrayBuffer(), d => ct[d].arrayBuffer(), forDate);
}
function requestedPrev() { const v = U.parseNum($('#prevRequested').value); return v === undefined ? cfg().requestedPrev : v; }
function renderPrev() {
  if (!$('#prevRequested').value) $('#prevRequested').placeholder = String(cfg().requestedPrev);
  if (!S.prev) { $('#prevBox').innerHTML = '<p class="help">' + (S.fsRoot ? '"공용폴더에서 계산"을 누르면 고객관리·신청자관리 최근 3일을 읽습니다.' : '공용폴더를 연결하거나 파일로 계산해 주세요.') + '</p>'; return; }
  const days = S.prev.days;
  const exp = M.prevcontract.expectation(days, requestedPrev());
  const CATS = [['뇌새김 영어', '뇌새김'], ['제2외국어', '제2외국어'], ['톡이즈', '톡이즈']];
  const W = ['10%', '20%', '30%'];
  const rows = days.map((d, i) => '<tr><td>' + esc(d.date) + ' (가중 ' + W[i] + ')</td>' + CATS.map(([c]) => {
    const x = d.counts[c]; return '<td class="n">' + x.db.toLocaleString() + ' / ' + x.day + '</td><td class="n">' + (x.db ? (x.day / x.db * 100).toFixed(2) + '%' : '-') + '</td>';
  }).join('') + '</tr>');
  rows.push('<tr class="dim"><td>기대값</td>' + CATS.map(([, k]) => '<td class="n" colspan="2">' + exp.base[k].toFixed(2) + '</td>').join('') + '</tr>');
  rows.push('<tr class="hi"><td><strong>변경 이전계약</strong></td>' + CATS.map(([, k]) => '<td class="n" colspan="2"><strong>' + exp.final[k].toFixed(2) + '</strong></td>').join('') + '</tr>');
  const unknown = U.groupBy(days.flatMap(d => d.counts.unknown), u => u.code + '\u0001' + u.productType);
  let html = table(['날짜', { t: '뇌새김 DB / 일계약', cls: 'n' }, { t: '계약률', cls: 'n' }, { t: '제2외국어 DB / 일계약', cls: 'n' }, { t: '계약률', cls: 'n' }, { t: '톡이즈 DB / 일계약', cls: 'n' }, { t: '계약률', cls: 'n' }], rows) +
    '<div class="row"><button data-prevcopy="1">세 값 복사</button><span class="help">요청 ' + requestedPrev() + '건 기준</span></div>';
  if (unknown.length) {
    html += '<details><summary>분류가 안 된 코드 ' + unknown.reduce((s, g) => s + g.items.length, 0) + '건 (뇌새김 영어로 셈)</summary>' +
      table(['매체코드', '제품(코드)타입', { t: '건수', cls: 'n' }], unknown.map(g => { const [code, type] = g.key.split('\u0001'); return '<tr><td>' + esc(code) + '</td><td>' + esc(type || '(빈칸)') + '</td><td class="n">' + g.items.length + '</td></tr>'; })) + '</details>';
  }
  $('#prevBox').innerHTML = html;
  $('#prevBox [data-prevcopy]').onclick = () => copyText(['뇌새김', '제2외국어', '톡이즈'].map(k => exp.final[k].toFixed(2)).join('\t'), '이전계약 세 값');
  saveDay({ prev: { dates: days.map(d => d.date), requested: requestedPrev(), final: exp.final } }).catch(console.error);
}

RENDER.export = renderExport;
UI_INIT.push(() => {
  fileBox('fb-roster', { label: '근태 명단 (WM_근태보고_그룹_YYYYMM.xls)', kind: null, accept: '.xls,.xlsx', onLoad: onRoster });
  fileBox('fb-plan', { label: '오늘 분배표 (예상)', kind: 'plan', accept: '.xlsx', prefer: /광고비/, onLoad: onPlan });
  $('#planBox').addEventListener('change', ev => {
    const col = ev.target.dataset && ev.target.dataset.expcol; if (!col) return;
    const v = U.parseNum(ev.target.value);
    if (v === undefined) delete S.expectedCounts[col]; else S.expectedCounts[col] = v;
    renderExport();
  });
  $('#noIdBox').addEventListener('change', async ev => {
    const n = ev.target.dataset && ev.target.dataset.newid; if (!n || !ev.target.value.trim()) return;
    await addIdEntry(n, ev.target.value, '톡이즈'); renderExport();
  });
  $('#prevRequested').addEventListener('change', renderPrev);
  $('#btnPrevFolder').onclick = () => prevFromFolder().catch(e => { $('#prevBox').innerHTML = errBox(e); });
  $('#btnPrevFiles').onclick = () => prevFromFiles().catch(e => { $('#prevBox').innerHTML = errBox(e); });
});

// ================= ④ 보고 =================
function onStatus(buf, name) {
  S.reportSrc = 'status'; // 방금 올린 현황표 값을 먼저 쓴다
  S.status = null; S.statusError = ''; S.statusWb = null; S.statusName = name;
  try {
    const wb = readBook(buf);
    S.statusWb = wb;
    checkIdMapFrom(wb);
    const st = M.reports.readStatus(wb);
    if (st.missing.length) S.statusError = '현황표에서 센터를 찾지 못했습니다: ' + st.missing.join(', ') + '. 기준표 I열 센터 이름을 확인해 주세요.';
    else S.status = st;
  } catch (e) { S.statusError = e.message; }
}
let slotLabelTouched = false;
function afternoonSlots() {
  const cut = cfg().afternoonCutoffHour;
  return S.slots.filter(s => s.date === S.distDate && +s.hour >= cut);
}
function productsOfSlot(s) {
  const id = slotKey(s);
  const prods = S.allocs.filter(a => a.slotId === id).map(a => a.product);
  if (!prods.length && S.plan) for (const col of S.plan.columns) if (col.kind === 'slot' && col.hour === +s.hour && col.slotKind === s.kind) prods.push(col.product);
  return prods;
}
// 브랜드별 오후 슬롯 이름: 고른 슬롯의 상품을 브랜드로 나눠(tw 영어 → 뇌새김, 일본어 등 언어 → 제2외국어, talkis → 톡이즈) 그 브랜드 상품만 붙인다
function slotLabelsByBrand() {
  const labels = cfg().productLabels, out = {};
  const brandOfProduct = p => (/talkis/i.test(p) ? '톡이즈' : M.naver.isLangProduct(p) ? '제2외국어' : '뇌새김');
  for (const el of $$('#slotLabelBox [data-lbl]:checked')) {
    const s = S.slots.find(x => slotKey(x) === el.dataset.lbl);
    if (!s) continue;
    const by = {};
    for (const p of productsOfSlot(s)) { const b = brandOfProduct(p); (by[b] = by[b] || []).push(p); }
    for (const [b, ps] of Object.entries(by)) out[b] = (out[b] ? out[b] + ', ' : '') + U.slotLabel(s, ps, labels);
  }
  return out;
}
function computeSlotLabel() {
  const labels = cfg().productLabels;
  return $$('#slotLabelBox [data-lbl]:checked').map(el => {
    const s = S.slots.find(x => slotKey(x) === el.dataset.lbl);
    return s ? U.slotLabel(s, productsOfSlot(s), labels) : '';
  }).filter(Boolean).join(', ');
}
// ④ 광고비 칸 ↔ 집계 합계 키
const AD_FIELDS = [['adNoe', '일반'], ['adLang', '제2외국어실제'], ['adTalkis', '톡이즈']];
// 최신 계산으로 칸을 채운다(사람이 고친 칸은 그대로). 계산할 입력이 없으면 저장된 그날 합계.
async function fillAds(force) {
  const has = S.idMap.length && (priceInputRows().length || S.plan);
  const c = has ? compute() : null;
  let totals = c && c.agg ? c.agg.totals : null;
  if (!totals) { const day = await M.store.get('days', S.distDate); totals = day && day.totals ? day.totals : null; }
  for (const [id, k] of AD_FIELDS) {
    if (!force && S.adTouched[id]) continue;
    $('#' + id).value = totals && totals[k] != null ? Math.round(totals[k]) : '';
  }
  if (force) S.adTouched = {};
  // 미매칭 행 수(오후 예상 포함)
  const um = c ? U.unmatchedSummary(c.priced, c.aftRows) : { count: 0 };
  $('#adUnmatched').innerHTML = um.count ? '<div class="msg bad">' + esc(um.text) + ' — 이 행들은 광고비에 들어가지 않았습니다.</div>' : '';
  return !!totals;
}
// 오후 추가 분배 보고: 회차 고르기(2026-12-09 사용자 요청, CMS 분배방 만들기처럼).
//  회차 = 오전 일반 뒤 'N시(영)'·'오후 일반'·'오후 2차'·'오후 추가'(또는 '타임보드 + 하나') 칸. 분배표에 미리 적어 둔 뒤 회차가 있어
//  저절로 고르지 않는다: 값 있는 회차가 하나뿐일 때만 그걸 쓰고, 둘 이상이면 사용자가 고른다(분배일·파일이 바뀌면 다시 고름)
const pmPickKey = () => S.distDate + '|' + (S.statusName || S.planName || '');
// 분배 현황 보고 하나로(2026-12-09 사용자 요청): 회차 단추 = 오전 일반 + 뒤 회차들.
//  오전 일반 → 왼쪽 오전 분배 현황 보고(재보고 없음), 뒤 회차 → 왼쪽 그 회차 추가 분배 보고, 오른쪽 오전부터 그 회차까지 재보고
//  저절로 고르기: 뒤 회차 값이 없으면 오전 일반, 하나뿐이면 그 회차, 둘 이상이면 사용자가 고른다
function distView(ro) {
  const base = M.reports.afternoonReports(ro);
  const later = base ? base.list : [];
  const rounds = [{ i: 0, title: '오전 일반', total: M.reports.morningTotal(ro.persons) }].concat(later.map(x => ({ i: x.i, title: x.title, total: x.total })));
  const filled = later.filter(x => x.total > 0);
  let upto = S.pmPick && S.pmPick.key === pmPickKey() ? S.pmPick.upto : (!filled.length ? 0 : filled.length === 1 ? filled[0].i : null);
  if (upto != null && upto > 0 && !filled.some(x => x.i === upto)) upto = null;
  const v = { rounds, upto, left: null, right: null };
  if (upto === 0) v.left = { sub: '오전 일반', text: M.reports.distributionReport(ro) };
  else if (upto != null) {
    const pm = M.reports.afternoonReports(Object.assign({}, ro, { upto }));
    const it = pm.list.find(x => x.i === upto);
    v.left = { sub: it.name, text: it.text };
    v.right = { sub: '오전 일반 + ' + pm.list.slice(0, upto).map(x => x.name).join(' + '), text: pm.recap };
  }
  return v;
}
// prefix: ④는 'out', 오늘 작업은 'tOut'. issues = 보고 이름 경고 같은 빨간 글
function distHtml(v, prefix, issues) {
  if (!v) return '';
  const btns = '<div class="pm-rounds"><span class="pm-rq">보고할 회차</span>' + v.rounds.map(x =>
    '<button class="pm-round' + (x.i === v.upto ? ' on' : '') + '" data-pmround="' + x.i + '"' + (x.total > 0 ? '' : ' disabled title="이 회차는 아직 분배 값이 없습니다"') + '>' +
    esc(x.title) + ' <span>' + x.total.toLocaleString('ko-KR') + '개</span></button>').join('') + '</div>';
  if (!v.left) return btns + (issues || '') + '<p class="help">방금 분배한 회차를 골라 주세요. 오전 일반이면 오전 분배 현황 보고, 그 뒤 회차면 그 회차 추가 분배 보고가 나오고 오른쪽에 오전부터 그 회차까지 더한 재보고가 나옵니다.</p>';
  const sub = t => ' <span class="help" style="font-weight:400">' + esc(t) + '</span>';
  const left = '<div><h4>분배 현황 보고' + sub(v.left.sub) + '</h4>' + (issues || '') + outBox(prefix + 'Dist', v.left.text, '분배 현황 보고', '분배 현황 보고 · ' + v.left.sub) + '</div>';
  const right = v.right
    ? '<div><h4>분배 현황 재보고' + sub(v.right.sub) + '</h4>' + outBox(prefix + 'Recap', v.right.text, '분배 현황 재보고', '분배 현황 재보고 · ' + v.right.sub) + '</div>'
    : '<div><h4>분배 현황 재보고</h4><p class="help">오전 일반은 재보고가 없습니다. 뒤 회차를 고르면 여기에 나옵니다.</p></div>';
  return btns + '<div class="rep-pair">' + left + right + '</div>';
}
// [발송](2026-12-09): 분배 현황 보고·재보고만 메터모스트 [WM]센터 영업 논의 채널로 보낸다(목표 보고는 5단계 [공유]가 보냄, 현황판 목표는 CMS 칸).
// sendName = 확인 창·상태 글 이름(회차까지 붙여 회차마다 상태가 따로). 상태 글은 다시 그려도 남게 S.sendSt에
const sendStHtml = key => { const st = (S.sendSt || {})[key]; return '<span class="help send-st' + (st && st.cls ? ' ' + st.cls : '') + '" data-sendst="' + esc(key) + '">' + (st ? esc(st.text) : '') + '</span>'; };
const outBox = (id, text, what, sendName) => '<textarea class="out" readonly id="' + id + '">' + esc(text) + '</textarea><div class="row"><button data-copyout="' + id + '" data-what="' + esc(what) + '">' + esc(what) + ' 복사</button>' +
  (sendName ? '<button class="send" data-sendout="' + id + '" data-what="' + esc(sendName) + '">발송</button>' + sendStHtml(sendName) : '') + '</div>';

async function renderReport() {
  // 슬롯 이름 후보: 분배일 슬롯 중 오후 예상 시작 시각 이후
  const cands = afternoonSlots();
  const prevChecked = new Set($$('#slotLabelBox [data-lbl]:checked').map(el => el.dataset.lbl));
  // 처음 보이는 후보는 기본으로 체크하고, 한 번 보인 후보는 사람이 고른 상태를 유지한다
  const seen = S.labelSeen || (S.labelSeen = new Set());
  $('#slotLabelBox').innerHTML = cands.length
    ? '<div class="row">' + cands.map(s => {
      const id = slotKey(s);
      const on = !seen.has(id) || prevChecked.has(id);
      seen.add(id);
      return '<label><input type="checkbox" data-lbl="' + esc(id) + '"' + (on ? ' checked' : '') + '> ' + esc(U.slotLabel(s, productsOfSlot(s), cfg().productLabels)) + '</label>';
    }).join('') + '</div>'
    : '<p class="help">' + esc(S.distDate) + ' ' + cfg().afternoonCutoffHour + '시 이후 슬롯이 없습니다. 필요하면 이름을 직접 넣어 주세요.</p>';
  if (!slotLabelTouched) $('#slotLabel').value = computeSlotLabel();
  await fillAds(false);

  // 센터 값: ③ 계수·목표 계산(기본) 또는 올린 현황표
  let coeffV = null;
  try { coeffV = coeffNow(); } catch (e) { console.error(e); }
  const coeffCenters = coeffV && coeffV.centers ? coeffV.res.centers : null;
  // ③ 계산이 ② 광고비·이전계약으로 새로 한 값이 아니면(분배표에 붙어 있던 지난 값) 그 값은 쓰지 않는다
  const coeffStale = !!coeffCenters && !U.coeffFresh(coeffV);
  const staleMsg = coeffStale ? '<div class="msg warn">' + esc(U.coeffStaleText(coeffV)) + '</div>' : '';
  const pick = U.reportCenters({ coeffCenters, coeffStale, statusCenters: S.status ? S.status.centers : null, prefer: S.reportSrc });
  const clearOut = () => { S.distView = null; $('#targetBox').innerHTML = $('#boardBox').innerHTML = $('#distBox').innerHTML = $('#groupBox').innerHTML = ''; };
  if (!pick) {
    $('#statusMsg').innerHTML = (S.statusError ? errBox(S.statusError + ' 보고 문구를 만들지 않았습니다.') : '') +
      (staleMsg || (S.statusError ? '' : '<p class="help">③ 계수·목표에서 분배표를 올리거나 현황표를 올리면 보고 문구가 나옵니다.</p>'));
    clearOut();
    return;
  }
  // 분배 현황(사람별 배분)은 현황표가 있으면 현황표, 없으면 분배표에서 읽는다
  let persons = S.status ? S.status.persons : null;
  if (!persons && S.planWb) { try { persons = M.reports.readStatus(S.planWb).persons; } catch (e) { persons = null; } }
  const both = coeffCenters && !coeffStale && S.status;
  $('#statusMsg').innerHTML = '<div class="msg ok">' + (pick.src === 'coeff' ? '센터 값: ③ 계수·목표 계산 (' + esc(S.planName) + ')' : '센터 값: 올린 현황표 ' + esc(S.statusName)) + '</div>' +
    (both ? '<div class="row"><label><input type="radio" name="reportSrc" value="coeff"' + (pick.src === 'coeff' ? ' checked' : '') + '> ③ 계산 값으로</label><label><input type="radio" name="reportSrc" value="status"' + (pick.src === 'status' ? ' checked' : '') + '> 올린 현황표 값으로</label></div>' : '') +
    (S.statusError ? '<div class="msg warn">' + esc(S.statusError) + '</div>' : '') +
    (S.status && S.status.warnings && S.status.warnings.length ? '<div class="msg warn">' + S.status.warnings.map(esc).join('<br>') + '</div>' : '') + staleMsg.replace('이 값으로는 보고 문구를 만들지 않았습니다.', '올린 현황표 값으로 만들었습니다.');
  if (S.newHireBlocked) {
    $('#statusMsg').innerHTML += '<div class="msg bad">신규 입사자 ID가 있어 보고 문구를 만들지 않았습니다. 위 빨간 띠의 안내대로 처리한 뒤 다시 봐 주세요.</div>';
    clearOut();
    return;
  }
  const ads = { 뇌새김: U.parseNum($('#adNoe').value) || 0, 제2외국어: U.parseNum($('#adLang').value) || 0, 톡이즈: U.parseNum($('#adTalkis').value) || 0 };
  const slotLabel = $('#slotLabel').value.trim();
  // 올린 현황표 값은 사람이 적은 센터 목표라 요청 건수에 맞추지 않고 그대로 쓴다
  const req = pick.src === 'status' ? undefined : prevTarget();
  try {
    const rw = M.reports.roundCenters(pick.centers, req).warning;
    $('#targetBox').innerHTML = (rw ? '<div class="msg warn">' + esc(rw) + '</div>' : '') + outBox('outTarget', M.reports.targetReport({ centers: pick.centers, ads, slotLabel, requested: req }), '목표 보고');
    $('#boardBox').innerHTML = outBox('outBoard', M.reports.boardBlock(pick.centers, req), '현황판 목표');
  } catch (e) { $('#targetBox').innerHTML = errBox(e); $('#boardBox').innerHTML = ''; }
  if (!persons) {
    S.distView = null;
    $('#distBox').innerHTML = '<p class="help">분배 현황 보고는 분배표나 현황표의 사람별 배분이 있어야 만듭니다.</p>'; $('#groupBox').innerHTML = '';
  } else {
    M.reports.setGroups(S.saved.reportGroups); // ⑤ 설정 추가 보고 그룹
    const ro = { persons, names: S.saved.reportNames || [], distDate: S.distDate, slotLabel, slotLabels: slotLabelsByBrand() };
    const issues = M.reports.reportIssues(ro);
    S.distIssues = issues.length ? '<div class="msg bad">' + issues.map(esc).join('<br>') + '</div>' : '';
    S.distView = distView(ro);
    $('#distBox').innerHTML = distHtml(S.distView, 'out', S.distIssues);
    const gs = M.reports.groupSummary(persons);
    const sum = a => (a || []).reduce((s, x) => s + x, 0);
    $('#groupBox').innerHTML = '<h4>그룹별 대표 배분</h4>' + table(['그룹', '브랜드', { t: '대표 오전', cls: 'n' }, { t: '대표 오후', cls: 'n' }, { t: '대표와 다른 사람', cls: 'n' }],
      gs.map(g => '<tr class="' + (g.outliers ? 'check' : '') + '"><td>' + esc(g.label) + '</td><td>' + esc(g.brand) + '</td><td class="n">' + sum(g.rep) + '</td><td class="n">' + sum(g.repPm) + '</td><td class="n">' + (g.outliers ? g.outliers + '명' : '-') + '</td></tr>')) +
      '<p class="help">대표와 다른 사람은 반차 등으로 배분이 다른 상담원입니다. 보고에는 대표값을 쓰고, 뇌새김 영어·톡이즈 오후 줄만 오후 DB를 받은 사람들의 평균(반올림)을 씁니다.</p>';
  }
  saveDay({ slotLabel }).catch(console.error);
}
RENDER.report = () => { renderReport().catch(e => { console.error(e); toast(e.message); }); };
UI_INIT.push(() => {
  fileBox('fb-status', { label: '현황표 (DB 분배 현황표_*_광고비_*.xlsx)', kind: 'status', accept: '.xlsx', onLoad: onStatus });
  $('#slotLabelBox').addEventListener('change', () => { slotLabelTouched = false; $('#slotLabel').value = computeSlotLabel(); RENDER.report(); });
  $('#slotLabel').addEventListener('input', () => { slotLabelTouched = true; });
  $('#slotLabel').addEventListener('change', RENDER.report);
  for (const [id] of AD_FIELDS) $('#' + id).addEventListener('input', () => { S.adTouched[id] = true; });
  for (const id of ['#adNoe', '#adLang', '#adTalkis']) $(id).addEventListener('change', RENDER.report);
  UI_DATE_RESET.push(() => { slotLabelTouched = false; $('#slotLabel').value = ''; $('#adUnmatched').innerHTML = ''; });
  $('#statusMsg').addEventListener('change', ev => { if (ev.target.name === 'reportSrc') { S.reportSrc = ev.target.value; RENDER.report(); } });
  $('#btnAdFromExport').onclick = async () => { if (!(await fillAds(true))) alert('②에서 광고비를 아직 계산하지 않았습니다.'); RENDER.report(); };
  document.getElementById('tab-report').addEventListener('click', ev => {
    const rb = ev.target.closest && ev.target.closest('[data-pmround]');
    if (rb) { S.pmPick = { key: pmPickKey(), upto: +rb.dataset.pmround }; RENDER.report(); return; }
    const so = ev.target.dataset && ev.target.dataset.sendout;
    if (so) { sendReport(ev.target.dataset.what, document.getElementById(so).value); return; }
    const id = ev.target.dataset && ev.target.dataset.copyout; if (!id) return;
    copyText(document.getElementById(id).value, ev.target.dataset.what);
  });
});
