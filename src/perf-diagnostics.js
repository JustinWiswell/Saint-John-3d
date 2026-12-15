import { SURFACES, comparisonKey } from './static-benchmark.js';
import { ModeSamples, estimateScene, chunkCounts, subsystemGeometry } from './perf-metrics.js';

const mb = (bytes) => (bytes / 1048576).toFixed(1) + ' MiB';
const n = (x) => Number.isFinite(x) ? x.toFixed(1) : 'n/a';
const timing = (s) => s ? n(s.fps) + ' FPS · p50 ' + n(s.p50Ms) + ' ms · p95 ' + n(s.p95Ms) + ' ms' : 'Waiting for rendered frames…';

// Created only when explicitly opened. No scene traversal during recording or normal rendering.
export class PerformanceDiagnostics {
  constructor(app, startup, phases) {
    this.app = app;
    this.startup = startup;
    this.phases = phases;
    this.live = new ModeSamples(240);
    this.record = new ModeSamples();
    this.originalRatio = null;
    this.rawLive=new ModeSamples(240);this.rawRecord=new ModeSamples();
    this.benchmarkMode=null;this.shadowComparison={};this.shadowSum=this.shadowMax=0;
    this.comparison = {};
    this.staticComparison={};
    try { const saved=JSON.parse(sessionStorage.getItem('sj-static-ab-v1')||'{}'); this.staticComparison=saved.staticComparison||{}; this.shadowComparison=saved.shadowComparison||{}; } catch {}
    this.runRatio = null;
    this.enabled = false;
    this.recording = false;
    this.lastReport = null;
    this.last = 0;
    this.nextUi = 0;
    this.snapshot = null;
    this.lastIdle = false;
    this.root = document.createElement('section');
    this.root.id = 'perf-diagnostics';
    this.root.setAttribute('aria-label', 'Performance diagnostics');
    this.root.hidden = true;
    // Independent of the map UI layout; compact, touch-sized, scrollable even in landscape.
    this.root.style.cssText = 'position:fixed;z-index:1000;left:max(8px,env(safe-area-inset-left));top:max(8px,env(safe-area-inset-top));width:min(340px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;box-sizing:border-box;padding:10px;background:#14232eee;color:#fff;border:1px solid #8299aa;border-radius:12px;font:13px/1.4 system-ui,sans-serif;touch-action:pan-y;overscroll-behavior:contain;box-shadow:0 4px 18px #0005';
    this.root.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between"><strong>Performance diagnostics</strong><button type="button" data-action="close" aria-label="Close diagnostics">✕</button></div><pre data-output style="white-space:pre-wrap;margin:6px 0;font:12px/1.45 ui-monospace,monospace"></pre><div style="display:flex;flex-wrap:wrap;gap:6px"><button type="button" data-action="record">Record 60 s</button><button type="button" data-action="original">Original shadows A/B</button><button type="button" data-action="optimized">Batched shadows A/B</button><button type="button" data-action="static500">500 m static A/B</button><button type="button" data-action="static1000">1 km static A/B</button><button type="button" data-action="cancelab">Cancel A/B</button><button type="button" data-action="ratio2">2× test</button><button type="button" data-action="ratio15">1.5× test</button><button type="button" data-action="ratio1">1× test</button><button type="button" data-action="memory">Refresh memory</button><button type="button" data-action="report">Copy report</button></div><p data-status role="status" style="margin:6px 0"></p><textarea data-report hidden readonly aria-label="Diagnostic report" style="width:100%;height:100px;box-sizing:border-box;font-size:12px"></textarea>';
    for (const b of this.root.querySelectorAll('button')) b.style.cssText = 'min-height:44px;padding:6px 10px;border:1px solid #91a5b5;border-radius:8px;background:#253c4d;color:white;font:inherit;cursor:pointer';
    this.output = this.root.querySelector('[data-output]');
    this.status = this.root.querySelector('[data-status]');
    this.reportBox = this.root.querySelector('[data-report]');
    this.recordButton = this.root.querySelector('[data-action=record]');
    this.memoryButton = this.root.querySelector('[data-action=memory]');
    this.copyButton = this.root.querySelector('[data-action=report]');
    this.root.querySelector('[data-action=close]').addEventListener('click', () => this.close());
    this.recordButton.addEventListener('click', () => this.recording ? this.finish('stopped manually') : this.start());
    this.memoryButton.addEventListener('click', () => { this.refreshMemory(); this.updateUi(); });
    this.copyButton.addEventListener('click', () => this.copy());
    this.ratioButtons = [2, 1.5, 1].map((ratio, i) => {
      const button = this.root.querySelector('[data-action=ratio' + ['2','15','1'][i] + ']');
      button.addEventListener('click', () => this.start(ratio));
      return button;
    });
    this.abButtons=['original','optimized'].map(mode=>{
      const b=this.root.querySelector('[data-action='+mode+']');
      b.addEventListener('click',()=>this.startBenchmark(mode));return b;
    });
    for(const size of [500,1000]){const b=this.root.querySelector('[data-action=static'+size+']');this.abButtons.push(b);b.addEventListener('click',()=>this.startStaticBenchmark(size));}
    this.cancelAB=this.root.querySelector('[data-action=cancelab]');this.cancelAB.hidden=true;
    this.cancelAB.addEventListener('click',()=>this.cancelBenchmark('stopped manually'));
    this.chip = document.createElement('button');
    this.chip.type = 'button';
    this.chip.hidden = true;
    this.chip.style.cssText = 'position:fixed;z-index:1000;right:max(8px,env(safe-area-inset-right));top:max(72px,calc(env(safe-area-inset-top) + 65px));min-height:44px;padding:8px 12px;background:#14232e;color:#fff;border:1px solid #8299aa;border-radius:10px;font:13px system-ui';
    this.chip.addEventListener('click', () => this.open());
    document.body.append(this.root, this.chip);
    document.addEventListener('visibilitychange', () => {
      if (!this.collecting) return;
      this.last = 0;
      this.live.reset();
      this.rawLive.reset();
      if(document.hidden&&this.benchmarkMode)this.cancelBenchmark('interrupted: page hidden');
      else if (document.hidden && this.recording) this.finish('interrupted: page hidden');
    });
  }
  get collecting() { return this.enabled || this.recording || this.benchmarkMode!==null; }
  open() {
    if (this.enabled) return;
    this.enabled = true;
    this.root.hidden = false;
    this.last = this.nextUi = 0;
    this.live.reset();this.rawLive.reset();
    this.chip.hidden = true;
    if (!this.recording&&!this.benchmarkMode) this.refreshMemory();
    this.updateUi();
  }
  close() {
    this.enabled = false;
    this.root.hidden = true;
    this.chip.hidden = !(this.recording||this.benchmarkMode);
    if(this.recording||this.benchmarkMode)this.chip.textContent='● Benchmark / recording… tap to open';
    this.last = 0;
  }
  refreshMemory() {
    const { scene, THREE, renderer, world, trees, shadows } = this.app;
    const mem = performance.memory; // non-standard Chromium only; Safari usually has no value.
    this.snapshot = { atMs: Math.round(performance.now()), ...estimateScene(scene, THREE),
      ...chunkCounts(world, trees, shadows), subsystems: subsystemGeometry(this.app), rendererGeometries: renderer.info.memory.geometries,
      rendererTextures: renderer.info.memory.textures,
      jsHeapBytes: Number.isFinite(mem?.usedJSHeapSize) ? mem.usedJSHeapSize : null };
  }
  saveComparisons(){try{sessionStorage.setItem('sj-static-ab-v1',JSON.stringify({staticComparison:this.staticComparison,shadowComparison:this.shadowComparison}));}catch{}}
  startStaticBenchmark(size){
    if(this.recording||this.benchmarkMode)return;
    if(this.app.world.staticBatchSize!==size){this.saveComparisons();const url=new URL(location.href);url.searchParams.set('staticBatch',String(size));url.searchParams.set('staticRun','1');url.searchParams.set('perf','1');location.assign(url);return;}
    this.startBenchmark('static-'+size);
  }
  startBenchmark(mode){
    if(this.recording||this.benchmarkMode)return;
    if(!this.app.benchmarkStart(mode==='optimized')){this.status.textContent='Return to map; stop following vehicles first.';return;}
    this.benchmarkMode=mode;this.cancelAB.hidden=false;
    for(const b of [...this.abButtons,...this.ratioButtons,this.recordButton,this.memoryButton,this.copyButton])b.disabled=true;
    this.status.textContent='10 s warm-up then automated 60 s route. Do not touch map.';this.close();
  }
  beginBenchmarkRecording(){this.start();this.status.textContent='Automated route — '+this.benchmarkMode;}
  cancelBenchmark(reason){
    if(!this.benchmarkMode)return;
    if(this.recording){this.finish(reason);return;}
    this.endBenchmark();this.status.textContent=reason;
  }
  endBenchmark(){
    this.benchmarkMode=null;this.app.benchmarkStop();this.cancelAB.hidden=true;
    for(const b of [...this.abButtons,...this.ratioButtons,this.recordButton,this.memoryButton,this.copyButton])b.disabled=false;
    this.chip.textContent='Benchmark finished · tap for report';this.chip.hidden=this.enabled;
  }
  callback(now){
    if(document.hidden)return;
    if(this.enabled)this.rawLive.add(now,false);
    if(this.recording)this.rawRecord.add(now,false);
  }
  start(ratio = null) {
    if (this.recording) return;
    this.runRatio = ratio;
    if (ratio !== null) {
      this.originalRatio = this.app.renderer.getPixelRatio();
      this.app.renderer.setPixelRatio(ratio);
    }
    this.refreshMemory();
    this.startMemory = this.snapshot;
    this.record.reset();this.rawRecord.reset();this.shadowSum=this.shadowMax=0;
    this.surfaceSum=Object.fromEntries(SURFACES.map(k=>[k,0]));this.surfaceMax={...this.surfaceSum};
    this.live.reset();
    this.sampleRatio = this.app.renderer.getPixelRatio();
    this.recording = true;
    this.started = performance.now();
    this.recordLast = 0;
    this.rendered = this.idleFrames = this.callsSum = this.trianglesSum = this.maxCalls = this.maxTriangles = 0;
    this.lastReport = null;
    this.reportBox.hidden = true;
    for (const b of [...this.ratioButtons,...this.abButtons]) b.disabled = true;
    this.recordButton.textContent = 'Stop recording';
    this.memoryButton.disabled = this.copyButton.disabled = true;
    this.status.textContent = 'Pan or drive normally for 60 seconds. Keep this page visible.';
  }
  finish(reason) {
    if (!this.recording) return;
    const elapsedMs = performance.now() - this.started;
    this.recording = false;
    // Capture endpoint only after stopping the timing window.
    this.refreshMemory();
    this.lastReport = {
      reason, elapsedMs, renderedFrames: this.rendered, idleFrames: this.idleFrames,
      pixelRatio: this.sampleRatio,
      shadowMode:this.app.shadows.optimized?'optimized':'original',callbackIntervals:this.rawRecord.summary().all,
      staticBatchSize:this.app.world.staticBatchSize,
      meanSurfaceDrawCalls:Object.fromEntries(SURFACES.map(k=>[k,this.rendered?this.surfaceSum[k]/this.rendered:null])),maxSurfaceDrawCalls:this.surfaceMax,
      meanShadowDrawCalls:this.rendered?this.shadowSum/this.rendered:null,maxShadowDrawCalls:this.shadowMax,
      intervals: this.record.summary().all,
      activeIntervals: this.record.summary().active,
      idleIntervals: this.record.summary().idle,
      meanDrawCalls: this.rendered ? this.callsSum / this.rendered : null,
      meanTriangles: this.rendered ? this.trianglesSum / this.rendered : null,
      maxDrawCalls: this.maxCalls, maxTriangles: this.maxTriangles,
      startMemory: this.startMemory, endMemory: this.snapshot,
    };
    if(this.benchmarkMode){if(this.benchmarkMode.startsWith('static-'))this.staticComparison[comparisonKey(this.app.world.staticBatchSize)]=this.lastReport;else this.shadowComparison[this.benchmarkMode]=this.lastReport;this.saveComparisons();this.endBenchmark();}
    if (this.runRatio !== null) this.comparison[String(this.runRatio)] = this.lastReport;
    if (this.originalRatio !== null) {
      this.app.renderer.setPixelRatio(this.originalRatio);
      this.originalRatio = null;
      this.live.reset();
    }
    this.runRatio = null;
    for (const b of [...this.ratioButtons,...this.abButtons]) b.disabled = false;
    this.chip.textContent = '✓ Recording finished · report';
    this.chip.hidden = this.enabled;
    this.recordButton.textContent = 'Record 60 s';
    this.memoryButton.disabled = this.copyButton.disabled = false;
    this.status.textContent = reason + ' · ' + (elapsedMs / 1000).toFixed(1) + ' s · ' + timing(this.lastReport.intervals);
    this.updateUi();
  }
  // Called after actual rendered frames only, never on skipped idle frames.
  frame(now, idle) {
    if (!this.collecting || document.hidden) return;
    if (this.enabled) this.live.add(now, idle);
    this.last = now;
    this.lastIdle = idle;
    const r = this.app.renderer.info.render;
    if (this.recording) {
      this.record.add(now, idle);
      this.recordLast = now;
      this.rendered++;
      if (idle) this.idleFrames++;
      this.shadowSum+=this.app.shadows.drawCalls;this.shadowMax=Math.max(this.shadowMax,this.app.shadows.drawCalls);
      for(const k of SURFACES){const v=this.app.world.surfaceDraws.calls[k];this.surfaceSum[k]+=v;this.surfaceMax[k]=Math.max(this.surfaceMax[k],v);}
      this.callsSum += r.calls;
      this.trianglesSum += r.triangles;
      this.maxCalls = Math.max(this.maxCalls, r.calls);
      this.maxTriangles = Math.max(this.maxTriangles, r.triangles);
      if (now - this.started >= 60000) {
        this.finish('60-second recording complete');
        return;
      }
    }
    if (now >= this.nextUi) {
      this.nextUi = now + 1000;
      if (this.enabled) this.updateUi();
      else if (this.recording) this.chip.textContent = '● Recording ' + Math.min(60, Math.floor((now - this.started) / 1000)) + '/60 s';
    }
  }
  updateUi() {
    const { renderer, world, trees, shadows } = this.app;
    const r = renderer.info.render, c = chunkCounts(world, trees, shadows), s = this.snapshot;
    const st = this.startup;
    const live = this.live.summary();
    this.output.textContent = [
      timing(live.all) + (this.lastIdle ? ' (idle cap)' : ''),
      'Active: ' + timing(live.active),
      'Idle: ' + timing(live.idle),
      'Pixel ratio: ' + renderer.getPixelRatio() + '×',
      'Raw callback: '+timing(this.rawLive.summary().all),
      'Shadow draw calls: '+this.app.shadows.drawCalls,
      'Static batch: '+this.app.world.staticBatchSize+' m',
      ...SURFACES.map(k=>k+': '+this.app.world.surfaceDraws.calls[k]+' calls'),
      ...Object.entries(this.staticComparison).map(([k,v])=>k+' m: '+n(v.meanDrawCalls)+' total calls · '+timing(v.intervals)),
      ...Object.entries(this.shadowComparison).map(([k,v])=>k+': '+n(v.meanShadowDrawCalls)+' shadow calls · '+timing(v.intervals)),
      'Draw calls ' + r.calls + ' · triangles ' + r.triangles.toLocaleString(),
      'Chunks ' + c.populatedChunks + '/' + c.cityChunks + ' · detailed ' + c.detailedChunks,
      'Trees ' + c.treeCells + ' · shadows ' + c.shadowBlocks,
      'Renderer geometries ' + renderer.info.memory.geometries + ' · textures ' + renderer.info.memory.textures,
      'Memory snapshot (estimates, not VRAM):',
      ' Geometry ' + mb(s.geometryBytes) + ' · CPU arrays ' + mb(s.cpuArrayBytes),
      ' Textures ' + mb(s.textureBytes) + ' + ' + s.unknownTextures + ' unknown',
      ' JS heap ' + (s.jsHeapBytes === null ? 'unavailable' : mb(s.jsHeapBytes)),
      ...Object.entries(s.subsystems).map(([key, value]) => ' ' + key + ': ' + mb(value.geometryBytes) + ' / ' + value.meshes + ' meshes'),
      ...Object.entries(this.comparison).map(([key, value]) => key + '× test: ' + timing(value.activeIntervals) + ' (' + (value.elapsedMs / 1000).toFixed(0) + ' s)'),
      'Startup: ' + st.mapSource + ' · first frame ' + (st.firstFrameMs === null ? 'not ready' : n(st.firstFrameMs / 1000)) + ' s',
      'Property ready ' + (st.propertyReadyMs === null ? 'not ready' : n(st.propertyReadyMs / 1000) + ' s'),
      this.recording ? 'Recording ' + Math.min(60, Math.floor((performance.now() - this.started) / 1000)) + '/60 s' : '',
    ].filter(Boolean).join('\n');
  }
  report() {
    return {
      version: 4, capturedAt: new Date().toISOString(),
      viewport: { width: innerWidth, height: innerHeight, pixelRatio: this.app.renderer.getPixelRatio() },
      startup: { ...this.startup, phases: this.phases.map(([ms, label, endMs]) => ({ ms, label, ...(endMs === undefined ? {} : { endMs }) })) },
      liveIntervals: this.live.summary().all, liveByMode: this.live.summary(), memorySnapshot: this.snapshot, recording: this.lastReport, resolutionComparison: this.comparison,shadowComparison:this.shadowComparison,staticComparison:this.staticComparison,rawCallbackIntervals:this.rawLive.summary().all,
      notes: ['Frame intervals measure rendered cadence, not GPU execution time; idle frames intentionally throttled.',
        'Memory estimates count scene-referenced geometry and known RGBA8 textures, including hidden/not-yet-uploaded assets; not actual VRAM.',
        'CPU arrays are a subset of JS heap, not additive. Unknown textures, driver overhead, targets and detached caches are excluded.',
        'Map source describes the main map response only, not all browser caches. Timings are milliseconds since navigation start.',
        'Mode transitions excluded from active/idle statistics. Subsystem estimates include hidden assets; shared resources can overlap rows; resident triangles are not rendered triangles.',
        'Shadow A/B: 10 s warm-up, fixed 60 s camera route at 2x. Live traffic, tide, streaming and thermal conditions not frozen. Shadow calls are renderer.info.render.calls deltas around each shadow object, including multiple passes.',
        'Static A/B uses same camera route and original shadows at 2x; switches batch size by reloading page so only one representation is resident. Surface counters cover World chunk layers and terrain/ground, not separate port/bridge structures. Parks and land share one counter. Session storage retains completed comparisons in the same tab when available.',
        'Resolution tests are manual 60-second runs; repeat the same route and camera motion for each. Original pixel ratio restored at completion or interruption.'],
    };
  }
  async copy() {
    if (this.recording) return;
    const report = JSON.stringify(this.report(), null, 2);
    this.reportBox.value = report;
    this.reportBox.hidden = false;
    try {
      await navigator.clipboard.writeText(report);
      this.status.textContent = 'Report copied.';
    } catch {
      this.reportBox.focus();
      this.reportBox.select();
      this.status.textContent = 'Select and copy the report below.';
    }
  }
}
