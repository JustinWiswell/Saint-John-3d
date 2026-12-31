import { flowAt, flowPixels } from '../src/harbour-flow.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentStrengthAt, advanceCurrentPhase } from '../src/tides.js';

const start = 1700000000;
const tide = cm => ({ cm, t0: start, step: 900, mwl: 4.46 });
const at = minutes => (start + minutes * 60) * 1000;

const cycle = {
  ...tide(Array.from({length: 101}, (_, i) => 446 + 325 * Math.cos(i*Math.PI/25))),
  hilo: Array.from({length:5}, (_,i) => [start+i*22500,i%2 ? 121 : 771,i%2 ? 'L' : 'H'])
};

test('surface flow persists through high and low until ordinary Falls slack', () => {
  const strength = mins => currentStrengthAt(cycle, at(mins));
  assert.ok(strength(0)>0 && strength(120)>0);
  assert.equal(strength(145),0);
  assert.ok(strength(160)<0 && strength(375)<0 && strength(575)<0);
  assert.equal(strength(375+230),0);
  assert.ok(strength(640)>0);
  assert.ok(Math.abs(strength(144))<Math.abs(strength(120)));
  assert.ok(Math.abs(strength(375))>strength(0));
});

test('raised river stage shortens inflow and can prevent reversal', () => {
  assert.ok(currentStrengthAt(cycle,at(140),.6)<0);
  for(let m=0;m<=1500;m+=5)assert.ok(currentStrengthAt(cycle,at(m),4)<0);
  assert.equal(currentStrengthAt(cycle,at(-1)),0);
  assert.equal(currentStrengthAt(cycle,at(1501)),0);
});
test('no fabricated current outside the predictions or in flat water', () => {
  const data = {...cycle,cm:cycle.cm.map(()=>200)};
  for (const [t, ms] of [[null, at(15)], [data, at(-1)], [data, at(31)], [data, at(15)]]) {
    assert.equal(currentStrengthAt(t, ms), 0);
  }
  assert.equal(advanceCurrentPhase(.25, 0, .05), .25);
});
test('continuous phase reverses and wraps without frame-rate dependence', () => {
  const near = (a,b) => assert.ok(Math.abs(a-b)<1e-9);
  near(advanceCurrentPhase(.99, 1, .25), .01);
  near(advanceCurrentPhase(.01, -1, .25), .99);
  near(advanceCurrentPhase(advanceCurrentPhase(.4, 1, 2), -1, 2), .4);
  let p = .4;
  for (let i=0;i<60;i++) p=advanceCurrentPhase(p, .8, 1/60);
  near(p, advanceCurrentPhase(.4,.8,1));
});

test('inflow follows the mouth, port, bend and gorge in world coordinates',()=>{
  assert.ok(flowAt(-480,800)[1]<-.4);
  assert.ok(flowAt(-920,180)[0]<-.4);
  assert.ok(flowAt(-1320,500)[1]>.55);
  assert.ok(flowAt(-1650,1100)[0]<-.4);
  assert.ok(flowAt(-2100,1165)[1]<-.8);
  assert.ok(flowAt(-2170,900)[3]>.9);
  assert.equal(flowAt(-480,800)[3],0);
  assert.equal(flowAt(1300,-400)[2],0);
  const pixels=flowPixels(144,192);
  const i=4*(62*144+28);
  assert.ok(pixels[i+1]<40 && pixels[i+3]===255);
});
