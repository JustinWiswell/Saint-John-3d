// ECCC MSC Datamart, provisional five-minute observations. Daily files cover
// a month and hourly files fill the tail. Preserve samples across outages.
const stations = ['01AP005', '01AF002'];
const hour = 3600;

export function parseRiverCSV(text, station, now) {
  const rows = text.trim().split(/\r?\n/);
  const header = rows.shift().split(',');
  const col = station === '01AP005' ? 2 : 6;
  if (!stations.includes(station) || !header[col]?.startsWith(col === 2 ? 'Water Level' : 'Discharge'))
    throw Error('Unexpected hydrometric feed');
  const readings = new Map();
  for (const line of rows) {
    const fields = line.split(',');
    const time = Date.parse(fields[1])/1000;
    const value = Number(fields[col]);
    if (fields[0] !== station || !fields[col]?.trim() || !Number.isFinite(value) ||
        !(time <= now && time >= now - 32*24*hour) ||
        value < 0 || value > (col === 2 ? 10 : 20000) || !/^[1-4]$/.test(fields[col+3]?.trim())) continue;
    readings.set(time,value);
  }
  return readings;
}

// Time-stamp each complete hour at its end. No future samples enter a replay.
export function hourlyMeans(readings) {
  const hours = new Map();
  for (const [time,value] of readings) {
    const end = Math.ceil(time/hour)*hour;
    if (!hours.has(end)) hours.set(end, []);
    hours.get(end).push(value);
  }
  return [...hours].filter(([,values])=>values.length>=9).map(([end,values])=>
    [end,Math.round(values.reduce((a,b)=>a+b,0)/values.length*1000)/1000]);
}

export async function makeRiver(previous, now, get = fetch) {
  const out = { source:'Environment and Climate Change Canada, Water Survey of Canada (provisional). 01AP005 level (m), 01AF002 discharge (m³/s). https://wateroffice.ec.gc.ca/' };
  await Promise.all(stations.map(async id=>{
    const old = previous?.[id] || [];
    const data = new Map(old.filter(([t])=> t >= now-31*24*hour && t<=now));
    const periods = data.size && previous.daily >= Math.floor(now/86400) ? ['hourly'] : ['daily','hourly'];
    const files = await Promise.all(periods.map(async period=>{
      try {
        const url = 'https://dd.weather.gc.ca/today/hydrometric/csv/NB/'+period+'/NB_'+id+'_'+period+'_hydrometric.csv';
        const res = await get(url,{signal:AbortSignal.timeout(12000)});
        if (!res.ok) throw Error('HTTP '+res.status);
        const samples = parseRiverCSV(await res.text(),id,now);
        if (!samples.size) throw Error('no valid observations');
        return samples;
      } catch(e) { console.warn('River', id, period, e.message); return new Map(); }
    }));
    const merged = new Map();
    for(const file of files) for(const [t,v] of file) merged.set(t,v);
    for(const [t,v] of hourlyMeans(merged)) if(t<=now) data.set(t,v);
    out[id]=[...data].sort((a,b)=>a[0]-b[0]);
    if(periods.length>1 && !files[0].size) out.retry=true;
  }));
  out.daily = out.retry ? 0 : Math.floor(now/86400);
  delete out.retry;
  return out;
}
