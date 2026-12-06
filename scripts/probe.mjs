// TEMPORARY probe (removed before merge): prints GeoNB orthophoto crops of the port and rail yards to the log.
const svc = 'https://geonb.snb.ca/arcgis/rest/services/GeoNB_Basemap_Imagery/MapServer';
try { const info = await (await fetch(`${svc}?f=json`)).json(); console.log('INFO', JSON.stringify({ desc: info.description, copy: info.copyrightText, layers: info.layers, sr: info.spatialReference, tile: !!info.tileInfo, caps: info.capabilities })); } catch (e) { console.log('info failed', e.message); }
const areas = {
  terminal: [45.2470, -66.0790, 45.2640, -66.0580],
  bayshore: [45.2440, -66.0880, 45.2540, -66.0620],
  island: [45.2780, -66.0560, 45.2960, -66.0380],
  dever: [45.2510, -66.1250, 45.2620, -66.1060],
};
for (const [name, [s, w, n, e]] of Object.entries(areas)) {
  const px = 1400;
  const h = Math.round(px * ((n - s) * 111132) / ((e - w) * 78500));
  const url = `${svc}/export?bbox=${w},${s},${e},${n}&bboxSR=4326&imageSR=3857&size=${px},${h}&format=jpg&f=image`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
    const b = Buffer.from(await r.arrayBuffer());
    console.log(`=====${name} ${r.status} ${r.headers.get('content-type')} ${b.length}`);
    const s64 = b.toString('base64');
    for (let i = 0; i < s64.length; i += 20000) console.log(`#${name}#` + s64.slice(i, i + 20000));
  } catch (err) { console.log(name, 'failed', err.message); }
}
