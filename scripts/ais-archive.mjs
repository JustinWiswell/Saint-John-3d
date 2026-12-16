// Offline archive core. Never infer a track's source from vessel metadata.
export const DAY = 86400000;
export const ALLOWED = new Set(['kystverket','barentswatch','digitraffic']);
export function volunteer(source) {
  return typeof source === 'string' && /^(?:udp|station|peer|mmsi):[^\s:]+$/.test(source);
}
export function observations(snapshot, allowed = ALLOWED) {
  const out = [];
  function add(id,t,xy,source,sog,cog,heading) {
    const ms=Date.parse(t);
    if (!/^\d{9}$/.test(String(id)) || !(allowed.has(source) || volunteer(source)) || !Number.isFinite(ms) ||
        !Array.isArray(xy) || !Number.isFinite(xy[0]) || !Number.isFinite(xy[1]) ||
        xy[0]<-66.25 || xy[0]>-65.95 || xy[1]<45.15 || xy[1]>45.32) return;
    out.push({mmsi:String(id),t:ms,lon:xy[0],lat:xy[1],source,
      sog:Number.isFinite(sog)?sog:null,cog:Number.isFinite(cog)?cog:null,heading:Number.isFinite(heading)?heading:null});
  }
  for(const f of snapshot?.list?.features || []) {
    const p=f.properties||{};
    add(p.mmsi||f.id,p.seen,f.geometry?.coordinates,p.source,p.sog,p.cog,p.heading);
  }
  for(const [id,tr] of snapshot?.tracks || []) {
    const fs=tr?.type==='FeatureCollection'?tr.features:[tr];
    for(const f of fs||[]) {
      const p=f?.properties||{},g=f?.geometry;
      const points=g?.type==='Point'?[g.coordinates]:g?.type==='LineString'?g.coordinates:[];
      points.forEach((xy,i)=>add(id,p.times?.[i],xy,Array.isArray(p.sources)?p.sources[i]:Array.isArray(p.source)?p.source[i]:undefined,p.sog?.[i],p.cog?.[i],p.heading?.[i]));
    }
  }
  return out;
}
export function mergeArchive(previous,incoming,now,days=90) {
  const result=new Map();
  for(const r of [...previous,...incoming]) {
    if (!Number.isFinite(r.t)||r.t<now-days*DAY||r.t>now) continue;
    const key=JSON.stringify([r.mmsi,r.t,r.source,r.lon,r.lat]);
    const old=result.get(key);
    result.set(key,old?{...r,sog:r.sog??old.sog,cog:r.cog??old.cog,heading:r.heading??old.heading}:r);
  }
  return [...result.values()].sort((a,b)=>a.t-b.t||a.mmsi.localeCompare(b.mmsi)||a.source.localeCompare(b.source)||a.lon-b.lon||a.lat-b.lat);
}
