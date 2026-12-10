// ③ 계수·목표: 등급 계수 조정, 합계 맞추기, 센터 목표, 결과 파일 만들기(광고비 현황표·로우 광고비·이전계약 시트)
// 개인정보: RAW·톡이즈 행의 `_src`(고객 열)는 로우 광고비 파일을 만들 때만 메모리에서 넘긴다.
// 저장(IDB·localStorage)하지 않고, 화면·로그에는 건수·ID·칸 주소만 쓴다. 저장하는 것은 톡이즈 갈래(상담원 ID → 갈래)뿐이다.
'use strict';

const K_LABELS = {
  뇌새김: { A: 'A등급', B: 'B등급', C: 'C등급', D: 'D등급', H: 'H' },
  제2외국어: { 제2외국어1: '상위', 제2외국어2: '중위', 제2외국어3: '하위', 제2외국어4: '점프업' },
  톡이즈: { fixed: '고정 인원', group: '그룹', rest: '나머지' },
};
const BRAND_NAMES = { 뇌새김: '뇌새김', 제2외국어: '제2외국어', 톡이즈: '톡이즈' };
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const cloneK = k => JSON.parse(JSON.stringify(k));
// 개인 계수 한 칸 지우기(등급 값으로 맞추기)
function dropPersonal(personal, id, col) {
  const m = personal && personal[id];
  if (!m || m[col] == null) return false;
  const rest = Object.assign({}, m); rest[col] = undefined;
  const keep = Object.entries(rest).filter(([, v]) => v != null);
  if (keep.length) personal[id] = Object.fromEntries(keep); else personal[id] = undefined;
  for (const k of Object.keys(personal)) if (personal[k] === undefined) Reflect.deleteProperty(personal, k);
  return true;
}
const kText = v => (typeof v === 'number' ? String(+v.toFixed(4)) : '');

// 분배표가 바뀌었으면 기준표를 다시 읽고 계수 기본값을 채운다
function coeffSheet() {
  if (!S.planWb) { S.coeffSheet = null; S.coeffFor = null; return null; }
  if (S.coeffFor !== S.planWb) {
    S.coeffFor = S.planWb; S.coeffError = '';
    try { S.coeffSheet = M.coeff.readSheet(S.planWb); }
    catch (e) { S.coeffSheet = null; S.coeffError = e.message; return null; }
    const d = M.coeff.groupDefaults(S.coeffSheet.persons);
    S.coeffSheetClass = d.talkisClass;
    S.talkisClass = U.mergeTalkisClass(d.talkisClass, S.savedTalkisClass);
    // 등급 계수와 다른 사람은 개인 계수를 그대로 둔다. 톡이즈 갈래를 따로 골라 둔 사람은 그 갈래 계수를 따른다.
    const personal = U.personalDefaults(S.coeffSheet.persons, d, d.talkisClass);
    for (const id of Object.keys(personal)) if (S.talkisClass[id] !== d.talkisClass[id]) dropPersonal(personal, id, 'CP');
    S.coeffK = { 뇌새김: d.뇌새김, 제2외국어: d.제2외국어, 톡이즈: d.톡이즈, personal };
    S.coeffKDefault = cloneK(S.coeffK);
  }
  return S.coeffSheet;
}

// 휴일 근무(2026-12-01 사용자 규칙): 이전계약 = 브랜드마다 출근자 수 ÷ 2. 분배일이 토·일·⑤ 공휴일이면 저절로 켜지고,
// 오늘 작업의 칸으로 날마다 바꿀 수 있다(settings 'holidayWork' = {날짜: true|false}, 저절로 정한 값과 같으면 지운다).
function holidayAuto() { return !!S.distDate && M.booking.isWeekend(S.distDate, cfg().holidays); }
function holidayNow() { const o = S.holidayWork && S.holidayWork[S.distDate]; return typeof o === 'boolean' ? o : holidayAuto(); }
async function setHoliday(on) {
  S.holidayWork = Object.assign({}, S.holidayWork);
  if (on === holidayAuto()) delete S.holidayWork[S.distDate]; else S.holidayWork[S.distDate] = on;
  try { await M.store.put('settings', { key: 'holidayWork', map: S.holidayWork }); } catch (e) { console.error(e); }
  rerender();
}
function holidayPrevNow() { const sh = coeffSheet(); return sh ? M.coeff.holidayPrev(sh.persons) : null; }
// 센터 목표에서 맞출 이전계약 합: 휴일 근무면 출근자 ÷ 2 합(반올림), 아니면 요청 건수(60)
function prevTarget() {
  if (holidayNow()) { const h = holidayPrevNow(); if (h) return Math.round(h.total); }
  return requestedPrev();
}
const holidayText = h => '뇌새김 ' + h.counts.뇌새김 + '명 · 제2외국어 ' + h.counts.제2외국어 + '명 · 톡이즈 ' + h.counts.톡이즈 + '명 ÷ 2';

// 이전계약: 휴일 근무면 출근자 ÷ 2, ② 계산이 있으면 그 값(변경·원래), 없으면 분배표 이전계약 칸
function coeffPrev() {
  if (holidayNow()) { const h = holidayPrevNow(); if (h) return { src: 'holiday', exp: { final: h.final, base: null }, counts: h.counts }; }
  if (S.prev) return { src: 'calc', exp: M.prevcontract.expectation(S.prev.days, requestedPrev()) };
  const t = S.coeffSheet ? S.coeffSheet.prevTotals : { BY104: 0, CK104: 0, CT104: 0 };
  return { src: 'sheet', exp: { final: { 뇌새김: t.BY104, 제2외국어: t.CK104, 톡이즈: t.CT104 }, base: null } };
}

// 한 번 계산(보고 탭도 부른다). 분배표가 없으면 null.
function coeffNow() {
  const sh = coeffSheet();
  if (!sh) return null;
  let c = null;
  if (S.idMap.length) { try { c = compute(); } catch (e) { console.error(e && e.message); } }
  const hasRows = !!(c && (c.rows.length || c.aftRows.length));
  const ads = U.coeffAds(c && c.agg, sh.persons, hasRows);
  const prev = coeffPrev();
  const view = U.coeffView({ persons: sh.persons, k: S.coeffK, talkisClass: S.talkisClass, ads, prev: prev.exp.final, requested: prevTarget() });
  return Object.assign(view, { calc: c, hasRows, ads, prev });
}

function renderCoeff() {
  const nm = document.querySelector('#fb-coeffplan .name');
  if (nm && nm.textContent !== '읽는 중…') nm.textContent = S.planName || '';
  $('#fileFallback').style.display = S.fsRoot ? 'none' : '';
  const sh = coeffSheet();
  if (!sh) {
    $('#coeffSource').innerHTML = S.coeffError ? errBox('분배표 기준표를 읽지 못했습니다: ' + S.coeffError) : '<p class="help">오늘 분배표를 올리면 계수와 센터 목표가 나옵니다.</p>';
    for (const id of ['#coeffInputs', '#talkisClassBox', '#coeffCenters', '#coeffWarnings']) $(id).innerHTML = '';
    return;
  }
  renderCoeffInputs();
  renderTalkisClass();
  renderCoeffResults();
}

function renderCoeffInputs() {
  const k = S.coeffK;
  $('#coeffInputs').innerHTML = ['뇌새김', '제2외국어', '톡이즈'].map(brand =>
    '<div class="box"><div class="kgrid"><strong>' + esc(BRAND_NAMES[brand]) + '</strong>' +
    Object.keys(K_LABELS[brand]).map(g => '<label>' + esc(K_LABELS[brand][g]) + ' <input type="text" data-k="' + brand + '|' + esc(g) + '" value="' + esc(kText(k[brand][g])) + '"></label>').join('') +
    '</div><div class="row"><span class="sumline" data-sum="' + brand + '"></span>' +
    '<span class="help" data-fitmsg="' + brand + '"></span></div></div>').join('') +
    '<div id="personalBox"></div>' +
    '<div class="row"><button id="btnFitAll" data-fit="all">세 브랜드 합계 한꺼번에 맞추기</button>' +
    '<button class="ghost small" id="btnKReset">분배표 계수로 되돌리기</button></div>';
  renderPersonal();
}
// 등급 계수와 다른 사람(개인 계수 유지) 줄과 사람별 [등급 값으로 맞추기]
function renderPersonal() {
  const personal = S.coeffK.personal || {};
  const line = U.personalLine(personal, S.coeffSheet.persons);
  if (!line) { $('#personalBox').innerHTML = ''; return; }
  const rowOf = new Map(S.coeffSheet.persons.map(p => [p.id, p.row]));
  const nameOf = id => { const e = S.idMap.find(x => x.id === id); return e ? e.name : ''; };
  const rows = [];
  for (const [id, m] of Object.entries(personal)) for (const [col, v] of Object.entries(m)) {
    rows.push('<tr><td>' + esc(id) + '</td><td>' + esc(nameOf(id)) + '</td><td>' + esc(col + rowOf.get(id)) + '</td><td class="n">' + esc(v) + '</td><td><button class="ghost small" data-unpersonal="' + esc(id + '|' + col) + '">등급 값으로 맞추기</button></td></tr>');
  }
  $('#personalBox').innerHTML = '<div class="msg warn">' + esc(line) + '</div>' + table(['ID', '이름', '칸', { t: '개인 계수', cls: 'n' }, ''], rows);
}

function renderTalkisClass() {
  const sh = S.coeffSheet;
  const people = sh.persons.filter(p => p.group === '톡이즈');
  if (!people.length) { $('#talkisClassBox').innerHTML = '<p class="help">분배표에 톡이즈 상담원이 없습니다.</p>'; return; }
  const nameOf = id => { const e = S.idMap.find(x => x.id === id); return e ? e.name : ''; };
  const rows = people.map(p => '<tr><td>' + esc(p.id) + '</td><td>' + esc(nameOf(p.id)) + '</td><td>' + esc(p.center) + '</td><td><select data-tcls="' + esc(p.id) + '">' +
    U.TALKIS_CLASSES.map(c => '<option value="' + c + '"' + (S.talkisClass[p.id] === c ? ' selected' : '') + '>' + esc(K_LABELS.톡이즈[c]) + '</option>').join('') + '</select></td></tr>');
  $('#talkisClassBox').innerHTML = table(['ID', '이름', '센터', '갈래'], rows, { maxh: '50vh' });
}

function renderCoeffResults() {
  const v = coeffNow();
  if (!v) return;
  S.coeffLast = v;
  const src = [];
  src.push('<span class="tag ok">' + esc(S.planName) + '</span>');
  src.push(v.hasRows ? '<span class="tag">광고비: ② 계산 값</span>' : '<span class="tag warn">광고비: 분배표에 붙어 있던 값(②에서 RAW·톡이즈를 올리면 그 값으로 바뀝니다)</span>');
  src.push(v.prev.src === 'holiday' ? '<span class="tag warn">이전계약: 휴일 근무 (' + esc(holidayText(v.prev)) + ')</span>' : v.prev.src === 'calc' ? '<span class="tag">이전계약: ② 계산 (요청 ' + esc(requestedPrev()) + '건)</span>' : '<span class="tag warn">이전계약: 분배표 칸 값(②에서 이전계약을 계산하면 그 값으로 바뀝니다)</span>');
  $('#coeffSource').innerHTML = '<div class="row">' + src.join(' ') + '</div>';
  for (const l of v.lines) {
    const el = document.querySelector('[data-sum="' + l.brand + '"]');
    if (el) { el.textContent = l.text; el.classList.toggle('off', Math.abs(l.diff) >= 0.5); }
  }
  // 센터 목표
  if (v.centers) {
    const order = ['대전', '유성', '당산', '강동', '송내', '인천'];
    const brandOf = n => (['대전', '유성'].includes(n) ? '뇌새김' : ['당산', '강동'].includes(n) ? '제2외국어' : '톡이즈');
    const f2 = x => (Number.isFinite(x) ? x.toFixed(2) : '-');
    const rows = order.map(n => '<tr><td>' + esc(brandOf(n)) + '</td><td>' + esc(n) + '</td><td class="n">' + f2(v.res.centers[n].day) + '</td><td class="n"><strong>' + v.centers[n].day + '</strong></td>' +
      '<td class="n">' + f2(v.res.centers[n].prev) + '</td><td class="n"><strong>' + v.centers[n].prev + '</strong></td><td class="n"><strong>' + v.centers[n].total + '</strong></td></tr>');
    rows.push('<tr class="hi"><td colspan="2"><strong>합계</strong></td><td></td><td class="n"><strong>' + v.total.day + '</strong></td><td></td><td class="n"><strong>' + v.total.prev + '</strong></td><td class="n"><strong>' + v.total.total + '</strong></td></tr>');
    $('#coeffCenters').innerHTML = table(['브랜드', '센터', { t: '일계약(계산)', cls: 'n' }, { t: '일계약', cls: 'n' }, { t: '이전계약(계산)', cls: 'n' }, { t: '이전계약', cls: 'n' }, { t: '목표', cls: 'n' }], rows) +
      '<p class="help">목표(실계약)는 센터마다 일계약+이전계약 계산값의 합을 반올림한 값입니다. 이전계약은 반올림한 합이 ' + (v.prev.src === 'holiday' ? '휴일 근무 출근자 ÷ 2 합 ' : '요청 ') + esc(prevTarget()) + '건이 되도록 무조건 맞추고(넘치면 소수가 작은 센터에서 1 빼고, 모자라면 소수가 큰 센터에 1 더함), 일계약 = 목표 − 이전계약입니다.</p>' +
      (v.centerWarning ? '<div class="msg warn">' + esc(v.centerWarning) + '</div>' : '');
  } else $('#coeffCenters').innerHTML = errBox('센터 목표를 만들지 못했습니다: ' + v.centerError);
  // 경고: 기준표 읽기, 계수 모름
  const warn = (S.coeffSheet.warnings || []).slice();
  for (const w of v.warnings) if (!warn.includes(w)) warn.push(w);
  let html = '';
  if (v.unresolved.length) html += '<div class="msg bad">계수를 알 수 없는 칸 ' + v.unresolved.reduce((s, u) => s + u.cols.length, 0) + '개: ' +
    v.unresolved.map(u => esc(u.id) + '(' + (u.refs || u.cols.map(c => c + u.row)).map(esc).join(', ') + ')').join(', ') + '. 이 칸은 분배표 값을 그대로 쓰고, 결과 파일에서도 수식을 바꾸지 않습니다.</div>';
  const zr = S.coeffSheet.zeroed || [];
  if (zr.length) html += '<div class="msg ok">오늘 일하지 않는 ' + zr.length + '명은 이전계약 비율을 0으로 계산하고 결과 파일에도 0으로 적습니다: ' +
    zr.map(z => esc(z.id) + '(' + esc(z.att) + ', ' + z.refs.map(esc).join('·') + ')').join(', ') + '</div>';
  const ba = S.coeffSheet.blankAtt || [];
  if (ba.length) html += '<div class="msg warn">근태(G열)가 빈칸인 ' + ba.length + '명은 이전계약 비율·비중을 그대로 썼습니다: ' + ba.map(esc).join(', ') +
    '. 오늘 쉬는 사람이면 분배표 근태를 채우거나 비율을 0으로 바꾼 뒤 다시 올려 주세요.</div>';
  if (warn.length) html += '<details' + (v.unresolved.length ? '' : ' open') + '><summary>분배표 경고 ' + warn.length + '건</summary><ul>' + warn.map(w => '<li>' + esc(w) + '</li>').join('') + '</ul></details>';
  $('#coeffWarnings').innerHTML = html;
}

function onKInput(ev) {
  const key = ev.target.dataset && ev.target.dataset.k;
  if (!key) return;
  const [brand, g] = key.split('|');
  const v = U.parseNum(ev.target.value);
  S.coeffK[brand][g] = v === undefined ? undefined : v;
  for (const el of $$('[data-fitmsg]')) el.textContent = '';
  // 칸을 칠 때마다 다시 계산하지 않고 잠깐 멈췄을 때 한 번
  clearTimeout(onKInput._t);
  onKInput._t = setTimeout(renderCoeffResults, 150);
}
// [세 브랜드 합계 한꺼번에 맞추기](2026-12-01 사용자 요청): 브랜드마다 차례로 같은 배수 맞추기를 하고 한 번 그린다
function onFit(brand) {
  clearTimeout(onKInput._t);
  const brands = brand === 'all' ? ['뇌새김', '제2외국어', '톡이즈'] : [brand];
  const msgs = {};
  for (const b of brands) {
    const v = coeffNow();
    const f = U.fitBrand(S.coeffSheet.persons, { k: S.coeffK, talkisClass: S.talkisClass, ads: v && v.ads, prev: v && v.prev.exp.final }, b);
    if (!f) { msgs[b] = '맞출 수 없음'; continue; }
    S.coeffK = f.k;
    msgs[b] = '× ' + f.scale.toFixed(4) + ' 곱했습니다';
  }
  renderCoeffInputs();
  renderCoeffResults();
  for (const [b, t] of Object.entries(msgs)) { const el = document.querySelector('[data-fitmsg="' + b + '"]'); if (el) el.textContent = t; }
  return msgs;
}
async function onTalkisClass(ev) {
  const id = ev.target.dataset && ev.target.dataset.tcls;
  if (!id) return;
  S.talkisClass[id] = ev.target.value;
  S.savedTalkisClass[id] = ev.target.value;
  // 갈래를 직접 고르면 그 사람 톡이즈 개인 계수는 버리고 갈래 계수를 따른다
  if (dropPersonal(S.coeffK.personal, id, 'CP')) renderPersonal();
  try { await M.store.put('settings', { key: 'talkisClass', map: S.savedTalkisClass }); } catch (e) { console.error(e); }
  renderCoeffResults();
}

// ---------- 결과 파일 ----------
function fileMsg(html) { $('#fileResult').innerHTML = html; }
// 버튼을 누르자마자 부른다(쓰기 권한 요청은 클릭 직후에만 된다). 반환: 공용폴더에 쓸지
async function startWrite() {
  if (!S.fsRoot) return false;
  if (await M.fsaccess.ensureWritable(S.fsRoot)) return true;
  if (confirm('공용폴더 쓰기 권한을 받지 못했습니다. 대신 내려받으시겠습니까?')) return false;
  throw new Error('쓰기 권한이 없어 멈췄습니다.');
}
// 같은 이름 파일을 _자동백업에 복사하고 최근 7개만 남긴다(밤 작업과 같은 방식)
async function backupExisting(relPath, name) {
  const dir = U.outputPaths(S.distDate).backupDir;
  await M.fsaccess.ensureDir(S.fsRoot, dir);
  const names = await M.fsaccess.listFiles(S.fsRoot, dir);
  const bname = U.backupName(name, new Date(), names);
  await M.fsaccess.writeFile(S.fsRoot, dir + '/' + bname, await M.fsaccess.readFile(S.fsRoot, relPath), { overwrite: false });
  for (const old of U.backupsToPrune(name, names.concat([bname]), 7)) { try { await M.fsaccess.removeFile(S.fsRoot, dir + '/' + old); } catch (e) { console.warn(e.message); } }
  return bname;
}
// 공용폴더에 쓰기(폴더 만들기·덮어쓰기는 묻고, 덮어쓰기 전 백업). 연결 안 됐으면 내려받기.
// opt.askOverwrite=false면 덮어쓰기를 따로 묻지 않는다(이미 물어봄).
async function writeOut(useFs, relDir, name, bytes, opt) {
  opt = opt || {};
  if (!useFs) { downloadBlob(bytes, name, XLSX_MIME); return { ok: true, text: '공용폴더에 연결하지 않아 내려받았습니다: ' + name }; }
  if (!(await M.fsaccess.exists(S.fsRoot, relDir))) {
    if (!confirm(relDir.split('/').pop() + ' 폴더가 없습니다. 만드시겠습니까?')) return { ok: false, text: '폴더를 만들지 않아 저장하지 않았습니다.' };
    await M.fsaccess.ensureDir(S.fsRoot, relDir);
  }
  const rel = relDir + '/' + name;
  let backup = null;
  if (await M.fsaccess.exists(S.fsRoot, rel)) {
    if (opt.askOverwrite !== false && !confirm(name + '\n같은 이름의 파일이 있습니다. 덮어쓰시겠습니까?\n(덮어쓰기 전 원본은 00 DB_분배/_자동백업에 복사해 둡니다)')) return { ok: false, text: '덮어쓰지 않았습니다: ' + name };
    backup = await backupExisting(rel, name);
  }
  await M.fsaccess.writeFile(S.fsRoot, rel, bytes, { overwrite: true });
  return { ok: true, path: rel, backup, text: '저장했습니다: ' + relDir.split('/').slice(-1)[0] + '/' + name + (backup ? ' (원본 백업: _자동백업/' + backup + ')' : '') };
}
// 결과 파일 이름: 누적 단가 달은 이 분배에 쓴 성과 글의 달(post.ymForPick). 토요일은 '_토요' 이름.
function cumYmNow() { const p = effectivePost(); return p ? M.post.ymForPick(p) : null; }
// 저장할 일자 폴더와 그 폴더 기준 파일 이름. 공용폴더가 없으면 폴더 없이 이름만.
async function outTarget(useFs) {
  let folder = null;
  if (useFs) folder = U.pickDayFolder(await M.fsaccess.listDirs(S.fsRoot, U.DIST_DIR), S.distDate);
  const p = U.outputPaths(S.distDate, { cumYm: cumYmNow(), folder: folder || undefined });
  return { p, dir: useFs ? U.DIST_DIR + '/' + p.dayFolder : '' };
}
// 결과 파일 앞 확인 값 모으기(판단은 uilogic.outputChecks). which: {status, raw}. 반환 {errors, asks, v, c}
function outputCheckNow(which) {
  const v = which.status ? coeffNow() : null;
  const c = compute();
  const p = U.outputPaths(S.distDate, { cumYm: cumYmNow() });
  const um = U.unmatchedSummary(c.priced, c.aftRows);
  const chk = U.outputChecks({
    status: !!which.status, raw: !!which.raw,
    hasPlan: !!(S.planBuf && v), idMapCount: S.idMap.length, hasRows: !!(c.rows.length || c.aftRows.length),
    prevCalc: !!(v && (v.prev.src === 'calc' || v.prev.src === 'holiday')), centers: !!(v && v.centers), centerError: v ? v.centerError : '',
    centerWarning: v ? v.centerWarning : '', unresolved: v ? v.unresolved.length : 0,
    planDate: S.planName ? U.planDateWarning(S.planName, S.distDate) : '',
    rawDate: S.rawName ? M.oneclick.dateMismatch('RAW', S.rawName, S.distDate) : '',
    talkisDate: S.talkisName ? M.oneclick.dateMismatch('톡이즈', S.talkisName, S.distDate) : '',
    unmatched: um.count, saturday: p.saturday, cumKnown: !!cumYmNow(), cumLabel: p.cumLabel, connected: !!S.fsRoot,
  });
  return Object.assign(chk, { v, c });
}
const confirmAsks = asks => !asks.length || confirm(U.outputConfirmText(asks));
// 결과 한 줄(저장 경로 포함). ③과 오늘 작업이 같이 쓴다.
const resultHtml = (title, r, warnings) => '<div class="msg ' + (r.ok ? 'ok' : 'warn') + '">' + esc(title) + ': ' + esc(r.text) + (r.path ? '<br>' + esc(r.path) : '') + '</div>' +
  (warnings && warnings.length ? '<div class="msg warn">' + warnings.map(esc).join('<br>') + '</div>' : '');
const showResult = (title, r, warnings, say) => (say || fileMsg)(resultHtml(title, r, warnings));

// 반환: writeOut 결과({ok, path, text}). 확인 창에서 멈추면 undefined.
// opt(오늘 작업): prechecked 앞에서 이미 물음, useFs 이미 받은 쓰기 권한, say 결과를 보일 곳(없으면 ③ 결과 칸)
async function makeStatusFile(opt) {
  opt = opt || {};
  const say = opt.say || fileMsg;
  const useFs = opt.useFs !== undefined ? opt.useFs : await startWrite();
  const chk = outputCheckNow({ status: true });
  if (chk.errors.length) throw new Error(chk.errors[0]);
  if (!opt.prechecked && !confirmAsks(chk.asks)) return;
  const v = chk.v;
  say('<p class="help">광고비 현황표를 만드는 중…</p>');
  const bytes = await M.outputs.buildStatusAd(S.planBuf, {
    sheets: v.calc.agg.sheets, persons: S.coeffSheet.persons, prev: v.prev.exp, k: S.coeffK, talkisClass: S.talkisClass, centerTargets: v.centers,
  }, { JSZip: window.JSZip });
  const t = await outTarget(useFs);
  const r = await writeOut(useFs, t.dir, t.p.statusName, bytes);
  showResult('광고비 현황표', r, null, say);
  return r;
}

async function readTemplate() {
  const p = U.outputPaths(S.distDate);
  const name = (await M.fsaccess.listFiles(S.fsRoot, U.DIST_DIR)).find(n => p.templateRe.test(n));
  if (!name) throw new Error('00 DB_분배에 이번 달 양식이 없습니다: ' + p.templateName);
  return M.fsaccess.readFile(S.fsRoot, U.DIST_DIR + '/' + name);
}
// 로우 광고비에는 고객 열이 들어 있어 공용폴더에만 쓴다(내려받기 없음). opt는 makeStatusFile과 같고 tpl(미리 읽은 양식)을 더 받는다.
async function makeRawFile(opt) {
  opt = opt || {};
  const say = opt.say || fileMsg;
  if (!S.fsRoot) throw new Error('공용폴더를 연결해야 만들 수 있습니다. 로우 광고비 파일에는 고객 정보가 들어 있어 내려받기로는 만들지 않습니다.');
  if (!(await M.fsaccess.ensureWritable(S.fsRoot))) throw new Error('공용폴더를 연결해야 만들 수 있습니다(쓰기 권한을 받지 못했습니다). 위쪽에서 폴더 권한을 허용해 주세요.');
  const useFs = true;
  const chk = outputCheckNow({ raw: true });
  if (chk.errors.length) throw new Error(chk.errors[0]);
  if (!opt.prechecked && !confirmAsks(chk.asks)) return;
  const c = chk.c;
  const tpl = opt.tpl || await readTemplate();
  say('<p class="help">로우 광고비를 만드는 중…</p>');
  const warnings = [];
  const bytes = await M.outputs.buildRawAd(tpl, {
    raw: c.priced.filter(r => r.src === 'raw'), talkis: c.priced.filter(r => r.src === 'talkis'), afternoon: c.aftRows,
    bundleOf: M.export.bundleResolver(S.roster, S.idMap), idMap: S.idMap, warnings,
  }, { JSZip: window.JSZip });
  const t = await outTarget(useFs);
  const r = await writeOut(useFs, t.dir, t.p.rawName, bytes);
  showResult('로우 광고비', r, warnings, say);
  return Object.assign({ warnings }, r);
}

async function addPrevSheet() {
  const useFs = await startWrite();
  if (!S.prev) throw new Error('②에서 이전계약을 먼저 계산해 주세요.');
  const p = U.outputPaths(S.distDate);
  const ym = S.distDate.slice(0, 7);
  let buf = null, templateBuf = null, name = p.prevName;
  if (useFs) {
    const files = await M.fsaccess.listFiles(S.fsRoot, U.DIST_DIR);
    const cur = files.find(n => p.prevRe(ym).test(n));
    if (cur) { name = cur; buf = await M.fsaccess.readFile(S.fsRoot, U.DIST_DIR + '/' + cur); }
    else {
      // 전달 파일: 00 DB_분배 바로 아래, 없으면 보관 폴더(이전계약 기대값/YYYY년)
      const pym = U.prevYm(ym);
      let tpl = null;
      for (const dir of [U.DIST_DIR, p.prevArchiveDir(pym)]) {
        const n = (await M.fsaccess.listFiles(S.fsRoot, dir)).find(x => p.prevRe(pym).test(x));
        if (n) { tpl = dir + '/' + n; break; }
      }
      if (!tpl) throw new Error('이번 달·전달 이전계약 기대값 파일이 모두 없습니다(보관 폴더 포함): ' + p.prevName);
      templateBuf = await M.fsaccess.readFile(S.fsRoot, tpl);
    }
  } else {
    const f = $('#prevBookFile').files[0];
    if (!f) throw new Error('공용폴더에 연결하지 않았습니다. 아래 "이전계약 기대값 파일" 칸에서 ' + p.prevName + ' 파일을 골라 주세요.');
    name = f.name;
    if (p.prevRe(ym).test(f.name)) buf = await f.arrayBuffer(); else templateBuf = await f.arrayBuffer(); // 전달 파일이면 새 달 파일을 만든다
    if (templateBuf) name = p.prevName;
  }
  const dates = S.prev.days.map(d => d.date);
  const r = await M.prevsheet.addSheet(buf, { sheetName: p.sheetName, dates, counts: M.prevsheet.toCounts(S.prev.days), requested: requestedPrev(), templateBuf }, { JSZip: window.JSZip });
  if (r.exists) { showResult('이전계약 시트', { ok: false, text: name + '에 ' + p.sheetName + ' 시트가 이미 있어 그대로 두었습니다(밤 작업이 만들었을 수 있습니다).' }); return; }
  if (useFs && !confirm(name + '에 ' + p.sheetName + ' 시트를 더하시겠습니까?\n(원천 ' + dates.join(', ') + ', 요청 ' + requestedPrev() + '건)\n쓰기 전 원본은 00 DB_분배/_자동백업에 복사해 둡니다.')) return;
  const w = await writeOut(useFs, U.DIST_DIR, name, await M.prevsheet.focusLastSheet(r.buf, { JSZip: window.JSZip }), { askOverwrite: false }); // 열면 맨 끝 시트 A1
  if (w.ok) w.text += ' · 밤 작업의 시트 이름 상태(config/nightly-state.json)는 브라우저에서 바꿀 수 없어 그대로입니다. 다음 마감 DM에 "바로잡지 않음"이 나오면 남은 임시 시트를 확인해 주세요.';
  showResult('이전계약 시트', w);
}

// 신규 입사자 띠가 있으면 파일을 만들지 않는다(버튼도 막혀 있다)
// say: 오류를 보일 곳(없으면 ③ 결과 칸). 오늘 작업도 같은 guard를 쓴다.
const guard = (fn, say) => () => (S.newHireBlocked ? Promise.reject(new Error('신규 입사자 ID가 있어 멈췄습니다. 위 빨간 띠의 안내대로 처리한 뒤 다시 눌러 주세요.')) : fn()).catch(e => { (say || fileMsg)(errBox(e)); }); // 문구는 화면에만(콘솔에 남기지 않음)

RENDER.coeff = renderCoeff;
UI_INIT.push(() => {
  fileBox('fb-coeffplan', { label: '오늘 분배표', kind: 'plan', accept: '.xlsx', prefer: /광고비/, onLoad: onPlan });
  $('#coeffInputs').addEventListener('input', onKInput);
  $('#coeffInputs').addEventListener('click', ev => {
    const b = ev.target.dataset && ev.target.dataset.fit;
    if (b) onFit(b);
    if (ev.target.id === 'btnKReset' && S.coeffKDefault) { S.coeffK = cloneK(S.coeffKDefault); renderCoeffInputs(); renderCoeffResults(); }
    const up = ev.target.dataset && ev.target.dataset.unpersonal;
    if (up) { const [id, col] = up.split('|'); dropPersonal(S.coeffK.personal, id, col); renderPersonal(); renderCoeffResults(); }
  });
  $('#talkisClassBox').addEventListener('change', onTalkisClass);
  $('#btnAddPrevSheet').onclick = guard(addPrevSheet);
  UI_DATE_RESET.push(() => { S.coeffSheet = null; S.coeffFor = null; S.coeffLast = null; fileMsg(''); });
  // 저장해 둔 톡이즈 갈래: 늦게 읽혀도 이미 읽은 분배표에 다시 얹는다
  M.store.get('settings', 'talkisClass').then(r => {
    if (!r || !r.map) return;
    S.savedTalkisClass = Object.assign({}, r.map, S.savedTalkisClass);
    // 갈래만 다시 얹는다(사람이 이미 친 계수는 그대로)
    if (S.coeffSheet && S.coeffSheetClass) {
      S.talkisClass = U.mergeTalkisClass(S.coeffSheetClass, S.savedTalkisClass);
      for (const id of Object.keys(S.talkisClass)) if (S.talkisClass[id] !== S.coeffSheetClass[id]) dropPersonal(S.coeffK.personal, id, 'CP');
      if (S.tab === 'coeff') { renderTalkisClass(); renderPersonal(); renderCoeffResults(); } else if (S.tab === 'report') rerender();
    }
  }).catch(e => console.error(e && e.message));
});

// ---------- 1. WM 특수매체 광고비 단가.xlsx › 소재별 단가 (대무자 수기 업무용, src/special.js) ----------
// [결과 파일 만들기] 끝에 부른다. 분배일과 그 앞 3일의 슬롯 묶음을 붙이고, 이미 있는 묶음은 빈 유입 DB만 채운다.
const SPECIAL_NAME = '1. WM 특수매체 광고비 단가.xlsx';
// 시트 → 열 글자 그대로의 2차원 값 배열(A열=0). 시트 범위가 B열부터여도 칸이 밀리지 않게 직접 만든다.
function absRows(ws) {
  const rows = [];
  for (const key of Object.keys(ws)) {
    const m = /^([A-Z]+)(\d+)$/.exec(key);
    if (!m) continue;
    const r = +m[2] - 1, c = XLSX.utils.decode_col(m[1]);
    (rows[r] = rows[r] || [])[c] = ws[key].v;
  }
  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
  return rows;
}
// 줄 역할별 칸 서식 번호: 시트에서 모든 칸에 서식이 있는 가장 최근 묶음(데이터 2줄+합계)을 본보기로. 못 찾으면 null(그 자리 서식)
async function specialStyles(book, values) {
  for (const b of M.special.refBlocks(values)) {
    const out = {};
    let ok = true;
    for (const role of ['first', 'mid', 'sum']) {
      out[role] = {};
      for (const c of M.special.COLS) {
        const s = await M.xlsxpatch.styleAt(book, M.special.SHEET, c + b[role]);
        if (s == null || s === '') { ok = false; break; }
        out[role][c] = s;
      }
      if (!ok) break;
    }
    if (ok) return out;
  }
  return null;
}
async function updateSpecialFile() {
  const rel = U.DIST_DIR + '/' + SPECIAL_NAME;
  if (!(await M.fsaccess.exists(S.fsRoot, rel))) return { ok: false, text: '00 DB_분배에 ' + SPECIAL_NAME + '이 없어 채우지 않았습니다.' };
  const buf = await M.fsaccess.readFile(S.fsRoot, rel);
  const wb = XLSX.read(buf, { sheets: [M.special.SHEET] });
  const ws = wb.Sheets[M.special.SHEET];
  if (!ws) return { ok: false, text: M.special.SHEET + ' 시트가 없어 채우지 않았습니다.' };
  const dates = [0, 1, 2, 3].map(n => U.addDays(S.distDate, -n));
  const values = absRows(ws);
  const book = await M.xlsxpatch.open(buf, { JSZip: window.JSZip });
  const styles = await specialStyles(book, values);
  const plan = M.special.planSpecial(values, { slots: S.slots, allocs: S.allocs, dates, settings: cfg(), styles });
  const skip = plan.skipped.length ? ' 건너뜀: ' + plan.skipped.join(', ') + '.' : '';
  if (!plan.cells.length) return { ok: true, text: '소재별 단가에 더할 것이 없습니다.' + skip };
  await M.xlsxpatch.setCells(book, M.special.SHEET, plan.cells);
  M.xlsxpatch.markFullCalc(book);
  const bytes = await M.xlsxpatch.save(book);
  const backup = await backupExisting(rel, SPECIAL_NAME);
  await M.fsaccess.writeFile(S.fsRoot, rel, bytes, { overwrite: true });
  const what = [plan.added.length ? '새 묶음 ' + plan.added.join(', ') : '', plan.filled.length ? '유입 DB ' + plan.filled.join(', ') : ''].filter(Boolean).join(' / ');
  return { ok: true, text: '소재별 단가를 채웠습니다: ' + what + '.' + skip + ' (원본 백업: _자동백업/' + backup + ')' };
}
