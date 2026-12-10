(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.WMT = root.WMT || {}; root.WMT.export = factory(); }
})(typeof self !== 'undefined' ? self : this, function () {
  const BUNDLES = ['일반', '제2외국어', '톡이즈', '홈쇼핑'];

  // 앞의 (R_송내) 같은 접두와 공백을 뗀다.
  const norm = s => String(s == null ? '' : s).replace(/^\s*\([^)]*\)\s*/, '').replace(/\s+/g, '');

  function bundleOfDept(dept) {
    if (dept === '제2외국어') return '제2외국어';
    if (dept === '톡이즈') return '톡이즈';
    return '일반';
  }
  function bundleOfGroup(group) {
    const g = String(group || '');
    if (g.indexOf('제2외국어') === 0) return '제2외국어';
    if (g === '톡이즈') return '톡이즈';
    return '일반';
  }

  // 앞 접두를 뗀 이름이 같은 사람(톡이즈 OB명 매칭이 첫 사람으로 간다)
  function duplicateNames(idMap) {
    const seen = new Map(), dup = new Set();
    for (const e of idMap || []) {
      const n = norm(e.name);
      if (!n) continue;
      if (seen.has(n) && seen.get(n) !== e.id) dup.add(n); else seen.set(n, e.id);
    }
    return [...dup];
  }

  // 행 -> {bundle, id, unknownId?, noRoster?} | null(상담원을 못 찾음). aggregate와 로우 광고비 파일이 같이 쓴다.
  function resolver(roster, idMap) {
    const byId = new Map(), byName = new Map();
    for (const e of idMap) {
      if (!byId.has(e.id)) byId.set(e.id, e);
      const n = norm(e.name);
      if (!byName.has(n)) byName.set(n, e);
    }
    const deptByName = new Map();
    for (const r of roster) { const n = norm(r.name); if (!deptByName.has(n)) deptByName.set(n, r.dept); }
    return row => {
      let entry = null;
      if (row.consultantId) {
        entry = byId.get(row.consultantId);
        // ID 매핑에 없는 ID: 소속은 행의 그룹(오후 예상 분배표)으로, 모르면 일반.
        if (!entry) return { bundle: row.group ? bundleOfGroup(row.group) : '일반', id: row.consultantId, unknownId: true };
      } else if (row.obName) {
        entry = byName.get(norm(row.obName));
        if (!entry) return null;
      } else return null;
      const n = norm(entry.name);
      if (deptByName.has(n)) return { bundle: bundleOfDept(deptByName.get(n)), id: entry.id };
      return { bundle: bundleOfGroup(entry.group), id: entry.id, noRoster: true };
    };
  }
  // 행 -> '일반'|'제2외국어'|'톡이즈'|null
  function bundleResolver(roster, idMap) {
    const res = resolver(roster, idMap);
    return row => { const r = res(row); return r ? r.bundle : null; };
  }

  function aggregate(priced, roster, idMap) {
    const warnings = [];
    const resolve = resolver(roster, idMap);
    const dups = duplicateNames(idMap);
    if (dups.length) warnings.push('ID 매핑에 같은 이름이 둘 이상 있습니다(이름으로 찾는 톡이즈 행은 첫 사람에게 갑니다): ' + dups.join(', '));

    const sums = {};
    for (const b of BUNDLES) sums[b] = new Map();
    let real = 0;
    const totals = { 일반: 0, 제2외국어목표: 0, 제2외국어실제: 0, 톡이즈: 0 };
    let unmatched = 0, noId = 0;
    const unknownIds = new Set(), noRoster = new Set();
    const extra = {}; // 묶음 → ID 매핑에 없는 ID 순서
    for (const b of BUNDLES) extra[b] = [];

    for (const row of priced) {
      if (row.rule === '미매칭' || row.target === null || row.target === undefined) { unmatched++; continue; }
      const r = resolve(row);
      if (!r) { noId++; continue; }
      if (r.unknownId) {
        // ID 매핑에 없는 ID: 금액은 빼지 않고 자기 묶음 끝에 따로 둔다.
        unknownIds.add(r.id);
        if (!extra[r.bundle].includes(r.id)) extra[r.bundle].push(r.id);
      } else if (r.noRoster) noRoster.add(r.id);
      addTo(r.bundle, r.id, row);
    }
    function addTo(bundle, id, row) {
      const m = sums[bundle];
      m.set(id, (m.get(id) || 0) + row.target);
      if (bundle === '일반') totals.일반 += row.target;
      else if (bundle === '톡이즈') totals.톡이즈 += row.target;
      else if (bundle === '제2외국어') { totals.제2외국어목표 += row.target; totals.제2외국어실제 += Number(row.actual) || 0; }
    }

    if (unmatched) warnings.push('단가 미매칭 ' + unmatched + '행은 금액에 넣지 않았습니다.');
    if (noId) warnings.push('상담원 ID를 찾지 못한 행 ' + noId + '건은 금액에 넣지 않았습니다.');
    if (unknownIds.size) warnings.push('ID 매핑에 없는 ID ' + unknownIds.size + '개: ' + [...unknownIds].join(', ') + ' (각 묶음 끝에 따로 넣었습니다. ⑤ 설정에서 ID 매핑을 다시 읽어 주세요)');
    if (noRoster.size) warnings.push('근태 명단에 없는 이름 ' + noRoster.size + '명은 기준표 그룹으로 소속을 정했습니다.');

    const ids = [];
    const seen = new Set();
    for (const e of idMap) if (!seen.has(e.id)) { seen.add(e.id); ids.push(e.id); }
    const sheets = {};
    for (const b of BUNDLES) sheets[b] = ids.map(id => [id, sums[b].get(id) || 0]).concat(extra[b].map(id => [id, sums[b].get(id) || 0]));
    return { sheets, totals, warnings };
  }

  function toTsv(rows) {
    const sum = rows.reduce((s, r) => s + (Number(r[1]) || 0), 0);
    const lines = ['합계\t' + Math.round(sum)];
    for (const r of rows) lines.push(r[0] + '\t' + (Number(r[1]) || 0).toFixed(2));
    return lines.join('\n');
  }

  function toXlsx(result, XLSX) {
    const wb = XLSX.utils.book_new();
    for (const b of BUNDLES) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(result.sheets[b]), b + ' 광고비');
    }
    return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  }

  return { aggregate, bundleResolver, toTsv, toXlsx, norm, duplicateNames, BUNDLES };
});
