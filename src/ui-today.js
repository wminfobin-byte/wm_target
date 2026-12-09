// 오늘 작업: 파일을 한 번에 올리면 기존 파일 칸과 같은 읽기 함수로 넣고, 확인 목록·결과 파일·보고 문구를 한 화면에.
// 계산과 문구는 기존 화면 함수(renderExport, coeffNow, renderReport, makeStatusFile, makeRawFile)를 그대로 부른다.
// 화면·로그에는 파일 이름·건수·ID만 쓴다(고객·상담원 이름 없음).
'use strict';

const OC = M.oneclick;
const T = { busy: false, log: null, files: {}, prevTried: null, prevError: '' };

// ---------- 파일 받기 ----------
async function readForClassify(f, buf) {
  const byName = OC.kindByName(f.name);
  // RAW·분배표·톡이즈는 크니 시트 이름만 먼저 본다. 사용자·명단·이름 모름은 내용까지 읽는다(작은 파일).
  return OC.needsFullRead(byName) ? readBook(buf) : XLSX.read(new Uint8Array(buf), { bookSheets: true });
}
// 기존 파일 칸의 읽기 함수(onLoad)로 넣는다. 사용자 파일은 ⑤ ID 매핑의 사용자 파일 칸과 같은 mergeUsers.
async function loadKind(it) {
  if (it.kind === 'users') return mergeUsers(M.inputs.readIdMapFromUsers(it.wb || readBook(it.buf)), it.name);
  const id = OC.KINDS[it.kind].box;
  const el = document.getElementById(id);
  await FILEBOX[id].onLoad(it.buf, it.name);
  const n = el && el.querySelector('.name'); if (n) n.textContent = it.name;
  // 같은 분배표를 보여 주는 ③ 칸 이름도 맞춘다
  if (it.kind === 'plan') { const m = document.querySelector('#fb-coeffplan .name'); if (m) m.textContent = it.name; }
  return true;
}
// 지금 쓰고 있는 종류별 파일 이름
function currentName(kind) {
  return { plan: S.planName, raw: S.rawName, talkis: S.talkisName, roster: S.rosterName, users: T.files.users && T.files.users.name, booking: S.bookingSource && S.bookingSource.name }[kind] || '';
}
async function onTodayFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  T.busy = true;
  if (T.prevError) { T.prevTried = null; T.prevError = ''; } // 이전계약 계산이 실패했으면 새 파일을 올릴 때 다시 해 본다
  $('#todayLog').innerHTML = '<p class="help">파일 ' + files.length + '개를 읽는 중…</p>';
  const items = [], notes = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      let buf, wb;
      try { buf = await f.arrayBuffer(); wb = await readForClassify(f, buf); }
      catch (e) { notes.push({ name: f.name, note: '엑셀 파일로 읽지 못했어요' }); continue; }
      const c = OC.classify(f.name, wb);
      if (!c.kind) { notes.push({ name: f.name, note: c.note }); continue; }
      items.push({ kind: c.kind, by: c.by, name: f.name, lastModified: f.lastModified, index: i, buf, wb: c.kind === 'users' ? wb : null });
    }
    const pick = OC.pickNewest(items);
    for (const s of pick.skipped) notes.push({ name: s.item.name, note: s.note });
    const loaded = [];
    for (const it of pick.use) {
      // 따로 올린 묶음이 지금 파일을 더 이른 날짜(또는 결과 파일)로 바꾸려 하면 먼저 묻는다
      const ask = OC.replaceConfirmText(it.kind, currentName(it.kind), it.name);
      if (ask && !confirm(ask)) { notes.push({ name: it.name, note: '지금 파일을 그대로 두었어요' }); continue; }
      try {
        if ((await loadKind(it)) === false) { notes.push({ name: it.name, note: 'ID 매핑을 바꾸지 않았어요' }); continue; }
        loaded.push({ kind: it.kind, name: it.name, by: it.by, at: Date.now() });
      } catch (e) { notes.push({ name: it.name, note: OC.KINDS[it.kind].label + ' 파일을 읽지 못했어요: ' + e.message }); }
    }
    T.files = OC.applyLoaded(T.files, loaded);
    T.log = { loaded, notes };
  } finally { T.busy = false; }
  renderTodayLog(); // 파일 상자는 맨 위에 있어 어느 탭에서든 읽은 결과를 보여 준다
  rerender();
}

// ---------- 그날 파일을 공용폴더 일자 폴더에서 저절로(2026-12-01 사용자 요청) ----------
// 새로고침하거나 다른 PC에서 열어도 그날 올렸던 분배표·RAW가 다시 들어오게. 고객 정보가 든 파일은 브라우저에 저장하지 않고
// 공용폴더 일자 폴더(00 DB_분배/YYMMDD)에서 다시 읽는다. 이미 올린 종류는 건드리지 않는다.
//   분배표: 결과 파일(_광고비)이 있으면 그것(고친 계수가 들어 있다), 없으면 원본
//   톡이즈: 톡이즈_DB분배가 있으면 그것, 없으면 결과 파일(로우 광고비)의 톡이즈 자동 시트
async function autoLoadDayFiles() {
  if (!S.fsRoot || T.busy) return;
  const date = S.distDate;
  let dir, names;
  try {
    const folder = U.pickDayFolder(await M.fsaccess.listDirs(S.fsRoot, U.DIST_DIR), date); // 토요일은 YYMMDD_토요
    if (!folder) return; // 일자 폴더가 아직 없음
    dir = U.DIST_DIR + '/' + folder;
    names = await M.fsaccess.listFiles(S.fsRoot, dir);
  } catch (e) { return; }
  const pick = {
    plan: l => l.find(n => /광고비/.test(n)) || l[l.length - 1],
    raw: l => l.find(n => /^일반 DB 분배 RAW_\d{4}_\d{2}_\d{2}\.xlsx$/.test(n)) || l[l.length - 1],
    talkis: l => l.find(n => !OC.isOutputTalkis(n)) || l[l.length - 1],
  };
  const loaded = [];
  for (const kind of ['raw', 'talkis', 'plan']) {
    if (currentName(kind)) continue;
    const list = U.pickDaily(names, kind);
    if (!list.length) continue;
    const name = pick[kind](list);
    try {
      const buf = await M.fsaccess.readFile(S.fsRoot, dir + '/' + name);
      if (S.distDate !== date || currentName(kind)) return; // 그 사이 분배일이 바뀌었거나 직접 올렸으면 그만
      await loadKind({ kind, name, buf });
      loaded.push({ kind, name, by: 'folder', at: Date.now() });
    } catch (e) { console.warn('일자 폴더 파일을 읽지 못했어요', name, e); }
  }
  if (!loaded.length) return;
  T.files = OC.applyLoaded(T.files, loaded);
  T.log = { loaded, notes: [], from: dir.split('/').pop() };
  renderTodayLog();
  rerender();
}

// ---------- 맨 위 줄: 쓰고 있는 입력 한눈에, 탭 안 '쓰는 파일' 줄 ----------
function renderTop() {
  const tag = (ok, label, title) => '<span class="tag ' + (ok === true ? 'ok' : ok === 'opt' ? '' : 'bad') + '" title="' + esc(title || '') + '">' + (ok === true ? '✓ ' : '') + esc(label) + '</span>';
  const eff = effectivePost();
  $('#topFiles').innerHTML = [
    tag(!!S.planName, '분배표', S.planName), tag(!!S.rawName, 'RAW', S.rawName), tag((!!S.talkisName && S.talkisRows.length > 0) || rawTalkisCount() > 0, '톡이즈', S.talkisName || (rawTalkisCount() ? 'RAW에 함께 올림' : '')),
    tag(S.slots.length > 0, '부킹', bookingSourceText(S.bookingSource) || ''), tag(S.idMap.length > 0, 'ID 매핑', S.idMap.length + '명'),
    tag(!!eff, '온마 광고비', eff ? eff.start + '~' + eff.end : ''), tag(S.rosterName ? true : 'opt', '근태', S.rosterName || '없으면 기준표 그룹'),
  ].join('');
  const using = {
    'fb-raw': S.rawName, 'fb-talkis': S.talkisName, 'fb-roster': S.rosterName, 'fb-plan': S.planName, 'fb-coeffplan': S.planName,
    'fb-booking': S.slots.length ? bookingSourceText(S.bookingSource) || '저장된 슬롯 ' + S.slots.length + '개' : '',
  };
  for (const el of $$('.using[data-for]')) {
    const n = using[el.dataset.for];
    el.textContent = n ? '쓰는 파일: ' + n + ' · 바꾸려면 맨 위 상자에 새 파일을 놓아요' : '아직 파일이 없어요. 맨 위 상자에 놓아요.';
  }
}
function renderTodayLog() {
  const l = T.log;
  if (!l) { $('#todayLog').innerHTML = ''; return; }
  // 한 줄로 접어 둔다(2026-12-09 사용자 요청: 위에서 자리를 너무 차지함). 파일 이름은 눌러서 펼칠 때만
  let ok = '';
  if (l.loaded.length) {
    const outTz = l.loaded.some(x => x.kind === 'talkis' && OC.isOutputTalkis(x.name));
    const line = '✓ ' + (l.from ? '공용폴더 ' + esc(l.from) + '에서 ' : '') + '파일 ' + l.loaded.length + '개를 불러왔어요: ' + l.loaded.map(x => esc(OC.KINDS[x.kind].label)).join(' · ') +
      (outTz ? ' <span class="tag warn">톡이즈는 결과 파일의 자동 시트</span>' : '');
    const names = l.loaded.map(x => '<div>' + esc(OC.KINDS[x.kind].label) + ': ' + esc(x.name) + (x.by === 'content' ? ' <span class="tag">내용으로 알아봄</span>' : '') + '</div>').join('');
    ok = '<details class="msg ok log1"><summary>' + line + ' <span class="more">파일 이름 보기</span></summary>' + names + '</details>';
  }
  const bad = l.notes.map(x => '<div>' + esc(x.name) + ' · ' + esc(x.note) + '</div>').join('');
  $('#todayLog').innerHTML = ok + (bad ? '<div class="msg warn">' + bad + '</div>' : '');
}

// ---------- 이전계약: 공용폴더가 연결돼 있으면 분배일마다 한 번 저절로 ----------
// 다 읽었을 때 분배일이 바뀌었으면 prevFromSources가 결과를 버린다(새 분배일은 다음 그리기에서 다시 계산)
function autoPrev() {
  if (!S.fsRoot || S.prev || T.prevTried === S.distDate) return;
  const d = S.distDate;
  T.prevTried = d; T.prevError = '';
  prevFromFolder().catch(e => { if (S.distDate === d) T.prevError = e.message; }).then(() => { if (S.tab === 'today') rerender(); });
}

// RAW에 함께 쌓은 톡이즈 행 수(고른 차수 안, K열·N열에 톡이즈). 주말처럼 톡이즈 파일 없이 RAW 하나로 올리는 날.
const rawTalkisCount = () => S.rawAll.filter(r => r.brand === '톡이즈' && S.selectedRounds.has(r.round)).length;

// ---------- 확인 목록 ----------
// 확인 칸(2026-12-07 화면 정리): 표 대신 칸 모음. 빠진 칸에는 고치러 갈 [자세히]를 바로 붙인다(아래 빨간 상자와 겹치지 않게)
const ck = (ok, label, detail, go) => '<div class="td-ck ' + (ok === true ? 'ok' : ok === 'opt' ? 'opt' : 'bad') + '"><span class="ic">' + (ok === true ? '✓' : ok === 'opt' ? '–' : '!') + '</span><div><b>' + esc(label) + '</b><div class="d">' + detail + '</div>' +
  (ok !== true && ok !== 'opt' && go ? '<button class="ghost small" data-goto="' + esc(go) + '">자세히</button>' : '') + '</div></div>';
const period = p => esc(p.start) + (p.end !== p.start ? ' ~ ' + esc(p.end) : '');
// 확인 목록의 칸마다 {ok}만 따로(단계 띠가 같은 기준으로 센다)
function checkItems() {
  const eff = effectivePost(), rt = rawTalkisCount(), hol = holidayNow();
  return {
    post: !!eff, booking: S.slots.length > 0, idmap: S.idMap.length > 0, plan: !!S.planName, raw: !!S.rawName,
    talkis: (rt > 0 && !S.talkisRows.length) || (!!S.talkisName && S.talkisRows.length > 0),
    prev: !!S.prev || !!hol,
  };
}
function checklistHtml(c) {
  const eff = effectivePost();
  const rows = [];
  rows.push(ck(!!S.planName, '분배표', esc(S.planName || '맨 위 상자에 올려 주세요'), 'coeff'));
  const sel = S.rawAll.filter(r => S.selectedRounds.has(r.round)).length;
  rows.push(ck(!!S.rawName, 'RAW', S.rawName ? esc(S.rawName) + ' · ' + sel + '행' : '맨 위 상자에 올려 주세요', 'raw'));
  const rt = rawTalkisCount();
  if (rt && !S.talkisRows.length) rows.push(ck(true, '톡이즈', 'RAW에 함께 올림 · 톡이즈 행 ' + rt + '개'));
  else rows.push(ck(!!S.talkisName && S.talkisRows.length > 0, '톡이즈', S.talkisName ? esc(S.talkisName) + ' · 분배일 행 ' + S.talkisRows.length + '개' + (OC.isOutputTalkis(S.talkisName) ? ' <span class="tag warn">결과 파일(로우 광고비)의 ' + esc(S.talkisSheet) + ' 시트</span>' : '') : '맨 위 상자에 올려 주세요', 'raw'));
  rows.push(ck(!!eff, '온마 광고비', eff ? (eff.source === 'mm' ? '메터모스트 ' : '직접 넣은 글 ') + period(eff) : '쓸 글이 없어요', 'settings|post'));
  rows.push(ck(S.slots.length > 0, '부킹', S.slots.length ? esc(bookingSourceText(S.bookingSource) || '저장된 슬롯 ' + S.slots.length + '개') : '슬롯이 없어요', 'settings|booking'));
  rows.push(ck(S.idMap.length > 0, 'ID 매핑', S.idMap.length ? S.idMap.length + '명' + (T.files.users ? ' · ' + esc(T.files.users.name) + ' 반영' : '') : 'WM_사용자 파일을 올려 주세요', 'settings|base'));
  const rosterSrc = S.rosterName ? (T.files.roster && T.files.roster.name === S.rosterName ? '올린 파일' : '공용폴더') : '';
  rows.push(ck(S.rosterName ? true : 'opt', '근태', S.rosterName ? esc(S.rosterName) + ' (' + rosterSrc + ')' : '없으면 기준표 그룹으로 소속을 정해요'));
  const hol = holidayNow() ? holidayPrevNow() : null;
  if (hol) rows.push(ck(true, '이전계약', '휴일 근무: ' + esc(holidayText(hol)) + ' = ' + hol.total + '건'));
  else {
    const prevDetail = S.prev ? '고객관리 ' + esc(S.prev.days.map(d => d.date.slice(5)).join(', ')) + ' · 요청 ' + esc(requestedPrev()) + '건'
      : (T.prevError ? '계산하지 못했어요 <button class="ghost small" data-prevretry="1">다시</button>' : S.fsRoot ? (T.prevTried === S.distDate ? '공용폴더에서 계산하는 중…' : '아직 계산 전') : '공용폴더를 연결하면 저절로 계산해요');
    rows.push(ck(!!S.prev, '이전계약', prevDetail, T.prevError ? '' : 'export'));
  }
  return '<div class="td-checks">' + rows.join('') + '</div>';
}
function numbersHtml(c, prev) {
  const card = (k, v, sub) => '<div class="card"><div class="k">' + esc(k) + '</div><div class="v">' + v + '</div>' + (sub ? '<div class="k">' + sub + '</div>' : '') + '</div>';
  const t = c && c.agg && (c.rows.length || c.aftRows.length) ? c.agg.totals : null;
  const f = prev && (prev.src === 'calc' || prev.src === 'holiday') ? prev.exp.final : null; // 분배표에 붙어 있던 지난 값은 보여 주지 않는다
  const prevSum = f ? f.뇌새김 + f.제2외국어 + f.톡이즈 : null;
  return '<div class="cards">' +
    card('뇌새김 광고비', t ? won(t.일반) : '-') + card('제2외국어(실제) 광고비', t ? won(t.제2외국어실제) : '-') + card('톡이즈 광고비', t ? won(t.톡이즈) : '-') +
    card('이전계약 합계', f ? prevSum.toFixed(2) : '-', f ? '뇌새김 ' + f.뇌새김.toFixed(2) + ' · 제2외국어 ' + f.제2외국어.toFixed(2) + ' · 톡이즈 ' + f.톡이즈.toFixed(2) : '') + '</div>';
}
// 합계 맞추기·휴일 근무 줄(2026-12-01 사용자 요청): ③ [세 브랜드 합계 한꺼번에 맞추기]와 같은 버튼, 휴일 근무 칸
function prevRowHtml(v) {
  const auto = holidayAuto(), on = holidayNow();
  return '<div class="row">' +
    '<button id="btnTodayFit"' + (v ? '' : ' disabled') + '>세 브랜드 합계 한꺼번에 맞추기</button>' +
    (T.fitMsg ? '<span class="help">' + esc(T.fitMsg) + '</span>' : '') +
    '<label><input type="checkbox" id="chkHoliday"' + (on ? ' checked' : '') + '> 휴일 근무 (이전계약 = 브랜드별 출근자 ÷ 2)</label>' +
    '<span class="help">' + (auto ? '토·일·공휴일이라 저절로 켜져요' : '평일이라 저절로 꺼져요') + (on !== auto ? ' · 오늘은 직접 바꿨어요' : '') + '</span>' +
    '</div>';
}
function problemsHtml(c, v) {
  const um = c ? U.unmatchedSummary(c.priced, c.aftRows) : { count: 0 };
  const nh = newHireNow();
  const list = OC.problems({
    distDate: S.distDate, idMapCount: S.idMap.length, hasPost: !!effectivePost(), hasBooking: S.slots.length > 0,
    planName: S.planName, rawName: S.rawName, talkisName: S.talkisName, talkisRows: S.talkisRows.length, rawTalkis: rawTalkisCount(),
    hasPrev: !!S.prev || holidayNow(), connected: !!S.fsRoot, prevError: T.prevError,
    newHire: nh.blocked ? nh.text : '', unmatched: um.count ? um.text : '',
    newMedia: effectivePost() ? M.classify.unknownMedia(effectivePost().mediaOrder, S.saved.mediaKeywords) : [],
    planDate: S.planName ? U.planDateWarning(S.planName, S.distDate) : '',
    rawDate: S.rawName ? OC.dateMismatch('RAW', S.rawName, S.distDate) : '',
    talkisDate: S.talkisName ? OC.dateMismatch('톡이즈', S.talkisName, S.distDate) : '',
    layoutError: S.planWb ? S.coeffError : '',
    centerError: v && !v.centers ? v.centerError : '', centerWarning: v && v.centerWarning ? v.centerWarning : '',
    unresolved: v ? v.unresolved.length : 0,
    blankAtt: S.coeffSheet && S.coeffSheet.blankAtt,
  });
  T.problemN = list.filter(p => !p.miss).length;
  return list.filter(p => !p.miss).map(p => '<div class="msg bad">' + esc(p.text) + ' <button class="ghost small" data-goto="' + esc(p.tab + (p.sub ? '|' + p.sub : '')) + '">자세히</button></div>').join('');
}
function coeffBoxHtml(v) {
  if (!v) return '<p class="help">분배표를 올리면 분배표에 든 계수를 그대로 써요.</p>';
  const changed = S.coeffKDefault && JSON.stringify(S.coeffK) !== JSON.stringify(S.coeffKDefault);
  return '<p class="help">' + (changed ? '③에서 바꾼 계수를 써요.' : '분배표에 든 계수를 그대로 써요.') + '</p>' +
    v.lines.map(l => '<div class="sumline' + (Math.abs(l.diff) >= 0.5 ? ' off' : '') + '">' + esc(BRAND_NAMES[l.brand]) + ' ' + esc(l.text) + '</div>').join('') +
    '<div class="row"><button class="ghost small" data-goto="coeff">③ 계수·목표에서 고치기</button></div>';
}

// ---------- 유입 DB가 빈 슬롯: ① 배분 표를 그 슬롯만 이 화면에 ----------
// #todayAlloc은 고정된 칸이고 안만 다시 그린다. renderAllocInto가 칸 안에 커서가 있으면 먼저 내보내(blur) 치던 값이 change로 저장된다.
function renderTodayInflow(c) {
  const ids = c ? OC.missingInflowSlots(c.priced, U.slotRefOfRow) : [];
  const alloc = $('#todayAlloc');
  if (!ids.length) {
    const ae = document.activeElement; if (ae && alloc.contains(ae)) ae.blur();
    $('#todayInflowMsg').innerHTML = ''; alloc.innerHTML = ''; return;
  }
  $('#todayInflowMsg').innerHTML = '<div class="msg bad">유입 DB가 비어 있는 슬롯 ' + ids.length + '개예요. 아래 표에 바로 넣으면 다시 계산해요.</div>';
  renderAllocInto(alloc, ids);
}

// ---------- 보고 문구: ④ 보고 계산을 그대로 돌리고 문구만 이 화면에 ----------
const REPORT_OUTS = [['outTarget', 'tOutTarget', '목표 보고', '#targetBox'], ['outBoard', 'tOutBoard', '현황판 목표', '#boardBox'], ['outDist', 'tOutDist', '오전 분배 현황 보고', '#distBox'], ['outPmAdd', 'tOutPmAdd', '추가 분배 보고', '#pmBox'], ['outPmRecap', 'tOutPmRecap', '분배 현황 재보고', '#pmBox']];
const TODAY_AD = [['tAdNoe', 'adNoe'], ['tAdLang', 'adLang'], ['tAdTalkis', 'adTalkis']];
function syncTodayInputs() {
  for (const [t, r] of TODAY_AD) if (document.activeElement !== $('#' + t)) $('#' + t).value = $('#' + r).value;
}
// ④ 보고의 회차 단추와 소제목을 그대로 가져온다
function pmPicker(withHelp) {
  const r = document.querySelector('#pmBox .pm-rounds');
  if (!r) return '';
  const help = withHelp ? document.querySelector('#pmBox > p.help') : null;
  return (withHelp ? '<h4>추가 분배 보고</h4>' : '') + r.outerHTML + (help ? help.outerHTML : '');
}
function pmWhat(src) {
  const h = $$('#pmBox h4.pm-h')[src === 'outPmAdd' ? 0 : 1];
  return h ? ' <span class="help" style="font-weight:400">' + esc(h.textContent.split('·').slice(1).join('·').trim()) + '</span>' : '';
}
function reportsHtml() {
  let html = '';
  const cell = {};
  for (const [src, id, what, box] of REPORT_OUTS) {
    const el = document.getElementById(src);
    if (!el) continue;
    const warn = $$(box + ' > .msg').map(m => m.outerHTML).join('');
    cell[src] = '<div><h4>' + esc(what) + (src.startsWith('outPm') ? pmWhat(src) : '') + '</h4>' + warn + outBox(id, el.value, what) + '</div>';
  }
  // 두 칸씩 놓는다(2026-12-09): 목표|현황판 / 오전 분배 혼자 / 추가 분배|재보고
  const pair = (a, b) => (cell[a] || cell[b]) ? '<div class="rep-pair">' + (cell[a] || '') + (cell[b] || '') + '</div>' : '';
  html += pair('outTarget', 'outBoard');
  if (cell.outDist) html += '<div class="rep-one">' + cell.outDist + '</div>';
  // 회차 고르기 단추는 추가 분배 보고 위에 한 번(2026-12-09)
  if (cell.outPmAdd || cell.outPmRecap) html += pmPicker() + pair('outPmAdd', 'outPmRecap');
  // 회차를 아직 안 골랐으면 단추와 안내만
  if (!document.getElementById('outPmAdd')) html += pmPicker(true);
  if (html) return html;
  // 문구가 없으면 ④가 남긴 까닭을 그대로 보여 준다
  return $('#statusMsg').innerHTML || '<p class="help">입력이 모두 ✓가 되면 보고 문구가 나와요.</p>';
}

async function renderToday() {
  if (T.busy) return;
  renderTodayLog();
  autoPrev();
  renderExport();          // ② 집계(그날 합계·오후 예상 슬롯 기록도 여기서 저장)
  await renderReport();    // ④ 보고(광고비 칸 채우기 포함)
  const c = compute();
  let v = null;
  try { v = coeffNow(); } catch (e) { console.error(e && e.message); }
  $('#todayChecks').innerHTML = checklistHtml(c);
  $('#todayNumbers').innerHTML = numbersHtml(c, v ? v.prev : (S.prev ? coeffPrev() : null));
  $('#todayPrevRow').innerHTML = prevRowHtml(v);
  $('#todayProblems').innerHTML = problemsHtml(c, v);
  renderTodayInflow(c);
  $('#todayCoeffBox').innerHTML = coeffBoxHtml(v);
  syncTodayInputs();
  $('#todayReports').innerHTML = reportsHtml();
  // 단계 상태: 1 확인 칸·문제, 2 광고비·이전계약·합계, 4 보고 문구 (3·5는 결과 글에서 읽는다)
  const it = checkItems(), NAMES = { plan: '분배표', raw: 'RAW', talkis: '톡이즈', post: '온마 광고비', booking: '부킹', idmap: 'ID 매핑', prev: '이전계약' };
  const miss = Object.keys(NAMES).filter(k => !it[k]).map(k => NAMES[k]);
  const inflow = c ? OC.missingInflowSlots(c.priced, U.slotRefOfRow).length : 0;
  const s1 = miss.length ? ['bad', '빠진 것: ' + miss.join(', ')] : (T.problemN || inflow) ? ['bad', '확인할 것 ' + ((T.problemN || 0) + (inflow ? 1 : 0)) + '개'] : ['ok', '모두 준비됐어요'];
  const hasAd = !!(c && c.agg && (c.rows.length || c.aftRows.length));
  const off = v ? v.lines.filter(l => Math.abs(l.diff) >= 0.5).length : 0;
  const s2 = !hasAd || !it.prev ? ['', hasAd ? '이전계약을 기다리는 중' : '1단계 파일이 있어야 계산해요'] : off ? ['bad', '요청 이전계약과 합계가 ' + off + '개 브랜드에서 달라요'] : ['ok', '계산 끝'];
  const nRep = REPORT_OUTS.filter(([src]) => { const el = document.getElementById(src); return el && el.value; }).length;
  const s4 = nRep ? ['ok', '문구 ' + nRep + '개 준비'] : ['', '입력이 모두 준비되면 나와요'];
  T.steps = { 1: s1, 2: s2, 4: s4 };
  renderSteps();
}
// 결과 파일·공유 결과 글에서 3·5단계 상태를 읽고, 맨 위 단계 띠를 다시 그린다
function renderSteps() {
  if (!T.steps || !$('#todaySteps')) return;
  const fr = $('#todayFileResult'), bad3 = fr.querySelector('.msg.bad, .msg.warn'), ok3 = fr.querySelector('.msg.ok');
  T.steps[3] = bad3 ? ['bad', '결과를 확인해 주세요(맨 위)'] : ok3 ? ['ok', '만들었어요'] : ['', T.steps[1][0] === 'ok' ? '이제 만들면 돼요' : '1단계가 끝나면 만들어요'];
  const sh = $('#shareStatus');
  T.steps[5] = /ok/.test(sh.className) ? ['ok', '보냈어요'] : /bad/.test(sh.className) ? ['bad', ''] : ['', ''];
  const TITLES = { 1: '파일 확인', 2: '광고비·이전계약', 3: '결과 파일', 4: '보고 문구', 5: '공유' };
  $('#todaySteps').innerHTML = [1, 2, 3, 4, 5].map(n => '<a href="#tdStep' + n + '" class="' + T.steps[n][0] + '"><i>' + (T.steps[n][0] === 'ok' ? '✓' : n) + '</i>' + TITLES[n] + '</a>').join('');
  for (const n of [1, 2, 3, 4, 5]) {
    const el = $('#tdStep' + n);
    el.classList.toggle('ok', T.steps[n][0] === 'ok'); el.classList.toggle('bad', T.steps[n][0] === 'bad');
    $('#tdSum' + n).textContent = T.steps[n][1] ? '— ' + T.steps[n][1] : '';
  }
}
// 다시 그리기가 겹치면(파일 읽기·저절로 불러오기) 한 번 더 그린다
let todayRun = null, todayAgain = false;
RENDER.today = () => {
  if (todayRun) { todayAgain = true; return; }
  todayRun = renderToday().catch(e => { console.error(e); toast('화면 오류: ' + e.message); }).then(() => {
    todayRun = null;
    if (todayAgain) { todayAgain = false; if (S.tab === 'today') RENDER.today(); }
  });
};

// ---------- 결과 파일 만들기: ③과 같은 함수(makeStatusFile·makeRawFile·guard·resultHtml) ----------
// 쓰기 권한 → 두 파일 몫 확인을 한 번에(멈출 까닭은 모두 보여 주고, 물을 것은 창 하나로) → 양식 읽기 → 현황표 → 로우 광고비.
// 현황표가 멈추거나 저장되지 않으면 로우 광고비는 만들지 않는다. 덮어쓰기 확인은 파일마다 그대로 묻는다.
const sayToday = html => { $('#todayFileResult').innerHTML = html; renderSteps(); };
async function makeTodayFiles() {
  if (!S.fsRoot) {
    sayToday('<div class="msg bad">공용폴더를 먼저 연결해 주세요. 결과 파일은 공용폴더 일자 폴더에 저장해요. 위쪽 [' + esc($('#btnFolder').textContent) + ']을 눌러 주세요.</div>');
    return;
  }
  // 쓰기 권한 요청은 클릭 바로 뒤에만 된다(확인 창보다 먼저)
  if (!(await M.fsaccess.ensureWritable(S.fsRoot))) throw new Error('공용폴더 쓰기 권한을 받지 못했어요. 위쪽에서 폴더 권한을 허용해 주세요.');
  const chk = outputCheckNow({ status: true, raw: true });
  if (chk.errors.length) { sayToday(chk.errors.map(e => errBox(e)).join('')); return; }
  if (!confirmAsks(chk.asks)) { sayToday('<div class="msg warn">확인 창에서 멈춰 결과 파일을 만들지 않았어요.</div>'); return; }
  const tpl = await readTemplate(); // 로우 광고비 양식이 없으면 현황표도 쓰기 전에 멈춘다
  const out = [];
  const say = html => sayToday(out.join('') + html);
  const r1 = await makeStatusFile({ prechecked: true, useFs: true, say });
  out.push(resultHtml('광고비 현황표', r1 || { ok: false, text: '만들지 않았어요' }));
  if (!r1 || !r1.ok) { sayToday(out.join('') + '<div class="msg warn">광고비 현황표를 저장하지 않아 로우 광고비도 만들지 않았어요.</div>'); return; }
  const r2 = await makeRawFile({ prechecked: true, tpl, say });
  out.push(r2 ? resultHtml('로우 광고비', r2, r2.warnings) : resultHtml('로우 광고비', { ok: false, text: '만들지 않았어요' }));
  // 대무자 수기 업무용 특수매체 단가 파일(소재별 단가). 실패해도 두 결과 파일은 그대로 둔다.
  say('<div class="msg">특수매체 광고비 단가 파일을 채우는 중…</div>');
  let r3;
  try { r3 = await updateSpecialFile(); } catch (e) { r3 = { ok: false, text: '채우지 못했어요: ' + e.message }; }
  out.push(resultHtml('특수매체 단가', r3));
  // 다른 PC가 그날 값(비중·유입 DB·부킹·온마 광고비 글)을 쓰도록 설정도 저절로 올린다(2026-12-01 사용자 결정). 실패해도 결과 파일은 그대로.
  try { const t = await pushSync(); out.push(resultHtml('설정 올리기', { ok: !!t, text: t || '올리지 못했어요' })); }
  catch (e) { out.push(resultHtml('설정 올리기', { ok: false, text: '올리지 못했어요: ' + e.message })); }
  sayToday(out.join(''));
}

UI_INIT.push(() => {
  // 묶음을 한 줄로 세운다(읽는 중에 또 놓으면 앞 묶음이 끝난 뒤 읽어 확인 창이 섞이지 않게)
  $('#todayFiles').addEventListener('change', ev => {
    const files = [...ev.target.files];
    ev.target.value = '';
    T.dropChain = (T.dropChain || Promise.resolve()).then(() => onTodayFiles(files)).catch(e => { T.busy = false; console.error(e); toast(e.message); rerender(); });
  });
  $('#btnTodayMake').onclick = guard(makeTodayFiles, sayToday);
  $('#btnTodayMake2').onclick = () => $('#btnTodayMake').click();
  // 자세히 보기 탭마다 맨 위에 「무엇을 하는 곳인지 + 오늘 작업으로 돌아가기」 한 줄(2026-12-07 화면 정리)
  const LEAD = {
    raw: 'RAW 행마다 단가를 매기는 곳이에요. 미매칭·유입 DB·수기 단가를 고칠 때 와요.',
    export: '상담원별 광고비와 이전계약을 계산하는 곳이에요. 근태·오후 예상·이전계약을 손볼 때 와요.',
    coeff: '등급별 계수로 센터 목표를 정하는 곳이에요. 합계가 요청과 다를 때 와요.',
    report: '보고 문구를 만드는 곳이에요. 같은 문구가 오늘 작업 4단계에도 나와요.',
    settings: '온마 광고비 글·부킹·기본값을 두는 곳이에요. 대부분 저절로 들어와요.',
  };
  for (const [tab, text] of Object.entries(LEAD)) {
    const h2 = document.querySelector('#tab-' + tab + ' > h2');
    if (!h2) continue;
    const d = document.createElement('div');
    d.className = 'detail-lead';
    d.innerHTML = '<span>' + esc(text) + '</span><button class="ghost small" data-back="1">← 오늘 작업으로</button>';
    d.querySelector('button').onclick = () => { showTab('today'); window.scrollTo(0, 0); };
    h2.after(d);
  }
  // 광고비 칸은 ④ 보고 칸에 그대로 넣는다(사람이 고친 칸은 그대로 두는 규칙도 같다)
  for (const [t, r] of TODAY_AD) {
    $('#' + t).addEventListener('input', ev => { $('#' + r).value = ev.target.value; S.adTouched[r] = true; });
    $('#' + t).addEventListener('change', () => rerender());
  }
  $('#btnTodayAdFill').onclick = async () => { if (!(await fillAds(true))) alert('광고비를 아직 계산하지 않았어요. 파일을 먼저 올려 주세요.'); rerender(); };
  $('#todayInflow').addEventListener('change', async ev => { if (await onAllocChange(ev)) rerender(); });
  $('#todayInflow').addEventListener('click', async ev => { if (await onAllocClick(ev)) rerender(); });
  const tab = document.getElementById('tab-today');
  tab.addEventListener('click', ev => {
    const d = ev.target.dataset || {};
    if (d.copyout) copyText(document.getElementById(d.copyout).value, d.what);
    if (d.sendout) sendReport(d.what, document.getElementById(d.sendout).value);
    if (d.prevretry) { T.prevTried = null; T.prevError = ''; rerender(); }
    const rb = ev.target.closest && ev.target.closest('[data-pmround]');
    if (rb) { S.pmPick = { key: pmPickKey(), upto: +rb.dataset.pmround }; rerender(); return; }
    if (d.goto) { const [name, sub] = d.goto.split('|'); showTab(name); if (sub) showSub(sub); window.scrollTo(0, 0); }
  });
  UI_DATE_RESET.push(() => { T.prevError = ''; T.log = null; $('#todayFileResult').innerHTML = ''; });
});

UI_INIT.push(() => {
  $('#todayPrevRow').addEventListener('click', ev => {
    if (!ev.target.closest('#btnTodayFit')) return;
    const msgs = onFit('all') || {};
    T.fitMsg = Object.entries(msgs).map(([b, t]) => b + ' ' + t).join(' · ');
    rerender();
  });
  $('#todayPrevRow').addEventListener('change', ev => {
    if (ev.target.id !== 'chkHoliday') return;
    T.fitMsg = '';
    setHoliday(ev.target.checked).catch(e => toast(e.message));
  });
  UI_DATE_RESET.push(() => { T.fitMsg = ''; });
});

// ---------- [공유](2026-12-02 사용자 요청): 목표 보고 → 메터모스트 성과공유 채널, 현황판 목표 → CMS 5-4 ----------
// 도구는 토큰·계정을 못 쓰므로 공용폴더 _자동백업에 요청 파일을 남기고, 감시 프로그램(cms_auto/share_target.mjs)이 보내고 결과 파일을 남긴다.
const SHARE_REQ = '목표공유_요청.json', SHARE_RES = '목표공유_결과.json';
const shareDir = () => U.DIST_DIR + '/_자동백업/';
const sayShare = (cls, text) => { const el = $('#shareStatus'); el.className = cls ? 'tag ' + cls : 'help'; el.textContent = text; renderSteps(); };
// 목표 보고에서 '*'만 뺀다(사용자 요청)
const shareMessage = text => String(text || '').split('\n').map(l => l.replace(/\*\s?/g, '')).join('\n').trim();
// 현황판 목표 문구('센터\t숫자' 줄) → {센터: 숫자}
function shareBoard(text) {
  const out = {};
  for (const l of String(text || '').split('\n')) { const m = /^\s*(대전|유성|당산|강동|송내|인천)\s+(\d+)\s*$/.exec(l); if (m) out[m[1]] = +m[2]; }
  return out;
}
async function onShare() {
  const target = ($('#outTarget') || {}).value || '', boardText = ($('#outBoard') || {}).value || '';
  const message = shareMessage(target), board = shareBoard(boardText);
  const order = ['당산', '강동', '송내', '인천', '대전', '유성'];
  if (!message) { sayShare('bad', '목표 보고 문구가 아직 없어요'); return; }
  if (order.some(n => board[n] === undefined)) { sayShare('bad', '현황판 목표를 읽지 못했어요'); return; }
  const by = $('#shareBy').value.trim();
  if (!by) { sayShare('bad', '보내는 사람 이름을 적어 주세요'); $('#shareBy').focus(); return; }
  try { localStorage.setItem('wmt.shareBy', by); } catch (e) { /* 저장 못 해도 보낸다 */ }
  if (!S.fsRoot) { sayShare('bad', '공용폴더를 먼저 연결해 주세요'); return; }
  if (!(await M.fsaccess.ensureWritable(S.fsRoot))) { sayShare('bad', '공용폴더에 쓸 권한이 없어요'); return; }
  const boardLine = order.map(n => n + ' ' + board[n]).join(' · ');
  if (!confirm('메터모스트 [WM]뇌새김 성과공유 방으로 바로 발송됩니다. 발송하시겠습니까?\n(CMS 5-4 현황판에도 같이 저장돼요 · 보내는 사람: ' + by + ' · 하루 한 번)\n\n[목표 보고]\n' + message + '\n\n[CMS 5-4 현황판 저장]\n' + boardLine)) { sayShare('', '보내지 않았어요'); return; }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const req = { id, at: Date.now(), distDate: S.distDate, message, board, by };
  await M.fsaccess.writeFile(S.fsRoot, shareDir() + SHARE_REQ, new TextEncoder().encode(JSON.stringify(req)), { overwrite: true });
  sayShare('', '감시 프로그램에 맡겼어요. 보내는 중…');
  $('#btnShare').disabled = true;
  try {
    for (let i = 0; i < 60; i++) { // 최대 3분
      await new Promise(r => setTimeout(r, 3000));
      let res = null;
      try { res = JSON.parse(new TextDecoder().decode(await M.fsaccess.readFile(S.fsRoot, shareDir() + SHARE_RES))); } catch (e) { /* 아직 없음 */ }
      if (!res || res.id !== id) continue;
      if (res.error) { sayShare('bad', '보내지 않았어요: ' + res.error); return; }
      const parts = [res.mm && res.mm.ok ? '메터모스트 올림' : '메터모스트 실패(' + (res.mm && res.mm.error) + ')', res.cms && res.cms.ok ? 'CMS 현황판 저장' : 'CMS 저장 실패(' + (res.cms && res.cms.error) + ')'];
      sayShare(res.mm && res.mm.ok && res.cms && res.cms.ok ? 'ok' : 'bad', parts.join(' · '));
      return;
    }
    sayShare('warn', '3분 안에 답이 없어요. 감시 프로그램이 켜져 있는지 확인해 주세요(요청은 15분까지 유효해요)');
  } finally { $('#btnShare').disabled = false; }
}
UI_INIT.push(() => { try { $('#shareBy').value = localStorage.getItem('wmt.shareBy') || ''; } catch (e) { /* 없으면 빈칸 */ } });
UI_INIT.push(() => { $('#btnShare').onclick = () => { onShare().catch(e => { console.error(e); sayShare('bad', '공유 오류: ' + e.message); $('#btnShare').disabled = false; }); }; });

// ---------- 보고 문구 [발송](2026-12-09 사용자 요청): 메터모스트 [WM]센터 영업 논의(wmsales) 채널 ----------
// [공유]와 같이 공용폴더 _자동백업에 요청 파일(누를 때마다 따로)을 남기면 감시 프로그램(cms_auto/send_report.mjs)이 누른 차례대로 올린다.
const SEND_REQ = '보고발송_요청_', SEND_RES = '보고발송_결과.json';
function saySend(what, cls, text) {
  S.sendSt = S.sendSt || {};
  S.sendSt[what] = { cls, text };
  for (const el of $$('[data-sendst="' + CSS.escape(what) + '"]')) { el.className = 'help send-st' + (cls ? ' ' + cls : ''); el.textContent = text; }
}
async function readSendResults() {
  try { return JSON.parse(new TextDecoder().decode(await M.fsaccess.readFile(S.fsRoot, shareDir() + SEND_RES))) || {}; } catch (e) { return {}; }
}
const hmOf = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
async function sendReportNow(what, text) {
  const message = String(text || '').trim();
  if (!message) { saySend(what, 'bad', '보낼 문구가 없어요'); return; }
  if (!S.fsRoot) { saySend(what, 'bad', '공용폴더를 먼저 연결해 주세요'); return; }
  if (!(await M.fsaccess.ensureWritable(S.fsRoot))) { saySend(what, 'bad', '공용폴더에 쓸 권한이 없어요'); return; }
  // 같은 날 같은 문구를 이미 올렸으면 한 번 더 묻는다
  const prev = Object.values(await readSendResults()).find(r => r && r.ok && r.distDate === S.distDate && r.message === message);
  const again = prev ? '\n\n※ 이 문구는 이미 ' + hmOf(prev.at) + '에 보냈어요. 또 보낼까요?' : '';
  if (!confirm('메터모스트 [WM]센터 영업 논의 방으로 바로 발송됩니다. 발송하시겠습니까?' + again + '\n\n[' + what + ']\n' + message)) { saySend(what, '', '보내지 않았어요'); return; }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const by = (($('#shareBy') || {}).value || '').trim();
  const req = { id, at: Date.now(), distDate: S.distDate, what, message, by };
  await M.fsaccess.writeFile(S.fsRoot, shareDir() + SEND_REQ + id + '.json', new TextEncoder().encode(JSON.stringify(req)), { overwrite: true });
  saySend(what, '', '보내는 중…');
  for (let i = 0; i < 60; i++) { // 최대 3분
    await new Promise(r => setTimeout(r, 3000));
    const res = (await readSendResults())[id];
    if (!res) continue;
    if (res.ok) saySend(what, 'ok', '✓ ' + hmOf(res.at) + ' 보냄');
    else saySend(what, 'bad', '보내지 못했어요: ' + res.error);
    return;
  }
  saySend(what, 'warn', '3분 안에 답이 없어요. 감시 프로그램이 켜져 있는지 확인해 주세요(요청은 15분까지 유효해요)');
}
function sendReport(what, text) { sendReportNow(what, text).catch(e => { console.error(e); saySend(what, 'bad', '발송 오류: ' + e.message); }); }
