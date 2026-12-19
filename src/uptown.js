// Inferred architectural treatment only. Coordinates are metres east and south.
// Keep these choices independent of map ordering and the camera's detail radius.
const families = {
  masonry: { bay: 3.15, floor: 3.55, base: 4.35, colours: [0x994d37, 0x803c31, 0xb86747, 0x874333] },
  stone: { bay: 3.8, floor: 3.6, base: 4.6, colours: [0xb69b7e, 0xbaa890, 0xd1c3aa, 0xaa8f72] },
  tower: { bay: 4.8, floor: 3.45, base: 5.1, colours: [0x707e83, 0x78868b, 0x9d9689, 0x536773] },
};

export function elevationPlan({ x, z, height, style, area, roof, lift, divided, core }) {
  if (core !== 'brick' || !['b','c'].includes(style) || lift || divided ||
      (roof != null && roof !== 'f') || height < 8 || area < 65) return null;
  const seed = (Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663)) >>> 0;
  const family = style === 'b' ? 'masonry' : height >= 36 ? 'tower'
    : area > 2200 || (seed & 1) ? 'stone' : 'masonry';
  const f = families[family];
  return { seed, family, bay: f.bay, floor: f.floor, base: f.base, colour: f.colours[(seed >>> 5) % f.colours.length],
    // Existing close-up doors and porches on smaller brick buildings take precedence.
    podium: style !== 'b' || area >= 600 };
}

// World.prepareBuilding winds exterior walls clockwise. Only allow a glazed base
// when a real street is in front of, and approximately parallel to, this stretch.
export function streetBand(run, plan, bottom, wallTop, nearest, terrain) {
  if (!plan.podium || run.len < 5.5) return null;
  const a = run.edges[0][0], b = run.edges.at(-1)[1];
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len = Math.hypot(dx, dz);
  if (len < 5) return null;
  const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
  const road = nearest(x, z);
  if (!road || road.road.k === 'service' || road.dist > 26 ||
      (-(road.x - x) * dz + (road.z - z) * dx) < 0.75 * len * road.dist ||
      Math.abs(dx * road.dirX + dz * road.dirZ) < 0.78 * len) return null;
  const grade = Math.max(bottom, terrain(x, z));
  const available = wallTop - grade;
  if (available < 6.6) return null;
  const h = Math.min(plan.base, available - 2.9);
  const floors = Math.max(1, Math.round((available - h) / plan.floor));
  return { grade, split: grade + h, floors, bays: Math.max(1, Math.round(run.len / plan.bay)) };
}

// One procedural bay per texture. The green channel carries recessed glazing
// visibility just as it does for the original kit. No separate window meshes.
export function paintElevations(paint, glass) {
  const solid = (v) => [v, v * 0.97, v * 0.9, 0];
  const tint = (v) => [v, v, v, 1];
  function pane(u, v, l, t, r, b) {
    const px = glass(u, v, l, t, r, b);
    px[5] *= 0.52 + 0.48 * (1 - (v - t) / (b - t));
    return px;
  }
  paint('masonry', (u, v, i, j) => {
    // Segmental brick arch with a limestone keystone and projecting sill.
    const x=Math.abs(u-0.5), curve=0.13+1.32*x*x;
    if (v>0.82 && v<0.893 && x<0.341) return solid(v>0.869?0.19:0.81);
    if(x<0.335 && v>=curve-0.062 && v<curve && v<0.28){
      if(x<0.042) return solid(0.92);
      return solid((u*22)%1<0.08?0.24:0.63);
    }
    if(x<0.285 && v>=curve && v<=0.82) {
      if(x>0.261 || v<curve+0.026 || v>0.797) return solid(0.16);
      if(x<0.013 || Math.abs(v-0.39)<0.016 || Math.abs(v-0.6)<0.009) return solid(0.59);
      return pane(u,v,0.239,curve+0.026,0.761,0.797);
    }
    const row=Math.floor(j/3), col=Math.floor((i+(row%2)*5)/10);
    const mortar=j%3===0 || (i+(row%2)*5)%10===0;
    return tint(mortar?1.06:0.64+((row*73^col*17)%31)/100);
  });
  paint('stone', (u, v) => {
    if (v < 0.055 || v > 0.95) return tint(v < 0.03 ? 0.43 : 0.93);
    if (u < 0.09 || u > 0.91) return tint((v * 5) % 1 < 0.04 ? 0.56 : 1);
    if (v < 0.15 || v > 0.82) return tint(v > 0.82 && v < 0.87 ? 1 : 0.71);
    if (Math.abs(u - 0.5) < 0.035 || Math.abs(v - 0.31) < 0.012) return solid(0.17);
    return pane(u, v, 0.09, 0.15, 0.91, 0.82);
  });
  paint('tower', (u, v) => {
    if (u < 0.06 || u > 0.94) return solid(u < 0.02 ? 0.19 : 0.63);
    if (v < 0.15 || v > 0.81) return tint(v > 0.92 ? 0.34 : 0.67);
    if (Math.abs((u * 3) % 1 - 0.5) < 0.026) return solid(0.09);
    return pane(u, v, 0.06, 0.15, 0.94, 0.81);
  });
  paint('frontage', (u, v) => {
    if (v < 0.055) return solid(0.56);
    if (v < 0.21) return tint(v < 0.09 ? 0.17 : 0.45);
    if (u < 0.07 || u > 0.93) return solid(v > 0.83 ? 0.23 : 0.49);
    if (v > 0.86) return solid(v > 0.97 ? 0.09 : 0.20);
    if (Math.abs(v - 0.36) < 0.016 || Math.abs(u - 0.5) < 0.019) return solid(0.12);
    return pane(u, v, 0.07, 0.21, 0.93, 0.86);
  });
}
