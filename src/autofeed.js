(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.autofeed = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  // cms_auto/perf_feed.mjs가 config/에 가져다 둔 메터모스트 성과 글·바탕화면 부킹 파일을 도구에 넣는 규칙(순수 함수).
  //   config/perf-posts.json      [{id, create_at, message}]
  //   config/booking-latest.json  {name, mtime, copiedAt} + booking-latest.xlsx

  // 성과 공유 글 머리줄(첫 줄). 같은 방의 "네이버 타임보드 … 성과 공유드립니다" 글은 뺀다. perf_feed.mjs와 같은 규칙.
  const PERF_HEADER = /^\d{2}년\s*\d{1,2}월\s*\d{1,2}일.*성과\s*공유/;
  function headerLine(msg) {
    return String(msg || '').replace(/[ ​]/g, ' ').split(/\r?\n/).map(s => s.trim()).find(Boolean) || '';
  }
  function isPerfHeader(msg) {
    const h = headerLine(msg);
    return PERF_HEADER.test(h) && !/타임\s*보드|스페셜/.test(h);
  }

  // 피드 글을 저장된 글(posts 저장소, id = 시작일_끝일)과 합친다.
  //  · 같은 기간 글이 피드에 여럿이면 가장 늦게 올라온 글
  //  · 저장된 글이 메터모스트에서 온 글이면: 더 늦게 올라온 글이거나 같은 글이 고쳐졌을 때만 바꾼다
  //  · 저장된 글이 직접 붙여 넣은 글이면: 붙여 넣은 뒤에 올라온 글일 때만 바꾼다(손으로 고친 값을 지키려고)
  //  · 늦게 올라온 글이라도 누적 단가 수가 더 적으면 바꾸지 않고 더 많은 글을 둔다(held에 남겨 화면에 알린다)
  // 돌려주는 save는 그대로 posts 저장소에 넣으면 되는 기록(직접 붙여 넣기와 같은 모양 + source·mmId·postedAt).
  function mergeFeed(existing, feed, parseReport) {
    const byId = new Map((existing || []).map(p => [p.id, p]));
    const best = new Map();
    let failed = 0, skipped = 0;
    const held = [];
    const hold = (keep, drop) => held.push({ id: keep.id, start: keep.start, end: keep.end, keptCum: cumCount(keep), newerCum: cumCount(drop), newerAt: drop.postedAt });
    for (const f of Array.isArray(feed) ? feed : []) {
      if (!f || !isPerfHeader(f.message)) { skipped++; continue; }
      const r = parseReport(f.message);
      if (!r || !r.ok) { failed++; continue; }
      const rep = r.report;
      const at = +f.create_at || 0;
      Object.assign(rep, { source: 'mm', mmId: f.id, postedAt: at, savedAt: at });
      const cur = best.get(rep.id);
      if (!cur) { best.set(rep.id, rep); continue; }
      const [older, newer] = at > cur.postedAt ? [cur, rep] : [rep, cur];
      if (cumCount(newer) < cumCount(older)) { best.set(rep.id, older); hold(older, newer); }
      else best.set(rep.id, newer);
    }
    const save = [];
    let added = 0, replaced = 0;
    for (const rep of best.values()) {
      const old = byId.get(rep.id);
      if (!old) { save.push(rep); added++; continue; }
      const oldAt = old.postedAt != null ? +old.postedAt : +(old.savedAt || 0);
      const edited = old.mmId && old.mmId === rep.mmId && old.text !== rep.text;
      if (!(rep.postedAt > oldAt || edited)) continue;
      if (cumCount(rep) < cumCount(old)) { hold(old, rep); continue; }
      save.push(rep); replaced++;
    }
    const list = [...best.values()];
    const newest = list.reduce((a, r) => (!a || r.end > a.end || (r.end === a.end && r.postedAt > a.postedAt) ? r : a), null);
    return { save, added, replaced, ok: list.length, failed, skipped, newest, held };
  }
  // 누적 단가 줄 수(값이 있는 것만)
  function cumCount(rep) { return ((rep && rep.cum) || []).filter(c => c && c.cpa != null).length; }

  const md = ymd => (ymd ? (+ymd.slice(5, 7)) + '/' + (+ymd.slice(8, 10)) : '');
  function postFeedNote(m) {
    if (!m.ok) return '메터모스트에서 가져온 온마 광고비 글이 아직 없습니다.';
    const n = m.newest;
    return '메터모스트에서 ' + m.ok + '개 글을 불러왔습니다 (가장 최근: ' + (n.end !== n.start ? md(n.start) + '~' : '') + md(n.end) + ')' +
      (m.added || m.replaced ? ' · 새로 저장 ' + m.added + '개' + (m.replaced ? ', 바꾼 글 ' + m.replaced + '개' : '') : '');
  }

  // 늦게 올라왔지만 누적 단가가 더 적어 쓰지 않은 글 안내(없으면 '')
  function heldNote(m) {
    const h = (m && m.held) || [];
    if (!h.length) return '';
    return '같은 기간에 늦게 올라온 글이 있지만 누적 단가가 더 적어서 원래 글을 그대로 씁니다: ' +
      h.map(x => (x.end !== x.start ? md(x.start) + '~' : '') + md(x.end) + ' (쓰는 글 ' + x.keptCum + '개, 늦은 글 ' + x.newerCum + '개)').join(', ') +
      '. 늦은 글이 맞으면 그 글을 아래에 직접 붙여 넣어 저장해 주세요.';
  }

  // 지난번에 불러온 부킹 파일과 다른 파일인지(이름·수정 시각)
  function bookingIsNew(meta, last) {
    if (!meta || !meta.name) return false;
    return !last || last.name !== meta.name || +last.mtime !== +meta.mtime;
  }

  return { PERF_HEADER, headerLine, isPerfHeader, mergeFeed, postFeedNote, heldNote, cumCount, bookingIsNew };
});
