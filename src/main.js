import * as THREE from 'three';
import './style.css';
import { createPhysics } from './physics.js';
import { createArena } from './arena.js';
import { CountryBall, randomSpawn } from './countryBall.js';
import { createSoldier } from './soldier.js';
import { Effects } from './effects.js';
import { Canvas2DRenderer } from './canvas2dRenderer.js';
import { createUI } from './ui.js';
import { getCountries } from './flags.js';
import { getLiveAudioProfile } from './audioProfile.js';
import { createEliminationAudioPlayer } from './eliminationAudio.js';
import { createWinnerAudioPlayer } from './winnerAudio.js';
import { createCycleAnnouncementAudio } from './cycleAnnouncementAudio.js';
import { createDynamicAudioEngine } from './dynamicAudio.js';
import { connectFinalOutputMonitor } from './loudnessMonitor.js';
import {
  getRandomAudioVolumeScale,
  getRandomPlaybackRate,
  randomizeAudioPitch,
  randomizeAudioVolume
} from './audioVariation.js';
import { createLiveSoundscape } from './liveSoundscape.js';
import { createShootingStars } from './shootingStars.js';
import { chooseRandomShotCount, getSafeShotCount, selectDistinctShotTargets } from './shotSelection.js';
import { chooseNonRepeatingNumber, chooseNonRepeatingValue, isRandomingEnabled } from './randoming.js';
import { StringArena } from './stringArena.js';
import { StringArena as Game3StringArena } from './game3StringArena.js';
import { createTournamentController } from './tournamentController.js';
import { createGame3TournamentController } from './game3TournamentController.js';
import {
  createRenderScheduler,
  DEFAULT_RENDER_FPS,
  isClassicSimulationActive
} from './gameLoopScheduling.js';

const canvas = document.getElementById('game-canvas');
const canvas2DCanvas = document.getElementById('game-canvas-2d');
const game2Canvas = document.getElementById('game-2-arena-canvas');
const game3Canvas = document.getElementById('game-3-arena-canvas');
const countryEntryLayer = document.getElementById('country-entry-layer');
const app = document.getElementById('app');
const gameViewZoomInput = document.getElementById('game-view-zoom');
const gameViewPositionInput = document.getElementById('game-view-position');
const arenaViewZoomInput = document.getElementById('arena-view-zoom');
const arenaViewPositionInput = document.getElementById('arena-view-position');
const cycleEffects = createShootingStars(document.querySelector('.shooting-stars'));
const ui = createUI(handleAction);
let saveModeEnabled = ui.getSettings().saveMode;
let performanceStatsEnabled = ui.getPerformanceStatsEnabled();
let soundEnabled = ui.getSoundEnabled();
const eliminationAudio = createEliminationAudioPlayer();
const winnerAudio = createWinnerAudioPlayer(() => updateBackgroundMusic());
const cycleStartAudio = createCycleAnnouncementAudio();
eliminationAudio.setAudioPreparer(prepareDynamicAudioElement);
winnerAudio.setAudioPreparer(prepareDynamicAudioElement);
const soldierAnnouncementAudio = new Audio('/audio/soldier-coming.mp3');
soldierAnnouncementAudio.preload = 'auto';
let soldierAnnouncementTimer = null;
let soldierAnnouncementPlaying = false;
let soldierAnnouncementWarningShown = false;
const initialSettings = ui.getSettings();
const initialVoiceVolume = soundEnabled && initialSettings.voiceAnnouncements
  ? initialSettings.announcementVolume * (initialSettings.dynamicAudio ? 1 : initialSettings.masterVolume)
  : 0;
eliminationAudio.setVolume(initialVoiceVolume);
eliminationAudio.setAnnouncementGapEnabled(initialSettings.eliminationAnnouncementGap);
winnerAudio.setVolume(initialVoiceVolume);
soldierAnnouncementAudio.volume = initialVoiceVolume;
ui.toggleSound(soundEnabled);
const scene = new THREE.Scene();
scene.background = null;
scene.fog = new THREE.FogExp2(0x000000, 0.025);
let renderer;
let renderer2D = null;
let stringArena;
let game3Arena;
let renderingEngine = 'webgl';
let physics;
let arena;
let soldier;
let effects;
let tournamentController;
let game3TournamentController;
const camera2D = new THREE.OrthographicCamera(-7, 7, 7, -7, 0.1, 60);
camera2D.position.set(0, 24, 0);
camera2D.up.set(0, 0, -1);
camera2D.lookAt(0, 0, 0);
const camera = camera2D;
const cameraShakeOffset = new THREE.Vector3();
const WINNER_POPUP_DURATION = 1.5;
let balls = [];
let cycleCountries = [];
const cycleCountryCodes = new Set();
let state = 'MENU';
let gameReady = false;
let saveModeNextActivationTimer = 0;
let saveModeProtectedBall = null;
let saveModeProtectionTimer = 0;
let saveModeDisplayedSecond = null;
let configuredCountryCount = null;
let lastStatsRemaining = -1;
let elapsed = 0;
let shots = 0;
let hits = 0;
let eliminated = 0;
let completedCycles = 0;
let previousWinner = null;
let openingShotsRemaining = 0;
let openingShotsFired = 0;
let appearanceShotsRemaining = 0;
const appearanceTargets = new Set();
let shotTimer = 4;
let shotTimerDuration = 4;
let soldierHideTimer = 0;
let aimTarget = null;
let aimTimer = 0;
let audioContext = null;
let effectsGainNode = null;
let timerGainNode = null;
let masterGainNode = null;
let legacyMediaGainNode = null;
let outputCompressorNode = null;
let dynamicAudioEngine = null;
let loudnessMonitor = null;
let maximumCompressorGainReductionDb = 0;
let liveSoundscape = null;
let activeToneCount = 0;
let backgroundMusicStopTimer = null;
let collisionSoundPreloaded = false;
let shotSoundPreloaded = false;
let announcementEffectsPreloaded = false;
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  tournamentController?.closeYouTubeSession();
  stringArena?.disableSound();
  game3Arena?.disableSound();
  dynamicAudioEngine?.dispose();
  loudnessMonitor?.dispose();
  physics?.dispose();
  if (audioContext && audioContext.state !== 'closed') audioContext.close();
}, { once: true });

let backgroundMusicSource = null;
let backgroundMusicGain = null;
const defaultBackgroundMusicUrl = '/audio/final-girl-jeremy-blake.mp3';
let uploadedMusicBlob = null;
let uploadedMusicUrl = null;
let uploadedMusicAudio = null;
let uploadedMusicPlaybackWarningShown = false;
let uploadedMusicVolumeScale = 1;
let proceduralMusicWarningShown = false;
let lastFrame = performance.now();
let cameraTarget = new THREE.Vector3(0, 0.35, 0);
let shake = 0;
let victoryStarted = false;
let champion = null;
let victoryTime = 0;
let nextCycleTimer = 0;
let lastNextCycleSecond = 0;
const OPENING_SHOT_AIM_DURATION = 0.32;
const OPENING_SHOT_INTERVAL = 0.18;
const renderScheduler = createRenderScheduler(DEFAULT_RENDER_FPS);
const PORTRAIT_RENDER_WIDTH = 1080;
const FULL_HD_RENDER_WIDTH = 1920;
const MAX_SUPERSAMPLING_PIXEL_RATIO = 2;
const MOBILE_LAYOUT_WIDTH = 375;
const MOBILE_ARENA_FRAME_WIDTH = 14.7;
const diagnosticResolutionOptions = new Set([1, 0.5]);

function isGame1Selected() {
  return ui.getGameMode() === 'game1';
}

function isGame2Selected() {
  return ui.getGameMode() === 'game2';
}

function isGame3Selected() {
  return ui.getGameMode() === 'game3';
}

function isTournamentGameSelected() {
  return !isGame1Selected();
}

function getSelectedStringArena() {
  return isGame3Selected() ? game3Arena : stringArena;
}

function getSelectedTournamentController() {
  return isGame3Selected() ? game3TournamentController : tournamentController;
}

function getShotInterval(baseInterval) {
  if (!isRandomingEnabled()) return baseInterval;
  const minimum = Math.max(1, baseInterval * 0.8);
  const maximum = Math.min(10, baseInterval * 1.2);
  return chooseNonRepeatingNumber(`shot-interval:${baseInterval}`, minimum, maximum, 0.05);
}

function getOpeningShotInterval() {
  return isRandomingEnabled()
    ? chooseNonRepeatingNumber('opening-shot-interval', 0.12, 0.24, 0.01)
    : OPENING_SHOT_INTERVAL;
}

function getAimDuration(baseDuration) {
  if (!isRandomingEnabled()) return baseDuration;
  return chooseNonRepeatingNumber(
    `aim-duration:${baseDuration}`,
    baseDuration * 0.8,
    baseDuration * 1.2,
    0.02
  );
}

function chooseTargetBall(candidates) {
  if (!isRandomingEnabled()) return candidates[Math.floor(Math.random() * candidates.length)];
  const targetId = chooseNonRepeatingValue('target-ball', candidates.map((ball) => ball.group.id));
  return candidates.find((ball) => ball.group.id === targetId);
}

function chooseDistinctTargetBalls(candidates, count) {
  const remaining = candidates.slice();
  const selected = [];
  const selectionCount = Math.min(Math.max(0, Math.floor(count)), remaining.length);
  for (let index = 0; index < selectionCount; index++) {
    const target = chooseTargetBall(remaining);
    selected.push(target);
    remaining.splice(remaining.indexOf(target), 1);
  }
  return selected;
}
const diagnosticLayerVisibility = new Map([
  ['arenaBorder', true],
  ['arenaGlow', true],
  ['flags', true],
  ['soldier', true],
  ['bullets', true],
  ['particles', true],
  ['arenaEffects', true],
  ['background', true]
]);
const diagnosticsPanel = document.getElementById('render-diagnostics');
const diagnosticsInitiallyOpen = new URLSearchParams(window.location.search).get('renderDiagnostics') === '1';
let diagnosticsOpen = false;
let diagnosticResolutionScale = 1;
let diagnosticFrameSamples = [];
let diagnosticRenderSamples = [];
let diagnosticRenderIntervals = [];
let lastDiagnosticRenderTime = null;
let lastDiagnosticRefresh = 0;
let performanceFrameSamples = [];
const lastPerformanceContextSample = { closed: null, settings: null, statistics: null };
let lastPerformanceRenderTime = null;
let lastPerformanceUiContext = null;
let lastPerformanceStatsUpdate = 0;
let lastPhysicsUpdateTime = 0;
let lastHudUpdateTime = null;
let lastAnimationUpdateTime = 0;
let lastAnimationCallbackInterval = 0;
let benchmarkFrozen = false;
let benchmarkRun = null;
let benchmarkStatusMessage = 'Start during a live battle to freeze a comparable scene.';
let liveBenchmarkRun = null;
let liveBenchmarkStatusMessage = 'Run during live gameplay; close Settings for the cleanest sample.';
const benchmarkResults = { webgl: null, canvas2d: null };
const diagnosticAnimationFps = document.getElementById('diagnostic-animation-fps');
const diagnosticCanvasFps = document.getElementById('diagnostic-canvas-fps');
const diagnosticFrameTime = document.getElementById('diagnostic-frame-time');
const diagnosticRenderTime = document.getElementById('diagnostic-render-time');
const diagnosticDrawCalls = document.getElementById('diagnostic-draw-calls');
const diagnosticBufferSize = document.getElementById('diagnostic-buffer-size');
const diagnosticCanvasFpsLabel = document.getElementById('diagnostic-canvas-fps-label');
const diagnosticRenderTimeLabel = document.getElementById('diagnostic-render-time-label');
const diagnosticDrawCallsLabel = document.getElementById('diagnostic-draw-calls-label');
const diagnosticBufferSizeLabel = document.getElementById('diagnostic-buffer-size-label');

function updateAppViewport() {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const isPortraitViewport = viewportWidth > 0 && viewportHeight > 0 && viewportWidth / viewportHeight < 1;

  if (!isPortraitViewport) {
    app.style.removeProperty('width');
    app.style.removeProperty('height');
    app.style.removeProperty('zoom');
    app.removeAttribute('data-layout');
    return;
  }

  const scale = viewportWidth / MOBILE_LAYOUT_WIDTH;
  app.style.width = `${MOBILE_LAYOUT_WIDTH}px`;
  app.style.height = '667px';
  app.style.zoom = `${scale}`;
  app.dataset.layout = 'reference-portrait';
}

function getCanvasLayoutSize() {
  const styles = window.getComputedStyle(canvas);
  return {
    width: Number.parseFloat(styles.width) || canvas.clientWidth || window.innerWidth,
    height: Number.parseFloat(styles.height) || canvas.clientHeight || window.innerHeight,
  };
}

function placeSoldierAtArenaCenter() {
  soldier.root.position.set(0, -1.2, 0);
  soldier.root.rotation.set(0, 0, 0);
  soldier.hide();
  soldier.aimAt({ x: 0, z: 0 });
}

const ambient = new THREE.HemisphereLight(0xb8dcff, 0x29384b, 2.15);
scene.add(ambient);
const keyLight = new THREE.DirectionalLight(0xe2f4ff, 4.1);
keyLight.position.set(-5, 12, 7);
scene.add(keyLight);
const rimLight = new THREE.PointLight(0x2d9eff, 28, 18, 2);
rimLight.position.set(-7, 5, -5);
scene.add(rimLight);

function createBackdrop() {
  const positions = [];
  for (let i = 0; i < 280; i++) {
    positions.push((Math.random() - 0.5) * 45, Math.random() * 18 - 2, (Math.random() - 0.5) * 42 - 9);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0x8ab5d1, size: 0.025, transparent: true, opacity: 0.6 });
  const points = new THREE.Points(geometry, material);
  scene.add(points);
  return points;
}
const backdropPoints = createBackdrop();

function setDiagnosticLayerVisible(layer, visible) {
  if (benchmarkRun) {
    benchmarkRun = null;
    benchmarkStatusMessage = 'Benchmark stopped because a render layer changed; restart from the same scene.';
  }
  diagnosticLayerVisibility.set(layer, visible);
  if (layer === 'arenaBorder') arena?.setDiagnosticLayerVisible('border', visible);
  else if (layer === 'arenaGlow') arena?.setDiagnosticLayerVisible('glow', visible);
  else if (layer === 'flags') {
    for (const ball of balls) ball.group.visible = visible;
  } else if (layer === 'soldier') soldier?.setDiagnosticVisible(visible);
  else if (layer === 'background') backdropPoints.visible = visible;
  else effects?.setDiagnosticLayerVisible(layer, visible);
  resetDiagnosticSamples();
}

function setDiagnosticResolutionScale(scale) {
  if (!diagnosticResolutionOptions.has(scale)) return;
  if (benchmarkRun) {
    benchmarkRun = null;
    benchmarkStatusMessage = 'Benchmark stopped because canvas resolution changed; restart at the original resolution.';
  }
  diagnosticResolutionScale = scale;
  if (renderer) resize();
  resetPerformanceSamples();
  resetDiagnosticSamples();
  for (const button of diagnosticsPanel.querySelectorAll('[data-render-scale]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.renderScale) === scale));
  }
}

function resetDiagnosticSamples() {
  diagnosticFrameSamples = [];
  diagnosticRenderSamples = [];
  diagnosticRenderIntervals = [];
  lastDiagnosticRenderTime = null;
  lastDiagnosticRefresh = 0;
}

function resetPerformanceSamples() {
  performanceFrameSamples = [];
  for (const context of Object.keys(lastPerformanceContextSample)) lastPerformanceContextSample[context] = null;
  lastPerformanceRenderTime = null;
  lastPerformanceUiContext = null;
  lastPerformanceStatsUpdate = 0;
}

function getDevicePixelRatio() {
  return Number((window.devicePixelRatio || 1).toFixed(2));
}

function setRenderingEngine(engine) {
  if (engine !== 'webgl' && engine !== 'canvas2d') return;
  if (engine === renderingEngine) {
    ui.setRenderingEngine(engine);
    return;
  }
  if (benchmarkRun) {
    benchmarkRun = null;
    benchmarkFrozen = false;
    if (renderer2D) renderer2D.profilingEnabled = false;
    benchmarkStatusMessage = 'Benchmark stopped because the rendering engine changed; gameplay resumed.';
    lastFrame = performance.now();
    renderScheduler.reset();
  }
  stopLivePerformanceBenchmark('rendering engine changed.');
  try {
    if (engine === 'canvas2d') {
      renderer2D ||= new Canvas2DRenderer(canvas2DCanvas);
      renderer2D.syncSize(canvas.width, canvas.height);
    }
  } catch (error) {
    console.error('Could not activate the selected rendering engine.', error);
    ui.showToast('The selected renderer could not be initialized. Original WebGL remains active.');
    ui.setRenderingEngine(renderingEngine);
    ui.persistRenderingEnginePreference(renderingEngine);
    return;
  }
  renderingEngine = engine;
  ui.setRenderingEngine(engine);
  canvas.hidden = engine !== 'webgl';
  canvas2DCanvas.hidden = engine !== 'canvas2d';
  canvas.setAttribute('aria-hidden', String(engine !== 'webgl'));
  canvas2DCanvas.setAttribute('aria-hidden', String(engine !== 'canvas2d'));
  resetPerformanceSamples();
  resetDiagnosticSamples();
}

function setDiagnosticsOpen(open) {
  diagnosticsOpen = open;
  diagnosticsPanel.classList.toggle('hidden', !open);
  diagnosticsPanel.setAttribute('aria-hidden', String(!open));
  if (open) resetDiagnosticSamples();
}

function configureRenderDiagnostics() {
  diagnosticsPanel.querySelector('#render-diagnostics-close').addEventListener('click', () => setDiagnosticsOpen(false));
  diagnosticsPanel.querySelector('#render-diagnostics-reset').addEventListener('click', () => {
    setDiagnosticResolutionScale(1);
    for (const layer of diagnosticLayerVisibility.keys()) setDiagnosticLayerVisible(layer, true);
    for (const input of diagnosticsPanel.querySelectorAll('[data-render-layer]')) input.checked = true;
  });
  for (const button of diagnosticsPanel.querySelectorAll('[data-render-scale]')) {
    button.addEventListener('click', () => setDiagnosticResolutionScale(Number(button.dataset.renderScale)));
  }
  for (const input of diagnosticsPanel.querySelectorAll('[data-render-layer]')) {
    input.addEventListener('change', () => setDiagnosticLayerVisible(input.dataset.renderLayer, input.checked));
  }
  window.addEventListener('keydown', (event) => {
    if (event.key === 'F8' && !event.repeat) {
      event.preventDefault();
      setDiagnosticsOpen(!diagnosticsOpen);
    }
  });
  setDiagnosticsOpen(diagnosticsInitiallyOpen);
}

function getPercentile(samples, percentile) {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * percentile) - 1)];
}

function recordRenderDiagnostics(now, frameTime, renderTime) {
  if (!diagnosticsOpen) return;
  diagnosticFrameSamples.push(frameTime);
  if (renderTime > 0) {
    diagnosticRenderSamples.push(renderTime);
    if (lastDiagnosticRenderTime !== null) diagnosticRenderIntervals.push(now - lastDiagnosticRenderTime);
    lastDiagnosticRenderTime = now;
  }
  diagnosticFrameSamples = diagnosticFrameSamples.slice(-180);
  diagnosticRenderSamples = diagnosticRenderSamples.slice(-90);
  diagnosticRenderIntervals = diagnosticRenderIntervals.slice(-90);
  if (now - lastDiagnosticRefresh < 500) return;
  lastDiagnosticRefresh = now;
  const average = (samples) => samples.length ? samples.reduce((sum, value) => sum + value, 0) / samples.length : 0;
  const frameAverage = average(diagnosticFrameSamples);
  const canvasAverage = average(diagnosticRenderIntervals);
  const activeCanvas = renderingEngine === 'webgl' ? canvas : canvas2DCanvas;
  diagnosticAnimationFps.textContent = frameAverage ? `${(1000 / frameAverage).toFixed(1)}` : '—';
  diagnosticCanvasFps.textContent = canvasAverage ? `${(1000 / canvasAverage).toFixed(1)}` : '—';
  diagnosticFrameTime.textContent = `${frameAverage.toFixed(1)} / ${getPercentile(diagnosticFrameSamples, 0.95).toFixed(1)} ms`;
  diagnosticRenderTime.textContent = `${average(diagnosticRenderSamples).toFixed(2)} / ${getPercentile(diagnosticRenderSamples, 0.95).toFixed(2)} ms`;
  diagnosticCanvasFpsLabel.textContent = renderingEngine === 'webgl' ? 'WebGL render FPS' : 'Canvas 2D render FPS';
  diagnosticRenderTimeLabel.textContent = renderingEngine === 'webgl'
    ? 'CPU WebGL render-call mean / p95'
    : 'Canvas 2D draw-time mean / p95';
  diagnosticDrawCallsLabel.textContent = renderingEngine === 'webgl'
    ? 'WebGL draw calls / triangles'
    : 'Canvas draw operations / triangles';
  diagnosticBufferSizeLabel.textContent = renderingEngine === 'webgl' ? 'WebGL buffer' : 'Canvas 2D buffer';
  if (renderingEngine === 'webgl') {
    const context = renderer.getContext();
    diagnosticDrawCalls.textContent = `${renderer.info.render.calls} / ${renderer.info.render.triangles.toLocaleString()}`;
    diagnosticBufferSize.textContent = `${activeCanvas.width} × ${activeCanvas.height} · ${context.getParameter(context.MAX_TEXTURE_SIZE)} max texture`;
  } else {
    diagnosticDrawCalls.textContent = `${renderer2D.lastWorkload.drawOperations.toLocaleString()} / N/A`;
    diagnosticBufferSize.textContent = `${activeCanvas.width} × ${activeCanvas.height}`;
  }
}

function recordPerformanceFrame(renderStartedAt, renderFinishedAt) {
  if (state !== 'PLAYING') return;
  const uiContext = ui.getPerformanceSampleContext();
  const frameInterval = lastPerformanceRenderTime === null || lastPerformanceUiContext !== uiContext
    ? null
    : renderFinishedAt - lastPerformanceRenderTime;
  lastPerformanceRenderTime = renderFinishedAt;
  lastPerformanceUiContext = uiContext;
  const activeCanvas = renderingEngine === 'webgl' ? canvas : canvas2DCanvas;
  const sample = {
    time: renderFinishedAt,
    frameTime: frameInterval !== null && Number.isFinite(frameInterval) && frameInterval > 0 ? frameInterval : null,
    renderTime: renderFinishedAt - renderStartedAt,
    callbackInterval: lastAnimationCallbackInterval,
    updateTime: lastAnimationUpdateTime,
    physicsTime: benchmarkFrozen ? null : lastPhysicsUpdateTime,
    hudTime: benchmarkFrozen ? null : lastHudUpdateTime,
    drawCalls: renderingEngine === 'webgl' ? renderer.info.render.calls : renderer2D.lastWorkload.drawOperations,
    triangles: renderingEngine === 'webgl' ? renderer.info.render.triangles : null,
    engine: renderingEngine,
    uiContext,
    resolution: `${activeCanvas.width} × ${activeCanvas.height}`,
    devicePixelRatio: getDevicePixelRatio()
  };
  performanceFrameSamples.push(sample);
  lastPerformanceContextSample[uiContext] = renderFinishedAt;
  const windowStart = renderFinishedAt - 10000;
  while (performanceFrameSamples.length > 0 && performanceFrameSamples[0].time < windowStart) {
    performanceFrameSamples.shift();
  }
  if (liveBenchmarkRun) {
    liveBenchmarkRun.frameIntervals.push(sample.frameTime);
    liveBenchmarkRun.callbackIntervals.push(sample.callbackInterval);
    liveBenchmarkRun.updateTimes.push(sample.updateTime);
    liveBenchmarkRun.physicsTimes.push(sample.physicsTime);
    if (Number.isFinite(sample.hudTime)) liveBenchmarkRun.hudTimes.push(sample.hudTime);
    liveBenchmarkRun.renderTimes.push(sample.renderTime);
    liveBenchmarkRun.frames++;
    if (renderFinishedAt - liveBenchmarkRun.startedAt >= 30000) {
      completeLivePerformanceBenchmark(renderFinishedAt);
    }
  }

  if (!benchmarkRun) return;
  if (renderFinishedAt < benchmarkRun.warmupEnd) return;
  if (benchmarkRun.measurementStartedAt === null) benchmarkRun.measurementStartedAt = renderFinishedAt;
  if (sample.frameTime !== null) benchmarkRun.frameTimes.push(sample.frameTime);
  benchmarkRun.renderTimes.push(sample.renderTime);
  if (benchmarkRun.engine === 'canvas2d') {
    for (const [phase, phaseTime] of Object.entries(renderer2D.lastWorkload.phaseTimes)) {
      benchmarkRun.phaseTimes[phase] = (benchmarkRun.phaseTimes[phase] || 0) + phaseTime;
    }
  }
  benchmarkRun.frames++;
  benchmarkRun.drawCalls = sample.drawCalls;
  benchmarkRun.triangles = sample.triangles;
  if (renderFinishedAt >= benchmarkRun.endAt) completeRendererBenchmark(renderFinishedAt);
}

function completeRendererBenchmark(finishedAt) {
  if (!benchmarkRun) return;
  const run = benchmarkRun;
  benchmarkRun = null;
  if (renderer2D) renderer2D.profilingEnabled = false;
  const average = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const sortedIntervals = [...run.frameTimes].sort((a, b) => a - b);
  const slowestOnePercent = sortedIntervals.length >= 100
    ? sortedIntervals[Math.min(sortedIntervals.length - 1, Math.ceil(sortedIntervals.length * 0.99) - 1)]
    : null;
  const duration = run.measurementStartedAt === null ? 0 : finishedAt - run.measurementStartedAt;
  const result = {
    fps: run.frames > 1 && duration > 0 ? (run.frames * 1000) / duration : null,
    frameTime: average(run.frameTimes),
    lowFps: slowestOnePercent === null ? null : 1000 / slowestOnePercent,
    renderTime: average(run.renderTimes),
    phaseTimes: run.engine === 'canvas2d' && run.frames > 0
      ? Object.fromEntries(Object.entries(run.phaseTimes).map(([phase, total]) => [phase, total / run.frames]))
      : null,
    resolution: run.resolution,
    devicePixelRatio: run.devicePixelRatio,
    frames: run.frames
  };
  benchmarkResults[run.engine] = result;
  benchmarkStatusMessage = `${run.engine === 'webgl' ? 'Original WebGL' : 'Optimized Canvas 2D'} run complete · scene remains frozen.`;
}

function formatBenchmarkResult(result) {
  if (!result) return 'No completed run';
  const fps = result.fps === null ? 'N/A' : `${result.fps.toFixed(1)} FPS`;
  const frameTime = result.frameTime === null ? 'N/A' : `${result.frameTime.toFixed(1)} ms`;
  const lowFps = result.lowFps === null ? 'N/A' : `${result.lowFps.toFixed(1)} FPS`;
  const renderTime = result.renderTime === null ? 'N/A' : `${result.renderTime.toFixed(2)} ms render time`;
  const phases = result.phaseTimes && Number.isFinite(result.phaseTimes.background)
    ? ` · phases bg ${result.phaseTimes.background.toFixed(2)}, arena ${result.phaseTimes.arena.toFixed(2)}, flags ${result.phaseTimes.flags.toFixed(2)}, effects ${(
      result.phaseTimes.shadows + result.phaseTimes.portal + result.phaseTimes.soldier + result.phaseTimes.bullets + result.phaseTimes.particles
    ).toFixed(2)} ms`
    : '';
  return `${fps} · ${frameTime} avg frame · ${lowFps} 1% low · ${renderTime}${phases} · ${result.resolution} · DPR ${result.devicePixelRatio} · ${result.frames} frames`;
}

function startLivePerformanceBenchmark() {
  if (state !== 'PLAYING' || document.hidden || benchmarkFrozen || liveBenchmarkRun) {
    ui.showToast('Start a live battle with the renderer benchmark stopped before running the live benchmark.');
    return;
  }
  liveBenchmarkRun = {
    startedAt: performance.now(),
    engine: renderingEngine,
    soundEnabled,
    gameSpeed: Number(ui.speed.value),
    countryCount: Number(ui.count.value),
    frames: 0,
    frameIntervals: [],
    callbackIntervals: [],
    updateTimes: [],
    physicsTimes: [],
    hudTimes: [],
    renderTimes: []
  };
  liveBenchmarkStatusMessage = 'LIVE BENCHMARK · 30 seconds · close Settings for the cleanest sample.';
  lastPerformanceRenderTime = null;
  lastPerformanceUiContext = null;
  console.info('[FLAGGED OUT] 30-second live gameplay benchmark started. Keep the game visible and close Settings.');
}

function stopLivePerformanceBenchmark(reason) {
  if (!liveBenchmarkRun) return;
  liveBenchmarkRun = null;
  liveBenchmarkStatusMessage = `LIVE BENCHMARK STOPPED · ${reason}`;
  console.warn(`[FLAGGED OUT] Live gameplay benchmark stopped: ${reason}`);
}

function completeLivePerformanceBenchmark(finishedAt) {
  if (!liveBenchmarkRun) return;
  const run = liveBenchmarkRun;
  liveBenchmarkRun = null;
  const average = (values) => {
    const validValues = values.filter(Number.isFinite);
    return validValues.length
      ? validValues.reduce((sum, value) => sum + value, 0) / validValues.length
      : null;
  };
  const percentile = (values, fraction) => {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] : null;
  };
  const frameIntervals = run.frameIntervals.filter(Number.isFinite);
  const slowestOnePercentFrameTime = percentile(frameIntervals, 0.99);
  const duration = finishedAt - run.startedAt;
  const averageFrameTime = average(frameIntervals);
  const activeCanvas = run.engine === 'webgl' ? canvas : canvas2DCanvas;
  const report = {
    durationSeconds: Number((duration / 1000).toFixed(2)),
    renderedFps: frameIntervals.length ? Number(((frameIntervals.length * 1000) / duration).toFixed(2)) : null,
    averageFrameTimeMs: averageFrameTime === null ? null : Number(averageFrameTime.toFixed(2)),
    onePercentLowFps: slowestOnePercentFrameTime ? Number((1000 / slowestOnePercentFrameTime).toFixed(2)) : null,
    animationCallbackIntervalMs: average(run.callbackIntervals),
    gameUpdateJavaScriptMs: average(run.updateTimes),
    physicsAndCollisionMs: average(run.physicsTimes),
    reloadHudJavaScriptMs: average(run.hudTimes),
    synchronousRenderCallMs: average(run.renderTimes),
    sampleFrames: run.frames,
    resolution: `${activeCanvas.width} × ${activeCanvas.height}`,
    renderingEngine: run.engine,
    soundEnabled: run.soundEnabled,
    gameSpeed: run.gameSpeed,
    countryCount: run.countryCount,
    note: 'Rendered FPS is game-canvas pacing, not OBS output FPS; browser rasterization, compositing, and OBS capture are not measured.'
  };
  const formatMetric = (value) => value === null ? 'N/A' : value.toFixed(2);
  liveBenchmarkStatusMessage = `LIVE BENCHMARK COMPLETE · ${formatMetric(report.renderedFps)} FPS · ${formatMetric(report.averageFrameTimeMs)} ms/frame · 1% low ${formatMetric(report.onePercentLowFps)} FPS · callback ${formatMetric(report.animationCallbackIntervalMs)} ms · update ${formatMetric(report.gameUpdateJavaScriptMs)} ms · physics ${formatMetric(report.physicsAndCollisionMs)} ms · HUD ${formatMetric(report.reloadHudJavaScriptMs)} ms · render ${formatMetric(report.synchronousRenderCallMs)} ms. Console table logged.`;
  console.info('[FLAGGED OUT] 30-second live gameplay benchmark complete');
  console.table(report);
}

function startRendererBenchmark() {
  if (state !== 'PLAYING' || document.hidden || liveBenchmarkRun) {
    ui.showToast('Start a live battle before running a renderer benchmark.');
    return;
  }
  const activeCanvas = renderingEngine === 'webgl' ? canvas : canvas2DCanvas;
  if (window.innerWidth !== 1080 || window.innerHeight !== 1920 || activeCanvas.width !== 1080 || activeCanvas.height !== 1920) {
    ui.showToast('Controlled benchmarks require a 1080×1920 browser viewport and native 1080×1920 canvas.');
    return;
  }
  benchmarkFrozen = true;
  ui.pauseLastWinnerAlerts();
  if (renderer2D) renderer2D.profilingEnabled = renderingEngine === 'canvas2d';
  const now = performance.now();
  lastFrame = now;
  renderScheduler.reset();
  benchmarkRun = {
    engine: renderingEngine,
    resolution: `${activeCanvas.width} × ${activeCanvas.height}`,
    devicePixelRatio: getDevicePixelRatio(),
    warmupEnd: now + 5000,
    endAt: now + 35000,
    measurementStartedAt: null,
    frameTimes: [],
    renderTimes: [],
    phaseTimes: {},
    frames: 0,
    drawCalls: null,
    triangles: null
  };
  benchmarkStatusMessage = `WARM-UP · ${renderingEngine === 'webgl' ? 'Original WebGL' : 'Optimized Canvas 2D'} · scene frozen`;
}

function resumeBenchmarkGameplay() {
  benchmarkRun = null;
  benchmarkFrozen = false;
  if (renderer2D) renderer2D.profilingEnabled = false;
  benchmarkStatusMessage = 'Benchmark stopped; live gameplay resumed.';
  lastFrame = performance.now();
  renderScheduler.reset();
  lastPerformanceRenderTime = null;
  lastPerformanceUiContext = null;
  if (state === 'PLAYING') ui.startLastWinnerAlerts();
}

function updatePerformanceStatistics(now) {
  if (!performanceStatsEnabled || now - lastPerformanceStatsUpdate < 1000) return;
  lastPerformanceStatsUpdate = now;
  const summarizeSamples = (context) => {
    const contextSamples = performanceFrameSamples.filter((sample) => sample.uiContext === context);
    const latestSample = contextSamples[contextSamples.length - 1];
    const samples = contextSamples.filter((sample) => sample.time >= now - 10000);
    const intervals = samples.map((sample) => sample.frameTime).filter((frameTime) => frameTime !== null);
    const averageFrameTime = intervals.length
      ? intervals.reduce((sum, frameTime) => sum + frameTime, 0) / intervals.length
      : null;
    const recentIntervals = contextSamples
      .filter((sample) => sample.time >= (latestSample?.time ?? now) - 1000)
      .map((sample) => sample.frameTime)
      .filter((frameTime) => frameTime !== null);
    const recentFrameTime = recentIntervals.length
      ? recentIntervals.reduce((sum, frameTime) => sum + frameTime, 0) / recentIntervals.length
      : null;
    const sortedIntervals = intervals.length ? [...intervals].sort((a, b) => a - b) : [];
    const slowestOnePercentFrameTime = sortedIntervals.length
      ? sortedIntervals[Math.min(sortedIntervals.length - 1, Math.ceil(sortedIntervals.length * 0.99) - 1)]
      : null;
    const physicsSamples = samples.filter((sample) => Number.isFinite(sample.physicsTime));
    const hudSamples = samples.filter((sample) => Number.isFinite(sample.hudTime));
    const averageSampleMetric = (metric) => {
      const metricSamples = samples.filter((sample) => Number.isFinite(sample[metric]));
      return metricSamples.length
        ? metricSamples.reduce((sum, sample) => sum + sample[metric], 0) / metricSamples.length
        : null;
    };
    const callbackInterval = averageSampleMetric('callbackInterval');
    const updateTime = averageSampleMetric('updateTime');
    let sampleStatus;
    if (benchmarkFrozen) {
      sampleStatus = benchmarkRun
        ? now < benchmarkRun.warmupEnd ? 'BENCHMARK WARM-UP · SCENE FROZEN' : 'BENCHMARK RUN · SCENE FROZEN'
        : 'BENCHMARK SCENE FROZEN';
    } else if (latestSample && now - latestSample.time <= 2000) {
      sampleStatus = 'LIVE GAMEPLAY';
    } else if (latestSample) {
      sampleStatus = 'STALE / PAUSED';
    } else if (lastPerformanceContextSample[context] !== null) {
      sampleStatus = 'STALE / PAUSED';
    } else {
      sampleStatus = state === 'PLAYING' ? 'WAITING FOR GAME FRAMES' : 'STALE / PAUSED';
    }
    return {
      latestSample,
      currentFps: recentFrameTime === null ? 'N/A' : `${(1000 / recentFrameTime).toFixed(1)}`,
      averageFps: averageFrameTime === null ? 'N/A' : `${(1000 / averageFrameTime).toFixed(1)}`,
      frameTime: averageFrameTime === null ? 'N/A' : `${averageFrameTime.toFixed(1)} ms`,
      lowFps: slowestOnePercentFrameTime === null ? 'N/A' : `${(1000 / slowestOnePercentFrameTime).toFixed(1)}`,
      callbackInterval: callbackInterval === null ? 'N/A' : `${callbackInterval.toFixed(1)} ms`,
      updateTime: updateTime === null ? 'N/A' : `${updateTime.toFixed(2)} ms`,
      renderTime: samples.length
        ? `${(samples.reduce((sum, sample) => sum + sample.renderTime, 0) / samples.length).toFixed(2)} ms`
        : 'N/A',
      physicsTime: physicsSamples.length
        ? `${(physicsSamples.reduce((sum, sample) => sum + sample.physicsTime, 0) / physicsSamples.length).toFixed(2)} ms`
        : 'N/A',
      hudTime: hudSamples.length
        ? `${(hudSamples.reduce((sum, sample) => sum + sample.hudTime, 0) / hudSamples.length).toFixed(3)} ms`
        : 'N/A',
      sampleStatus
    };
  };
  const closedSamples = summarizeSamples('closed');
  const settingsSamples = summarizeSamples('settings');
  const statisticsSamples = summarizeSamples('statistics');
  const activeCanvas = renderingEngine === 'webgl' ? canvas : canvas2DCanvas;

  ui.updatePerformanceStatistics({
    currentFps: closedSamples.currentFps,
    averageFps: closedSamples.averageFps,
    frameTime: closedSamples.frameTime,
    lowFps: closedSamples.lowFps,
    callbackInterval: closedSamples.callbackInterval,
    updateTime: closedSamples.updateTime,
    physicsTime: closedSamples.physicsTime,
    hudTime: closedSamples.hudTime,
    settingsFps: `${settingsSamples.currentFps} / ${settingsSamples.averageFps}`,
    settingsFrameTime: settingsSamples.frameTime,
    statisticsFps: `${statisticsSamples.currentFps} / ${statisticsSamples.averageFps}`,
    statisticsFrameTime: statisticsSamples.frameTime,
    renderTime: closedSamples.renderTime,
    renderTimeLabel: renderingEngine === 'webgl' ? 'CPU-side WebGL render-call time' : 'Canvas 2D synchronous draw time',
    canvasResolution: `${activeCanvas.width} × ${activeCanvas.height}`,
    devicePixelRatio: getDevicePixelRatio().toFixed(2),
    renderMode: renderingEngine === 'webgl'
      ? diagnosticResolutionScale === 1 ? 'ORIGINAL WEBGL' : 'EXPERIMENTAL WEBGL'
      : 'OPTIMIZED CANVAS 2D (EXPERIMENTAL)',
    drawCalls: closedSamples.latestSample ? closedSamples.latestSample.drawCalls.toLocaleString() : 'N/A',
    drawCallsLabel: renderingEngine === 'webgl' ? 'WebGL draw calls' : 'Canvas draw operations',
    triangles: closedSamples.latestSample?.triangles === null || !closedSamples.latestSample ? 'N/A' : closedSamples.latestSample.triangles.toLocaleString(),
    sampleStatus: closedSamples.sampleStatus,
    settingsSampleStatus: settingsSamples.sampleStatus,
    statisticsSampleStatus: statisticsSamples.sampleStatus,
    benchmarkStatus: benchmarkRun
      ? now < benchmarkRun.warmupEnd
        ? `WARM-UP · ${Math.max(0, Math.ceil((benchmarkRun.warmupEnd - now) / 1000))}s remaining · simulation frozen`
        : `MEASURING · ${Math.max(0, Math.ceil((benchmarkRun.endAt - now) / 1000))}s remaining · simulation frozen`
      : benchmarkStatusMessage,
    liveBenchmarkStatus: liveBenchmarkRun
      ? `LIVE BENCHMARK · ${Math.max(0, Math.ceil((30000 - (now - liveBenchmarkRun.startedAt)) / 1000))}s remaining`
      : liveBenchmarkStatusMessage,
    webglBenchmarkResult: formatBenchmarkResult(benchmarkResults.webgl),
    canvas2DBenchmarkResult: formatBenchmarkResult(benchmarkResults.canvas2d)
  });
}

function createRenderer() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.32;
  setRenderResolution();
  resize();
}

function setRenderResolution() {
  if (!renderer) return;
  const { width, height } = getCanvasLayoutSize();
  const portraitScale = window.innerWidth > 0 && window.innerHeight > 0
    && window.innerWidth / window.innerHeight < 1
    ? window.innerWidth / MOBILE_LAYOUT_WIDTH
    : null;
  if (portraitScale) {
    const portraitPixelRatio = Math.min(4, portraitScale);
    if (renderer.getPixelRatio() !== portraitPixelRatio) {
      renderer.setPixelRatio(portraitPixelRatio);
    }
    renderer.shadowMap.enabled = false;
    return;
  }
  const aspect = width / height;
  const isVerticalFullHdViewport = Math.abs(aspect - 9 / 16) < 0.001;
  const devicePixelRatio = window.devicePixelRatio || 1;
  const portraitPixelWidth = Math.min(
    PORTRAIT_RENDER_WIDTH,
    Math.max(width * devicePixelRatio, window.innerWidth)
  );
  const pixelRatio = isVerticalFullHdViewport
    ? portraitPixelWidth / width
    : Math.max(devicePixelRatio, Math.min(MAX_SUPERSAMPLING_PIXEL_RATIO, FULL_HD_RENDER_WIDTH / width));
  const experimentalPixelRatio = pixelRatio * diagnosticResolutionScale;
  if (renderer.getPixelRatio() !== experimentalPixelRatio) renderer.setPixelRatio(experimentalPixelRatio);
  renderer.shadowMap.enabled = false;
}

function resize() {
  if (!renderer) return;
  updateAppViewport();
  if (
    app.dataset.layout === 'reference-portrait'
    && isTournamentGameSelected()
    && game2Canvas
  ) {
    const portraitScale = window.innerWidth / MOBILE_LAYOUT_WIDTH;
    const nativeArenaSize = Math.round(600 * portraitScale);
    const activeCanvas = isGame3Selected() ? game3Canvas : game2Canvas;
    if (activeCanvas.width !== nativeArenaSize || activeCanvas.height !== nativeArenaSize) {
      activeCanvas.width = nativeArenaSize;
      activeCanvas.height = nativeArenaSize;
    }
  }
  const { width, height } = getCanvasLayoutSize();
  setRenderResolution();
  const aspect = width / height;
  const desktopLandscape = width >= 1024 && aspect >= 1;
  const frameSize = aspect < 1 ? MOBILE_ARENA_FRAME_WIDTH : desktopLandscape ? THREE.MathUtils.clamp(height / 29.5, 16, 25) : 16;
  const viewHeight = frameSize / Math.min(1, aspect);
  const viewWidth = viewHeight * aspect;
  camera2D.left = -viewWidth / 2;
  camera2D.right = viewWidth / 2;
  camera2D.top = viewHeight / 2;
  camera2D.bottom = -viewHeight / 2;
  camera2D.updateProjectionMatrix();
  if (state !== 'VICTORY') applyDefaultFraming();
  renderer.setSize(width, height, false);
  renderer2D?.syncSize(canvas.width, canvas.height);
}

function applyDefaultFraming() {
  const { width, height } = getCanvasLayoutSize();
  cameraTarget.set(0, 0, 0);
  camera2D.position.set(0, 24, 0);
  cameraShakeOffset.set(0, 0, 0);
  if (width >= 1024 && width / height >= 1) {
    cameraTarget.z = 0.5;
    camera2D.position.z = 0.5;
  }
  camera2D.up.set(0, 0, -1);
}

function restoreCamera() {
  applyDefaultFraming();
  camera.lookAt(cameraTarget);
}

function applyGameViewTransform() {
  app.style.setProperty('--game-view-scale', String(Number(gameViewZoomInput.value) / 100));
  app.style.setProperty('--game-view-offset-y', `${gameViewPositionInput.value}%`);
}

function applyArenaViewTransform() {
  app.style.setProperty('--arena-view-scale', String(Number(arenaViewZoomInput.value) / 100));
  app.style.setProperty('--arena-view-offset-y', `${arenaViewPositionInput.value}%`);
}

function setGainLevel(gainNode, level) {
  if (!gainNode || !audioContext) return;
  gainNode.gain.setTargetAtTime(level, audioContext.currentTime, 0.04);
}

function updateAudioVolumes() {
  const settings = ui.getSettings();
  const legacyMasterVolume = settings.dynamicAudio ? 1 : settings.masterVolume;
  const voiceVolume = soundEnabled && settings.voiceAnnouncements
    ? settings.announcementVolume * legacyMasterVolume
    : 0;
  eliminationAudio.setVolume(voiceVolume);
  winnerAudio.setVolume(voiceVolume);
  soldierAnnouncementAudio.volume = voiceVolume;
  cycleStartAudio.setVolume(soundEnabled ? settings.effectsVolume * legacyMasterVolume : 0);
  if (voiceVolume <= 0) {
    eliminationAudio.stopAndClear();
    winnerAudio.stop();
    stopSoldierAnnouncement();
  }
  setGainLevel(effectsGainNode, soundEnabled ? settings.effectsVolume * legacyMasterVolume : 0);
  setGainLevel(timerGainNode, soundEnabled ? settings.timerVolume * legacyMasterVolume : 0);
  if (dynamicAudioEngine) {
    dynamicAudioEngine.applySettings();
    setGainLevel(masterGainNode, 0.85);
    if (settings.collisionSounds && !collisionSoundPreloaded) {
      collisionSoundPreloaded = true;
      dynamicAudioEngine.preload([
        '/audio/plastic-ball-collision.mp3',
        '/audio/flag-head-collision.wav'
      ])
        .catch((error) => {
          collisionSoundPreloaded = false;
          console.warn('Base game sound assets could not be preloaded.', error);
        });
    }
    if (settings.shotVolume > 0 && !shotSoundPreloaded) {
      shotSoundPreloaded = true;
      dynamicAudioEngine.preload(['/audio/shot-sound.mp3'])
        .catch((error) => {
          shotSoundPreloaded = false;
          console.warn('Shot sound could not be preloaded.', error);
        });
    }
    if (soundEnabled && !announcementEffectsPreloaded) {
      announcementEffectsPreloaded = true;
      dynamicAudioEngine.preload([
        '/audio/arena-flag-zoom-out.wav',
        '/audio/elimination-punch.wav',
        '/audio/voter-bubble-pop.wav',
        '/audio/round-winner-magic-ring.wav',
        '/audio/speed-king-alert.wav',
        '/audio/speed-king-dismiss.wav'
      ]).catch((error) => {
        announcementEffectsPreloaded = false;
        console.warn('Announcement sound effects could not be preloaded.', error);
      });
    }
  }
}

function prepareDynamicAudioElement(audio, category) {
  if (!dynamicAudioEngine && !ensureAudioContext()) {
    ui.setAudioMonitorStatus('NOT SUPPORTED');
    return false;
  }
  const settings = ui.getSettings();
  const route = dynamicAudioEngine.prepareMediaElement(audio, category);
  return Boolean(settings.dynamicAudio && route);
}

function scheduleSoldierAnnouncement() {
  const settings = ui.getSettings();
  if (state !== 'PLAYING' || !soundEnabled || !settings.voiceAnnouncements || settings.announcementVolume <= 0
    || soldierAnnouncementPlaying || soldierAnnouncementTimer !== null) return;
  const delay = isRandomingEnabled()
    ? chooseNonRepeatingValue('soldier-announcement-delay', Array.from({ length: 21 }, (_, index) => 20000 + index * 1000))
    : 20000 + Math.random() * 20000;
  soldierAnnouncementTimer = setTimeout(playSoldierAnnouncementWhenAvailable, delay);
}

function playSoldierAnnouncementWhenAvailable() {
  soldierAnnouncementTimer = null;
  const settings = ui.getSettings();
  if (state !== 'PLAYING' || !soundEnabled || !settings.voiceAnnouncements || settings.announcementVolume <= 0) return;
  const otherAudioPlaying = winnerAudio.isPlaying()
    || activeToneCount > 0
    || isGunshotPlaying();
  if (otherAudioPlaying) {
    soldierAnnouncementTimer = setTimeout(playSoldierAnnouncementWhenAvailable, 500);
    return;
  }
  soldierAnnouncementPlaying = true;
  eliminationAudio.setPlaybackBlocked(true);
  eliminationAudio.pauseForPriority();
  try {
    const dynamicallyRouted = prepareDynamicAudioElement(soldierAnnouncementAudio, 'soldier');
    if (!dynamicallyRouted) {
      randomizeAudioPitch(soldierAnnouncementAudio);
      randomizeAudioVolume(soldierAnnouncementAudio, settings.announcementVolume);
    }
    soldierAnnouncementAudio.play()?.catch((error) => {
      if (!soldierAnnouncementWarningShown) {
        soldierAnnouncementWarningShown = true;
        console.warn('Soldier announcement could not be played.', error);
        ui.showToast('Soldier announcement could not be played.');
      }
      finishSoldierAnnouncement();
    });
  } catch (error) {
    if (!soldierAnnouncementWarningShown) {
      soldierAnnouncementWarningShown = true;
      console.warn('Soldier announcement could not be played.', error);
      ui.showToast('Soldier announcement could not be played.');
    }
    finishSoldierAnnouncement();
  }
}

function finishSoldierAnnouncement() {
  if (!soldierAnnouncementPlaying) return;
  soldierAnnouncementPlaying = false;
  eliminationAudio.setPlaybackBlocked(false);
  eliminationAudio.resumeAfterPriority();
  scheduleSoldierAnnouncement();
}

function stopSoldierAnnouncement() {
  if (soldierAnnouncementTimer !== null) clearTimeout(soldierAnnouncementTimer);
  soldierAnnouncementTimer = null;
  soldierAnnouncementPlaying = false;
  eliminationAudio.setPlaybackBlocked(false);
  eliminationAudio.resumeAfterPriority();
  soldierAnnouncementAudio.pause();
  soldierAnnouncementAudio.currentTime = 0;
}

soldierAnnouncementAudio.addEventListener('ended', finishSoldierAnnouncement);
soldierAnnouncementAudio.addEventListener('error', () => {
  if (!soldierAnnouncementWarningShown) {
    soldierAnnouncementWarningShown = true;
    console.warn('Soldier announcement audio could not be loaded.');
    ui.showToast('Soldier announcement audio could not be loaded.');
  }
  finishSoldierAnnouncement();
});

function ensureAudioContext() {
  if (!audioContext) {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
      ui.setAudioMonitorStatus('NOT SUPPORTED');
      return false;
    }
    audioContext = new AudioContextConstructor();
    effectsGainNode = audioContext.createGain();
    timerGainNode = audioContext.createGain();
    masterGainNode = audioContext.createGain();
    legacyMediaGainNode = audioContext.createGain();
    legacyMediaGainNode.connect(audioContext.destination);
    masterGainNode.gain.value = 0.85;
    outputCompressorNode = audioContext.createDynamicsCompressor();
    outputCompressorNode.threshold.value = -1;
    outputCompressorNode.knee.value = 0;
    outputCompressorNode.ratio.value = 12;
    outputCompressorNode.attack.value = 0.003;
    outputCompressorNode.release.value = 0.18;
    effectsGainNode.connect(masterGainNode);
    timerGainNode.connect(masterGainNode);
    masterGainNode.connect(outputCompressorNode);
    outputCompressorNode.connect(audioContext.destination);
    dynamicAudioEngine = createDynamicAudioEngine(
      audioContext,
      masterGainNode,
      () => ({ ...ui.getSettings(), soundEnabled }),
      legacyMediaGainNode
    );
    updateAudioVolumes();
    const monitorContext = audioContext;
    connectFinalOutputMonitor(
      monitorContext,
      outputCompressorNode,
      monitorContext.destination,
      (statistics) => {
        const reduction = outputCompressorNode?.reduction;
        if (Number.isFinite(reduction)) {
          maximumCompressorGainReductionDb = Math.min(maximumCompressorGainReductionDb, reduction);
        }
        ui.updateAudioStatistics({
          ...statistics,
          compressorGainReductionDb: reduction,
          maximumCompressorGainReductionDb
        });
      },
      [legacyMediaGainNode]
    ).then((monitor) => {
      if (audioContext !== monitorContext || monitorContext.state === 'closed') {
        monitor.dispose();
        return;
      }
      loudnessMonitor = monitor;
      const updateMonitorStatus = () => {
        ui.setAudioMonitorStatus(`LIVE · ${monitorContext.state.toUpperCase()}`);
      };
      monitorContext.addEventListener('statechange', updateMonitorStatus);
      updateMonitorStatus();
      if (uploadedMusicAudio) connectBackgroundMusicAudio();
    }).catch((error) => {
      console.warn('Final output loudness monitoring could not be initialized.', error);
      ui.setAudioMonitorStatus('UNAVAILABLE');
    });
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume().catch((error) => {
      console.warn('Game audio could not be unlocked.', error);
    });
  }
  if (!liveSoundscape) {
    liveSoundscape = createLiveSoundscape(
      audioContext,
      masterGainNode,
      updateBackgroundMusic,
      dynamicAudioEngine.getBus('shot')
    );
  }
  return true;
}

function playTone(frequency, duration, type = 'sine', volume = 0.06, delay = 0, endFrequency = frequency, channel = 'effects', category = 'collision') {
  const settings = ui.getSettings();
  const categoryBase = !settings.dynamicAudio ? 1 : category === 'timer'
    ? settings.timerVolume
    : settings.effectsVolume;
  const level = volume * 2.4 * categoryBase;
  if (!soundEnabled || level <= 0 || activeToneCount >= 16) return;
  try {
    if (!ensureAudioContext()) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const filter = audioContext.createBiquadFilter();
    const panner = audioContext.createStereoPanner();
    const startAt = audioContext.currentTime + delay;
    const randomingEnabled = isRandomingEnabled();
    const random = randomingEnabled ? getLiveAudioProfile().random : Math.random;
    const isShortCue = duration <= 0.18;
    const dynamicSettings = settings.dynamicAudio;
    const variation = dynamicSettings ? dynamicAudioEngine?.getVariation(category) : null;
    const effectAlgorithm = randomingEnabled || (dynamicSettings && settings.randomSoundVariations)
      ? liveSoundscape?.getNextEffectAlgorithm() ?? 'tone'
      : ['winner', 'soldier', 'timer'].includes(category)
        ? 'harmonic'
        : category === 'collision' ? 'noise' : 'tone';
    const pitchFactor = variation?.playbackRate ?? (randomingEnabled
      ? (isShortCue ? 0.9 : 0.92) + random() * (isShortCue ? 0.2 : 0.16)
      : getRandomPlaybackRate());
    const toneDuration = randomingEnabled ? duration * (0.9 + random() * 0.2) : duration;
    const endAt = startAt + toneDuration;
    const volumeFactor = variation?.volume ?? getRandomAudioVolumeScale();
    const sources = [oscillator];
    const nodes = [gain];
    const stopTimes = new Map([[oscillator, endAt]]);
    let tracked = false;
    const variedToneTypes = ['sine', 'triangle', 'sine', 'triangle', 'sawtooth'];
    oscillator.type = variation && settings.randomSoundVariations
      ? variedToneTypes[variation.variant % variedToneTypes.length]
      : randomingEnabled ? liveSoundscape?.getToneType(type) ?? type : type;
    const startFrequency = frequency * pitchFactor;
    const targetFrequency = endFrequency !== frequency
      ? endFrequency * pitchFactor
      : randomingEnabled
        ? startFrequency * (0.94 + random() * 0.12)
        : startFrequency;
    oscillator.frequency.setValueAtTime(startFrequency, startAt);
    if (targetFrequency !== startFrequency) oscillator.frequency.exponentialRampToValueAtTime(targetFrequency, endAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    const attackDuration = randomingEnabled
      ? Math.min(toneDuration / 3, 0.004 + random() * 0.008)
      : Math.min(0.008, duration / 4);
    gain.gain.linearRampToValueAtTime(level * volumeFactor, startAt + attackDuration);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);
    filter.type = variation && settings.randomSoundVariations ? 'peaking' : 'lowpass';
    filter.frequency.value = variation?.frequency ?? Math.max(1500, Math.min(9000, startFrequency * 4.5));
    filter.Q.value = variation?.q ?? 0.65;
    filter.gain.value = variation && settings.randomSoundVariations ? variation.gainDb : 0;
    panner.pan.value = variation && settings.randomSoundVariations ? variation.pan : 0;

    if (effectAlgorithm === 'harmonic') {
      const harmonic = audioContext.createOscillator();
      const harmonicGain = audioContext.createGain();
      const harmonicRatio = 1.5 + random() * 1.5;
      harmonic.type = oscillator.type === 'sine' ? 'triangle' : 'sine';
      harmonic.frequency.setValueAtTime(startFrequency * harmonicRatio, startAt);
      if (targetFrequency !== startFrequency) {
        harmonic.frequency.exponentialRampToValueAtTime(targetFrequency * harmonicRatio, endAt);
      }
      harmonicGain.gain.setValueAtTime(0.18 + random() * 0.14, startAt);
      harmonic.connect(harmonicGain).connect(gain);
      sources.push(harmonic);
      nodes.push(harmonicGain);
      stopTimes.set(harmonic, endAt);
    } else if (effectAlgorithm === 'fm') {
      const modulator = audioContext.createOscillator();
      const modulationGain = audioContext.createGain();
      modulator.type = 'sine';
      modulator.frequency.setValueAtTime(5 + random() * 27, startAt);
      modulationGain.gain.setValueAtTime(4 + random() * 28, startAt);
      modulator.connect(modulationGain).connect(oscillator.frequency);
      sources.push(modulator);
      nodes.push(modulationGain);
      stopTimes.set(modulator, endAt);
    } else if (effectAlgorithm === 'noise') {
      const noiseDuration = Math.min(toneDuration, 0.025 + random() * 0.025);
      const noiseBuffer = audioContext.createBuffer(
        1,
        Math.ceil(audioContext.sampleRate * noiseDuration),
        audioContext.sampleRate
      );
      const samples = noiseBuffer.getChannelData(0);
      for (let index = 0; index < samples.length; index++) samples[index] = random() * 2 - 1;
      const noise = audioContext.createBufferSource();
      const noiseFilter = audioContext.createBiquadFilter();
      const noiseGain = audioContext.createGain();
      const filterTypes = ['bandpass', 'lowpass', 'highpass'];
      noise.buffer = noiseBuffer;
      noise.playbackRate.setValueAtTime(0.8 + random() * 0.4, startAt);
      noiseFilter.type = filterTypes[Math.floor(random() * filterTypes.length)];
      noiseFilter.frequency.setValueAtTime(500 + random() * 3500, startAt);
      noiseFilter.Q.setValueAtTime(0.5 + random() * 1.5, startAt);
      noiseGain.gain.setValueAtTime(0.0001, startAt);
      noiseGain.gain.linearRampToValueAtTime(0.16 + random() * 0.12, startAt + Math.min(0.006, noiseDuration / 3));
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, startAt + noiseDuration);
      noise.connect(noiseFilter).connect(noiseGain).connect(gain);
      sources.push(noise);
      nodes.push(noiseFilter, noiseGain);
      stopTimes.set(noise, startAt + noiseDuration);
    }

    const categoryBus = dynamicAudioEngine?.getBus(category);
    oscillator.connect(gain).connect(filter).connect(panner)
      .connect(dynamicSettings && categoryBus ? categoryBus : channel === 'timer' ? timerGainNode : effectsGainNode);
    nodes.push(filter, panner);
    let remainingSources = sources.length;
    const finishSource = () => {
      remainingSources--;
      if (remainingSources !== 0) return;
      sources.forEach((source) => source.disconnect());
      nodes.forEach((node) => node.disconnect());
      if (tracked) activeToneCount--;
    };
    for (const source of sources) {
      source.onended = finishSource;
      source.start(startAt);
      source.stop(stopTimes.get(source));
    }
    activeToneCount++;
    tracked = true;
  } catch (error) {
    console.warn('Procedural audio is unavailable.', error);
  }
}

function playTimerTone(frequency, duration, type = 'sine', volume = 0.06, delay = 0, endFrequency = frequency) {
  playTone(frequency, duration, type, volume, delay, endFrequency, 'timer', 'timer');
}

function playCycleStartSound() {
  if (soundEnabled) ensureAudioContext();
  const settings = ui.getSettings();
  const legacyMasterVolume = settings.dynamicAudio ? 1 : settings.masterVolume;
  cycleStartAudio.setVolume(soundEnabled ? settings.effectsVolume * legacyMasterVolume : 0);
  cycleStartAudio.play();
}

function playEffectSample(category, source, intensity = 1) {
  if (!soundEnabled) return;
  if (!dynamicAudioEngine && !ensureAudioContext()) return;
  const settings = ui.getSettings();
  const legacyMasterVolume = settings.dynamicAudio ? 1 : settings.masterVolume;
  dynamicAudioEngine?.playSample(category, source, {
    baseVolume: settings.effectsVolume * legacyMasterVolume,
    intensity
  });
}

function playGoJingle() {
  playTone(523.25, 0.18, 'sine', 0.032, 0, 659.25, 'effects', 'soldier');
  playTone(783.99, 0.24, 'sine', 0.028, 0.12, 1046.5, 'effects', 'soldier');
}

function stopBackgroundMusic() {
  liveSoundscape?.stopMusic();
  if (!uploadedMusicAudio || uploadedMusicAudio.paused) return;
  if (backgroundMusicStopTimer !== null) clearTimeout(backgroundMusicStopTimer);
  if (backgroundMusicGain && audioContext) {
    backgroundMusicGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.035);
    const audioToPause = uploadedMusicAudio;
    backgroundMusicStopTimer = setTimeout(() => {
      audioToPause.pause();
      backgroundMusicStopTimer = null;
    }, 140);
    return;
  }
  uploadedMusicAudio.pause();
}

function disconnectBackgroundMusicAudio() {
  backgroundMusicSource?.disconnect();
  backgroundMusicGain?.disconnect();
  backgroundMusicSource = null;
  backgroundMusicGain = null;
}

function connectBackgroundMusicAudio() {
  if (!audioContext || !uploadedMusicAudio || backgroundMusicSource || typeof audioContext.createMediaElementSource !== 'function') return;
  try {
    backgroundMusicSource = audioContext.createMediaElementSource(uploadedMusicAudio);
    backgroundMusicGain = audioContext.createGain();
    backgroundMusicSource.connect(backgroundMusicGain).connect(masterGainNode);
  } catch (error) {
    disconnectBackgroundMusicAudio();
    console.warn('Background music volume control could not be initialized.', error);
  }
}

function unlockGameAudio() {
  try {
    ensureAudioContext();
  } catch (error) {
    console.warn('Game audio is unavailable.', error);
  }
}

function updateBackgroundMusic() {
  const settings = ui.getSettings();
  const musicFile = ui.getBackgroundMusicFile();
  if (!isRandomingEnabled()) uploadedMusicVolumeScale = 1;
  const musicCanPlay = (state === 'PLAYING' || state === 'VICTORY')
    && isGame1Selected() && soundEnabled
    && settings.backgroundMusic && settings.musicVolume > 0 && settings.masterVolume > 0;
  const masterMusicVolume = settings.musicVolume * settings.masterVolume;
  if (!musicFile && isRandomingEnabled()) {
    if (uploadedMusicAudio) {
      stopBackgroundMusic();
      disconnectBackgroundMusicAudio();
      uploadedMusicAudio.pause();
      if (uploadedMusicUrl) URL.revokeObjectURL(uploadedMusicUrl);
      uploadedMusicAudio = null;
      uploadedMusicUrl = null;
      uploadedMusicBlob = null;
    }
    if (!musicCanPlay) {
      liveSoundscape?.stopMusic();
      return;
    }
    if (ensureAudioContext() && liveSoundscape) {
      const musicVolumeScale = isGunshotPlaying() || winnerAudio.isPlaying() ? 0.7 : 1;
      const musicLevel = (masterMusicVolume * musicVolumeScale) ** 2 * 0.7;
      liveSoundscape.startMusic(musicLevel);
      return;
    }
    if (!proceduralMusicWarningShown) {
      proceduralMusicWarningShown = true;
      console.warn('Procedural background music is unavailable; using the original soundtrack.');
      ui.showToast('Procedural music is unavailable; using the original soundtrack.');
    }
  }

  liveSoundscape?.stopMusic();
  if (!uploadedMusicAudio || musicFile !== uploadedMusicBlob) {
    stopBackgroundMusic();
    disconnectBackgroundMusicAudio();
    if (uploadedMusicAudio) uploadedMusicAudio.pause();
    if (uploadedMusicUrl) URL.revokeObjectURL(uploadedMusicUrl);
    uploadedMusicBlob = musicFile;
    uploadedMusicUrl = musicFile ? URL.createObjectURL(musicFile) : null;
    const musicAudio = new Audio(uploadedMusicUrl || defaultBackgroundMusicUrl);
    uploadedMusicAudio = musicAudio;
    musicAudio.loop = true;
    musicAudio.preload = 'auto';
    let lastMusicTime = 0;
    musicAudio.addEventListener('timeupdate', () => {
      const currentTime = musicAudio.currentTime;
      if (currentTime < lastMusicTime) {
        uploadedMusicVolumeScale = getRandomAudioVolumeScale();
        updateBackgroundMusic();
      }
      lastMusicTime = currentTime;
    });
    musicAudio.addEventListener('error', () => {
      if (uploadedMusicPlaybackWarningShown) return;
      uploadedMusicPlaybackWarningShown = true;
      console.warn('Background music could not be decoded or played.');
      ui.showToast('Background music could not be loaded. Check the selected audio file.');
    });
  }
  if (!musicCanPlay) {
    stopBackgroundMusic();
    return;
  }
  if (!uploadedMusicAudio) return;

  connectBackgroundMusicAudio();
  const musicVolumeScale = isGunshotPlaying() || winnerAudio.isPlaying() ? 0.7 : 1;
  const musicLevel = (masterMusicVolume * musicVolumeScale) ** 2;
  if (backgroundMusicGain) {
    uploadedMusicAudio.volume = 1;
    if (backgroundMusicStopTimer !== null) {
      clearTimeout(backgroundMusicStopTimer);
      backgroundMusicStopTimer = null;
    }
    if (uploadedMusicAudio.paused) backgroundMusicGain.gain.setValueAtTime(0, audioContext.currentTime);
    backgroundMusicGain.gain.setTargetAtTime(
      musicLevel * 0.7 * uploadedMusicVolumeScale,
      audioContext.currentTime,
      musicVolumeScale < 1 ? 0.015 : 0.22
    );
  } else {
    uploadedMusicAudio.volume = musicLevel * 0.7 * uploadedMusicVolumeScale;
  }
  if (uploadedMusicAudio.paused) {
    uploadedMusicVolumeScale = getRandomAudioVolumeScale();
    if (backgroundMusicGain) {
      uploadedMusicAudio.volume = 1;
      backgroundMusicGain.gain.setTargetAtTime(
        musicLevel * 0.7 * uploadedMusicVolumeScale,
        audioContext.currentTime,
        musicVolumeScale < 1 ? 0.015 : 0.22
      );
    } else {
      uploadedMusicAudio.volume = musicLevel * 0.7 * uploadedMusicVolumeScale;
    }
    uploadedMusicAudio.play().then(() => {
      uploadedMusicPlaybackWarningShown = false;
    }).catch((error) => {
      if (!uploadedMusicPlaybackWarningShown) {
        uploadedMusicPlaybackWarningShown = true;
        console.warn('Background music could not start.', error);
        ui.showToast('Background music could not start. Check the browser audio settings and try again.');
      }
    });
  }
}

function playWinnerJingle() {
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) =>
    playTone(frequency, 0.28, 'sine', 0.045, index * 0.135, frequency, 'effects', 'winner'));
  playTone(783.99, 0.46, 'triangle', 0.035, 0.56, 783.99, 'effects', 'winner');
}

function playRoundWinnerRing() {
  playEffectSample('winner', '/audio/round-winner-magic-ring.wav');
}

function playSpeedKingAnnouncementSound() {
  playEffectSample('winner', '/audio/speed-king-alert.wav');
}

function playSpeedKingDismissalSound() {
  playEffectSample('winner', '/audio/speed-king-dismiss.wav');
}

function playIncomingVoteSound() {
  playTone(1046.5, 0.09, 'sine', 0.028, 0, 1174.66, 'effects', 'winner');
  playTone(1396.91, 0.08, 'triangle', 0.02, 0.055, 1567.98, 'effects', 'winner');
}

function playCountryEntryWhoosh() {
  if (!soundEnabled) return;
  try {
    if (!ensureAudioContext()) return;
    const duration = 0.42;
    const startAt = audioContext.currentTime;
    const sampleCount = Math.ceil(audioContext.sampleRate * duration);
    const buffer = audioContext.createBuffer(1, sampleCount, audioContext.sampleRate);
    const samples = buffer.getChannelData(0);
    let filteredNoise = 0;
    for (let index = 0; index < sampleCount; index++) {
      const whiteNoise = Math.random() * 2 - 1;
      filteredNoise = filteredNoise * 0.82 + whiteNoise * 0.18;
      samples[index] = filteredNoise * 2.8;
    }

    const source = audioContext.createBufferSource();
    const filter = audioContext.createBiquadFilter();
    const envelope = audioContext.createGain();
    source.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(4200, startAt);
    filter.frequency.exponentialRampToValueAtTime(620, startAt + duration);
    filter.Q.setValueAtTime(0.7, startAt);
    envelope.gain.setValueAtTime(0.0001, startAt);
    envelope.gain.linearRampToValueAtTime(0.28, startAt + 0.055);
    envelope.gain.linearRampToValueAtTime(0.17, startAt + 0.22);
    envelope.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    source.connect(filter).connect(envelope).connect(effectsGainNode);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    };
    source.start(startAt);
    source.stop(startAt + duration);
  } catch (error) {
    console.warn('Country-entry whoosh could not be played.', error);
  }
}

function playCountryEntryImpact() {
  if (!soundEnabled) return;
  try {
    if (!ensureAudioContext()) return;
    const startAt = audioContext.currentTime;
    const noiseDuration = 0.075;
    const noiseLength = Math.ceil(audioContext.sampleRate * noiseDuration);
    const buffer = audioContext.createBuffer(1, noiseLength, audioContext.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < noiseLength; index++) {
      samples[index] = Math.random() * 2 - 1;
    }

    const noise = audioContext.createBufferSource();
    const noiseFilter = audioContext.createBiquadFilter();
    const noiseEnvelope = audioContext.createGain();
    noise.buffer = buffer;
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.setValueAtTime(1850, startAt);
    noiseEnvelope.gain.setValueAtTime(0.0001, startAt);
    noiseEnvelope.gain.linearRampToValueAtTime(0.25, startAt + 0.004);
    noiseEnvelope.gain.exponentialRampToValueAtTime(0.0001, startAt + noiseDuration);
    noise.connect(noiseFilter).connect(noiseEnvelope).connect(effectsGainNode);

    const body = audioContext.createOscillator();
    const bodyEnvelope = audioContext.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(118, startAt);
    body.frequency.exponentialRampToValueAtTime(48, startAt + 0.2);
    bodyEnvelope.gain.setValueAtTime(0.0001, startAt);
    bodyEnvelope.gain.linearRampToValueAtTime(0.32, startAt + 0.006);
    bodyEnvelope.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);
    body.connect(bodyEnvelope).connect(effectsGainNode);

    let remainingSources = 2;
    const finishSource = () => {
      remainingSources--;
      if (remainingSources !== 0) return;
      noise.disconnect();
      noiseFilter.disconnect();
      noiseEnvelope.disconnect();
      body.disconnect();
      bodyEnvelope.disconnect();
    };
    noise.onended = finishSource;
    body.onended = finishSource;
    noise.start(startAt);
    noise.stop(startAt + noiseDuration);
    body.start(startAt);
    body.stop(startAt + 0.225);
  } catch (error) {
    console.warn('Country-entry impact could not be played.', error);
  }
}

let countryEntryGeneration = 0;
const countryEntryAnimations = new Set();

function cancelCountryEntryAnimations() {
  countryEntryGeneration += 1;
  for (const animation of countryEntryAnimations) animation.cancel();
  countryEntryAnimations.clear();
  countryEntryLayer.replaceChildren();
  return countryEntryGeneration;
}

function waitForCountryEntryAnimation(animation, generation) {
  countryEntryAnimations.add(animation);
  return new Promise((resolve) => {
    const finish = () => {
      countryEntryAnimations.delete(animation);
      resolve(generation === countryEntryGeneration);
    };
    animation.addEventListener('finish', finish, { once: true });
    animation.addEventListener('cancel', finish, { once: true });
  });
}

function waitBeforeCountryEntry(milliseconds, generation) {
  return new Promise((resolve) => {
    window.setTimeout(() => resolve(generation === countryEntryGeneration), milliseconds);
  });
}

function countryEntryDestination(ball, layerBounds, layerScaleX, layerScaleY) {
  const canvasBounds = game2Canvas.getBoundingClientRect();
  const canvasScale = Math.min(game2Canvas.width, game2Canvas.height) / 600;
  const offsetX = (game2Canvas.width - 600 * canvasScale) / 2;
  const offsetY = (game2Canvas.height - 600 * canvasScale) / 2;
  const scaleX = canvasBounds.width / game2Canvas.width;
  const scaleY = canvasBounds.height / game2Canvas.height;
  return {
    x: (canvasBounds.left + (offsetX + ball.x * canvasScale) * scaleX - layerBounds.left) / layerScaleX,
    y: (canvasBounds.top + (offsetY + ball.y * canvasScale) * scaleY - layerBounds.top) / layerScaleY,
    size: stringArena.BR * 2 * canvasScale * Math.min(
      scaleX / layerScaleX,
      scaleY / layerScaleY
    )
  };
}

function countryEntryFrames(sourceBounds, destination, index) {
  const start = {
    x: sourceBounds.left + sourceBounds.width / 2,
    y: sourceBounds.top + sourceBounds.height / 2
  };
  const dx = destination.x - start.x;
  const dy = destination.y - start.y;
  const bend = Math.max(18, Math.min(72, Math.abs(dx) * 0.24 + 14))
    * (index % 2 === 0 ? -1 : 1);
  const firstControl = { x: start.x + dx * 0.22 + bend, y: start.y + dy * 0.16 };
  const secondControl = { x: start.x + dx * 0.78 - bend * 0.55, y: start.y + dy * 0.78 };
  const stops = [0, 0.3, 0.72, 1];
  return stops.map((progress, stopIndex) => {
    const remaining = 1 - progress;
    const centerX = remaining ** 3 * start.x
      + 3 * remaining ** 2 * progress * firstControl.x
      + 3 * remaining * progress ** 2 * secondControl.x
      + progress ** 3 * destination.x;
    const centerY = remaining ** 3 * start.y
      + 3 * remaining ** 2 * progress * firstControl.y
      + 3 * remaining * progress ** 2 * secondControl.y
      + progress ** 3 * destination.y;
    const width = sourceBounds.width + (destination.size - sourceBounds.width) * progress;
    const height = sourceBounds.height + (destination.size - sourceBounds.height) * progress;
    const cornerRadius = Math.min(width, height) * (0.12 + 0.38 * progress);
    const rotation = Math.sin(progress * Math.PI) * (index % 2 === 0 ? -8 : 8);
    return {
      offset: progress,
      left: `${centerX - width / 2}px`,
      top: `${centerY - height / 2}px`,
      width: `${width}px`,
      height: `${height}px`,
      borderRadius: `${cornerRadius}px`,
      transform: `rotate(${rotation}deg)`,
      easing: stopIndex === 0
        ? 'cubic-bezier(.42, 0, .78, .18)'
        : 'cubic-bezier(.2, .72, .2, 1)'
    };
  });
}

async function animateCountryEntry(participants, {
  arena = stringArena,
  voteLeadersId = 'vote-leaders'
} = {}) {
  const generation = cancelCountryEntryAnimations();
  arena.prepareIntro(participants);
  const cards = [];
  try {
    const list = document.getElementById(voteLeadersId);
    const layerBounds = countryEntryLayer.getBoundingClientRect();
    const layerScaleX = layerBounds.width / countryEntryLayer.offsetWidth;
    const layerScaleY = layerBounds.height / countryEntryLayer.offsetHeight;
    for (const [index, country] of participants.entries()) {
      if (generation !== countryEntryGeneration) return false;
      const card = [...list.children].find((candidate) =>
        candidate.dataset.countryCode === country.code
      );
      const sourceFlag = card?.querySelector('.vote-leader-flag');
      const ball = arena.balls.find((candidate) => candidate.code === country.code);
      if (!card || !sourceFlag || !ball) {
        throw new Error(`Could not find the selection card or arena spawn for ${country.name}.`);
      }
      const sourceRect = sourceFlag.getBoundingClientRect();
      if (!sourceRect.width || !sourceRect.height) {
        throw new Error(`The selection card for ${country.name} is not visible.`);
      }
      const sourceBounds = {
        left: (sourceRect.left - layerBounds.left) / layerScaleX,
        top: (sourceRect.top - layerBounds.top) / layerScaleY,
        width: sourceRect.width / layerScaleX,
        height: sourceRect.height / layerScaleY
      };
      cards.push(card);
      card.classList.add('is-entering');
      window.setTimeout(() => card.classList.remove('is-entering'), 440);
      if (!await waitBeforeCountryEntry(115, generation)) return false;

      const destination = countryEntryDestination(ball, layerBounds, layerScaleX, layerScaleY);
      const flight = document.createElement('div');
      flight.className = 'country-entry-flight';
      flight.style.left = `${sourceBounds.left}px`;
      flight.style.top = `${sourceBounds.top}px`;
      flight.style.width = `${sourceBounds.width}px`;
      flight.style.height = `${sourceBounds.height}px`;
      flight.style.setProperty('--entry-color', ball.color);
      const image = document.createElement('img');
      image.src = sourceFlag.currentSrc || sourceFlag.src;
      image.alt = '';
      image.draggable = false;
      flight.append(image);
      countryEntryLayer.append(flight);
      card.classList.add('is-launched');
      playCountryEntryWhoosh();

      const flightAnimation = flight.animate(
        countryEntryFrames(sourceBounds, destination, index),
        { duration: 420, fill: 'forwards' }
      );
      if (!await waitForCountryEntryAnimation(flightAnimation, generation)) return false;

      arena.revealIntroBall(country.code);
      if (arena === stringArena) tournamentController?.onCountryEnteredArena(country.code);
      const ripple = document.createElement('span');
      ripple.className = 'country-entry-ripple';
      ripple.style.left = `${destination.x - destination.size / 2}px`;
      ripple.style.top = `${destination.y - destination.size / 2}px`;
      ripple.style.width = `${destination.size}px`;
      ripple.style.height = `${destination.size}px`;
      ripple.style.setProperty('--entry-color', ball.color);
      ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
      countryEntryLayer.append(ripple);
      playCountryEntryImpact();

      const landingAnimation = flight.animate(
        [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.12)' }],
        { duration: 105, easing: 'ease-out', fill: 'forwards' }
      );
      if (!await waitForCountryEntryAnimation(landingAnimation, generation)) return false;
      flight.remove();
      if (!await waitBeforeCountryEntry(65, generation)) return false;
    }

    if (generation !== countryEntryGeneration) return false;
    arena.finishIntro();
    return true;
  } catch (error) {
    if (generation !== countryEntryGeneration) return false;
    console.error('Could not animate the selected countries into the arena; starting the battle normally.', error);
    cancelCountryEntryAnimations();
    arena.countries = participants;
    arena.finishIntro();
    return true;
  } finally {
    for (const card of cards) card.classList.remove('is-entering', 'is-launched');
  }
}

function playLastWinnerAlertSound() {
  playTone(740, 0.24, 'sine', 0.035, 0, 1180, 'effects', 'winner');
  playTone(1480, 0.34, 'triangle', 0.025, 0.08, 980, 'effects', 'winner');
}

function playLastWinnerAlertHideSound() {
  playTone(620, 0.27, 'sawtooth', 0.018, 0, 130, 'effects', 'winner');
}

function playLastWinnerAlertBounceSound() {
  playTone(520, 0.14, 'triangle', 0.03, 0, 175, 'effects', 'winner');
  playTone(1040, 0.075, 'sine', 0.015, 0.015, 520, 'effects', 'winner');
}

function playEliminationPunchSound() {
  playEffectSample('elimination', '/audio/elimination-punch.wav', 0.95);
}

function playArenaEliminationSound() {
  playEffectSample('elimination', '/audio/arena-flag-zoom-out.wav', 0.95);
}

function playArenaCollisionSound() {
  if (!ui.getSettings().collisionSounds) return;
  playEffectSample('collision', '/audio/flag-head-collision.wav');
}

function playVoterBubblePop() {
  playEffectSample('winner', '/audio/voter-bubble-pop.wav');
}

function playGunshot() {
  if (!soundEnabled) return;
  const settings = ui.getSettings();
  if (settings.shotVolume <= 0) return;
  if (!ensureAudioContext() || !liveSoundscape) return;
  const legacyMasterVolume = settings.dynamicAudio ? 1 : settings.masterVolume;
  const variation = settings.dynamicAudio ? dynamicAudioEngine?.getVariation('shot') : null;
  const samplePlayed = dynamicAudioEngine?.playSample('shot', '/audio/shot-sound.mp3', {
    baseVolume: settings.shotVolume * legacyMasterVolume
  });
  if (!samplePlayed) liveSoundscape.playShot(settings.shotVolume * legacyMasterVolume, variation);
  updateBackgroundMusic();
}

function isGunshotPlaying() {
  return Boolean(dynamicAudioEngine?.getActiveVoices('shot'))
    || Boolean(liveSoundscape?.isShotPlaying());
}

function shuffleCountries(countryList) {
  const shuffled = countryList.slice();
  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

function startBattle() {
  eliminationAudio.stopAndClear();
  unlockGameAudio();
  state = 'STARTING';
  nextCycleTimer = 0;
  ui.showLaunch(false);
  ui.setState(state);
  resetBattle();
  const settings = ui.getSettings();
  arena.startCycle(settings.randomArenaTheme);
  cycleEffects?.startCycle(settings.randomArenaTheme, settings.ambientEffects);
  soldier.setCycleShape();
  saveModeEnabled = settings.saveMode;
  openingShotsRemaining = settings.openingShots;
  openingShotsFired = 0;
  appearanceShotsRemaining = 0;
  appearanceTargets.clear();
  cycleCountries = shuffleCountries(getCountries());
  cycleCountryCodes.clear();
  configuredCountryCount = settings.count;
  for (let i = 0; i < settings.count; i++) {
    const spawn = randomSpawn(i, settings.count);
    const country = cycleCountries[i];
    cycleCountryCodes.add(country.code);
    const ball = new CountryBall(scene, physics, country, i, spawn.position, spawn.velocity);
    ball.group.visible = diagnosticLayerVisibility.get('flags');
    balls.push(ball);
  }
  elapsed = 0; shots = 0; hits = 0; eliminated = 0;
  const cycleNumber = completedCycles + 1;
  ui.updateCycle(cycleNumber);
  shotTimer = getShotInterval(ui.getSettings().interval);
  shotTimerDuration = shotTimer;
  soldierHideTimer = 0;
  aimTarget = null; aimTimer = 0; victoryStarted = false;
  ui.updateReloadTimer(shotTimer, isRandomingEnabled() ? shotTimerDuration : ui.getSettings().interval);
  ui.feed.textContent = 'Soldier is tracking targets';
  ui.resetEliminations(settings.count);
  lastStatsRemaining = balls.length;
  ui.updateStats({ remaining: balls.length, eliminated, elapsed, shots, hits, total: settings.count });
  state = 'PLAYING';
  saveModeNextActivationTimer = saveModeEnabled ? getSaveModeInterval() : 0;
  ui.setState(state);
  ui.startLastWinnerAlerts();
  updateBackgroundMusic();
  playCycleStartSound();
  scheduleSoldierAnnouncement();
}

function syncCountryCount(count) {
  const survivors = balls.filter((ball) => ball.active && !ball.eliminating);
  let survivorCount = survivors.length;
  const targetSurvivors = Math.max(1, count - eliminated);
  if (targetSurvivors < survivors.length) {
    let removeCount = survivors.length - targetSurvivors;
    const removable = survivors.filter((ball) => ball !== aimTarget).sort(() => Math.random() - 0.5);
    for (const ball of removable) {
      if (!removeCount) break;
      ball.dispose(scene, physics);
      balls.splice(balls.indexOf(ball), 1);
      cycleCountryCodes.delete(ball.code);
      survivorCount--;
      removeCount--;
    }
  } else if (targetSurvivors > survivors.length) {
    let index = 0;
    while (survivorCount < targetSurvivors) {
      const spawn = randomSpawn(balls.length + index, count);
      const country = cycleCountries.find((candidate) => !cycleCountryCodes.has(candidate.code));
      if (!country) throw new Error('No unused country remains for this cycle.');
      cycleCountryCodes.add(country.code);
      const ball = new CountryBall(scene, physics, country, balls.length + index, spawn.position, spawn.velocity);
      ball.group.visible = diagnosticLayerVisibility.get('flags');
      balls.push(ball);
      survivorCount++;
      index++;
    }
  }
  configuredCountryCount = count;
  ui.feed.textContent = `Roster updated · ${eliminated + survivorCount} countries`;
}

function resetBattle() {
  clearSaveMode();
  stopSoldierAnnouncement();
  ui.stopLastWinnerAlerts();
  for (const ball of balls) ball.dispose(scene, physics);
  balls = [];
  effects.clear();
  placeSoldierAtArenaCenter();
  soldier.flashMaterial.opacity = 0;
  soldier.muzzleLight.intensity = 0;
  soldier.rifle.position.z = -0.58;
  soldierHideTimer = 0;
  appearanceShotsRemaining = 0;
  appearanceTargets.clear();
  ui.updateReloadTimer(0, 4, 'hidden');
  champion = null;
  victoryTime = 0;
  restoreCamera();
}

function enableStringArenaSound() {
  const arena = getSelectedStringArena();
  if (!arena || !soundEnabled || !isTournamentGameSelected()) return;
  arena.enableSound().catch((error) => {
    console.error('Could not enable String Arena sound.', error);
    ui.showToast('String Arena sound could not start.');
  });
}

function handleAction(action, enabled) {
  if (action === 'start') {
    if (isGame1Selected()) startBattle();
  } else if (action === 'start-selected-game') {
    if (isGame3Selected()) {
      ui.showLaunch(false);
      tournamentController?.setExternalVotingEnabled(true);
      if (game3TournamentController?.started) game3TournamentController.restartCurrentBattle();
      else game3TournamentController?.start();
      enableStringArenaSound();
      updateBackgroundMusic();
    } else if (isGame2Selected()) {
      ui.showLaunch(false);
      enableStringArenaSound();
      if (tournamentController?.started) tournamentController.restartCurrentBattle();
      else tournamentController?.start();
      updateBackgroundMusic();
    } else {
      startBattle();
    }
  } else if (action === 'game-mode-selected') {
    updateAppViewport();
    renderScheduler.reset();
    lastFrame = performance.now();
    cancelCountryEntryAnimations();
    stringArena?.clearPendingSimulationTime();
    stringArena?.disableSound();
    game3Arena?.disableSound();
    tournamentController?.setEnabled(enabled !== 'game1');
    game3TournamentController?.setEnabled(enabled === 'game3');
    if (enabled === 'game3') game3TournamentController?.activate();
    else if (enabled === 'game2') tournamentController?.loadSettingsIntoForm();
    if (enabled !== 'game1') {
      stopSoldierAnnouncement();
      ui.stopLastWinnerAlerts();
      eliminationAudio.stopAndClear();
      cycleEffects?.setEnabled(false);
      resetBattle();
      state = 'MENU';
      ui.setState(state);
    } else {
      stringArena?.disableSound();
      updateBackgroundMusic();
    }
  } else if (action === 'game2-audio-unlock') {
    enableStringArenaSound();
  } else if (action === 'reset-audio-statistics') {
    maximumCompressorGainReductionDb = 0;
    ui.resetAudioStatisticsDisplay();
    loudnessMonitor?.reset();
  } else if (action === 'winner-popup-shown') {
    eliminationAudio.stopAndClear();
    winnerAudio.play(enabled);
  } else if (action === 'last-winner-alert') {
    playLastWinnerAlertSound();
  } else if (action === 'last-winner-alert-hide') {
    playLastWinnerAlertHideSound();
  } else if (action === 'last-winner-alert-bounce') {
    playLastWinnerAlertBounceSound();
  } else if (action === 'elimination-alert') {
    playEliminationPunchSound();
  } else if (action === 'sound') {
    soundEnabled = !soundEnabled;
    ui.toggleSound(soundEnabled);
    updateAudioVolumes();
    updateBackgroundMusic();
    if (isTournamentGameSelected()) {
      if (soundEnabled) enableStringArenaSound();
      else getSelectedStringArena()?.disableSound();
    }
    if (soundEnabled) {
      unlockGameAudio();
      playTone(660, 0.09);
    }
  } else if (action === 'game-view-change') {
    applyGameViewTransform();
  } else if (action === 'arena-view-change') {
    applyArenaViewTransform();
  } else if (action === 'settings-change') {
    const settings = ui.getSettings();
    eliminationAudio.setAnnouncementGapEnabled(settings.eliminationAnnouncementGap);
    if (state === 'PLAYING') cycleEffects?.setEnabled(settings.ambientEffects);
    if (settings.saveMode !== saveModeEnabled) {
      saveModeEnabled = settings.saveMode;
      if (saveModeEnabled && state === 'PLAYING') saveModeNextActivationTimer = getSaveModeInterval();
      else if (!saveModeEnabled) clearSaveMode();
    }
    soldier?.setRandomingEnabled(settings.randoming);
    updateAudioVolumes();
    scheduleSoldierAnnouncement();
    if (benchmarkFrozen && state === 'PLAYING' && settings.count !== configuredCountryCount) {
      resumeBenchmarkGameplay();
    }
    if (state === 'PLAYING' && settings.count !== configuredCountryCount) syncCountryCount(settings.count);
    updateBackgroundMusic();
  } else if (action === 'background-music-selected') {
    unlockGameAudio();
    updateBackgroundMusic();
  } else if (action === 'last-winner-setting') {
    if (state === 'PLAYING') {
      if (enabled) ui.startLastWinnerAlerts();
      else ui.stopLastWinnerAlerts();
    }
  } else if (action === 'show-announcements-setting') {
    if (isGame2Selected()) tournamentController?.setShowAnnouncements(enabled);
  } else if (action === 'performance-stats') {
    performanceStatsEnabled = enabled;
    lastPerformanceStatsUpdate = 0;
    if (!enabled && benchmarkFrozen) resumeBenchmarkGameplay();
  } else if (action === 'render-engine') {
    setRenderingEngine(enabled);
  } else if (action === 'benchmark-start') {
    startRendererBenchmark();
  } else if (action === 'benchmark-resume') {
    resumeBenchmarkGameplay();
  } else if (action === 'live-benchmark-start') {
    startLivePerformanceBenchmark();
  }
}

function selectTarget() {
  const survivors = balls.filter((ball) => ball.active && !ball.eliminating);
  if (survivors.length <= 1) { triggerVictory(survivors[0]); return; }
  const isOpeningShot = openingShotsRemaining > 0;
  if (!isOpeningShot) {
    appearanceTargets.clear();
    appearanceShotsRemaining = Math.min(ui.getSettings().appearanceShots, survivors.length);
  }
  const target = chooseTargetBall(survivors);
  aimTarget = target;
  if (!isOpeningShot) appearanceTargets.add(target);
  aimTimer = getAimDuration(openingShotsRemaining > 0 && openingShotsFired > 0 ? OPENING_SHOT_AIM_DURATION : 1.2);
  soldier.emerge();
  soldier.aimAt(target.group.position);
  ui.feed.textContent = `Tracking ${target.name}`;
  ui.updateReloadTimer(0, ui.getSettings().interval, 'deploying');
  shake = 0.1;
  triggerArenaImpact();
  ui.triggerGoImpact();
  playGoJingle();
}

function completeVolleyBullet(bullet) {
  const volley = bullet.volley;
  if (!volley) return;
  volley.remaining--;
  if (volley.remaining === 0 && volley.lastEliminationName) {
    eliminationAudio.enqueue(volley.lastEliminationName);
  }
}

function fireAtTarget() {
  if (!aimTarget?.active || aimTarget.eliminating || getSurvivorCount() <= 1) {
    if (openingShotsRemaining === 0 && appearanceShotsRemaining > 0) {
      const candidates = balls.filter((ball) => ball.active && !ball.eliminating && !appearanceTargets.has(ball));
      if (candidates.length > 0) {
        aimTarget = chooseTargetBall(candidates);
        appearanceTargets.add(aimTarget);
        aimTimer = getAimDuration(OPENING_SHOT_AIM_DURATION);
        shotTimer = getOpeningShotInterval();
        shotTimerDuration = shotTimer;
        soldier.aimAt(aimTarget.group.position);
        return;
      }
      appearanceShotsRemaining = 0;
    }
    aimTarget = null;
    soldier.hide();
    appearanceShotsRemaining = 0;
    shotTimer = getShotInterval(ui.getSettings().interval);
    shotTimerDuration = shotTimer;
    return;
  }
  const settings = ui.getSettings();
  const isOpeningShot = openingShotsRemaining > 0;
  if (!soldier.isTargetInFront(aimTarget.group.position)) {
    soldier.aimAt(aimTarget.group.position);
    aimTimer = 0.1;
    return;
  }
  let targets = [aimTarget];
  if (settings.randomShotMode || settings.randoming) {
    const survivors = balls.filter((ball) => ball.active && !ball.eliminating);
    const candidates = survivors.filter((ball) => ball !== aimTarget
      && (isOpeningShot || !appearanceTargets.has(ball))
      && soldier.isTargetInFront(ball.group.position));
    const maxShotCount = Math.min(6, survivors.length - 1, candidates.length + 1);
    const desiredShotCount = settings.randoming
      ? chooseNonRepeatingValue(
        'shot-count',
        Array.from({ length: maxShotCount }, (_, index) => index + 1)
      )
      : chooseRandomShotCount();
    const shotCount = getSafeShotCount(desiredShotCount, survivors.length, candidates.length);
    const additionalTargets = settings.randoming
      ? chooseDistinctTargetBalls(candidates, shotCount - 1)
      : selectDistinctShotTargets(candidates, shotCount - 1);
    targets = [aimTarget, ...additionalTargets];
    if (!isOpeningShot) {
      for (const target of additionalTargets) appearanceTargets.add(target);
    }
  }
  soldier.aimAt(aimTarget.group.position);
  soldier.fire();
  const start = soldier.getMuzzleWorld();
  const forwardDirection = soldier.getForwardDirection();
  const volley = { remaining: targets.length, lastEliminationName: null };
  for (const targetBall of targets) {
    const target = targetBall.group.position.clone();
    target.y += 0.02;
    const miss = Math.random() > settings.accuracy;
    const bullet = effects.spawnBullet(start, target, miss, targetBall.name, forwardDirection);
    bullet.volley = volley;
    playGunshot();
  }
  shots += targets.length;
  ui.feed.textContent = targets.length > 1
    ? `Firing ${targets.length} bullets · ${aimTarget.name}`
    : `Firing on ${aimTarget.name}`;
  if (isOpeningShot) {
    openingShotsRemaining--;
    openingShotsFired++;
  } else {
    appearanceShotsRemaining--;
  }
  finishShotEvent(isOpeningShot);
}

function finishShotEvent(isOpeningShot) {
  let nextAppearanceTarget = null;
  if (!isOpeningShot && appearanceShotsRemaining > 0) {
    const survivors = balls.filter((ball) => ball.active && !ball.eliminating && !appearanceTargets.has(ball));
    if (survivors.length > 0) {
      nextAppearanceTarget = chooseTargetBall(survivors);
      appearanceTargets.add(nextAppearanceTarget);
    } else {
      appearanceShotsRemaining = 0;
    }
  }
  const continueOpeningShots = isOpeningShot && openingShotsRemaining > 0;
  const continueAppearance = nextAppearanceTarget !== null;
  const interval = ui.getSettings().interval;
  shotTimer = continueOpeningShots || continueAppearance ? getOpeningShotInterval() : getShotInterval(interval);
  shotTimerDuration = shotTimer;
  soldierHideTimer = continueOpeningShots || continueAppearance ? 0 : 0.48;
  ui.updateReloadTimer(shotTimer, isRandomingEnabled() ? shotTimerDuration : interval);
  if (continueAppearance) {
    aimTarget = nextAppearanceTarget;
    aimTimer = getAimDuration(OPENING_SHOT_AIM_DURATION);
  } else {
    aimTarget = null;
  }
}

function triggerArenaImpact() {
  shake = Math.max(shake, 0.1);
}

function getSaveModeInterval() {
  return 15 + Math.random() * 15;
}

function clearSaveMode() {
  if (saveModeProtectedBall?.active) saveModeProtectedBall.setSaveModeProtected(false);
  saveModeProtectedBall = null;
  saveModeProtectionTimer = 0;
  saveModeDisplayedSecond = null;
  saveModeNextActivationTimer = 0;
  ui.hideSaveModeNotice();
}

function activateSaveMode() {
  const survivors = balls.filter((ball) => ball.active && !ball.eliminating);
  if (survivors.length === 0) return false;
  saveModeProtectedBall = survivors[Math.floor(Math.random() * survivors.length)];
  saveModeProtectedBall.setSaveModeProtected(true);
  saveModeProtectionTimer = 5 + Math.floor(Math.random() * 6);
  saveModeDisplayedSecond = Math.ceil(saveModeProtectionTimer);
  ui.showSaveModeNotice(saveModeProtectedBall.name, saveModeDisplayedSecond);
  playTone(620, 0.12, 'sine', 0.04);
  playTone(880, 0.18, 'triangle', 0.04, 0.12);
  return true;
}

function finishSaveMode() {
  saveModeProtectedBall?.setSaveModeProtected(false);
  saveModeProtectedBall = null;
  saveModeProtectionTimer = 0;
  saveModeDisplayedSecond = null;
  ui.finishSaveModeNotice();
  playTone(660, 0.1, 'triangle', 0.04);
  playTone(440, 0.22, 'sine', 0.035, 0.1);
}

function updateSaveMode(delta) {
  if (!saveModeEnabled || state !== 'PLAYING') return;
  if (saveModeProtectedBall && (!saveModeProtectedBall.active || !balls.includes(saveModeProtectedBall))) {
    if (saveModeProtectedBall.active) saveModeProtectedBall.setSaveModeProtected(false);
    saveModeProtectedBall = null;
    saveModeProtectionTimer = 0;
    saveModeDisplayedSecond = null;
    ui.hideSaveModeNotice();
  }
  if (saveModeProtectedBall) {
    saveModeProtectionTimer = Math.max(0, saveModeProtectionTimer - delta);
    const secondsRemaining = Math.ceil(saveModeProtectionTimer);
    if (secondsRemaining !== saveModeDisplayedSecond && secondsRemaining > 0) {
      saveModeDisplayedSecond = secondsRemaining;
      ui.updateSaveModeNotice(secondsRemaining);
      playTimerTone(740, 0.055, 'square', 0.025);
    }
    if (saveModeProtectionTimer <= 0) finishSaveMode();
  }
  saveModeNextActivationTimer -= delta;
  if (saveModeNextActivationTimer <= 0) {
    activateSaveMode();
    saveModeNextActivationTimer = getSaveModeInterval();
  }
}

function eliminateBall(ball, point, bullet) {
  if (!ball?.active || ball.eliminating || getSurvivorCount() <= 1) return;
  if (ball.saveModeProtected) {
    ball.flashSaveModeShield();
    ui.feed.textContent = `${ball.name} is protected by SAVE MODE`;
    return;
  }
  ball.eliminate();
  hits++;
  eliminated++;
  shake = 0.12;
  triggerArenaImpact();
  ui.triggerHitImpact();
  effects.burst(point, 22);
  ui.showElimination(ball);
  if (bullet?.volley) {
    bullet.volley.lastEliminationName = ball.name;
  } else {
    eliminationAudio.enqueue(ball.name);
  }
}

function getSurvivorCount() {
  let count = 0;
  for (const ball of balls) {
    if (ball.active && !ball.eliminating) count++;
  }
  return count;
}

function triggerVictory(winner) {
  if (!winner || victoryStarted) return;
  clearSaveMode();
  stopSoldierAnnouncement();
  ui.stopLastWinnerAlerts();
  stopLivePerformanceBenchmark('the battle ended before the 30-second sample completed.');
  victoryStarted = true;
  champion = winner;
  victoryTime = 0;
  aimTarget = null;
  soldier.hide();
  ui.updateReloadTimer(0, ui.getSettings().interval, 'hidden');
  effects.clear();
  for (const ball of balls) if (ball !== winner) ball.dispose(scene, physics);
  balls = [winner];
  state = 'VICTORY';
  updateBackgroundMusic();
  ui.setState(state);
  completedCycles++;
  ui.updateCycle(completedCycles, 'COMPLETE');
  previousWinner = { name: winner.name, code: winner.code };
  ui.setLastWinner(previousWinner);
  ui.showWinner(winner, { eliminated, elapsed, cycle: completedCycles });
  nextCycleTimer = WINNER_POPUP_DURATION;
  lastNextCycleSecond = Math.ceil(nextCycleTimer);
  ui.updateNextCycleCountdown(nextCycleTimer);
  winner.group.scale.setScalar(1);
  winner.group.position.set(0, 1.15, 0);
  winner.mesh.material.emissive = new THREE.Color(0x152d3a);
  winner.mesh.material.emissiveIntensity = 0.5;
  cameraTarget.set(0, 0.9, 0);
  playWinnerJingle();
  for (let i = 0; i < 55; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * 4;
    effects.burst(new THREE.Vector3(Math.cos(angle) * radius, 1.5 + Math.random() * 2, Math.sin(angle) * radius), 2);
  }
}

function removeEliminated() {
  for (let i = balls.length - 1; i >= 0; i--) {
    const ball = balls[i];
    if (ball.eliminating && ball.updateElimination(simulationDelta)) {
      ball.dispose(scene, physics);
      balls.splice(i, 1);
    }
  }
}

let deltaTime = 0;
let simulationDelta = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const updateStartedAt = performance.now();
  const frameNow = performance.now();
  const actualFrameTime = frameNow - lastFrame;
  lastAnimationCallbackInterval = actualFrameTime;
  deltaTime = Math.min(actualFrameTime / 1000, 0.06);
  lastFrame = frameNow;
  const frameTime = actualFrameTime;
  const gameMode = ui.getGameMode();
  const active = isClassicSimulationActive(state, benchmarkFrozen, gameMode);
  lastPhysicsUpdateTime = 0;
  lastHudUpdateTime = null;
  const gameSpeed = Number(ui.speed.value);
  simulationDelta = active ? deltaTime * gameSpeed : deltaTime;
  if (active) {
    elapsed += simulationDelta;
    updateSaveMode(simulationDelta);
    shotTimer -= simulationDelta;
    if (!aimTarget) {
      const hudUpdateStartedAt = performance.now();
      const previousDisplayedSecond = Number(ui.reloadTime.textContent);
      ui.updateReloadTimer(shotTimer, isRandomingEnabled() ? shotTimerDuration : Number(ui.interval.value));
      const displayedSecond = Number(ui.reloadTime.textContent);
      if (Number.isFinite(previousDisplayedSecond) && displayedSecond > 0 && displayedSecond < previousDisplayedSecond) {
        playTimerTone(880, 0.06, 'sine', 0.025);
      }
      lastHudUpdateTime = performance.now() - hudUpdateStartedAt;
    }
    if (aimTarget) {
      aimTimer -= simulationDelta;
      soldier.aimAt(aimTarget.group.position);
      if (aimTimer <= 0) fireAtTarget();
    } else if (shotTimer <= 0) selectTarget();
    if (soldierHideTimer > 0) {
      soldierHideTimer -= simulationDelta;
      if (soldierHideTimer <= 0) soldier.beginHide();
    }

    const physicsUpdateStartedAt = performance.now();
    for (const ball of balls) if (ball.active && !ball.eliminating) ball.nudge(ball.physics.body, elapsed, simulationDelta);
    physics.step(simulationDelta, balls, (intensity) => {
      const settings = ui.getSettings();
      if (settings.collisionSounds && dynamicAudioEngine) {
        dynamicAudioEngine.playSample('collision', '/audio/plastic-ball-collision.mp3', {
          baseVolume: settings.effectsVolume * (settings.dynamicAudio ? 1 : settings.masterVolume),
          intensity
        });
      }
    });
    effects.updateBullets(simulationDelta, balls, (ball, point, bullet) => {
      eliminateBall(ball, point, bullet);
      completeVolleyBullet(bullet);
    }, (bullet) => {
      triggerArenaImpact();
      ui.feed.textContent = bullet.miss ? `${bullet.targetName} evaded the shot` : 'Shot missed';
      playTone(180, 0.12, 'triangle', 0.02);
      completeVolleyBullet(bullet);
    });
    removeEliminated();
    lastPhysicsUpdateTime = performance.now() - physicsUpdateStartedAt;
    const survivorCount = getSurvivorCount();
    if (survivorCount !== lastStatsRemaining) {
      lastStatsRemaining = survivorCount;
      ui.updateStats({ remaining: survivorCount, eliminated, elapsed, shots, hits, total: eliminated + survivorCount });
    }
    if (survivorCount === 1 && !aimTarget && effects.bullets.length === 0) {
      triggerVictory(balls.find((ball) => ball.active && !ball.eliminating));
    }
  }

  if (gameMode !== 'game1') {
    getSelectedTournamentController()?.tick(performance.now());
    const activeArena = getSelectedStringArena();
    activeArena?.update(actualFrameTime / 1000);
    if (renderScheduler.shouldRender(deltaTime)) activeArena?.draw();
    lastAnimationUpdateTime = performance.now() - updateStartedAt;
  } else {
    stringArena.clearPendingSimulationTime();
    const animationDelta = benchmarkFrozen ? 0 : active ? simulationDelta : deltaTime;
    arena.update(animationDelta, state !== 'PLAYING' && state !== 'VICTORY');
    soldier.update(animationDelta, elapsed, active);
    effects.update(animationDelta);
    if (state === 'VICTORY') {
      nextCycleTimer = Math.max(0, nextCycleTimer - deltaTime);
      const countdownSecond = Math.ceil(nextCycleTimer);
      if (countdownSecond !== lastNextCycleSecond) {
        lastNextCycleSecond = countdownSecond;
        ui.updateNextCycleCountdown(countdownSecond);
        if (countdownSecond > 0) playTimerTone(660, 0.08, 'sine', 0.035);
      }
      if (nextCycleTimer <= 0) {
        playTimerTone(880, 0.14, 'sine', 0.045);
        startBattle();
      } else {
        victoryTime += deltaTime;
        champion?.group.scale.setScalar(THREE.MathUtils.lerp(1, 2.5, Math.min(1, victoryTime / 0.8)));
      }
    }
    camera.position.sub(cameraShakeOffset);
    cameraShakeOffset.set(0, 0, 0);
    camera.lookAt(cameraTarget);
    if (shake > 0 && !benchmarkFrozen) {
      cameraShakeOffset.set((Math.random() - 0.5) * shake, 0, (Math.random() - 0.5) * shake);
      camera.position.add(cameraShakeOffset);
      shake = Math.max(0, shake - deltaTime);
    }
    lastAnimationUpdateTime = performance.now() - updateStartedAt;
    let renderTime = 0;
    if (renderScheduler.shouldRender(deltaTime)) {
      const shouldMeasureRender = diagnosticsOpen || state === 'PLAYING';
      const renderStarted = shouldMeasureRender ? performance.now() : 0;
      if (renderingEngine === 'webgl') renderer.render(scene, camera);
      else renderer2D.render({ arena, balls, soldier, effects, backdropPoints, camera });
      if (shouldMeasureRender) {
        const renderFinished = performance.now();
        renderTime = renderFinished - renderStarted;
        recordPerformanceFrame(renderStarted, renderFinished);
      }
    }
    if (diagnosticsOpen) recordRenderDiagnostics(now, frameTime, renderTime);
  }
  if (performanceStatsEnabled) updatePerformanceStatistics(performance.now());
}

async function init() {
  try {
    applyGameViewTransform();
    applyArenaViewTransform();
    try {
      await ui.loadMusicFile();
    } catch (error) {
      console.error('Could not restore the saved background music.', error);
      ui.showToast('Saved background music could not be restored. Choose an audio file in settings.');
    }
    createRenderer();
    physics = await createPhysics();
    arena = createArena(scene);
    arena.set3D(false);
    soldier = createSoldier(scene);
    soldier.setRandomingEnabled(ui.getSettings().randoming);
    soldier.set3D(false);
    placeSoldierAtArenaCenter();
    effects = new Effects(scene, arena.floorGroup);
    effects.set3D(false);
    stringArena = new StringArena(game2Canvas, {
      onCollision: playArenaCollisionSound,
      onEliminate: (ball) => {
        playArenaEliminationSound();
        ui.status.textContent = `${ball.name} eliminated in the String Arena`;
      },
      onWinner: (ball) => {
        ui.status.textContent = ball
          ? `${ball.name} won the String Arena`
          : 'String Arena ended in a draw';
        tournamentController?.handleWinner(ball);
      }
    });
    game3Arena = new Game3StringArena(game3Canvas, {
      onCollision: playArenaCollisionSound,
      onEliminate: (ball) => {
        playArenaEliminationSound();
        ui.status.textContent = `${ball.name} eliminated in the String Arena`;
      },
      onWinner: (ball) => {
        ui.status.textContent = ball
          ? `${ball.name} won the String Arena`
          : 'String Arena ended in a draw';
        game3TournamentController?.handleWinner(ball);
      }
    });
    tournamentController = createTournamentController({
      countries: getCountries(),
      isActive: isGame2Selected,
      showAnnouncements: ui.getSettings().showAnnouncements,
      startBattle: async (participants, { skipIntro = false, type = 'regular' } = {}) => {
        stringArena.setBattleLabel(type === 'grand-final' ? 'GRAND FINAL' : '');
        if (skipIntro || !ui.getSettings().showAnnouncements) {
          cancelCountryEntryAnimations();
          stringArena.countries = participants;
          stringArena.reset();
          return;
        }
        if (await animateCountryEntry(participants)) {
          await new Promise((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 90)));
          if (ui.getSettings().showAnnouncements) playCycleStartSound();
        }
      },
      onAnnouncementStage: (stage) => {
        if (!isGame2Selected()) return;
        if (stage === 'flag') playRoundWinnerRing();
        else if (stage === 'speed-king') playSpeedKingAnnouncementSound();
        else if (stage === 'speed-king-dismiss') playSpeedKingDismissalSound();
      },
      onVote: () => {
        if (isGame2Selected()) playIncomingVoteSound();
      },
      onVoterReveal: () => {
        if (isGame2Selected()) playVoterBubblePop();
      },
      onSpeedBoost: (country, { boostPercent }) => isGame2Selected()
        ? stringArena?.applySpeedBoost(country.code, boostPercent) ?? false
        : false,
      onArenaSpeedChange: (speed) => {
        if (isGame2Selected()) stringArena.speed = speed;
      }
    });
    game3TournamentController = createGame3TournamentController({
      countries: getCountries(),
      isActive: isGame3Selected,
      startBattle: async (participants, { skipIntro = false, type = 'regular' } = {}) => {
        game3Arena.setBattleLabel(type === 'grand-final' ? 'GRAND FINAL' : '');
        if (skipIntro || !ui.getSettings().showAnnouncements) {
          cancelCountryEntryAnimations();
          game3Arena.countries = participants;
          game3Arena.reset();
          return;
        }
        if (await animateCountryEntry(participants, {
          arena: game3Arena,
          voteLeadersId: 'game3-vote-leaders'
        })) {
          await new Promise((resolve) => window.requestAnimationFrame(() => window.setTimeout(resolve, 90)));
          if (ui.getSettings().showAnnouncements) playCycleStartSound();
        }
      },
      onAnnouncementStage: (stage) => {
        if (!isGame3Selected()) return;
        if (stage === 'flag') playRoundWinnerRing();
        else if (stage === 'speed-king') playSpeedKingAnnouncementSound();
        else if (stage === 'speed-king-dismiss') playSpeedKingDismissalSound();
      },
      onVote: () => {
        if (isGame3Selected()) playIncomingVoteSound();
      },
      onVoterReveal: () => {
        if (isGame3Selected()) playVoterBubblePop();
      },
      onSpeedBoost: (country, { boostPercent }) => isGame3Selected()
        ? game3Arena?.applySpeedBoost(country.code, boostPercent) ?? false
        : false,
      onArenaSpeedChange: (speed) => {
        if (isGame3Selected()) game3Arena.speed = speed;
      }
    });
    tournamentController.setIncomingMessageHandler((message) => {
      if (!isGame3Selected()) return null;
      return game3TournamentController?.receiveMessage(message) ?? false;
    });
    setRenderingEngine(ui.getRenderingEnginePreference());
    configureRenderDiagnostics();
    gameReady = true;
    ui.setReady();
    ui.showLaunch(true);
    ui.setState('MENU');
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stringArena.clearPendingSimulationTime();
      if (document.hidden && state === 'PLAYING') {
        ui.stopLastWinnerAlerts();
        stopLivePerformanceBenchmark('page was backgrounded; run again while visible.');
        if (benchmarkRun) {
          benchmarkRun = null;
          if (renderer2D) renderer2D.profilingEnabled = false;
          benchmarkStatusMessage = 'Benchmark interrupted because the page was backgrounded; start a fresh run.';
        }
        benchmarkFrozen = false;
        lastFrame = performance.now();
        renderScheduler.reset();
      } else if (!document.hidden && state === 'PLAYING') {
        ui.startLastWinnerAlerts();
        scheduleSoldierAnnouncement();
        lastFrame = performance.now();
        lastPerformanceRenderTime = null;
        lastPerformanceUiContext = null;
        updateBackgroundMusic();
      }
    });
    requestAnimationFrame((time) => { lastFrame = time; animate(time); });
  } catch (error) {
    console.error('Game initialization failed.', error);
    ui.showToast(`Unable to start the game: ${error.message || 'WebGL or physics initialization failed.'}`);
    ui.status.textContent = 'INITIALIZATION ERROR';
  }
}

init();
