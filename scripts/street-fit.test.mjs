import test from 'node:test';
import assert from 'node:assert/strict';
import {streetIndex,fitWalk,grade,footprintIndex} from '../src/street-fit.js';
import {cornerFans} from '../src/sidewalks.js';

test('a short wall projection between samples constrains only the derived edges',()=>{
  const pts=[[0,0],[1,0],[2,0],[3,0],[4,0]];
  const walls=streetIndex();
  walls.add([1.35,0.3],[1.52,0.3],6);
  const widths=fitWalk(pts,1,3.6,walls,1.6);
  for(const i of [1,2]) {
    assert.ok(widths[i][0]<0.3);
    assert.ok(widths[i][0]+widths[i][1]>=2.399);
  }
  for(let i=1;i<pts.length;i++) assert.ok(Math.abs(widths[i][1]-widths[i-1][1])<0.141);
  assert.deepEqual(pts[1],[1,0]);
  assert.deepEqual(fitWalk([...pts].reverse(),0,3.6,walls,1.6),widths.reverse().map(([a,b])=>[b,a]));
});

test('keep projected steps out of the walk even across a spatial index boundary',()=>{
  const paths=streetIndex();
  paths.add([30,1.6],[40,1.6],1.25);
  assert.ok(paths.clearance([31,0],[33,0],1.7)<0.35);
  assert.equal(paths.clearance([31,0],[33,0],0.1),0.1);
  assert.equal(paths.clearance([31,0],[31,-2],1.7),1.7);
  assert.equal(paths.clearance([31,0],[33,3],1.7),0);
  assert.equal(paths.clearance([33,0],[31,0],1.7),1.7);
});

test('ground-level footprints count, raised structures stay clear',()=>{
  const p=[0,-20,50,-20,50,-40,0,-40];
  const index=footprintIndex([{p,m:4}],()=>true);
  assert.equal(index.near([2,2]).length,0);
  assert.equal(footprintIndex([{p}],()=>true).near([2,2]).length,4);
});

test('road grade preserves slopes and softens a terrain crease',()=>{
  const plane={heightAt:(x,z)=>5+x*0.12-z*0.09};
  assert.ok(Math.abs(grade(plane,4,7)-plane.heightAt(4,7))<1e-8);
  const valley={heightAt:x=>0.09*Math.abs(x)};
  assert.ok(grade(valley,0,0)>0 && grade(valley,0,0)<0.121);
  assert.ok(grade({heightAt:x=>-Math.abs(x)},0,0)>=-0.065);
});

test('round only shared, nearly perpendicular interior junctions',()=>{
  const a={pts:[[-1,0],[0,0],[1,0]],widths:[[9,9],[9,10],[9,10]]};
  const b={pts:[[0,1],[0,0],[0,-1]],widths:[[4,4],[4,4],[4,4]]};
  const fans=cornerFans(a,b);
  assert.equal(fans.length,4);
  assert.ok(fans.flat(2).every(Number.isFinite));
  assert.equal(cornerFans(a,a).length,0);
  assert.equal(cornerFans(a,{...b,pts:[[2,1],[2,0],[2,-1]]}).length,0);
});
