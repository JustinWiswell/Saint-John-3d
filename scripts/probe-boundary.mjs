// TEMPORARY probe (removed before PR)
const S = 'https://gnb.socrata.com/resource/r46k-5j2j.json';
const get = async (u, o = {}) => { const r = await fetch(u, { ...o, signal: AbortSignal.timeout(300000), headers: { 'User-Agent': 'saint-john-3d-build/0.1' } }); const t = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + t.slice(0, 300)); return t; };
const sq = (p) => S + '?' + new URLSearchParams(p);
async function step(name, f) { try { console.log('== ' + name); await f(); } catch (e) { console.log('ERR', e.message); } }
const ext = (g) => { let a = [1e9, 1e9, -1e9, -1e9]; const walk = (c) => typeof c[0] === 'number' ? (a = [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[2], c[0]), Math.max(a[3], c[1])]) : c.forEach(walk); walk(g.coordinates); return a.map((v) => +v.toFixed(4)); };
await step('450 outside boundary bbox', async () => {
  const rows = JSON.parse(await get(sq({ $select: 'pan,location,descript,assess_val,the_geom', $where: "ta_code='450' and not within_box(the_geom, 45.377, -66.243, 45.122, -65.839)", $limit: '500' })));
  console.log('count', rows.length);
  for (const r of rows.slice(0, 60)) console.log(r.pan, r.location, '|', r.descript, r.assess_val, JSON.stringify(ext(r.the_geom)));
});
await step('king william', async () => {
  const rows = JSON.parse(await get(sq({ $select: 'pan,location,descript,assess_val,the_geom', $where: "upper(location) like '%KING WILLIAM%'", $limit: '500' })));
  console.log('count', rows.length);
  for (const r of rows) { const e = ext(r.the_geom); const ha = ((e[2] - e[0]) * 78700 * (e[3] - e[1]) * 111130 / 1e4).toFixed(1); console.log(r.pan, r.location, '|', r.descript, r.assess_val, JSON.stringify(e), 'bbox ha', ha); }
});
await step('spruce lake big lots', async () => {
  const rows = JSON.parse(await get(sq({ $select: 'pan,location,descript,assess_val,the_geom', $where: "ta_code='450' and within_box(the_geom, 45.26, -66.21, 45.20, -66.12) and (upper(descript) like '%LAND%' or upper(descript) like '%INDUSTR%')", $limit: '2000' })));
  const big = rows.map((r) => { const e = ext(r.the_geom); return [((e[2] - e[0]) * 78700 * (e[3] - e[1]) * 111130 / 1e4), r, e]; }).filter((x) => x[0] > 40).sort((a, b) => b[0] - a[0]);
  for (const [ha, r, e] of big.slice(0, 30)) console.log(ha.toFixed(0) + ' ha', r.pan, r.location, '|', r.descript, r.assess_val, JSON.stringify(e));
});
