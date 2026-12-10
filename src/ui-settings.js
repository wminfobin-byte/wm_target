// ⑤ 설정 › 기본값 (2026-12-09 화면 정리)
// 카드마다 접고 펴기. 표 칸에 바로 넣고, 칸에서 빠져나가면 그 카드만 바로 저장한다(저장 버튼 없음).
// 예전처럼 'A | B' 글로 쓰지 않고 줄마다 칸으로 넣는다. 맨 아래 빈 줄에 쓰면 새 줄이 생긴다.
'use strict';

// ---------- 저장 ----------
// patch의 값이 undefined면 그 설정을 지운다(기본값으로)
async function saveSaved(patch, card) {
  const next = Object.assign({}, S.saved);
  for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete next[k]; else next[k] = v; }
  S.saved = U.stripEmpty(next);
  await M.store.put('settings', Object.assign({ key: 'main' }, S.saved));
  if (S.planWb) { try { S.plan = M.afternoon.readPlan(S.planWb, cfg()); } catch (e) { console.warn(e); } }
  markCard(card, 'ok');
  renderSetSums();
  rerender();
}
function markCard(card, how, text) {
  const el = card && document.querySelector('#' + card + ' .set-st');
  if (!el) return;
  if (how === 'ok') {
    const t = new Date();
    el.className = 'set-st tag ok';
    el.textContent = '✓ 저장됨 ' + String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
  } else if (how === 'wait') { el.className = 'set-st tag'; el.textContent = '새 줄은 칸을 다 채우면 저장됩니다'; }
  else if (how === 'bad') { el.className = 'set-st tag bad'; el.textContent = text || '빨간 줄은 저장하지 않았습니다'; }
  else { el.className = 'set-st'; el.textContent = ''; }
}

// ---------- 줄 편집 표 ----------
// spec: { id, card, cols:[{k, label, type:'text'|'date'|'select', opts, ph, lock}], rows(): [{…, _lock}], check(row) → '' | 까닭, save(rows) }
//   _lock 줄(기본값)은 lock 칸을 글자로만 보이고 지울 수 없다. lock 칸이 아닌 칸은 고칠 수 있다(예: 기본 보고 이름 바꾸기).
const ED = {};
const edEmpty = spec => Object.fromEntries(spec.cols.map(c => [c.k, '']));
function edRow(spec, r) {
  const lock = !!r._lock;
  const cells = spec.cols.map(c => {
    const v = r[c.k] == null ? '' : String(r[c.k]);
    if (lock && c.lock) return '<td data-k="' + c.k + '" data-v="' + esc(v) + '">' + esc(v) + '</td>';
    if (c.type === 'select') return '<td><select data-c="' + c.k + '">' + [''].concat(c.opts).map(o => '<option value="' + esc(o) + '"' + (o === v ? ' selected' : '') + '>' + esc(o || '고르기') + '</option>').join('') + '</select></td>';
    const ph = lock && c.lockPh ? r[c.lockPh] : (c.ph || '');
    return '<td><input type="' + (c.type || 'text') + '" data-c="' + c.k + '" value="' + esc(v) + '" placeholder="' + esc(ph || '') + '"></td>';
  });
  const end = lock ? '<td><span class="tag">기본</span></td>' : '<td><button class="ghost small" data-eddel="1" title="이 줄 지우기">지우기</button></td>';
  return '<tr data-row="1"' + (lock ? ' data-lock="1"' : '') + '>' + cells.join('') + end + '</tr>';
}
function edRender(spec) {
  ED[spec.id] = spec;
  const rows = spec.rows();
  const head = '<tr>' + spec.cols.map(c => '<th>' + esc(c.label) + '</th>').join('') + '<th></th></tr>';
  const body = rows.map(r => edRow(spec, r)).join('') + edRow(spec, edEmpty(spec));
  $('#' + spec.id).innerHTML = '<div class="tablewrap ed-wrap"' + (spec.maxh ? ' style="max-height:' + spec.maxh + '"' : '') + '><table class="ed"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
    '<p class="help ed-hint">맨 아래 빈 줄에 쓰면 새 줄이 생깁니다.</p>';
}
function edCollect(spec) {
  const out = [];
  for (const tr of $$('#' + spec.id + ' tbody tr[data-row]')) {
    const r = { _lock: tr.dataset.lock === '1', _tr: tr };
    for (const td of tr.querySelectorAll('td[data-k]')) r[td.dataset.k] = td.dataset.v;
    for (const el of tr.querySelectorAll('[data-c]')) r[el.dataset.c] = el.value.trim();
    out.push(r);
  }
  return out;
}
async function edChanged(spec) {
  const all = edCollect(spec);
  const good = [], bad = [];
  let wait = 0;
  for (const r of all) {
    const empty = spec.cols.every(c => !r[c.k]);
    r._tr.classList.remove('ed-bad'); r._tr.title = '';
    if (empty && !r._lock) continue;
    const why = spec.check(r);
    // 새 줄을 채우는 중(빈 칸이 남음)이면 빨갛게 하지 않고 기다린다
    if (why && !r._lock && spec.cols.some(c => !r[c.k] && !c.optional)) { wait++; continue; }
    if (why) { r._tr.classList.add('ed-bad'); r._tr.title = why; bad.push(why); continue; }
    good.push(r);
  }
  // 맨 아래가 채워졌으면 빈 줄을 하나 더
  const trs = $$('#' + spec.id + ' tbody tr[data-row]'), last = trs[trs.length - 1];
  const blank = tr => !tr.dataset.lock && ![...tr.querySelectorAll('[data-c]')].some(el => el.value.trim());
  if (last && !blank(last)) last.insertAdjacentHTML('afterend', edRow(spec, edEmpty(spec)));
  // 빈 줄이 둘 이상 남으면 하나만
  for (let t = $$('#' + spec.id + ' tbody tr[data-row]'); t.length > 1 && blank(t[t.length - 1]) && blank(t[t.length - 2]); t = $$('#' + spec.id + ' tbody tr[data-row]')) t[t.length - 1].remove();
  await spec.save(good.map(r => { const o = {}; for (const c of spec.cols) o[c.k] = r[c.k] || ''; o._lock = r._lock; return o; }));
  if (bad.length) markCard(spec.card, 'bad', '빨간 줄 ' + bad.length + '개는 저장 안 함: ' + bad[0]);
  else if (wait) markCard(spec.card, 'wait');
}

// ---------- 카드별 표 ----------
const BRAND_OPTS = ['뇌새김', '제2외국어', '톡이즈'];
const SPECS = {
  hol: {
    id: 'edHol', card: 'card-hol', maxh: '40vh',
    cols: [{ k: 'date', label: '날짜', type: 'date' }, { k: 'note', label: '쉬는 까닭', ph: '예: 창립기념일' }],
    rows: () => (S.saved.holidays || []).slice().sort().map(d => ({ date: d, note: (S.saved.holidayNotes || {})[d] || '' })),
    check: r => (/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? '' : '날짜를 골라 주세요'),
    save: rows => {
      const dates = [...new Set(rows.map(r => r.date))].sort(), notes = {};
      for (const r of rows) if (r.note) notes[r.date] = r.note;
      return saveSaved({ holidays: dates.length ? dates : undefined, holidayNotes: Object.keys(notes).length ? notes : undefined }, 'card-hol');
    },
  },
  names: {
    id: 'edNames', card: 'card-names', maxh: '50vh',
    cols: [{ k: 'k', label: '분배표 분류명', lock: true, ph: '예: 부스팅' }, { k: 'v', label: '보고에 쓸 이름', ph: '예: 부스팅' }],
    rows: () => {
      const def = new Set(M.reports.DEFAULT_NAMES.map(p => p[0]));
      return M.reports.effectiveNames(S.saved.reportNames).map(([k, v]) => ({ k, v, _lock: def.has(k) }));
    },
    check: r => (!r.k ? '분류명을 넣어 주세요' : !r.v ? '보고 이름을 넣어 주세요' : ''),
    save: rows => { const s = M.reports.savedNames(rows.map(r => [r.k, r.v])); return saveSaved({ reportNames: s.length ? s : undefined }, 'card-names'); },
  },
  groups: {
    id: 'edGroups', card: 'card-groups',
    cols: [{ k: 'key', label: '기준표 I열 그룹 글자', lock: true, ph: '예: 제2외국어6' }, { k: 'label', label: '보고에 쓸 이름', lock: true, ph: '예: 신입' }, { k: 'brand', label: '브랜드', type: 'select', opts: BRAND_OPTS, lock: true }],
    rows: () => M.reports.baseGroupList().map(g => Object.assign({}, g, { _lock: true })).concat((S.saved.reportGroups || []).map(g => Object.assign({}, g))),
    check: r => (r._lock ? '' : !r.key ? '그룹 글자를 넣어 주세요' : !r.label ? '보고 이름을 넣어 주세요' : !BRAND_OPTS.includes(r.brand) ? '브랜드를 골라 주세요' : ''),
    save: rows => { const l = rows.filter(r => !r._lock).map(r => ({ key: r.key, label: r.label, brand: r.brand })); return saveSaved({ reportGroups: l.length ? l : undefined }, 'card-groups'); },
  },
  media: {
    id: 'edMedia', card: 'card-media',
    cols: [{ k: 'kw', label: 'RAW 코드 키워드', lock: true, ph: '예: nsa' }, { k: 'name', label: '온마 글의 매체 이름', lock: true, ph: '예: 네이버SA' }],
    rows: () => M.classify.baseMediaList().map(m => ({ kw: m.kw, name: m.name, _lock: true })).concat((S.saved.mediaKeywords || []).map(m => Object.assign({}, m))),
    check: r => (r._lock ? '' : !r.kw ? '코드 키워드를 넣어 주세요' : !r.name ? '매체 이름을 넣어 주세요' : ''),
    save: rows => { const l = rows.filter(r => !r._lock).map(r => ({ kw: r.kw.toLowerCase(), name: r.name })); return saveSaved({ mediaKeywords: l.length ? l : undefined }, 'card-media'); },
  },
  labels: {
    id: 'edLabels', card: 'card-labels',
    cols: [{ k: 'code', label: '상품 코드', lock: true, ph: '예: cnper' }, { k: 'label', label: '보고에 쓸 이름', lockPh: 'def', ph: '예: 중국어' }],
    rows: () => {
      const d = U.SETTINGS_DEFAULTS.productLabels, s = S.saved.productLabels || {};
      return Object.keys(Object.assign({}, d, s)).map(code => ({ code, label: s[code] || '', def: d[code] || '', _lock: code in d }));
    },
    check: r => (!r.code ? '상품 코드를 넣어 주세요' : !r._lock && !r.label ? '보고 이름을 넣어 주세요' : ''),
    save: rows => {
      const o = {};
      for (const r of rows) if (r.label) o[r.code.toLowerCase()] = r.label;
      return saveSaved({ productLabels: Object.keys(o).length ? o : undefined }, 'card-labels');
    },
  },
};

// ---------- 단가·계산 기본값 ----------
function renderNumForm() {
  const d = U.SETTINGS_DEFAULTS;
  $('#settingsForm').innerHTML = SETTING_FIELDS.map(([k, name, note]) =>
    '<div class="setting"><div>' + esc(name) + '<small>기본 ' + esc(d[k].toLocaleString('ko-KR')) + (note ? ' · ' + esc(note) : '') + '</small></div>' +
    '<input type="text" class="num" data-set="' + k + '" value="' + esc(S.saved[k] != null ? S.saved[k] : '') + '" placeholder="' + esc(d[k]) + '"></div>').join('');
}
async function onNumChange(inp) {
  const k = inp.dataset.set, name = (SETTING_FIELDS.find(f => f[0] === k) || [, k])[1];
  let v = U.parseNum(inp.value);
  inp.classList.remove('ed-bad-in');
  if (inp.value.trim() && v === undefined) { inp.classList.add('ed-bad-in'); markCard('card-num', 'bad', name + ': 숫자로 넣어 주세요'); return; }
  if (v !== undefined && U.RATE_KEYS.includes(k)) {
    const r = U.normalizeRate(v);
    if (r.error) { inp.classList.add('ed-bad-in'); markCard('card-num', 'bad', name + ': ' + r.error); return; }
    v = r.value; inp.value = v;
  }
  await saveSaved({ [k]: v }, 'card-num');
}

// ---------- 카드 제목 옆 요약 ----------
function renderSetSums() {
  const set = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
  const hol = S.saved.holidays || [], today = typeof todayStr === 'function' ? todayStr() : '';
  set('sum-hol', hol.length + '일' + (today ? ' · 다가오는 날 ' + hol.filter(d => d >= today).slice(0, 3).map(d => d.slice(5).replace('-', '/')).join(', ') : ''));
  set('sum-names', '기본 ' + M.reports.DEFAULT_NAMES.length + '줄' + ((S.saved.reportNames || []).length ? ' · 고치거나 더한 줄 ' + S.saved.reportNames.length + '개' : ''));
  set('sum-groups', 'W·N·H·상위·중위·하위·점프업·기타·톡이즈' + ((S.saved.reportGroups || []).length ? ' + 더한 그룹 ' + S.saved.reportGroups.length + '개' : ''));
  set('sum-media', 'GFA·메타·카카오·GDN·틱톡·당근 등' + ((S.saved.mediaKeywords || []).length ? ' + 더한 매체 ' + S.saved.mediaKeywords.length + '개' : ''));
  const lab = Object.assign({}, U.SETTINGS_DEFAULTS.productLabels, S.saved.productLabels || {});
  set('sum-labels', Object.entries(lab).map(([k, v]) => k + ' → ' + v).join(', '));
  set('sum-id', S.idMap.length + '명');
}

function renderSettings() {
  renderNumForm();
  for (const sp of Object.values(SPECS)) edRender(sp);
  for (const c of ['card-num', 'card-hol', 'card-names', 'card-groups', 'card-media', 'card-labels']) markCard(c, '');
  renderSetSums();
  renderIdMap();
  renderSyncStatus().catch(() => {});
}

UI_INIT.push(() => {
  const base = $('#sub-base');
  base.addEventListener('change', ev => {
    const t = ev.target;
    if (t.matches('[data-set]')) { onNumChange(t).catch(e => alert(e.message)); return; }
    const wrap = t.closest('[id^=ed]'), spec = wrap && Object.values(SPECS).find(s => s.id === wrap.id);
    if (spec && t.matches('[data-c]')) edChanged(spec).catch(e => alert(e.message));
  });
  base.addEventListener('click', ev => {
    const b = ev.target.closest('[data-eddel]'); if (!b) return;
    const wrap = b.closest('[id^=ed]'), spec = wrap && Object.values(SPECS).find(s => s.id === wrap.id);
    const tr = b.closest('tr');
    const isLast = !tr.nextElementSibling;
    if (isLast) { tr.querySelectorAll('[data-c]').forEach(el => { el.value = ''; }); return; }
    tr.remove();
    if (spec) edChanged(spec).catch(e => alert(e.message));
  });
  $('#btnSettingsReset').onclick = async () => {
    if (!confirm('단가·계산 기본값 칸을 모두 기본값으로 되돌리시겠습니까? (공휴일·보고 이름 등 다른 카드는 그대로입니다)')) return;
    const patch = {}; for (const [k] of SETTING_FIELDS) patch[k] = undefined;
    await saveSaved(patch, 'card-num');
    renderNumForm();
  };
});
