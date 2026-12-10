(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.oneclick = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // 오늘 작업 탭: 한 번에 올린 파일을 이름(과 내용)으로 가르고, 같은 종류는 가장 새 파일 하나만 쓴다. 브라우저 API 없음(node 테스트 대상).
  const inputs = typeof require === 'function' ? require('./inputs.js') : WMT.inputs;

  // 종류 → 화면 이름, 넣을 파일 칸(기존 fileBox id), 읽는 순서(앞일수록 먼저: ID 매핑 → 명단 → 부킹 → RAW → 톡이즈 → 분배표)
  const KINDS = {
    users: { label: '사용자 파일(ID 매핑)', box: null, order: 0 },
    roster: { label: '근태 명단', box: 'fb-roster', order: 1 },
    booking: { label: '부킹', box: 'fb-booking', order: 2 },
    raw: { label: 'RAW', box: 'fb-raw', order: 3 },
    talkis: { label: '톡이즈 분배', box: 'fb-talkis', order: 4 },
    plan: { label: '분배표', box: 'fb-plan', order: 5 },
  };
  // 이름 규칙. 톡이즈는 기존 오늘 폴더 고르기(uilogic DAILY_PATTERNS.talkis)처럼 로우 광고비 파일도 받는다.
  const NAME_RULES = [
    ['users', /^WM_사용자_.*\.xlsx?$/i],
    ['roster', /^WM_근태보고_그룹_.*\.xlsx?$/i],
    ['booking', /^네이버_부킹_현황_.*\.xlsx$/i],
    ['raw', /^일반 DB 분배 RAW_.*\.xlsx$/i],
    ['talkis', /(톡이즈_DB분배_|로우 광고비).*\.xlsx$/i],
    ['plan', /^DB 분배 현황표_.*\.xlsx$/i],
  ];
  const TALKIS_SHEETS = ['분배수량_누적', '분배수량_차수별', '톡이즈 자동']; // ui-input onTalkis가 고르는 시트

  // 로우 광고비_계산양식_…: 이 도구가 만든 결과 파일. 기존 규칙대로 톡이즈로 받되 '톡이즈 자동' 시트가 있을 때만, 톡이즈_DB분배가 함께 오면 그쪽을 쓴다.
  const isOutputTalkis = name => /로우 광고비/.test(String(name || ''));

  // 파일 이름의 날짜: YYYY_MM_DD → 'YYYY-MM-DD', WM_사용자_YYYYMMDD_ → 'YYYY-MM-DD', WM_근태보고_그룹_YYYYMM → 'YYYY-MM', 톡이즈_DB분배_YYMM → 'YYYY-MM'. 없으면 null.
  function nameDate(name) {
    const n = String(name || '');
    let m = /(\d{4})_(\d{2})_(\d{2})/.exec(n);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /_(20\d{2})(\d{2})(\d{2})(?=[_.])/.exec(n);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /_(20\d{2})(\d{2})\.xlsx?$/i.exec(n);
    if (m) return m[1] + '-' + m[2];
    m = /톡이즈_DB분배_(\d{2})(\d{2})(?!\d)/.exec(n);
    if (m) return '20' + m[1] + '-' + m[2];
    return null;
  }
  // 파일 이름 날짜가 분배일과 다르면 문구(달만 있는 이름은 달로 비교). 날짜가 없으면 ''.
  function dateMismatch(label, name, distDate) {
    const d = nameDate(name);
    if (!d || !distDate) return '';
    if (d === distDate.slice(0, d.length)) return '';
    return label + ' 파일 날짜(' + d + ')가 분배일(' + distDate + ')과 다릅니다: ' + name;
  }
  // 따로 올린 묶음에서 같은 종류를 바꿀 때, 새 파일 이름 날짜가 지금 파일보다 이르면 확인 문구. 아니면 ''.
  function olderReplaceText(label, curName, newName) {
    const a = nameDate(curName), b = nameDate(newName);
    if (!a || !b) return '';
    const n = Math.min(a.length, b.length);
    if (b.slice(0, n) >= a.slice(0, n)) return '';
    return label + ' 파일을 더 이른 날짜 파일로 바꾸려고 합니다.\n지금: ' + curName + '\n새 파일: ' + newName + '\n바꾸시겠습니까?';
  }
  // 따로 올린 묶음이 지금 파일을 바꾸기 전에 물을 문구('' = 묻지 않고 바꿈).
  // 톡이즈_DB분배를 쓰는 중에 로우 광고비(결과 파일)가 오면 묻고, 이름 날짜가 더 이르면 묻는다.
  function replaceConfirmText(kind, curName, newName) {
    if (!curName || curName === newName) return '';
    const label = (KINDS[kind] || { label: kind }).label;
    if (kind === 'talkis' && isOutputTalkis(newName) && !isOutputTalkis(curName))
      return '지금 톡이즈는 ' + curName + ' 파일을 쓰고 있습니다.\n결과 파일(' + newName + ')의 톡이즈 자동 시트로 바꾸시겠습니까?';
    return olderReplaceText(label, curName, newName);
  }

  function kindByName(name) {
    const n = String(name || '').trim();
    if (!n || /^~\$/.test(n)) return null;
    for (const [k, re] of NAME_RULES) if (re.test(n)) return k;
    return null;
  }
  // 이 종류에 시트(이름)만 보면 되는지. 아니면 시트 내용까지 읽어야 한다(작은 .xls 파일들).
  const needsFullRead = kind => kind === null || kind === 'users' || kind === 'roster';

  // 내용 확인. wb는 SheetJS 통합문서(raw·plan·talkis·booking은 시트 이름만 있어도 된다). 맞으면 '', 아니면 이유.
  function contentProblem(kind, wb, name) {
    const names = (wb && wb.SheetNames) || [];
    const hasSheet = n => !!inputs.findSheetName(wb, n);
    switch (kind) {
      case 'users': return safe(() => inputs.isUsersBook(wb)) ? '' : '아이디·이름·퇴사여부 열이 없습니다';
      case 'roster': return safe(() => (inputs.readRoster(wb), true)) ? '' : '담당·그룹·센터·팀·이름 열이 없습니다';
      case 'booking': return names.length ? '' : '시트가 없습니다';
      case 'raw': return hasSheet('뇌새김') ? '' : '뇌새김 시트가 없습니다';
      case 'talkis':
        if (isOutputTalkis(name)) return hasSheet('톡이즈 자동') ? '' : '로우 광고비 파일에 톡이즈 자동 시트가 없습니다';
        return TALKIS_SHEETS.some(hasSheet) ? '' : '분배수량_누적 같은 톡이즈 시트가 없습니다';
      case 'plan': return hasSheet('기준표') ? '' : '기준표 시트가 없습니다';
      default: return '알 수 없는 종류';
    }
  }
  function safe(fn) { try { return fn(); } catch (e) { return false; } }

  // 이름으로 몰랐을 때 내용으로 가르기(순서가 중요: RAW에도 '톡이즈 자동' 시트가 있다)
  function kindByContent(wb) {
    for (const k of ['users', 'roster', 'plan', 'raw', 'talkis']) if (!contentProblem(k, wb)) return k;
    return null;
  }

  // 한 파일 가르기: {kind, by:'name'|'content'} 또는 {kind:null, note}
  function classify(name, wb) {
    const k = kindByName(name);
    if (/^~\$/.test(String(name || ''))) return { kind: null, note: '엑셀 임시 파일이라 건너뛰었습니다' };
    if (k) {
      const why = contentProblem(k, wb, name);
      if (!why) return { kind: k, by: 'name' };
      return { kind: null, note: KINDS[k].label + ' 이름인데 내용이 다릅니다(' + why + ')' };
    }
    const c = wb ? kindByContent(wb) : null;
    if (c) return { kind: c, by: 'content' };
    return { kind: null, note: '어떤 파일인지 몰라서 쓰지 않았습니다' };
  }

  // 같은 종류가 여럿이면 가장 새 파일(수정 시각, 같으면 나중에 고른 것) 하나만. 반환: {use:[항목…](읽는 순서), skipped:[{item, note}]}
  // 항목: {kind, name, lastModified, index}. kind가 없는 항목은 무시(따로 안내).
  function pickNewest(items) {
    const best = new Map();
    const skipped = [];
    for (const it of items || []) {
      if (!it || !it.kind) continue;
      const cur = best.get(it.kind);
      // 톡이즈는 톡이즈_DB분배가 로우 광고비(결과 파일)보다 먼저다
      const pref = x => (x.kind === 'talkis' && isOutputTalkis(x.name) ? 0 : 1);
      const newer = !cur || pref(it) > pref(cur) || (pref(it) === pref(cur) && ((it.lastModified || 0) > (cur.lastModified || 0) || ((it.lastModified || 0) === (cur.lastModified || 0) && (it.index || 0) > (cur.index || 0))));
      const why = (lose, win) => (pref(lose) < pref(win) ? '결과 파일이라 쓰지 않고 ' + win.name + '을 썼습니다' : '같은 종류의 더 새 파일(' + win.name + ')을 썼습니다');
      if (newer) { if (cur) skipped.push({ item: cur, note: why(cur, it) }); best.set(it.kind, it); }
      else skipped.push({ item: it, note: why(it, cur) });
    }
    const use = [...best.values()].sort((a, b) => KINDS[a.kind].order - KINDS[b.kind].order);
    return { use, skipped };
  }

  // 지금까지 쓴 파일 기록에 이번 묶음을 얹는다: 나중에 올린 묶음이 이긴다(같은 분배표를 고쳐 다시 올리는 경우).
  function applyLoaded(prev, loaded) {
    const out = Object.assign({}, prev || {});
    for (const it of loaded || []) out[it.kind] = { name: it.name, at: it.at || 0 };
    return out;
  }

  // 오늘 작업 문제 목록(빨간 상자). o: 화면이 모은 값. 반환 [{text, tab, sub?}]
  function problems(o) {
    const out = [];
    const add = (text, tab, sub, miss) => out.push(miss ? { text, tab, sub, miss } : { text, tab, sub }); // miss: 입력이 아예 없음(오늘 작업 확인 목록에 이미 나와 화면에서 한 번만 보여 준다)
    if (!o.idMapCount) add('ID 매핑이 없습니다. WM_사용자_….xls 파일을 함께 올려 주세요.', 'settings', 'base', true);
    if (!o.hasPost) add('쓸 온마 광고비 글이 없습니다(이틀 전까지 끝난 메터모스트 글). 누적 단가 없이 일괄 단가로 계산합니다.', 'settings', 'post', true);
    if (!o.hasBooking) add('부킹 슬롯이 없습니다. 부킹 파일을 불러와 주세요.', 'settings', 'booking', true);
    if (!o.planName) add('분배표(DB 분배 현황표_….xlsx)를 올려 주세요.', 'coeff', undefined, true);
    if (!o.rawName) add('RAW(일반 DB 분배 RAW_….xlsx)를 올려 주세요.', 'raw', undefined, true);
    // 톡이즈는 따로 올린 파일 또는 RAW에 함께 쌓은 행(K열·N열에 톡이즈, 주말 근무 날 등) 중 하나면 된다(2026-12-01 사용자 설명)
    if (o.rawTalkis) {
      if (o.talkisRows) add('RAW에 톡이즈 행 ' + o.rawTalkis + '개가 있는데 톡이즈 파일(' + o.talkisName + ')에도 분배일 행 ' + o.talkisRows + '개가 있습니다. 같은 DB면 두 번 계산됩니다. 둘 중 하나만 써 주세요.', 'raw');
    } else if (!o.talkisName) add('톡이즈 분배(톡이즈_DB분배_….xlsx)를 올려 주세요. RAW에 톡이즈를 함께 쌓은 날이면 K열 제품(코드)타입이나 N열 브랜드에 톡이즈가 있어야 합니다.', 'raw', undefined, true);
    else if (!o.talkisRows) add('톡이즈 파일에 분배일 ' + o.distDate + ' 행이 없습니다.', 'raw');
    if (!o.hasPrev) add(o.prevError ? '이전계약을 계산하지 못했습니다: ' + o.prevError : (o.connected ? '이전계약을 아직 계산하지 않았습니다.' : '이전계약은 공용폴더를 연결하면 저절로 계산합니다(또는 ②에서 파일로 계산).'), 'export', undefined, !o.prevError);
    if (o.newMedia && o.newMedia.length) add('온마 광고비 글에 코드 규칙이 없는 매체가 있습니다: ' + o.newMedia.join(', ') + '. ⑤ 설정 › 기본값의 매체 키워드에 코드 키워드를 넣어 주세요(안 넣으면 그 매체 DB는 미매칭으로 빠집니다).', 'settings', 'base');
    if (o.newHire) add(o.newHire, 'settings', 'base');
    if (o.unmatched) add(o.unmatched, 'raw');
    if (o.planDate) add(o.planDate, 'coeff');
    if (o.rawDate) add(o.rawDate, 'raw');
    if (o.talkisDate) add(o.talkisDate, 'raw');
    if (o.layoutError) add('분배표 기준표를 읽지 못했습니다: ' + o.layoutError, 'coeff');
    if (o.centerError) add('센터 목표를 만들지 못했습니다: ' + o.centerError, 'coeff');
    if (o.centerWarning) add(o.centerWarning, 'coeff');
    if (o.unresolved) add('계수를 알 수 없는 칸이 ' + o.unresolved + '명 있습니다. 분배표 값을 그대로 씁니다.', 'coeff');
    if (o.blankAtt && o.blankAtt.length) add('근태가 빈칸인 ' + o.blankAtt.length + '명(' + o.blankAtt.join(', ') + ')은 이전계약 비율을 그대로 썼습니다. 오늘 쉬는 사람이면 분배표를 고쳐 다시 올려 주세요.', 'coeff');
    return out;
  }

  // 유입 DB가 비어 미매칭이 된 슬롯 id(처음 나온 순서). refOf: 행 → {slotId}(uilogic.slotRefOfRow)
  function missingInflowSlots(priced, refOf) {
    const out = [];
    for (const r of priced || []) {
      if (r.rule !== '미매칭' || r.reason !== '유입 DB 미입력') continue;
      const ref = refOf(r);
      if (ref && !out.includes(ref.slotId)) out.push(ref.slotId);
    }
    return out;
  }

  return { isOutputTalkis, nameDate, dateMismatch, olderReplaceText, replaceConfirmText, missingInflowSlots, KINDS, NAME_RULES, kindByName, needsFullRead, contentProblem, kindByContent, classify, pickNewest, applyLoaded, problems };
});
