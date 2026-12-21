import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRiverCSV, hourlyMeans, makeRiver } from './river.mjs';
import { riverAt } from '../src/river.js';
import { Tides, currentStrengthAt } from '../src/tides.js';

const h=3600, end=Date.parse('2026-12-20T18:00Z')/1000;
const header=" ID,Date,Water Level / Niveau d'eau (m),Grade,Symbol / Symbole,QA/QC,Discharge / Débit (cms),Grade,Symbol / Symbole,QA/QC";
const series=(value,delay=0)=>Array.from({length:25},(_,i)=>[end-(24-i+delay)*h,value]);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6);

test('read the correct gauge, units and offset and reject empty, future and invalid values',()=>{
  const csv=[header,'01AP005,2026-12-20T14:00:00-04:00,2.155,,,1,,,,',
    '01AF002,2026-12-20T14:00:00-04:00,90.439,,,1,336,,,1',
    '01AP005,2026-12-20T13:55:00-04:00,,,,1,,,,',
    '01AP005,2026-12-20T13:50:00-04:00,1.2,,,9,,,,',
    '01AP005,2026-12-20T14:05:00-04:00,5,,,1,,,,'].join('\r\n');
  assert.deepEqual([...parseRiverCSV(csv,'01AP005',end)],[[end,2.155]]);
  assert.deepEqual([...parseRiverCSV(csv,'01AF002',end)],[[end,336]]);
  assert.throws(()=>parseRiverCSV('<html>','01AP005',end));
  assert.deepEqual(hourlyMeans(new Map([[end,3]])),[]);
});
test('overlapping daily and hourly observations count once and preserve previous hours',async()=>{
  const old={'01AP005':[[end-h,1]],'01AF002':[[end-h,250]]};
  const get=async url=>{
    const id=url.includes('01AP005')?'01AP005':'01AF002';
    const rows=Array.from({length:12},(_,j)=>[id,new Date((end-300*j)*1000).toISOString(),
      url.includes('/hourly/')?2:1,'','',1,333,'','',1].join(','));
    return new Response([header,...rows].join('\n'));
  };
  const fresh=await makeRiver(old,end,get);
  assert.deepEqual(fresh['01AP005'],[[end-h,1],[end,2]]);
  assert.deepEqual(fresh['01AF002'],[[end-h,250],[end,333]]);
  const cached=await makeRiver(fresh,end,async()=>new Response('',{status:503}));
  assert.deepEqual(cached['01AP005'],fresh['01AP005']);
});
test('prefer local anomaly, fall back to lagged discharge, fade gaps and ignore future samples',()=>{
  const data={'01AP005':series(2),'01AF002':series(1000,48)};
  near(riverAt(data,end*1000).head,2-1.4345);
  data['01AP005']=[];
  near(riverAt(data,end*1000).head,1.19092+1.03052-1.4345);
  near(riverAt(data,(end+6*h)*1000).head,0);
  near(riverAt(data,(end-10*h)*1000).head,0);
  near(riverAt(undefined,end*1000).head,0);
  near(riverAt({'01AF002':series(1000)},end*1000).head,0);
});
test('May 2018 flood stage suppresses reversal across a full cycle without moving the harbour surface',()=>{
  const tides=new Tides();
  tides.data={t0:end,step:900,mwl:4.46,cm:Array.from({length:51},(_,i)=>446+320*Math.cos(i*Math.PI/25)),
    hilo:[[end,766,'H'],[end+22500,126,'L'],[end+45000,766,'H']]};
  assert.ok(currentStrengthAt(tides.data,end*1000,tides.riverAt(end*1000).head)>0);
  const sea=tides.levelAt(end*1000);
  for(const river of [{'01AP005':series(5.682)},{'01AF002':series(5140,48)}]){
    tides.data.river=river;
    const head=tides.riverAt(end*1000).head;
    for(let m=0;m<=750;m+=5) assert.ok(currentStrengthAt(tides.data,(end+m*60)*1000,head)<0);
  }
  near(tides.levelAt(end*1000),sea);
});
