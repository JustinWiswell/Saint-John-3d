// Calibrated against daily ECCC GeoMet means, 2016–25 excluding 2018.
// Compare changes in the local gauge's own datum. Never directly subtract
// river gauge levels from chart-datum tide heights. See docs/river.md.
const normal = 1.4345;
const hour = 3600;

// Trailing 25 hours suppress the two daily tide cycles at the upstream gauge.
// Give an hourly observation up to three hours to arrive, then fade it out.
function average(rows, now) {
  if (!rows?.length) return null;
  let lo=0, hi=rows.length;
  while(lo<hi){
    const i=(lo+hi)>>>1;
    if(rows[i][0]<=now) lo=i+1;
    else hi=i;
  }
  if(!lo) return null;
  const end=rows[lo-1][0], age=(now-end)/hour;
  if(age>=6) return null;
  let sum=0, count=0;
  for(let i=lo-1;i>=0 && rows[i][0]>end-25*hour;i--){
    const v=rows[i][1];
    if(Number.isFinite(v)){ sum+=v; count++; }
  }
  return count>=22 ? {mean:sum/count, weight:Math.min(1,(6-age)/3), end} : null;
}

export function riverAt(data, ms) {
  const now=ms/1000;
  const level=average(data?.['01AP005'],now);
  const discharge=average(data?.['01AF002'],now-48*hour);
  // Regression is a backup, never additive. River strength at the Falls
  // remains a simulation, even with an observed upstream level.
  const backup=discharge ? (1.19092+.00103052*discharge.mean-normal)*discharge.weight : 0;
  const head=level ? (level.mean-normal)*level.weight+backup*(1-level.weight) : backup;
  return {head,level,discharge};
}
