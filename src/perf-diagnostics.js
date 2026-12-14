import { FrameSamples, estimateScene, chunkCounts } from './perf-metrics.js';

const mb = (bytes) => (bytes / 1048576).toFixed(1) + ' MiB';
const n = (x) => Number.isFinite(x) ? x.toFixed(1) : 'n/a';
const timing = (s) => s ? n(s.fps) + ' FPS · p50 ' + n(s.p50Ms) + ' ms · p95 ' + n(s.p95Ms) + ' ms' : 'Waiting for rendered frames…';

// Created only when explicitly opened. No scene traversal during recording or normal rendering.
export class PerformanceDiagnostics {
  constructor(app, startup, phases) {
    this.app = app;
    this.startup = startup;
    this.phases = phases;
    this.live = new FrameSamples(240);
    this.record = new FrameSamples();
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
    this.root.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between"><strong>Performance diagnostics</strong><button type="button" data-action="close" aria-label="Close diagnostics">✕</button></div><pre data-output style="white-space:pre-wrap;margin:6px 0;font:12px/1.45 ui-monospace,monospace"></pre><div style="display:flex;flex-wrap:wrap;gap:6px"><button type="button" data-action="record">Record 60 s</button><button type="button" data-action="memory">Refresh memory</button><button type="button" data-action="report">Copy report</button></div><p data-status role="status" style="margin:6px 0"></p><textarea data-report hidden readonly aria-label="Diagnostic report" style="width:100%;height:100px;box-sizing:border-box;font-size:12px"></textarea>';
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
    document.body.append(this.root);
    document.addEventListener('visibilitychange', () => {
      if (!this.enabled) return;
      this.last = 0;
      this.live.clear();
      if (document.hidden && this.recording) this.finish('interrupted: page hidden');
    });
  }
  open() {
    if (this.enabled) return;
    this.enabled = true;
    this.root.hidden = false;
    this.last = this.nextUi = 0;
    this.live.clear();
    this.refreshMemory();
    this.updateUi();
  }
  close() {
    if (this.recording) this.finish('interrupted: panel closed');
    this.enabled = false;
    this.root.hidden = true;
    this.last = 0;
  }
  refreshMemory() {
    const { scene, THREE, renderer, world, trees, shadows } = this.app;
    const mem = performance.memory; // non-standard Chromium only; Safari usually has no value.
    this.snapshot = { atMs: Math.round(performance.now()), ...estimateScene(scene, THREE),
      ...chunkCounts(world, trees, shadows), rendererGeometries: renderer.info.memory.geometries,
      rendererTextures: renderer.info.memory.textures,
      jsHeapBytes: Number.isFinite(mem?.usedJSHeapSize) ? mem.usedJSHeapSize : null };
  }
  start() {
    this.refreshMemory();
    this.startMemory = this.snapshot;
    this.record.clear();
    this.recording = true;
    this.started = performance.now();
    this.recordLast = 0;
    this.rendered = this.idleFrames = this.callsSum = this.trianglesSum = this.maxCalls = this.maxTriangles = 0;
    this.lastReport = null;
    this.reportBox.hidden = true;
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
      intervals: this.record.summary(),
      meanDrawCalls: this.rendered ? this.callsSum / this.rendered : null,
      meanTriangles: this.rendered ? this.trianglesSum / this.rendered : null,
      maxDrawCalls: this.maxCalls, maxTriangles: this.maxTriangles,
      startMemory: this.startMemory, endMemory: this.snapshot,
    };
    this.recordButton.textContent = 'Record 60 s';
    this.memoryButton.disabled = this.copyButton.disabled = false;
    this.status.textContent = reason + ' · ' + (elapsedMs / 1000).toFixed(1) + ' s · ' + timing(this.lastReport.intervals);
    this.updateUi();
  }
  // Called after actual rendered frames only, never on skipped idle frames.
  frame(now, idle) {
    if (!this.enabled || document.hidden) return;
    if (this.last) this.live.add(now - this.last);
    this.last = now;
    this.lastIdle = idle;
    const r = this.app.renderer.info.render;
    if (this.recording) {
      if (this.recordLast) this.record.add(now - this.recordLast);
      this.recordLast = now;
      this.rendered++;
      if (idle) this.idleFrames++;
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
      this.updateUi();
    }
  }
  updateUi() {
    const { renderer, world, trees, shadows } = this.app;
    const r = renderer.info.render, c = chunkCounts(world, trees, shadows), s = this.snapshot;
    const st = this.startup;
    this.output.textContent = [
      timing(this.live.summary()) + (this.lastIdle ? ' (idle cap)' : ''),
      'Draw calls ' + r.calls + ' · triangles ' + r.triangles.toLocaleString(),
      'Chunks ' + c.populatedChunks + '/' + c.cityChunks + ' · detailed ' + c.detailedChunks,
      'Trees ' + c.treeCells + ' · shadows ' + c.shadowBlocks,
      'Renderer geometries ' + renderer.info.memory.geometries + ' · textures ' + renderer.info.memory.textures,
      'Memory snapshot (estimates, not VRAM):',
      ' Geometry ' + mb(s.geometryBytes) + ' · CPU arrays ' + mb(s.cpuArrayBytes),
      ' Textures ' + mb(s.textureBytes) + ' + ' + s.unknownTextures + ' unknown',
      ' JS heap ' + (s.jsHeapBytes === null ? 'unavailable' : mb(s.jsHeapBytes)),
      'Startup: ' + st.mapSource + ' · first frame ' + n(st.firstFrameMs / 1000) + ' s',
      'Property ready ' + (st.propertyReadyMs === null ? 'not ready' : n(st.propertyReadyMs / 1000) + ' s'),
      this.recording ? 'Recording ' + Math.min(60, Math.floor((performance.now() - this.started) / 1000)) + '/60 s' : '',
    ].filter(Boolean).join('\n');
  }
  report() {
    return {
      version: 1, capturedAt: new Date().toISOString(),
      viewport: { width: innerWidth, height: innerHeight, pixelRatio: this.app.renderer.getPixelRatio() },
      startup: { ...this.startup, phases: this.phases.map(([ms, label]) => ({ ms, label })) },
      liveIntervals: this.live.summary(), memorySnapshot: this.snapshot, recording: this.lastReport,
      notes: ['Frame intervals measure rendered cadence, not GPU execution time; idle frames intentionally throttled.',
        'Memory estimates count scene-referenced geometry and known RGBA8 textures, including hidden/not-yet-uploaded assets; not actual VRAM.',
        'CPU arrays are a subset of JS heap, not additive. Unknown textures, driver overhead, targets and detached caches are excluded.',
        'Map source describes the main map response only, not all browser caches. Timings are milliseconds since navigation start.'],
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
