// Local metres. Origin is the waterfront corner of the east warehouse.
// +u follows its facade, +v runs out toward Harbour Passage.
const c=4/Math.sqrt(17), s=1/Math.sqrt(17);
export const plazaXZ=(u,v)=>[-347.4+c*u+s*v,-305.8-s*u+c*v];
export const plazaUV=(x,z)=>[c*(x+347.4)-s*(z+305.8),s*(x+347.4)+c*(z+305.8)];

export function onPlaza(x,z) {
  if(x< -377 || x> -232 || z< -327 || z> -237) return false;
  const [u,v]=plazaUV(x,z);
  return u>=-10 && u<95 && v>=0 && v<=58 && u<69+v*.8;
}

// The four small rectangles in this generation predate the 2024 rebuild.
// Only adjust the scene and its collision index for that exact group.
// A refreshed survey takes precedence. No edits to municipal or parcel data.
const legacy=[
  [-3248,2954,-3233,2894,-3148,2914,-3163,2974],
  [-3068,2774,-3056,2725,-3005,2737,-3018,2787],
  [-2745,2992,-2724,2970,-2687,3007,-2708,3028],
  [-2654,3065,-2648,3033,-2599,3043,-2605,3075],
];
export function gatheringSpaceOverrides(buildings) {
  const records=new Map();
  for(const item of buildings) {
    if(item.p.length!==8 || item.p[0]<-3250 || item.p[0]>-2590) continue;
    const index=legacy.findIndex(r=>r.every((n,i)=>n===item.p[i]));
    if(index!==-1) records.set(index,item);
  }
  const overrides=new Map();
  if(records.size!==legacy.length) return overrides;
  for(const [i,item] of records) overrides.set(item,i===0
    ? [[27,34],[28,43],[40,43],[41,34]].map(([u,v])=>plazaXZ(u,v)) : null);
  return overrides;
}
