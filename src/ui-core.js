// 화면 공용: 상태, 도우미, 계산 묶음, 공용폴더, 탭 전환, ⑤ 설정.
// 고객 정보가 든 워크북(RAW, 현황표, 고객관리, 신청자관리)은 S 안 메모리에만 두고 저장하지 않는다.
'use strict';
const M = window.WMT;
const U = M.uilogic;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => (n == null || !Number.isFinite(+n) ? '-' : Math.round(+n).toLocaleString('ko-KR'));
const pct = x => (x == null || !Number.isFinite(+x) ? '' : String(Math.round(+x * 10000) / 100));
const todayStr = () => U.ymd(new Date());

const S = {
  distDate: todayStr(),
  tab: 'today',              // 첫 화면은 오늘 작업(나머지 탭은 자세히 보기)
  setSub: 'post',           // ⑤ 설정 안의 칸: 'post'(성과 글) | 'booking'(부킹) | 'base'(기본값·ID 매핑)
  saved: {},                 // 저장된 설정 원본(빈 값 제외)
  posts: [], chosenPostId: null,
  slots: [], rateCards: {}, allocs: [], manualPrices: [], idMap: [],
  bookingWarnings: [],
  fsRoot: null, fsPending: null, dailyFiles: null, dailyFor: null,
  // 메모리 전용
  rawAll: [], rawName: '', rounds: [], selectedRounds: new Set(),
  talkisWb: null, talkisName: '', talkisSheet: '', talkisRows: [],
  overrides: new Map(),
  roster: [], rosterName: '',
  planWb: null, planName: '', plan: null, expectedCounts: {},
  planBuf: null,             // 분배표 원본 바이트(결과 파일 바탕). 메모리 전용
  coeffSheet: null, coeffFor: null, coeffError: '', coeffK: null, coeffKDefault: null, talkisClass: {}, savedTalkisClass: {},
  reportSrc: 'coeff',        // ④ 보고 센터 값: 'coeff'(③ 계산) | 'status'(올린 현황표)
  statusWb: null, statusName: '', status: null, statusError: '',
  prev: null,
  showAllSlots: false, onlyCheck: false,
  calc: null,
  prevDay: null,             // 분배일 전 가장 최근 days 기록 {date, carried}
  idMapPending: null,        // 올린 현황표·분배표의 기준표가 저장된 ID 매핑과 다를 때 {list, text}
  loadDate: todayStr(), distUserChanged: false,
  adTouched: {},             // ④ 보고 광고비 칸을 사람이 고쳤는지(칸별)
};

const cfg = () => U.mergeSettings(S.saved);

function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 1800);
}
async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast((what || '내용') + '을 복사했어요');
}
function downloadBlob(data, name, type) {
  const blob = new Blob([data], { type: type || 'application/octet-stream' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const readBook = buf => XLSX.read(new Uint8Array(buf), { cellDates: false, cellStyles: true });   // cellStyles: 현황표 색칠한 회차 제목(12-07)
function errBox(e) { return '<div class="msg bad">' + esc(e && e.message ? e.message : e) + '</div>'; }
function table(head, rows, opt) {
  opt = opt || {};
  const th = head.map(h => (typeof h === 'string' ? '<th>' + esc(h) + '</th>' : '<th class="' + (h.cls || '') + '">' + esc(h.t) + '</th>')).join('');
  return '<div class="tablewrap"' + (opt.maxh ? ' style="max-height:' + opt.maxh + '"' : '') + '><table><thead><tr>' + th + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
}

// ---------- 파일 상자: 파일 고르기 + (연결 시) 오늘 폴더에서 고르기 ----------
const FILEBOX = {};
function fileBox(id, opt) {
  FILEBOX[id] = opt;
  const el = document.getElementById(id);
  el.innerHTML = '<strong>' + esc(opt.label) + '</strong>' +
    '<input type="file" accept="' + (opt.accept || '.xlsx,.xls') + '">' +
    '<span class="daily"></span><span class="name"></span>';
  el.querySelector('input[type=file]').addEventListener('change', async ev => {
    const f = ev.target.files[0]; if (!f) return;
    await loadInto(id, await f.arrayBuffer(), f.name);
    ev.target.value = '';
  });
}
// ---------- 끌어다 놓기: 파일 칸(.filebox)이나 파일 입력이 든 label 위에 놓으면 그 입력으로 고른 것과 같다 ----------
(function () {
  const zoneOf = t => { const z = t && t.closest && t.closest('.filebox, label'); return z && z.querySelector('input[type=file]') ? z : null; };
  let cur = null;
  const mark = z => { if (cur === z) return; if (cur) cur.classList.remove('dragover'); cur = z; if (z) z.classList.add('dragover'); };
  document.addEventListener('dragover', ev => { if (!ev.dataTransfer || ![...ev.dataTransfer.types].includes('Files')) return; ev.preventDefault(); const z = zoneOf(ev.target); ev.dataTransfer.dropEffect = z ? 'copy' : 'none'; mark(z); });
  document.addEventListener('dragleave', ev => { if (!ev.relatedTarget) mark(null); });
  document.addEventListener('drop', ev => {
    if (!ev.dataTransfer || !ev.dataTransfer.files.length) return;
    ev.preventDefault(); // 칸 밖에 놓아도 브라우저가 파일을 열지 않게
    const z = zoneOf(ev.target); mark(null);
    if (!z) { toast('파일 칸 위에 놓아 주세요'); return; }
    const input = z.querySelector('input[type=file]');
    const files = input.multiple ? [...ev.dataTransfer.files] : [ev.dataTransfer.files[0]];
    const dt = new DataTransfer(); files.forEach(f => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
})();

async function loadInto(id, buf, name) {
  const opt = FILEBOX[id];
  const el = document.getElementById(id);
  try {
    el.querySelector('.name').textContent = '읽는 중…';
    await opt.onLoad(buf, name);
    el.querySelector('.name').textContent = name;
  } catch (e) {
    console.error(e);
    el.querySelector('.name').textContent = '';
    toast('파일을 읽지 못했어요: ' + e.message);
    alert(name + '\n파일을 읽지 못했어요.\n' + e.message);
  }
  rerender();
}
async function refreshDailyBoxes() {
  if (!S.fsRoot) { for (const id of Object.keys(FILEBOX)) document.querySelector('#' + id + ' .daily').innerHTML = ''; return; }
  if (S.dailyFor !== S.distDate) {
    S.dailyFor = S.distDate;
    S.dailyFiles = await M.fsaccess.listFiles(S.fsRoot, U.paths.dailyDir(S.distDate));
  }
  for (const [id, opt] of Object.entries(FILEBOX)) {
    const span = document.querySelector('#' + id + ' .daily');
    if (!opt.kind) { span.innerHTML = ''; continue; }
    const names = U.pickDaily(S.dailyFiles, opt.kind);
    if (!names.length) { span.innerHTML = '<span class="tag warn">오늘 폴더에 맞는 파일 없음</span>'; continue; }
    span.innerHTML = '<select>' + names.map(n => '<option>' + esc(n) + '</option>').join('') + '</select> <button class="ghost small">폴더에서 열기</button>';
    const sel = span.querySelector('select');
    if (opt.prefer) { const p = names.find(n => opt.prefer.test(n)); if (p) sel.value = p; }
    span.querySelector('button').onclick = async () => {
      const name = sel.value;
      try { await loadInto(id, await M.fsaccess.readFile(S.fsRoot, U.paths.dailyDir(S.distDate) + '/' + name), name); }
      catch (e) { alert('폴더에서 파일을 읽지 못했어요: ' + e.message); }
    };
  }
}

// ---------- 공용폴더 ----------
function folderUi() {
  const st = $('#folderStatus'), btn = $('#btnFolder');
  if (S.fsRoot) { st.textContent = '연결됨: ' + S.fsRoot.name; btn.textContent = '다른 폴더로'; btn.onclick = connectFolder; }
  else if (S.fsPending) {
    st.textContent = S.fsPending.name + ' (권한 허용 필요)'; btn.textContent = '폴더 권한 다시 허용';
    btn.onclick = async () => {
      if (await M.fsaccess.requestPermission(S.fsPending)) { S.fsRoot = S.fsPending; S.fsPending = null; await afterFolder(); }
    };
  } else { st.textContent = '공용폴더 연결 안 됨 (Y: 드라이브의 700_영업관리실 폴더를 골라요)'; btn.textContent = '공용폴더 연결'; btn.onclick = connectFolder; }
}
async function connectFolder() {
  try { const h = await M.fsaccess.connect(); if (h) { S.fsRoot = h; S.fsPending = null; await afterFolder(); } }
  catch (e) { alert(e.message); }
}
// ---------- 설정 동기화(공용폴더 00 DB_분배/_자동백업) ----------
const syncPath = () => U.DIST_DIR + '/' + M.sync.DIR + '/' + M.sync.FILE;
const syncTime = t => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
async function syncMeta() { return (await M.store.get('settings', M.sync.META_KEY)) || null; }
async function renderSyncStatus() {
  const el = $('#syncStatus'); if (!el) return;
  const m = await syncMeta();
  el.textContent = !S.fsRoot ? '공용폴더를 연결하면 올리고 받을 수 있어요.'
    : m ? (m.from === 'push' ? '이 PC에서 ' + syncTime(m.at) + '에 올렸어요.' : syncTime(m.at) + '에 올린 설정을 받았어요.') : '아직 올리거나 받은 적이 없어요.';
}
async function pushSync() {
  if (!S.fsRoot) { alert('공용폴더를 먼저 연결해 주세요.'); return; }
  if (!(await M.fsaccess.ensureWritable(S.fsRoot))) { alert('공용폴더 쓰기 권한을 받지 못했어요.'); return; }
  const dump = {};
  for (const s of M.sync.STORES) dump[s] = await M.store.all(s);
  const at = Date.now();
  const file = M.sync.pack(dump, at);
  await M.fsaccess.ensureDir(S.fsRoot, U.DIST_DIR + '/' + M.sync.DIR);
  await M.fsaccess.writeFile(S.fsRoot, syncPath(), new TextEncoder().encode(JSON.stringify(file)), { overwrite: true });
  await M.store.put('settings', { key: M.sync.META_KEY, at, from: 'push' });
  const c = M.sync.counts(file);
  const text = '설정을 공용폴더에 올렸어요(ID ' + c.idMap + '명, 슬롯 ' + c.slots + '개, 온마 광고비 글 ' + c.posts + '개)';
  toast(text);
  renderSyncStatus();
  return text;
}
// 공용폴더를 연결할 때: 올라간 설정이 이 PC가 마지막으로 올리거나 받은 것보다 새것이면 저절로 가져온다
async function pullSync() {
  if (!S.fsRoot) return false;
  let file;
  try { file = M.sync.parse(new TextDecoder().decode(await M.fsaccess.readFile(S.fsRoot, syncPath()))); }
  catch (e) { if (e && e.name !== 'NotFoundError') console.warn('설정 파일을 읽지 못했어요', e); return false; }
  if (!M.sync.shouldApply(file, await syncMeta())) return false;
  const data = M.sync.unpack(file, { at: file.savedAt, from: 'pull' });
  for (const s of M.sync.STORES) await M.store.replaceAll(s, data[s]);
  await loadStored(); await loadPrevDay();
  const tc = await M.store.get('settings', 'talkisClass');
  if (tc && tc.map) S.savedTalkisClass = Object.assign({}, tc.map);
  toast('공용폴더에서 ' + syncTime(file.savedAt) + '에 올린 설정을 가져왔어요');
  return true;
}

async function afterFolder() {
  folderUi();
  try { if (await pullSync()) { if (S.setSub === 'base' && S.tab === 'settings') renderSettings(); } } catch (e) { console.error(e); toast('설정을 가져오지 못했어요: ' + e.message); }
  renderSyncStatus().catch(() => {});
  S.dailyFor = null;
  try { await refreshDailyBoxes(); } catch (e) { console.error(e); }
  if (typeof autoLoadDayFiles === 'function') autoLoadDayFiles().catch(e => console.error(e));
  // 실서버 주소로 열면 시작할 때 온마 광고비 글·부킹 파일을 못 읽었으니, 공용폴더가 연결되면 다시 불러온다
  if (typeof loadFeeds === 'function') loadFeeds(false).catch(e => console.error(e));
  if (!S.roster.length) { try { await loadRosterFromFolder(); } catch (e) { console.warn(e); } }
  rerender();
}
async function restoreFolder() {
  if (!M.fsaccess.supported()) { $('#folderStatus').textContent = '이 브라우저는 폴더 연결을 지원하지 않아요(파일 직접 선택은 돼요)'; $('#btnFolder').disabled = true; return; }
  const r = await M.fsaccess.restore();
  if (r && r.permission === 'granted') { S.fsRoot = r.handle; await afterFolder(); }
  else if (r) { S.fsPending = r.handle; folderUi(); }
  else folderUi();
}

// ---------- 계산 묶음: RAW·톡이즈 단가 → 오후 예상 → 집계 ----------
function effectivePost() { return U.pickCum(S.posts, S.chosenPostId, S.distDate).post; }
function priceInputRows() {
  const raw = S.rawAll.filter(r => S.selectedRounds.has(r.round));
  return raw.concat(S.talkisRows);
}
// 계산 자체는 uilogic.computeChain(순수 함수, tools/verify-ui-chain.js가 실제 파일로 검증)
function compute() {
  const { post: p, cumMap } = U.pickCum(S.posts, S.chosenPostId, S.distDate);
  const c = U.computeChain({
    rawRows: S.rawAll, selectedRounds: S.selectedRounds, talkisRows: S.talkisRows,
    carriedSlotIds: S.prevDay ? S.prevDay.carried : undefined,
    slots: S.slots, allocs: S.allocs, cumMap, manualPrices: S.manualPrices, settings: S.saved,
    distDate: S.distDate, overrides: S.overrides, plan: S.plan, expectedCounts: S.expectedCounts,
    roster: S.roster, idMap: S.idMap, blockedIds: newHireNow().ids,
  });
  S.calc = Object.assign({ post: p, cumMap }, c);
  return S.calc;
}

// ---------- 신규 입사자 멈춤 ----------
// RAW 상담원 ID가 ID 매핑이나 올린 분배표 기준표에 없으면 빨간 띠를 띄우고 보고·파일 버튼을 막는다.
let sheetIdsFor = null, sheetIdsCache = null;
function planSheetIds() {
  if (!S.planWb) return null;
  if (sheetIdsFor !== S.planWb) {
    sheetIdsFor = S.planWb;
    try { sheetIdsCache = M.inputs.readIdMapFromStatus(S.planWb).map(e => e.id); } catch (e) { sheetIdsCache = null; }
  }
  return sheetIdsCache;
}
function newHireNow() {
  return U.newHireBlock({ rawRows: S.rawAll, selectedRounds: S.selectedRounds, idMap: S.idMap, sheetIds: planSheetIds() });
}
function renderNewHireBanner() {
  const b = newHireNow();
  S.newHireBlocked = b.blocked;
  const el = $('#newHireBanner');
  el.innerHTML = b.blocked ? '<div class="msg bad">' + esc(b.text) + '<br>이 ID의 행은 미매칭으로 세고, ② 광고비 복사·내려받기, 보고 문구, 결과 파일 버튼은 막아 둡니다.</div>' : '';
  for (const id of ['#btnMakeStatus', '#btnMakeRaw', '#btnAddPrevSheet', '#btnXlsx', '#btnTodayMake']) { const x = $(id); if (x) x.disabled = b.blocked; }
  for (const x of $$('#exportBox [data-copy]')) x.disabled = b.blocked;
  return b;
}

// 분배일 기록(합계·이전계약·슬롯 이름). 고객 정보 없음.
// 여러 곳에서 연달아 부르므로 한 줄로 세워 읽기-고치기-쓰기가 겹치지 않게 한다.
let dayChain = Promise.resolve();
function saveDay(extra) {
  const date = S.distDate;
  dayChain = dayChain.catch(() => {}).then(async () => {
    const cur = (await M.store.get('days', date)) || { date };
    Object.assign(cur, extra, { savedAt: Date.now() });
    await M.store.put('days', cur);
  });
  return dayChain;
}
// 분배일 전 가장 최근 기록(주말이면 2~3일 전)의 오후 예상 슬롯
async function loadPrevDay() {
  try { S.prevDay = U.pickPrevDay(await M.store.all('days'), S.distDate); } catch (e) { console.error(e); S.prevDay = null; }
}

// ---------- 기준표(ID 매핑) 바뀜 알림 ----------
function checkIdMapFrom(wb) {
  let list;
  try { list = M.inputs.readIdMapFromStatus(wb); } catch (e) {
    // 기준표가 없는 파일은 조용히 넘긴다. 기준표가 있는데 모양을 못 읽으면(머리글·빈 행 등) 알린다.
    if (wb && wb.Sheets && wb.Sheets['기준표']) {
      S.idMapPending = null;
      $('#idMapBanner').innerHTML = '<div class="msg bad">기준표 ID를 읽지 못했어요: ' + esc(e.message) + '</div>';
      toast(e.message);
    }
    return;
  }
  if (!list.length) return;
  const d = U.diffIdMap(S.idMap, list);
  S.idMapPending = d.same ? null : { list, text: U.idMapBanner(d), warnings: list.warnings || [] };
  renderIdMapBanner();
}
function renderIdMapBanner() {
  const el = $('#idMapBanner');
  if (!S.idMapPending) { el.innerHTML = ''; return; }
  el.innerHTML = '<div class="msg warn">' + esc(S.idMapPending.text) + ' <button class="small" id="btnIdMapApply">반영</button> <button class="ghost small" id="btnIdMapIgnore">닫기</button>' +
    (S.idMapPending.warnings.length ? '<br>' + S.idMapPending.warnings.map(esc).join('<br>') : '') + '</div>';
  // 반영하면 ID 매핑이 바뀌어 신규 입사자 띠도 다시 본다(rerender)
  $('#btnIdMapApply').onclick = async () => { const p = S.idMapPending; S.idMapPending = null; renderIdMapBanner(); await replaceIdMap(p.list); rerender(); };
  $('#btnIdMapIgnore').onclick = () => { S.idMapPending = null; renderIdMapBanner(); };
}

// ---------- 분배일 바꾸기 ----------
// 분배일이 바뀌면 그날 파일로 읽은 분배표·현황표·오후 예상 수량·슬롯 이름 기록·④ 보고 광고비 칸을 비운다.
window.UI_DATE_RESET = [];
async function setDistDate(date, byUser) {
  if (!date) return;
  if (byUser) S.distUserChanged = true;
  S.distDate = date;
  $('#distDate').value = date;
  clearOverrides('talkis:'); // 톡이즈 행 번호는 분배일마다 달라진다
  try { S.talkisRows = S.talkisWb ? readTalkisRows() : []; } catch (e) { S.talkisRows = []; alert(e.message); }
  S.prev = null;
  S.planWb = null; S.planName = ''; S.plan = null; S.expectedCounts = {}; S.planBuf = null;
  S.statusWb = null; S.statusName = ''; S.status = null; S.statusError = '';
  S.labelSeen = new Set();
  S.adTouched = {};
  for (const id of ['#adNoe', '#adLang', '#adTalkis']) $(id).value = '';
  for (const id of ['fb-plan', 'fb-status', 'fb-coeffplan']) { const n = document.querySelector('#' + id + ' .name'); if (n) n.textContent = ''; }
  for (const fn of window.UI_DATE_RESET) fn();
  await loadPrevDay();
  try { await refreshDailyBoxes(); } catch (e) { console.error(e); }
  rerender();
  if (typeof autoLoadDayFiles === 'function') autoLoadDayFiles().catch(e => console.error(e)); // 새 분배일 일자 폴더의 분배표·RAW
}
// 창에 다시 들어왔을 때 날짜가 바뀌었고 분배일을 직접 바꾼 적이 없으면 오늘로 바꿀지 묻는다
function onWindowFocus() {
  const today = todayStr();
  if (U.shouldOfferToday({ loadDate: S.loadDate, today, distDate: S.distDate, userChanged: S.distUserChanged })) {
    S.loadDate = today;
    if (confirm('날짜가 바뀌었어요. 분배일을 오늘(' + today + ')로 바꿀까요?\n올린 분배표·현황표와 ④ 보고 광고비 칸은 비워집니다.')) setDistDate(today, false).catch(console.error);
  } else if (today !== S.loadDate) S.loadDate = today;
}

function clearOverrides(prefix) { S.overrides = new Map([...S.overrides].filter(([k]) => !k.startsWith(prefix))); }

// ---------- 탭 ----------
const RENDER = {};
function rerender() {
  try { renderNewHireBanner(); } catch (e) { console.error(e && e.message); }
  try { if (typeof renderTop === 'function') renderTop(); } catch (e) { console.error(e && e.message); }
  try { (RENDER[S.tab] || (() => {}))(); } catch (e) { console.error(e); toast('화면 오류: ' + e.message); }
}
function showTab(name) {
  S.tab = name;
  for (const b of $$('#tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const s of $$('section.tab')) s.classList.toggle('on', s.id === 'tab-' + name);
  if (name === 'settings' && S.setSub === 'base') renderSettings();
  rerender();
}
// ⑤ 설정 안의 성과 글·부킹·기본값 칸
function showSub(name) {
  S.setSub = name;
  for (const b of $$('#setTabs button')) b.classList.toggle('on', b.dataset.sub === name);
  for (const s of $$('#tab-settings .sub')) s.classList.toggle('on', s.id === 'sub-' + name);
  if (name === 'base') renderSettings();
  rerender();
}

// ---------- ⑤ 설정 ----------
const SETTING_FIELDS = [
  ['listPriceRate', '정가 반영 비율', '부킹 정가 칸 × 이 값'],
  ['freeRate', '무상 반영 비율', '평일 정가 × 이 값'],
  ['agencyRateTb', '대행비 계수 (타임보드)', '광고비 × 이 값'],
  ['agencyRateSp', '대행비 계수 (스페셜)', '광고비 × 이 값'],
  ['langTargetDivisor', '언어 코드 목표용 나누기', '목표 단가 = 실제 단가 ÷ 이 값'],
  ['bulkPriceNoesaegim', '일괄 단가 (뇌새김)', '누적 단가가 없을 때'],
  ['bulkPriceTalkis', '일괄 단가 (톡이즈)', '누적 단가가 없을 때'],
  ['brandSearchPrice', '브검 단가', '고정'],
  ['homepagePrice', '홈페이지 단가', '고정'],
  ['afternoonCutoffHour', '오후 예상 시작 시각', '이 시각 이후 슬롯은 오후 예상'],
  ['afternoonLastHour', '오후 예상 마지막 시각', '이 시각까지의 슬롯 열을 읽음'],
  ['afternoonGeneralPrice', '오후 일반 건당 (뇌새김, 제2외국어)', ''],
  ['afternoonGeneralPriceTalkis', '오후 일반 건당 (톡이즈)', ''],
  ['requestedPrev', '요청 이전계약', '세 브랜드 합계'],
];
function renderSettings() {
  const d = U.SETTINGS_DEFAULTS;
  $('#settingsForm').innerHTML = SETTING_FIELDS.map(([k, name, note]) =>
    '<div class="setting"><div>' + esc(name) + '<small>기본 ' + esc(d[k].toLocaleString('ko-KR')) + (note ? ' · ' + esc(note) : '') + '</small></div>' +
    '<input type="text" class="num" data-set="' + k + '" value="' + esc(S.saved[k] != null ? S.saved[k] : '') + '" placeholder="' + esc(d[k]) + '"></div>').join('');
  $('#setHolidays').value = U.formatHolidays(S.saved.holidays, S.saved.holidayNotes);
  $('#setReportNames').value = M.reports.formatNames(M.reports.effectiveNames(S.saved.reportNames));
  $('#setMediaKw').value = M.classify.formatMediaKeywords(S.saved.mediaKeywords);
  $('#setGroups').value = M.reports.formatGroups(S.saved.reportGroups);
  $('#groupBase').textContent = '기본 그룹: ' + M.reports.BASE_GROUPS();
  $('#mediaBase').textContent = '기본 규칙(고칠 수 없음): ' + M.classify.BASE_MEDIA;
  const labels = Object.assign({}, d.productLabels, S.saved.productLabels || {});
  const rows = Object.keys(labels).map(code =>
    '<tr><td>' + esc(code) + '</td><td><input type="text" data-label="' + esc(code) + '" value="' + esc((S.saved.productLabels || {})[code] || '') + '" placeholder="' + esc(d.productLabels[code] || '') + '"></td></tr>');
  rows.push('<tr><td><input type="text" id="newLabelCode" placeholder="상품 코드" size="10"></td><td><input type="text" id="newLabelName" placeholder="라벨"></td></tr>');
  $('#labelForm').innerHTML = table(['상품 코드', '보고 라벨'], rows);
  renderIdMap();
  renderSyncStatus().catch(() => {});
}
async function saveSettings() {
  const out = {};
  const bad = [];
  for (const inp of $$('[data-set]')) {
    let v = U.parseNum(inp.value);
    if (U.RATE_KEYS.includes(inp.dataset.set)) {
      const r = U.normalizeRate(v);
      if (r.error) { bad.push((SETTING_FIELDS.find(f => f[0] === inp.dataset.set) || [, inp.dataset.set])[1] + ': ' + r.error); continue; }
      v = r.value;
    }
    if (v !== undefined) out[inp.dataset.set] = v;
  }
  const hol = U.parseHolidays($('#setHolidays').value);
  if (hol.bad.length) bad.push('공휴일: 날짜를 읽지 못한 줄이 있어요(YYYY-MM-DD | 까닭으로 넣어 주세요): ' + hol.bad.join(', '));
  const rn = M.reports.parseNames($('#setReportNames').value);
  if (rn.bad.length) bad.push('보고 이름: 읽지 못한 줄이 있어요(분류명 | 보고 이름으로 넣어 주세요): ' + rn.bad.join(', '));
  const mk = M.classify.parseMediaKeywords($('#setMediaKw').value);
  if (mk.bad.length) bad.push('매체 키워드: 읽지 못한 줄이 있어요(코드 키워드 | 매체 이름으로 넣어 주세요): ' + mk.bad.join(', '));
  const rg = M.reports.parseGroups($('#setGroups').value);
  if (rg.bad.length) bad.push('추가 보고 그룹: 읽지 못한 줄이 있어요(그룹 글자 | 보고 이름 | 뇌새김·제2외국어·톡이즈 중 하나로 넣어 주세요): ' + rg.bad.join(', '));
  if (bad.length) { alert('저장하지 않았어요.\n' + bad.join('\n')); return; }
  if (mk.list.length) out.mediaKeywords = mk.list;
  if (rg.list.length) out.reportGroups = rg.list;
  const rnSave = M.reports.savedNames(rn.pairs);
  if (rnSave.length) out.reportNames = rnSave;
  if (hol.dates.length) out.holidays = hol.dates;
  if (Object.keys(hol.notes).length) out.holidayNotes = hol.notes;
  const labels = {};
  for (const inp of $$('[data-label]')) if (inp.value.trim()) labels[inp.dataset.label] = inp.value.trim();
  const nc = $('#newLabelCode') && $('#newLabelCode').value.trim().toLowerCase(), nn = $('#newLabelName') && $('#newLabelName').value.trim();
  if (nc && nn) labels[nc] = nn;
  if (Object.keys(labels).length) out.productLabels = labels;
  S.saved = U.stripEmpty(out);
  await M.store.put('settings', Object.assign({ key: 'main' }, S.saved));
  if (S.planWb) S.plan = M.afternoon.readPlan(S.planWb, cfg());
  toast('설정을 저장했어요');
  renderSettings();
}
function renderIdMap() {
  const rows = S.idMap.map((e, i) => '<tr><td>' + (i + 1) + '</td><td>' + esc(e.name) + '</td><td>' + esc(e.id) + '</td><td>' + esc(e.group) + '</td><td><button class="danger small" data-iddel="' + esc(e.id) + '">삭제</button></td></tr>');
  $('#idMapTable').innerHTML = '<p class="help">' + S.idMap.length + '명. 내보내기 순서는 이 표 순서(현황표 기준표 순서)입니다.</p>' + table(['#', '이름', 'ID', '그룹', ''], rows, { maxh: '50vh' });
}
async function replaceIdMap(list) {
  S.idMap = list.map((e, i) => ({ name: e.name, id: e.id, group: e.group || '', order: i }));
  await M.store.replaceAll('idMap', S.idMap);
  toast('ID 매핑 ' + S.idMap.length + '명을 저장했어요');
  if (list.warnings && list.warnings.length) alert(list.warnings.join('\n'));
  S.idMapPending = null; renderIdMapBanner();
  rerender(); // 신규 입사자 띠도 다시 판단
}
// WM_사용자 파일: 있는 사람은 그대로(현황표 기준표 순서·그룹), 없는 ID만 뒤에 붙이고 퇴사자는 뺀다
async function mergeUsers(users, fileName) {
  const r = U.mergeUsersIntoIdMap(S.idMap, users);
  if (!confirm(fileName + '\n\n사용자 ' + users.length + '명을 읽었어요.\n' +
    '· 그대로 두는 사람 ' + r.kept + '명\n' +
    '· 새로 붙이는 사람 ' + r.added + '명\n' +
    '· 퇴사로 빼는 사람 ' + r.removed + '명\n\n이대로 ID 매핑을 바꿀까요?')) return false;
  S.idMap = r.list;
  await M.store.replaceAll('idMap', S.idMap);
  toast('ID 매핑 ' + S.idMap.length + '명을 저장했어요 (새로 ' + r.added + '명)');
  renderIdMapBanner();
  rerender(); // 신규 입사자 띠도 다시 판단
  return true;
}
async function addIdEntry(name, id, group) {
  name = String(name || '').trim(); id = String(id || '').trim();
  if (!name || !id) { alert('이름과 ID를 넣어 주세요.'); return; }
  // ID가 키. 같은 ID면 덮어쓰고 순서는 유지한다.
  const old = S.idMap.find(e => e.id === id);
  const e = { name, id, group: String(group || '').trim(), order: old ? old.order : (S.idMap.reduce((m, x) => Math.max(m, x.order || 0), -1) + 1) };
  S.idMap = S.idMap.filter(x => x.id !== id).concat([e]).sort((a, b) => a.order - b.order);
  await M.store.put('idMap', e);
}

function wireSettings() {
  $('#btnSettingsSave').onclick = saveSettings;
  $('#btnSyncPush').onclick = () => pushSync().catch(e => { console.error(e); alert('설정을 올리지 못했어요: ' + e.message); });
  $('#btnSettingsReset').onclick = async () => {
    if (!confirm('설정을 모두 기본값으로 되돌릴까요?')) return;
    S.saved = {}; await M.store.put('settings', { key: 'main' }); renderSettings(); toast('기본값으로 되돌렸어요');
  };
  $('#btnIdReread').onclick = async () => {
    if (!S.statusWb) { alert('④ 보고 탭에서 현황표를 먼저 올리거나 옆의 파일 칸을 써 주세요.'); return; }
    try { await replaceIdMap(M.inputs.readIdMapFromStatus(S.statusWb)); } catch (e) { alert(e.message); }
  };
  $('#idMapFile').onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    try {
      const wb = readBook(await f.arrayBuffer());
      if (M.inputs.isUsersBook(wb)) await mergeUsers(M.inputs.readIdMapFromUsers(wb), f.name);
      else await replaceIdMap(M.inputs.readIdMapFromStatus(wb));
    } catch (e) { alert(e.message); }
    ev.target.value = '';
  };
  $('#btnIdAdd').onclick = async () => { await addIdEntry($('#idName').value, $('#idId').value, $('#idGroup').value); $('#idName').value = $('#idId').value = $('#idGroup').value = ''; rerender(); };
  $('#idMapTable').addEventListener('click', async ev => {
    const n = ev.target.dataset && ev.target.dataset.iddel; if (!n) return;
    if (!confirm('이 매핑을 지울까요?')) return;
    S.idMap = S.idMap.filter(e => e.id !== n); await M.store.del('idMap', n); rerender();
  });
}
// 기본값 칸은 들어올 때와 저장·되돌리기 때만 다시 그린다(다른 일로 화면을 다시 그릴 때 입력 중인 값을 지우지 않게)
RENDER.settings = () => {
  if (S.setSub === 'post') RENDER.post();
  else if (S.setSub === 'booking') RENDER.booking();
  else renderIdMap();
};

// ---------- 공휴일 API 자동 반영 (2026-12-03 사용자 요청) ----------
// cms_auto가 공공데이터포털 특일정보에서 받아 올리는 공용 파일을 읽어, 오늘 이후 평일 공휴일 중 ⑤ 설정에 없는 날을 바로 넣는다.
const SHARED_HOLIDAYS_URL = 'https://wminfobin-byte.github.io/wm_worklog/holidays.json';
async function syncApiHolidays() {
  let items;
  try { const r = await fetch(SHARED_HOLIDAYS_URL, { cache: 'no-store' }); if (!r.ok) return; items = (await r.json()).items; }
  catch (e) { console.warn('공휴일 공용 파일을 읽지 못했어요', e); return; }
  const res = U.addApiHolidays(S.saved, items, todayStr());
  if (!res.added.length) return;
  S.saved = res.saved;
  await M.store.put('settings', Object.assign({ key: 'main' }, S.saved));
  if (S.planWb) S.plan = M.afternoon.readPlan(S.planWb, cfg());
  toast('공휴일을 ⑤ 설정에 넣었어요: ' + res.added.map(d => d + (items[d] ? ' ' + items[d] : '')).join(', '));
  if (S.setSub === 'base' && S.tab === 'settings') renderSettings();
  rerender();
}

// ---------- 시작 ----------
async function loadStored() {
  await M.store.open();
  const set = await M.store.get('settings', 'main');
  if (set) { const s = Object.assign({}, set); delete s.key; S.saved = U.stripEmpty(s); }
  S.posts = await M.store.all('posts');
  S.slots = (await M.store.all('slots')).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.hour - b.hour) || (a.kind < b.kind ? -1 : 1)));
  S.rateCards = {};
  for (const rc of await M.store.all('rateCards')) S.rateCards[rc.ym] = { weekday: rc.weekday, weekend: rc.weekend };
  S.allocs = await M.store.all('allocs');
  S.manualPrices = await M.store.all('manualPrices');
  S.bookingSource = (await M.store.get('settings', 'bookingSource')) || null; // 부킹 슬롯 출처(바탕화면 파일 | 직접 올림)
  S.idMap = (await M.store.all('idMap')).sort((a, b) => (a.order || 0) - (b.order || 0));
  const hw = await M.store.get('settings', 'holidayWork'); // 휴일 근무를 손으로 바꾼 날 {날짜: true|false}
  S.holidayWork = (hw && hw.map) || {};
}

async function init() {
  $('#distDate').value = S.distDate;
  $('#distDate').addEventListener('change', ev => {
    if (!ev.target.value || ev.target.value === S.distDate) return;
    setDistDate(ev.target.value, true).catch(e => console.error(e));
  });
  window.addEventListener('focus', onWindowFocus);
  for (const b of $$('#tabs button')) b.onclick = () => showTab(b.dataset.tab);
  for (const b of $$('#setTabs button')) b.onclick = () => showSub(b.dataset.sub);
  wireSettings();
  try { await loadStored(); await loadPrevDay(); } catch (e) { console.error(e); alert('저장소를 열지 못했어요: ' + e.message); }
  for (const fn of window.UI_INIT || []) fn();
  try { await restoreFolder(); } catch (e) { console.error(e); folderUi(); }
  rerender();
  window.UI_READY = true;
  syncApiHolidays().catch(e => console.error(e));
}
window.UI_INIT = [];
document.addEventListener('DOMContentLoaded', () => { init().catch(e => console.error(e)); });

// 우측 위 [RAW 양식 받기](2026-12-01 사용자 요청): 공용폴더 00 DB_분배의 그달 '일반 DB 분배 RAW_YYYY_MM_.xlsx'를 내려받는다.
// 감시 프로그램이 온마 광고비 누적 단가를 채워 두는 양식이다. 그달 파일이 없으면 가장 최근 달 양식.
const RAW_FORM_RE = /^일반 DB 분배 RAW_\d{4}_\d{2}_\.xlsx$/;
function rawFormName(names, distDate) {
  const want = '일반 DB 분배 RAW_' + String(distDate || '').slice(0, 7).replace('-', '_') + '_.xlsx';
  const forms = names.filter(n => RAW_FORM_RE.test(n)).sort();
  return forms.includes(want) ? want : forms[forms.length - 1] || null;
}
async function downloadRawForm() {
  if (!S.fsRoot) { toast('먼저 공용폴더를 연결해 주세요'); return; }
  const name = rawFormName(await M.fsaccess.listFiles(S.fsRoot, U.DIST_DIR), S.distDate);
  if (!name) { toast('공용폴더 00 DB_분배에 RAW 양식(일반 DB 분배 RAW_YYYY_MM_.xlsx)이 없어요'); return; }
  downloadBlob(await M.fsaccess.readFile(S.fsRoot, U.DIST_DIR + '/' + name), name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  toast(name + '을 내려받았어요');
}
UI_INIT.push(() => { $('#btnRawForm').onclick = () => { downloadRawForm().catch(e => { console.error(e); toast('RAW 양식을 받지 못했어요: ' + e.message); }); }; });
