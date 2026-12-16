import test from 'node:test';
import assert from 'node:assert/strict';
import {observations,mergeArchive,DAY} from './ais-archive.mjs';
const now=Date.parse('2026-12-15T12:00:00Z'),time=new Date(now-1000).toISOString();
const feature=(source)=>({id:123456789,properties:{source,seen:time,sog:2},geometry:{type:'Point',coordinates:[-66.06,45.27]}});
test('only explicitly approved sources; never inherit track provenance',()=>{
 const s={list:{features:[feature('digitraffic'),feature('aishub'),feature(undefined)]},tracks:[[123456789,{geometry:{type:'LineString',coordinates:[[-66.06,45.27],[-66.07,45.27]]},properties:{times:[time,time],sources:['digitraffic','aishub']}}]]};
 assert.equal(observations(s).length,2);
 delete s.tracks[0][1].properties.sources;
 assert.equal(observations(s).length,1);
});
test('deduplicate overlapping snapshots, preserve sources and prune by age',()=>{
 const [r]=observations({list:{features:[feature('digitraffic')]}});
 assert.equal(mergeArchive([r,{...r,t:now-91*DAY}],[r,{...r,source:'kystverket'}],now).length,2);
});
test('reject invalid positions and dates',()=>{
 const f=feature('digitraffic');f.geometry.coordinates=[0,0];
 assert.equal(observations({list:{features:[f]}}).length,0);
});

test('accept volunteer receiver identifiers, reject unknown and restricted sources',()=>{
 const sources=['udp:abc','station:abc','peer:abc','mmsi:123456789','aishub','aisstream','unknown','udp:'];
 assert.deepEqual(observations({list:{features:sources.map(feature)}}).map(r=>r.source),sources.slice(0,4));
});
