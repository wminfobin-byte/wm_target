// ⑤ 설정의 성과 글·부킹, ① RAW 단가
'use strict';

// ================= ⑤ 설정 › 성과 글 =================
let postDraft = null;
function postCumRows(rep) {
  const map = M.post.cumPriceMap(rep, M.post.ymForPick(rep));
  const fb = new Map((map.fallback || []).map(f => [f.key, f.ym]));
  return [...map.entries()].map(([k, v]) => '<tr><td>' + esc(k) + (fb.has(k) ? ' <span class="tag warn">' + esc(fb.get(k).slice(5).replace(/^0/, '')) + '월 누적</span>' : '') + '</td><td class="n">' + won(v) + '</td></tr>');
}
function previewPost() {
  const r = M.post.parseReport($('#postText').value);
  postDraft = r.ok ? r.report : null;
  if (!r.ok) { $('#postPreview').innerHTML = errBox(r.error); return; }
  const rep = r.report;
  const same = S.posts.find(p => p.id === rep.id);
  $('#postPreview').innerHTML =
    '<div class="msg ok">광고 기간 ' + esc(rep.start) + (rep.end !== rep.start ? ' ~ ' + esc(rep.end) : '') + ', 매체 ' + rep.mediaOrder.length + '개, ' +
    esc(M.post.ymForPick(rep)) + ' 누적 단가 ' + rep.cum.filter(c => c.ym === M.post.ymForPick(rep)).length + '개' +
    (same ? ' · 같은 기간 글이 있어 저장하면 덮어씁니다' : '') + '</div>' +
    (rep.warns.length ? '<div class="msg warn">' + rep.warns.map(esc).join('<br>') + '</div>' : '') +
    table(['단가 키', { t: '누적 단가', cls: 'n' }], postCumRows(rep), { maxh: '40vh' });
}
async function savePost() {
  if (!postDraft) previewPost();
  if (!postDraft) return;
  postDraft.savedAt = Date.now();
  await M.store.put('posts', postDraft);
  S.posts = S.posts.filter(p => p.id !== postDraft.id).concat([postDraft]);
  toast('온마 광고비 글을 저장했습니다');
  $('#postText').value = ''; postDraft = null; $('#postPreview').innerHTML = '';
  renderPost();
}
function renderPost() {
  const picked = M.post.pickPost(S.posts, S.distDate);
  const eff = effectivePost();
  $('#postUsing').innerHTML = eff
    ? '<div class="msg ok">' + esc(S.distDate) + ' 분배에 쓰는 글: 온마 광고비 ' + esc(eff.start) + (eff.end !== eff.start ? ' ~ ' + esc(eff.end) : '') +
      (S.chosenPostId ? ' (직접 고름) <button class="ghost small" id="btnPostAuto">자동으로 되돌리기</button>' : ' (자동)') + '</div>'
    : '<div class="msg warn">' + esc(S.distDate) + ' 분배에 쓸 글이 없습니다. 이틀 전까지 끝난 글이 필요합니다. 누적 단가 없이 일괄 단가로 계산합니다.</div>';
  const list = S.posts.slice().sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : (b.savedAt || 0) - (a.savedAt || 0)));
  const rows = list.map(p => {
    const isEff = eff && p.id === eff.id;
    const tag = isEff ? '<span class="tag ok">이번 분배에 쓰임</span>' : (picked && p.id === picked.id ? '<span class="tag">자동 선택 글</span>' : '');
    const ym = M.post.ymForPick(p);
    return '<tr class="' + (isEff ? 'hi' : '') + '"><td>' + esc(p.start) + (p.end !== p.start ? ' ~ ' + esc(p.end) : '') + '</td>' +
      '<td>' + new Date(p.savedAt || 0).toLocaleString('ko-KR') + '</td><td>' + (p.source === 'mm' ? '메터모스트' : '직접') + '</td><td class="n">' + p.cum.filter(c => c.ym === ym).length + '</td><td>' + tag + '</td>' +
      '<td><button class="ghost small" data-puse="' + esc(p.id) + '">이 글 쓰기</button> <button class="ghost small" data-pview="' + esc(p.id) + '">보기</button> ' +
      '<button class="danger small" data-pdel="' + esc(p.id) + '">삭제</button></td></tr>';
  });
  $('#postHistory').innerHTML = list.length ? table(['광고 기간', '올린·저장 시각', '출처', { t: '누적 단가 수', cls: 'n' }, '', ''], rows) : '<p class="help">저장한 글이 없습니다.</p>';
  const auto = $('#btnPostAuto'); if (auto) auto.onclick = () => { S.chosenPostId = null; renderPost(); };
}
RENDER.post = renderPost;
UI_INIT.push(() => {
  $('#btnPostPreview').onclick = previewPost;
  $('#btnPostSave').onclick = () => savePost().catch(e => alert(e.message));
  $('#postHistory').addEventListener('click', async ev => {
    const d = ev.target.dataset || {};
    if (d.puse) { S.chosenPostId = d.puse; renderPost(); toast('이 글의 누적 단가를 씁니다'); }
    if (d.pview) { const p = S.posts.find(x => x.id === d.pview); if (p) { $('#postText').value = p.text; previewPost(); window.scrollTo(0, 0); } }
    if (d.pdel && confirm('이 글을 지우시겠습니까?')) {
      await M.store.del('posts', d.pdel); S.posts = S.posts.filter(p => p.id !== d.pdel);
      if (S.chosenPostId === d.pdel) S.chosenPostId = null; renderPost();
    }
  });
});

// ================= ⑤ 설정 › 부킹 =================
const slotKey = s => U.slotId(s.date, s.hour, s.kind);
async function saveSlots(merged) {
  S.slots = merged.map(s => Object.assign({}, s, { id: slotKey(s) }));
  await M.store.replaceAll('slots', S.slots);
}
async function onBooking(buf) {
  const st = cfg();
  const res = await M.booking.parseBooking(buf, { XLSX, JSZip }, st);
  if (!res.slots.length && res.warnings.length) throw new Error(res.warnings[0]);
  const old = new Map(S.slots.map(s => [slotKey(s), s]));
  const fileSlots = res.slots.map(s => {
    const o = old.get(slotKey(s));
    // 같은 칸이 그대로면 이전 확인 표시를 이어 간다
    if (o && o.confirmed && o.source === 'file' && o.cellAmount === s.cellAmount && o.class === s.class) s.confirmed = true;
    return s;
  });
  const manual = S.slots.filter(s => s.source === 'manual');
  await saveSlots(M.booking.mergeSlots(fileSlots, manual));
  for (const [ym, rc] of Object.entries(res.rateCards)) { S.rateCards[ym] = rc; await M.store.put('rateCards', { ym, weekday: rc.weekday, weekend: rc.weekend }); }
  S.bookingWarnings = res.warnings;
  toast('슬롯 ' + res.slots.length + '개를 읽었습니다');
}
function rawSlotCounts() { return U.countRawBySlot(S.rawAll.filter(r => S.selectedRounds.has(r.round))); }

function renderBooking() {
  const st = cfg();
  const view = S.slots.filter(s => S.showAllSlots || U.inCurPrevMonth(s.date, S.distDate));
  const checks = view.filter(s => s.check);
  const open = checks.filter(s => !s.confirmed);
  const months = Object.keys(S.rateCards).sort();
  $('#bookingSummary').innerHTML = S.slots.length
    ? '<div class="cards">' +
      '<div class="card"><div class="k">저장된 슬롯</div><div class="v">' + S.slots.length.toLocaleString() + '</div></div>' +
      '<div class="card"><div class="k">' + (S.showAllSlots ? '전체 기간' : '이번 달과 지난달') + '</div><div class="v">' + view.length.toLocaleString() + '</div></div>' +
      '<div class="card"><div class="k">확인 필요 (남은 것)</div><div class="v">' + checks.length + ' (' + open.length + ')</div></div>' +
      '<div class="card"><div class="k">정가표</div><div class="v">' + months.length + '개월</div></div></div>'
    : '<div class="msg warn">부킹 파일을 올려 주세요. 슬롯과 정가표는 저장되어 다음에도 남습니다.</div>';
  const w = S.bookingWarnings.filter(x => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(x); return S.showAllSlots || !m || U.inCurPrevMonth(m[1], S.distDate); });
  $('#bookingWarnings').innerHTML = w.length ? '<details><summary>파일 읽기 경고 ' + w.length + '건 (펼치기)</summary><ul>' + w.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></details>' : '';

  const counts = rawSlotCounts();
  const shown = S.onlyCheck ? checks : view;
  const rows = shown.map(s => {
    const id = slotKey(s);
    const cost = M.booking.slotCost(s, st);
    const raw = counts[id] ? Object.entries(counts[id]).map(([p, n]) => p + ' ' + n).join(', ') : '';
    const chk = s.check ? (s.confirmed ? '<span class="tag ok">확인함</span> <button class="ghost small" data-unconf="' + esc(id) + '">취소</button>' : '<button class="small" data-conf="' + esc(id) + '">확인</button>') : '';
    const del = s.source === 'manual' ? ' <button class="danger small" data-sdel="' + esc(id) + '">삭제</button>' : '';
    return '<tr class="' + (s.check && !s.confirmed ? 'check' : s.date === S.distDate ? 'hi' : '') + '"><td>' + esc(s.date) + '</td><td class="n">' + s.hour + '시</td><td>' + esc(s.kind) + '</td><td>' + esc(s.class) + (s.discountPct != null ? ' ' + s.discountPct + '%' : '') + '</td>' +
      '<td class="n">' + won(s.listPrice) + '</td><td class="n">' + won(s.cellAmount) + '</td><td class="n">' + won(cost) + '</td><td>' + chk + del + '</td>' +
      '<td>' + esc(s.source === 'manual' ? '수기' : '파일') + '</td><td>' + esc(raw) + '</td><td>' + esc(s.note || '') + '</td></tr>';
  });
  $('#slotTable').innerHTML = shown.length ? table(['날짜', { t: '시간', cls: 'n' }, '종류', '구분', { t: '정가', cls: 'n' }, { t: '칸 금액', cls: 'n' }, { t: '광고비', cls: 'n' }, '확인', '출처', 'RAW 분배 수', '메모'], rows) : '';
  renderManualPreview();
  renderBookingSource();
}

function manualInput() {
  const cls = (document.querySelector('input[name=mClass]:checked') || {}).value || '정가';
  const inp = {
    date: $('#mDate').value, hour: +$('#mHour').value, kind: (document.querySelector('input[name=mKind]:checked') || {}).value || 'tb',
    class: cls, holiday: $('#mHoliday').checked,
  };
  const list = U.parseNum($('#mList').value), amt = U.parseNum($('#mAmount').value), p = U.parseNum($('#mPct').value);
  if (list !== undefined) inp.listPrice = list;
  if (amt !== undefined) inp.amount = amt;
  if (cls === '미판' && p !== undefined) inp.discountPct = p;
  return inp;
}
function renderManualPreview() {
  const inp = manualInput();
  if (!inp.date) { $('#mPreview').textContent = '날짜를 고르면 정가표에서 정가를 불러옵니다.'; return; }
  const s = M.booking.makeManualSlot(inp, S.rateCards, cfg());
  const wk = M.booking.isWeekend(inp.date, cfg().holidays) || inp.holiday;
  const listTxt = '정가 ' + won(s.listPrice) + (wk ? '(주말)' : '(평일)');
  let calc;
  if (s.class === '정가') calc = listTxt + ' × ' + Math.round(cfg().listPriceRate * 100) + '%';
  else if (s.class === '미판') calc = s.cellAmount != null ? '미판 금액 ' + won(s.cellAmount) : (s.discountPct != null ? listTxt + ' × ' + (100 - s.discountPct) + '%' : '미판 %나 금액을 넣어 주세요');
  else if (s.class === '무상') calc = '평일 정가 ' + won(s.freeBase) + ' × ' + Math.round(cfg().freeRate * 100) + '%';
  else calc = '직접 넣은 금액';
  $('#mPreview').textContent = '→ ' + calc + ' = 광고비 ' + won(s.cost) + (s.check ? '  (확인 필요)' : '');
  if (!$('#mList').value && s.listPrice) $('#mList').placeholder = won(s.listPrice);
}
async function addManual() {
  const inp = manualInput();
  if (!inp.date) { alert('날짜를 골라 주세요.'); return; }
  const s = M.booking.makeManualSlot(inp, S.rateCards, cfg());
  const manual = S.slots.filter(x => x.source === 'manual' && slotKey(x) !== slotKey(s)).concat([s]);
  const file = S.slots.filter(x => x.source !== 'manual');
  await saveSlots(M.booking.mergeSlots(file, manual));
  toast('수기 부킹을 추가했습니다');
  $('#mAmount').value = ''; $('#mPct').value = ''; $('#mList').value = '';
  renderBooking();
}
async function setConfirmed(ids, on) {
  const set = new Set(ids);
  const changed = [];
  for (const s of S.slots) if (set.has(slotKey(s))) { s.confirmed = on; changed.push(s); }
  await M.store.putMany('slots', changed);
}

// 지금 저장된 파일 슬롯이 어디서 왔는지: 바탕화면 파일(저절로) | 직접 올림
async function setBookingSource(kind, name, extra) {
  S.bookingSource = Object.assign({ key: 'bookingSource', kind, name, at: Date.now() }, extra || {});
  try { await M.store.put('settings', S.bookingSource); } catch (e) { console.error(e); }
}
function bookingSourceText(src) {
  if (!src || !src.name) return '';
  const when = feedTime(src.at);
  return src.kind === 'desktop'
    ? '지금 슬롯: 바탕화면 파일 ' + src.name + ' (' + when + '에 저절로 불러옴)'
    : '지금 슬롯: 직접 올림 ' + src.name + ' (' + when + ')';
}
function renderBookingSource() {
  const t = bookingSourceText(S.bookingSource);
  $('#bookingSource').innerHTML = t ? '<div class="msg ' + (S.bookingSource.kind === 'desktop' ? 'ok' : 'warn') + '">' + esc(t) + '</div>' : '';
}

// 분배일 슬롯 배분 표 (① RAW 단가 탭에 있다. 오늘 작업 탭도 유입 DB가 빠진 슬롯만 골라 같은 표를 쓴다)
const allocKey = (slotId, product) => slotId + '|' + String(product).toLowerCase();
function renderAlloc() { renderAllocInto($('#allocTable')); }
// el: 표를 넣을 칸. onlyIds: 이 슬롯만(없으면 분배일 슬롯 전체)
function renderAllocInto(el, onlyIds) {
  // 표 안 칸에 커서가 있으면 먼저 내보낸다(표를 다시 그리며 칸이 사라질 때 change가 겹쳐 나지 않게)
  const ae = document.activeElement;
  if (ae && ae !== document.body && el.contains(ae)) ae.blur();
  const st = cfg();
  const counts = rawSlotCounts();
  const ids = new Set(S.slots.filter(s => s.date === S.distDate).map(slotKey));
  for (const id of Object.keys(counts)) if (id.startsWith(S.distDate + '|')) ids.add(id);
  for (const a of S.allocs) if (a.slotId.startsWith(S.distDate + '|')) ids.add(a.slotId);
  // RAW에 들어온 전일 슬롯(전일 오후 예상에 없던 저녁·예상 밖 슬롯은 정상 단가라 유입 DB가 필요하다)
  for (const id of Object.keys(counts)) if (id.split('|')[0] < S.distDate) ids.add(id);
  const carried = S.prevDay && S.prevDay.carried ? new Set(S.prevDay.carried) : null;
  const list = [...ids].filter(id => !onlyIds || onlyIds.includes(id)).sort((a, b) => { const [da, ha, ka] = a.split('|'), [db, hb, kb] = b.split('|'); return (da < db ? -1 : da > db ? 1 : 0) || (+ha - +hb) || (ka < kb ? -1 : 1); });
  if (!list.length) { el.innerHTML = '<p class="help">' + esc(S.distDate) + ' 슬롯이 없습니다.</p>'; return; }
  const bad = U.shareProblems(S.allocs.filter(a => list.includes(a.slotId)));
  const rows = [];
  for (const id of list) {
    const [date, hour, kind] = id.split('|');
    const slot = S.slots.find(s => slotKey(s) === id);
    const cost = slot ? M.booking.slotCost(slot, st) : null;
    const prods = new Set(S.allocs.filter(a => a.slotId === id).map(a => a.product));
    for (const p of Object.keys(counts[id] || {})) prods.add(p);
    // 분배표 오후 열의 슬롯 상품도(12시(영, 일)이면 영어·일본어 둘 다 비중 칸이 생긴다)
    if (S.plan) for (const col of S.plan.columns) if (col.kind === 'slot' && date === S.distDate && col.hour === +hour && col.slotKind === kind) prods.add(col.product);
    const prevTag = date < S.distDate ? (carried && carried.has(id) ? ' (전일 예상 반영, 0원)' : carried ? ' (전일 예상에 없음, 정상 단가)' : ' (전일 기록 없음, 정상 단가)') : '';
    const head = (date !== S.distDate ? date.slice(5) + ' ' : '') + hour + '시 ' + kind + (slot ? '' : ' (슬롯 없음)') + (slot && slot.check && !slot.confirmed ? ' (확인 필요)' : '') + prevTag +
      (bad[id] !== undefined ? ' (비중 합 ' + bad[id] + '%)' : '');
    const plist = [...prods];
    if (!plist.length) plist.push(null);
    plist.forEach((p, i) => {
      const a = p ? S.allocs.find(x => x.key === allocKey(id, p)) : null;
      const u = p && a && cost != null ? M.naver.slotUnitPrices({ cost, kind, product: p, share: a.share, inflowDb: a.inflowDb }, st) : null;
      rows.push('<tr class="' + (slot ? '' : 'check') + '"><td>' + (i === 0 ? esc(head) : '') + '</td><td class="n">' + (i === 0 ? won(cost) : '') + '</td>' +
        '<td>' + (p ? esc(p) : '<span class="help">상품 없음</span>') + '</td>' +
        (p ? '<td><input type="text" class="narrow" data-ashare="' + esc(allocKey(id, p)) + '" value="' + esc(a && a.share != null ? pct(a.share) : '') + '" placeholder="100"> %</td>' +
          '<td><input type="text" class="narrow" data-adb="' + esc(allocKey(id, p)) + '" value="' + esc(a && a.inflowDb != null ? a.inflowDb : '') + '"></td>' : '<td></td><td></td>') +
        '<td class="n">' + ((counts[id] || {})[p] || '') + '</td><td class="n">' + (u ? won(u.target) : '') + '</td><td class="n">' + (u ? won(u.actual) : '') + '</td>' +
        '<td>' + (i === 0 ? '<input type="text" size="7" placeholder="상품 추가" data-anew="' + esc(id) + '">' : '') + (p && a ? ' <button class="danger small" data-adel="' + esc(allocKey(id, p)) + '">지움</button>' : '') + '</td></tr>');
    });
  }
  const badIds = Object.keys(bad);
  el.innerHTML = (badIds.length ? '<div class="msg warn">한 슬롯의 상품 비중 합이 100%가 아닙니다(빈칸은 100%): ' +
      badIds.map(id => esc(id.replace(/\|/g, ' ')) + ' ' + bad[id] + '%').join(', ') + '</div>' : '') +
    table(['슬롯', { t: '광고비', cls: 'n' }, '상품', '비중', '유입 DB', { t: 'RAW 분배 수', cls: 'n' }, { t: '목표 단가', cls: 'n' }, { t: '실제 단가', cls: 'n' }, ''], rows);
}
// 배분 표 칸 바뀜·지움 버튼. 처리했으면 true(부른 쪽이 화면을 다시 그린다)
async function onAllocChange(ev) {
  const d = ev.target.dataset || {};
  if (d.ashare) await saveAlloc(d.ashare, 'share', ev.target.value); // 잘못된 값이면 저장하지 않고 표를 다시 그려 이전 값으로
  else if (d.adb) await saveAlloc(d.adb, 'inflowDb', ev.target.value);
  else if (d.anew) {
    const p = ev.target.value.trim().toLowerCase(); if (!p) return false;
    const [date, hour, kind] = d.anew.split('|');
    const a = { key: allocKey(d.anew, p), slotId: U.slotId(date, hour, kind), product: p, share: null, inflowDb: null };
    if (!S.allocs.find(x => x.key === a.key)) { S.allocs.push(a); await M.store.put('allocs', a); }
  } else return false;
  return true;
}
async function onAllocClick(ev) {
  const k = ev.target.dataset && ev.target.dataset.adel; if (!k) return false;
  S.allocs = S.allocs.filter(a => a.key !== k); await M.store.del('allocs', k);
  return true;
}
async function saveAlloc(key, field, text) {
  const [date, hour, kind, product] = key.split('|');
  const slotId = U.slotId(date, hour, kind);
  let share;
  if (field === 'share') {
    const r = U.validShareText(text); // 화면은 %, 저장은 0~1. 100 초과·음수는 받지 않는다.
    if (r.error) { alert(r.error); return false; }
    share = r.value;
  }
  let a = S.allocs.find(x => x.key === key);
  if (!a) { a = { key, slotId, product, share: null, inflowDb: null }; S.allocs.push(a); }
  const v = U.parseNum(text);
  if (field === 'share') a.share = share;
  else a.inflowDb = v === undefined ? null : v;
  await M.store.put('allocs', a);
  return true;
}

RENDER.booking = renderBooking;
UI_INIT.push(() => {
  // 직접 올림(파일 고르기·끌어 놓기·공용폴더에서 열기)은 출처를 '직접 올림'으로 남긴다
  fileBox('fb-booking', { label: '부킹 파일 (네이버_부킹_현황_*.xlsx)', kind: 'booking', accept: '.xlsx', onLoad: async (buf, name) => { await onBooking(buf, name); await setBookingSource('manual', name); } });
  $('#mHour').innerHTML = Array.from({ length: 24 }, (_, h) => '<option value="' + h + '">' + String(h).padStart(2, '0') + '시</option>').join('');
  $('#mDate').value = S.distDate;
  for (const el of $$('#manualForm input, #manualForm select')) el.addEventListener('input', renderManualPreview);
  $('#btnManualAdd').onclick = () => addManual().catch(e => alert(e.message));
  $('#slotShowAll').onchange = ev => { S.showAllSlots = ev.target.checked; renderBooking(); };
  $('#slotOnlyCheck').onchange = ev => { S.onlyCheck = ev.target.checked; renderBooking(); };
  $('#btnConfirmMonth').onclick = async () => {
    const ym = S.distDate.slice(0, 7);
    const ids = S.slots.filter(s => s.check && !s.confirmed && s.date.slice(0, 7) === ym).map(slotKey);
    if (!ids.length) { toast(ym + ' 확인 필요 슬롯이 없습니다'); return; }
    if (!confirm(ym + ' 확인 필요 슬롯 ' + ids.length + '개를 모두 확인 처리하시겠습니까?')) return;
    await setConfirmed(ids, true); renderBooking();
  };
  $('#slotTable').addEventListener('click', async ev => {
    const d = ev.target.dataset || {};
    if (d.conf) { await setConfirmed([d.conf], true); renderBooking(); }
    if (d.unconf) { await setConfirmed([d.unconf], false); renderBooking(); }
    if (d.sdel && confirm('이 수기 슬롯을 지우시겠습니까?')) { S.slots = S.slots.filter(s => slotKey(s) !== d.sdel); await M.store.del('slots', d.sdel); renderBooking(); }
  });
  $('#allocTable').addEventListener('change', async ev => { if (await onAllocChange(ev)) renderRaw(); }); // 비중·유입 DB가 바뀌면 단가도 다시 매긴다
  $('#allocTable').addEventListener('click', async ev => { if (await onAllocClick(ev)) renderRaw(); });
});

// ================= ⑤ 설정 › 저절로 불러오기 =================
// cms_auto/perf_feed.mjs(감시 프로그램)가 config/에 가져다 둔 메터모스트 성과 글과 바탕화면 부킹 파일을 읽는다.
// 저장·계산은 직접 붙여 넣기·직접 올리기와 같은 길(posts 저장소, onBooking)이다. 파일이 없으면(file://로 열었거나 감시 프로그램이 꺼짐) 안내만 한다.
const FEED_DIR = 'config/';
// 인터넷 주소(GitHub Pages)로 열면 이 PC의 config/를 읽을 수 없다. 그때는 감시 프로그램이 공용폴더 00 DB_분배/_자동백업/에도 둔 같은 파일을 읽는다.
const FEED_SHARE_DIR = () => U.DIST_DIR + '/_자동백업/';
const feedWhy = () => (!S.fsRoot ? '공용폴더를 연결하면 감시 프로그램이 올려 둔 파일을 저절로 불러옵니다.' : '감시 프로그램이 꺼져 있는 것 같습니다(공용폴더 _자동백업에 파일이 없습니다).');
const feedTime = ms => (ms ? new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const feedMsg = (id, cls, text) => { const el = $(id); el.textContent = text; el.closest('.box').className = 'box' + (cls ? ' msg ' + cls : ''); };
// config/(Live Server) 먼저, 안 되면 연결된 공용폴더 _자동백업/에서 읽는다
async function fetchFeed(name, kind) {
  try {
    const r = await fetch(FEED_DIR + name, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await (kind === 'buf' ? r.arrayBuffer() : r.json());
  } catch (e) {
    if (!S.fsRoot) throw e;
    const buf = await M.fsaccess.readFile(S.fsRoot, FEED_SHARE_DIR() + name);
    return kind === 'buf' ? buf : JSON.parse(new TextDecoder().decode(buf));
  }
}
async function loadPostFeed() {
  let feed;
  try { feed = await fetchFeed('perf-posts.json'); }
  catch (e) {
    feedMsg('#postFeedMsg', 'warn', '메터모스트 글을 저절로 불러오지 못했습니다. ' + feedWhy() + ' 아래에 글을 직접 붙여 넣어도 됩니다.');
    return { error: e.message };
  }
  const m = M.autofeed.mergeFeed(S.posts, feed, M.post.parseReport);
  if (m.save.length) {
    await M.store.putMany('posts', m.save);
    const ids = new Set(m.save.map(p => p.id));
    S.posts = S.posts.filter(p => !ids.has(p.id)).concat(m.save);
  }
  feedMsg('#postFeedMsg', m.ok ? 'ok' : 'warn', M.autofeed.postFeedNote(m) + (m.failed ? ' · 읽지 못한 글 ' + m.failed + '개' : ''));
  const held = M.autofeed.heldNote(m);
  $('#postFeedHeld').innerHTML = held ? '<div class="msg warn">' + esc(held) + '</div>' : '';
  return m;
}
async function loadBookingFeed(force) {
  let meta;
  try { meta = await fetchFeed('booking-latest.json'); }
  catch (e) {
    feedMsg('#bookingFeedMsg', 'warn', '바탕화면 부킹 파일을 저절로 불러오지 못했습니다. ' + feedWhy() + ' 아래에서 파일을 직접 올려도 됩니다.');
    return { error: e.message };
  }
  const desc = (meta.name || '') + ' (파일 시각 ' + feedTime(meta.mtime) + ')';
  const last = await M.store.get('settings', 'bookingFeed');
  if (!force && !M.autofeed.bookingIsNew(meta, last)) {
    feedMsg('#bookingFeedMsg', 'ok', '바탕화면 부킹 파일: ' + desc + ' · ' + feedTime(last.loadedAt) + '에 불러온 파일입니다');
    return { loaded: false, name: meta.name };
  }
  feedMsg('#bookingFeedMsg', '', '부킹 파일을 읽는 중… ' + desc);
  try {
    const buf = await fetchFeed('booking-latest.xlsx', 'buf');
    await onBooking(buf, meta.name);
    await setBookingSource('desktop', meta.name, { mtime: meta.mtime });
    const n = document.querySelector('#fb-booking .name'); if (n) n.textContent = meta.name + ' (저절로 불러옴)';
    await M.store.put('settings', { key: 'bookingFeed', name: meta.name, mtime: meta.mtime, copiedAt: meta.copiedAt, loadedAt: Date.now() });
    feedMsg('#bookingFeedMsg', 'ok', '바탕화면 부킹 파일을 불러왔습니다: ' + desc);
    return { loaded: true, name: meta.name };
  } catch (e) {
    console.error(e);
    feedMsg('#bookingFeedMsg', 'bad', '부킹 파일을 읽지 못했습니다: ' + desc + ' · ' + e.message + ' · 아래에서 직접 올려 주세요.');
    return { error: e.message };
  }
}
// 시작할 때 한 번. 끝나면 화면을 다시 그린다(누적 단가·슬롯이 바뀌므로). Playwright 확인용으로 window.UI_FEED에 둔다.
async function loadFeeds(forceBooking) {
  const out = {};
  try { out.posts = await loadPostFeed(); } catch (e) { console.error(e); out.posts = { error: e.message }; }
  try { out.booking = await loadBookingFeed(forceBooking); } catch (e) { console.error(e); out.booking = { error: e.message }; }
  rerender();
  return out;
}
UI_INIT.push(() => {
  $('#btnPostFeed').onclick = async () => { await loadPostFeed().catch(e => alert(e.message)); rerender(); };
  // [다시 불러오기]는 같은 파일이어도 다시 읽는다
  $('#btnBookingFeed').onclick = async () => { await loadBookingFeed(true).catch(e => alert(e.message)); rerender(); };
  window.UI_FEED = loadFeeds(false);
});

// ================= ① RAW 단가 =================
function onRaw(buf, name) {
  const wb = readBook(buf);
  const rows = M.inputs.readRaw(wb);
  rows.forEach((r, i) => { r._k = 'raw:' + i; });
  S.rawAll = rows; S.rawName = name;
  S.rounds = M.inputs.listRounds(rows);
  S.selectedRounds = new Set(S.rounds.map(r => r.round));
  clearOverrides('raw:');
  toast('RAW ' + rows.length + '행을 읽었습니다');
}
function readTalkisRows() {
  const rows = M.inputs.readTalkis(S.talkisWb, S.talkisSheet, S.distDate);
  rows.forEach((r, i) => { r._k = 'talkis:' + i; });
  return rows;
}
function onTalkis(buf, name) {
  const wb = readBook(buf);
  const pref = ['분배수량_누적', '분배수량_차수별', '톡이즈 자동'];
  S.talkisWb = wb; S.talkisName = name;
  // 시트 이름은 공백·밑줄을 빼고 맞춘다('분배수량 누적'도 찾음)
  S.talkisSheet = pref.map(n => M.inputs.findSheetName(wb, n)).find(Boolean) || wb.SheetNames[0];
  S.talkisRows = readTalkisRows();
  clearOverrides('talkis:');
}
const hm = d => (d ? String(d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '');

function renderRaw() {
  // 차수
  if (S.rounds.length) {
    const rows = S.rounds.map(r => '<tr><td><label><input type="checkbox" data-round="' + esc(r.round) + '"' + (S.selectedRounds.has(r.round) ? ' checked' : '') + '> ' + esc(r.round || '(빈 차수)') + '</label></td>' +
      '<td class="n">' + r.count + '</td><td>' + hm(r.minInflow) + ' ~ ' + hm(r.maxInflow) + '</td></tr>');
    const sel = S.rawAll.filter(r => S.selectedRounds.has(r.round)).length;
    $('#roundBox').innerHTML = '<div class="row"><strong>차수 선택</strong> <span>' + sel + ' / ' + S.rawAll.length + '행</span>' +
      '<button class="ghost small" id="btnRoundAll">전체 선택</button><button class="ghost small" id="btnRoundNone">전체 해제</button></div>' +
      table(['차수', { t: '행 수', cls: 'n' }, '유입 시각'], rows, { maxh: '40vh' });
    $('#btnRoundAll').onclick = () => { S.selectedRounds = new Set(S.rounds.map(r => r.round)); renderRaw(); };
    $('#btnRoundNone').onclick = () => { S.selectedRounds = new Set(); renderRaw(); };
  } else $('#roundBox').innerHTML = '';
  // 톡이즈
  if (S.talkisWb) {
    $('#talkisBox').innerHTML = '<div class="row"><label>시트 <select id="talkisSheet">' + S.talkisWb.SheetNames.map(n => '<option' + (n === S.talkisSheet ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' +
      '<span>분배일 ' + esc(S.distDate) + ' 행 <strong>' + S.talkisRows.length + '</strong>개</span></div>';
    $('#talkisSheet').onchange = ev => {
      S.talkisSheet = ev.target.value;
      clearOverrides('talkis:');
      try { S.talkisRows = readTalkisRows(); } catch (e) { S.talkisRows = []; alert(e.message); }
      renderRaw();
    };
  } else $('#talkisBox').innerHTML = '';

  const c = compute();
  const p = c.post;
  $('#postInfo').innerHTML = p
    ? '<p class="help">누적 단가: 온마 광고비 ' + esc(p.start) + (p.end !== p.start ? ' ~ ' + esc(p.end) : '') + ' 글의 ' + esc(M.post.ymForPick(p)) + ' 값</p>' +
      ((c.cumMap && c.cumMap.fallback) || []).map(f => '<div class="msg warn">' + esc(f.key) + ': ' + esc(M.post.ymForPick(p).slice(5).replace(/^0/, '')) + '월 누적이 '-'라 ' + esc(f.ym.slice(5).replace(/^0/, '')) + '월 누적 ' + won(f.cpa) + '을 씁니다</div>').join('')
    : '<div class="msg warn">쓸 온마 광고비 글이 없어 누적 단가 없이 계산합니다(⑤ 설정의 온마 광고비).</div>';
  if (!c.rows.length) { $('#ruleSummary').innerHTML = '<p class="help">RAW나 톡이즈 파일을 올리면 단가를 매깁니다.</p>'; $('#dupList').innerHTML = ''; $('#prevDayBox').innerHTML = ''; $('#reviewList').innerHTML = ''; renderMp(); renderAlloc(); return; }

  const sum = U.ruleSummary(c.priced);
  const label = { '전일 예상 반영': '전일 예상 반영 (0원)' };
  const total = c.priced.reduce((a, r) => a + (Number.isFinite(+r.target) && r.target != null ? +r.target : 0), 0);
  $('#ruleSummary').innerHTML = table(['규칙', { t: '행 수', cls: 'n' }, { t: '금액(목표)', cls: 'n' }],
    Object.entries(sum).map(([k, v]) => '<tr class="' + (k === '미매칭' && v.count ? 'check' : v.count ? '' : 'dim') + '"><td>' + esc(label[k] || k) + '</td><td class="n">' + v.count + '</td><td class="n">' + won(v.target) + '</td></tr>')
      .concat(['<tr><td><strong>합계</strong></td><td class="n"><strong>' + c.priced.length + '</strong></td><td class="n"><strong>' + won(total) + '</strong></td></tr>']));

  // 전일 슬롯: 어느 기록을 기준으로 0원을 매겼는지, 기록이 없어 정상 단가로 매긴 행
  const prevRows = c.priced.filter(r => r.noPrevRecord);
  const zeroN = c.priced.filter(r => r.rule === '전일 예상 반영').length;
  const pd = S.prevDay;
  $('#prevDayBox').innerHTML = (pd && pd.carried
      ? '<p class="help">전일 오후 예상 기록: ' + esc(pd.date) + ' 슬롯 ' + pd.carried.length + '개(' + esc(pd.carried.map(x => x.replace(/\|/g, ' ')).join(', ') || '없음') + '). 이 슬롯의 전일 DB ' + zeroN + '행을 0원으로 했습니다.</p>'
      : '') +
    (prevRows.length
      ? '<div class="msg warn">전일 오후 예상 기록이 없습니다' + (pd ? '(' + esc(pd.date) + ' 기록에 오후 예상 슬롯이 저장되지 않음)' : '') + '. 전일 슬롯 ' + prevRows.length + '행을 0원으로 만들지 않고 정상 단가로 매겼습니다. 전날 오후 예상에 들어간 슬롯이면 확인해 주세요.</div>' +
        table(['슬롯', '코드', { t: '행 수', cls: 'n' }, { t: '금액(목표)', cls: 'n' }, '결과'], U.groupBy(prevRows, r => (U.slotRefOfRow(r) || {}).slotId + '\u0001' + r.code).map(g => {
          const [sid, code] = g.key.split('\u0001');
          return '<tr class="check"><td>' + esc(String(sid).replace(/\|/g, ' ')) + '</td><td>' + esc(code) + '</td><td class="n">' + g.items.length + '</td><td class="n">' + won(g.items.reduce((a, r) => a + (+r.target || 0), 0)) + '</td><td>' + esc(g.items[0].rule === '미매칭' ? '미매칭: ' + g.items[0].reason : g.items[0].rule) + '</td></tr>';
        }), { maxh: '40vh' })
      : '');

  const dups = c.priced.filter(r => /중복 확인/.test(r.reason || ''));
  $('#dupList').innerHTML = dups.length
    ? '<div class="msg warn">오후 예상 시간대(' + cfg().afternoonCutoffHour + '시 이후) 슬롯 단가 행이 ' + dups.length + '개 있습니다. 오후 예상(②)과 겹치지 않는지 확인해 주세요.</div>' +
      table(['코드', { t: '행 수', cls: 'n' }, { t: '금액(목표)', cls: 'n' }], U.groupBy(dups, r => r.code).map(g => '<tr><td>' + esc(g.key) + '</td><td class="n">' + g.items.length + '</td><td class="n">' + won(g.items.reduce((a, r) => a + r.target, 0)) + '</td></tr>'))
    : '';

  // 확인할 행: 수기값 없는 기준 결과에서 미매칭·일괄 행을 사유 → 코드로 묶는다
  const review = c.base.filter(r => r.rule === '미매칭' || r.rule === '일괄');
  const ORDER = ['슬롯 없음', '유입 DB 미입력', '슬롯 광고비 없음', '슬롯 확인 필요', '코드 시각 해석 실패', '유입 시각 없음', '누적 단가 없음'];
  const reasonOf = r => (r.rule === '일괄' ? '누적 단가 없음 (일괄 단가)' : r.reason);
  const groups = U.groupBy(review, reasonOf).sort((a, b) => {
    const ia = ORDER.findIndex(o => a.key.startsWith(o)), ib = ORDER.findIndex(o => b.key.startsWith(o));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  let html = '';
  for (const g of groups) {
    const bulk = g.key.startsWith('누적 단가 없음');
    const codes = U.groupBy(g.items, r => r.code);
    const rows = codes.map(cg => {
      const ov = S.overrides.get(cg.items[0]._k);
      const ids = [...new Set(cg.items.map(r => r.consultantId || r.obName || ''))].filter(Boolean);
      const t = cg.items.map(r => r.inflowAt).filter(Boolean).sort((a, b) => a - b);
      return '<tr><td>' + esc(cg.key || '(코드 없음)') + '</td><td class="n">' + cg.items.length + '</td><td>' + esc(cg.items[0].src === 'talkis' ? '톡이즈' : '뇌새김') + '</td>' +
        '<td>' + (t.length ? hm(t[0]) + (t.length > 1 ? ' ~ ' + hm(t[t.length - 1]) : '') : '') + '</td><td>' + ids.length + '명</td>' +
        (bulk ? '<td class="n">' + won(cg.items[0].target) + '</td>' : '') +
        '<td><input type="text" class="num" data-ovgrp="' + esc(g.key) + '\u0001' + esc(cg.key) + '" value="' + esc(ov != null ? ov : '') + '" placeholder="단가"></td></tr>';
    });
    html += '<h4>' + esc(g.key) + ' <span class="tag ' + (bulk ? 'warn' : 'bad') + '">' + g.items.length + '행</span></h4>' +
      table(['코드', { t: '행 수', cls: 'n' }, '브랜드', '유입 시각', '상담원'].concat(bulk ? [{ t: '일괄 단가', cls: 'n' }] : []).concat(['수기 단가']), rows, { maxh: '40vh' });
  }
  $('#reviewList').innerHTML = html || '<div class="msg ok">미매칭 행이 없습니다.</div>';
  S._reviewGroups = groups;
  renderMp();
  renderAlloc();
}
function renderMp() {
  const rows = S.manualPrices.map(m => '<tr><td>' + esc(m.pattern) + '</td><td class="n">' + won(m.target) + '</td><td>' + esc(m.note || '') + '</td><td><button class="danger small" data-mpdel="' + esc(m.pattern) + '">삭제</button></td></tr>');
  $('#mpList').innerHTML = rows.length ? table(['코드 패턴', { t: '단가', cls: 'n' }, '계산', ''], rows) : '';
  const cost = U.parseNum($('#mpCost').value), rate = U.parseNum($('#mpRate').value), db = U.parseNum($('#mpDb').value), unit = U.parseNum($('#mpUnit').value);
  $('#mpPreview').textContent = unit !== undefined ? '단가 ' + won(unit) : (cost !== undefined && db ? '단가 = ' + won(cost) + ' × ' + (rate == null ? 1 : rate) + ' ÷ ' + db + ' = ' + won(cost * (rate == null ? 1 : rate) / db) : '');
}

RENDER.raw = renderRaw;
UI_INIT.push(() => {
  fileBox('fb-raw', { label: 'RAW (일반 DB 분배 RAW_*.xlsx)', kind: 'raw', accept: '.xlsx', onLoad: onRaw });
  fileBox('fb-talkis', { label: '톡이즈 분배 (톡이즈_DB분배_YYMM.xlsx)', kind: 'talkis', accept: '.xlsx', onLoad: onTalkis });
  $('#roundBox').addEventListener('change', ev => {
    const r = ev.target.dataset && ev.target.dataset.round; if (r === undefined) return;
    if (ev.target.checked) S.selectedRounds.add(r); else S.selectedRounds.delete(r);
    renderRaw();
  });
  $('#reviewList').addEventListener('change', ev => {
    const key = ev.target.dataset && ev.target.dataset.ovgrp; if (!key) return;
    const [reason, code] = key.split('\u0001');
    const g = (S._reviewGroups || []).find(x => x.key === reason); if (!g) return;
    const v = U.parseNum(ev.target.value);
    for (const r of g.items) if (r.code === code) { if (v === undefined) S.overrides.delete(r._k); else S.overrides.set(r._k, v); }
    renderRaw();
  });
  for (const id of ['#mpCost', '#mpRate', '#mpDb', '#mpUnit']) $(id).addEventListener('input', renderMp);
  $('#btnMpAdd').onclick = async () => {
    const pattern = $('#mpPattern').value.trim();
    const cost = U.parseNum($('#mpCost').value), rate = U.parseNum($('#mpRate').value), db = U.parseNum($('#mpDb').value), unit = U.parseNum($('#mpUnit').value);
    let v, note;
    if (unit !== undefined) { v = unit; note = '단가 직접'; }
    else if (cost !== undefined && db) { const r = rate == null ? 1 : rate; v = cost * r / db; note = won(cost) + ' × ' + r + ' ÷ ' + db; }
    if (!pattern || v === undefined) { alert('코드 패턴과, 단가 또는 광고비·유입 DB를 넣어 주세요.'); return; }
    const m = { pattern, target: v, actual: v, note };
    S.manualPrices = S.manualPrices.filter(x => x.pattern !== pattern).concat([m]);
    await M.store.put('manualPrices', m);
    for (const id of ['#mpPattern', '#mpCost', '#mpDb', '#mpUnit']) $(id).value = '';
    renderRaw();
  };
  $('#mpList').addEventListener('click', async ev => {
    const p = ev.target.dataset && ev.target.dataset.mpdel; if (!p) return;
    S.manualPrices = S.manualPrices.filter(x => x.pattern !== p); await M.store.del('manualPrices', p); renderRaw();
  });
});
