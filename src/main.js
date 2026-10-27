import * as THREE from 'three';
import './style.css';
import { createPhysics } from './physics.js';
import { createArena } from './arena.js';
import { CountryBall, randomSpawn } from './countryBall.js';
import { createSoldier } from './soldier.js';
import { Effects } from './effects.js';
import { createUI } from './ui.js';
import { getCountries } from './flags.js';

const canvas = document.getElementById('game-canvas');
const ui = createUI(handleAction);
let soundEnabled = ui.getSoundEnabled();
ui.toggleSound(soundEnabled);
const scene = new THREE.Scene();
scene.background = null;
scene.fog = new THREE.FogExp2(0x080d16, 0.025);
let renderer;
let physics;
let arena;
let soldier;
let effects;
const camera2D = new THREE.OrthographicCamera(-7, 7, 7, -7, 0.1, 60);
camera2D.position.set(0, 24, 0);
camera2D.up.set(0, 0, -1);
camera2D.lookAt(0, 0, 0);
const camera = camera2D;
let balls = [];
let state = 'MENU';
let configuredCountryCount = null;
let elapsed = 0;
let shots = 0;
let hits = 0;
let eliminated = 0;
let completedCycles = 0;
let openingShotsRemaining = 0;
let openingShotsFired = 0;
let openingShotsSummaryPending = false;
let openingShotsEliminated = 0;
const openingBulletsInFlight = new Set();
let appearanceShotsRemaining = 0;
const appearanceTargets = new Set();
let shotTimer = 4;
let lastCountdownSecond = null;
let soldierHideTimer = 0;
let aimTarget = null;
let aimTimer = 0;
let quality = 'medium';
let audioContext = null;
let effectsGainNode = null;
let gunshotGainNode = null;
const gunshotAudio = new Audio('/audio/shot-sound.mp3');
gunshotAudio.preload = 'auto';
let gunshotBufferPromise = null;
let gunshotPlaybackWarningShown = false;
let backgroundMusicSource = null;
let backgroundMusicGain = null;
const defaultBackgroundMusicUrl = '/audio/keep-climbing-the-soundings.mp3';
let uploadedMusicBlob = null;
let uploadedMusicUrl = null;
let uploadedMusicAudio = null;
let uploadedMusicPlaybackWarningShown = false;
let speechUnavailableWarningShown = false;
let speechUnsupportedToastShown = false;
let speechEngine = null;
let speechVoices = [];
let speechQueue = [];
let currentSpeechUtterance = null;
let speechVoiceWaitTimer = null;
let speechWatchdogTimer = null;
let speechInitialized = false;
let speechDefaultVoiceFallbackReady = false;
let speechNoVoicesWarningShown = false;
let lastFrame = performance.now();
let cameraTarget = new THREE.Vector3(0, 0.35, 0);
let shake = 0;
let victoryStarted = false;
let champion = null;
let victoryTime = 0;
let nextCycleTimer = 0;
let lastNextCycleSecond = 0;
const NEXT_CYCLE_DELAY = 5;
const OPENING_SHOT_AIM_DURATION = 0.32;
const OPENING_SHOT_INTERVAL = 0.18;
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
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.left = -12; keyLight.shadow.camera.right = 12;
keyLight.shadow.camera.top = 12; keyLight.shadow.camera.bottom = -12;
keyLight.shadow.bias = -0.0004;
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
  scene.add(new THREE.Points(geometry, material));
}
createBackdrop();

function createRenderer() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.32;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  setQuality(ui.getSettings().quality);
  resize();
}

function setQuality(next) {
  quality = next;
  if (!renderer) return;
  const pixelCap = quality === 'high' ? 1.75 : quality === 'low' ? 1 : 1.35;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
  renderer.shadowMap.enabled = quality !== 'low';
}

function resize() {
  if (!renderer) return;
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  const aspect = width / height;
  const desktopLandscape = width >= 1024 && aspect >= 1;
  const frameSize = aspect < 1 ? 14 : desktopLandscape ? THREE.MathUtils.clamp(height / 29.5, 16, 25) : 16;
  const viewHeight = frameSize / Math.min(1, aspect);
  const viewWidth = viewHeight * aspect;
  camera2D.left = -viewWidth / 2;
  camera2D.right = viewWidth / 2;
  camera2D.top = viewHeight / 2;
  camera2D.bottom = -viewHeight / 2;
  camera2D.updateProjectionMatrix();
  if (state !== 'VICTORY') applyDefaultFraming();
  renderer.setSize(width, height, false);
}

function applyDefaultFraming() {
  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  cameraTarget.set(0, 0, 0);
  camera2D.position.set(0, 24, 0);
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

function setGainLevel(gainNode, level) {
  if (!gainNode || !audioContext) return;
  gainNode.gain.setTargetAtTime(level, audioContext.currentTime, 0.025);
}

function updateAudioVolumes() {
  const settings = ui.getSettings();
  setGainLevel(effectsGainNode, soundEnabled ? settings.volume : 0);
  setGainLevel(gunshotGainNode, soundEnabled ? settings.shotVolume : 0);
  if (!gunshotGainNode) gunshotAudio.volume = soundEnabled ? settings.shotVolume : 0;
}

function ensureAudioContext() {
  if (!audioContext) {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) return false;
    audioContext = new AudioContextConstructor();
    effectsGainNode = audioContext.createGain();
    effectsGainNode.connect(audioContext.destination);
    gunshotGainNode = audioContext.createGain();
    gunshotGainNode.connect(audioContext.destination);
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume().catch((error) => {
      console.warn('Game audio could not be unlocked.', error);
    });
  }
  updateAudioVolumes();
  return true;
}

function loadGunshotBuffer() {
  if (!audioContext) return Promise.reject(new Error('Audio is not initialized.'));
  if (!gunshotBufferPromise) {
    gunshotBufferPromise = fetch(gunshotAudio.src)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load the gunshot audio (${response.status}).`);
        return response.arrayBuffer();
      })
      .then((data) => audioContext.decodeAudioData(data))
      .catch((error) => {
        gunshotBufferPromise = null;
        throw error;
      });
  }
  return gunshotBufferPromise;
}

function playTone(frequency, duration, type = 'sine', volume = 0.06) {
  const level = volume * 2;
  if (!soundEnabled || level <= 0) return;
  try {
    if (!ensureAudioContext()) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
    gain.gain.setValueAtTime(level, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    oscillator.connect(gain).connect(effectsGainNode);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  } catch (error) {
    console.warn('Procedural audio is unavailable.', error);
  }
}

function playCountdownTick(second) {
  const pitch = second === 1 ? 1040 : 780;
  playTone(pitch, 0.055, 'square', 0.055);
}

function playGoJingle() {
  [392, 587.33, 880].forEach((frequency, index) => {
    setTimeout(() => playTone(frequency, index === 2 ? 0.24 : 0.13, 'triangle', 0.04), index * 85);
  });
}

function stopBackgroundMusic() {
  if (uploadedMusicAudio && !uploadedMusicAudio.paused) uploadedMusicAudio.pause();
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
    backgroundMusicSource.connect(backgroundMusicGain).connect(audioContext.destination);
  } catch (error) {
    disconnectBackgroundMusicAudio();
    console.warn('Background music volume control could not be initialized.', error);
  }
}

function unlockGameAudio() {
  try {
    if (ensureAudioContext()) loadGunshotBuffer().catch(reportGunshotPlaybackError);
  } catch (error) {
    console.warn('Game audio is unavailable.', error);
  }
}

function updateBackgroundMusic() {
  const settings = ui.getSettings();
  const musicFile = ui.getBackgroundMusicFile();
  if (!uploadedMusicAudio || musicFile !== uploadedMusicBlob) {
    stopBackgroundMusic();
    disconnectBackgroundMusicAudio();
    if (uploadedMusicAudio) uploadedMusicAudio.pause();
    if (uploadedMusicUrl) URL.revokeObjectURL(uploadedMusicUrl);
    uploadedMusicBlob = musicFile;
    uploadedMusicUrl = musicFile ? URL.createObjectURL(musicFile) : null;
    uploadedMusicAudio = new Audio(uploadedMusicUrl || defaultBackgroundMusicUrl);
    uploadedMusicAudio.loop = true;
    uploadedMusicAudio.preload = 'auto';
    uploadedMusicAudio.addEventListener('error', () => {
      if (uploadedMusicPlaybackWarningShown) return;
      uploadedMusicPlaybackWarningShown = true;
      console.warn('Background music could not be decoded or played.');
      ui.showToast('Background music could not be loaded. Check the selected audio file.');
    });
  }
  if (state !== 'PLAYING' || !soundEnabled || !settings.backgroundMusic || settings.musicVolume <= 0) {
    stopBackgroundMusic();
    return;
  }
  if (!uploadedMusicAudio) return;

  connectBackgroundMusicAudio();
  const musicLevel = settings.musicVolume ** 2;
  if (backgroundMusicGain) {
    uploadedMusicAudio.volume = 1;
    backgroundMusicGain.gain.setTargetAtTime(musicLevel, audioContext.currentTime, 0.03);
  } else {
    uploadedMusicAudio.volume = musicLevel;
  }
  if (uploadedMusicAudio.paused) {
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
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
    setTimeout(() => playTone(frequency, 0.28, 'sine', 0.045), index * 135);
  });
  setTimeout(() => playTone(783.99, 0.46, 'triangle', 0.035), 560);
}

function playGunshot() {
  const volume = ui.getSettings().shotVolume;
  if (!soundEnabled || volume <= 0) return;

  try {
    if (ensureAudioContext() && typeof audioContext.decodeAudioData === 'function') {
      loadGunshotBuffer().then(async (buffer) => {
        if (!soundEnabled || ui.getSettings().shotVolume <= 0) return;
        if (audioContext.state !== 'running') await audioContext.resume();
        updateAudioVolumes();
        const source = audioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(gunshotGainNode);
        source.onended = () => source.disconnect();
        source.start();
      }).catch((error) => {
        reportGunshotPlaybackError(error);
        playGunshotFallback(volume);
      });
      return;
    }
    playGunshotFallback(volume);
  } catch (error) {
    reportGunshotPlaybackError(error);
    playGunshotFallback(volume);
  }
}

function playGunshotFallback(volume) {
  const shot = gunshotAudio.cloneNode();
  shot.volume = volume;
  shot.play().catch(reportGunshotPlaybackError);
}

function reportGunshotPlaybackError(error) {
  if (gunshotPlaybackWarningShown) return;
  gunshotPlaybackWarningShown = true;
  console.warn('Gunshot audio could not be loaded or played.', error);
  ui.showToast('Gunshot audio could not be loaded. Check the audio file and browser settings.');
}

function updateSpeechVoices() {
  try {
    const voices = speechEngine.getVoices();
    speechVoices = Array.isArray(voices) ? voices : [];
  } catch (error) {
    speechVoices = [];
    console.warn('[TTS] Could not retrieve available speech voices.', error);
    return;
  }

  const englishVoices = speechVoices.filter((voice) =>
    typeof voice.lang === 'string' && voice.lang.toLowerCase().startsWith('en')
  );
  console.info('[TTS] Voice list updated.', {
    totalVoices: speechVoices.length,
    englishVoices: englishVoices.map((voice) => `${voice.name} (${voice.lang})`)
  });
  if (speechVoices.length > 0) speechNoVoicesWarningShown = false;

  if (speechVoices.length > 0 && speechVoiceWaitTimer !== null) {
    clearTimeout(speechVoiceWaitTimer);
    speechVoiceWaitTimer = null;
    pumpSpeechQueue();
  }
}

function initializeSpeechSynthesis() {
  if (speechInitialized) return Boolean(speechEngine);
  speechInitialized = true;

  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    if (!speechUnavailableWarningShown) {
      speechUnavailableWarningShown = true;
      console.warn('[TTS] Speech synthesis is not supported by this browser.');
    }
    return false;
  }

  speechEngine = window.speechSynthesis;
  if (typeof speechEngine.addEventListener === 'function') {
    speechEngine.addEventListener('voiceschanged', updateSpeechVoices);
  } else {
    speechEngine.onvoiceschanged = updateSpeechVoices;
  }
  updateSpeechVoices();
  return true;
}

function selectSpeechVoice() {
  const englishVoices = speechVoices.filter((voice) =>
    typeof voice.lang === 'string' && voice.lang.toLowerCase().startsWith('en')
  );
  const preferredVoice = englishVoices.find((voice) =>
    /\b(female|woman|samantha|victoria|karen|zira|aria|jenny|susan|sara|sally|serena|ava|allison|joanna|kendra|kimberly|salli|tessa|moira|fiona)\b/i.test(voice.name)
  );
  const voice = preferredVoice || englishVoices[0] || speechVoices[0] || null;
  if (voice && !englishVoices.includes(voice)) {
    console.warn('[TTS] No English voice is available; falling back to another installed voice.', {
      name: voice.name,
      lang: voice.lang
    });
  }
  return voice;
}

function finishSpeech(utterance, error = null) {
  if (currentSpeechUtterance !== utterance) return;
  currentSpeechUtterance = null;
  if (speechWatchdogTimer !== null) {
    clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }
  if (error && error !== 'canceled' && error !== 'interrupted') {
    console.warn('[TTS] Speech announcement failed.', error);
  }
  setTimeout(pumpSpeechQueue, 0);
}

function pumpSpeechQueue() {
  if (!speechEngine || currentSpeechUtterance || speechQueue.length === 0) return;
  if (speechVoices.length === 0 && !speechDefaultVoiceFallbackReady) {
    if (!speechNoVoicesWarningShown) {
      speechNoVoicesWarningShown = true;
      console.warn('[TTS] No voices are currently available; waiting for voiceschanged.');
    }
    if (speechVoiceWaitTimer === null) {
      speechVoiceWaitTimer = setTimeout(() => {
        speechVoiceWaitTimer = null;
        if (speechVoices.length === 0) {
          speechDefaultVoiceFallbackReady = true;
          console.warn('[TTS] No voices became available; attempting the browser default voice.');
          pumpSpeechQueue();
        }
      }, 2000);
    }
    return;
  }

  const { text, volume } = speechQueue.shift();
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = selectSpeechVoice();
  utterance.voice = voice;
  utterance.lang = voice?.lang || 'en-US';
  utterance.rate = 0.95;
  utterance.pitch = 1.08;
  utterance.volume = volume;
  utterance.onend = () => finishSpeech(utterance);
  utterance.onerror = (event) => finishSpeech(utterance, event.error);
  currentSpeechUtterance = utterance;

  const wordCount = text.trim().split(/\s+/).length;
  speechWatchdogTimer = setTimeout(() => {
    if (currentSpeechUtterance !== utterance) return;
    console.warn('[TTS] Speech engine timed out; resetting it before the next announcement.');
    currentSpeechUtterance = null;
    speechWatchdogTimer = null;
    try {
      speechEngine.cancel();
    } catch (error) {
      console.warn('[TTS] Could not reset the speech engine after a timeout.', error);
    }
    setTimeout(pumpSpeechQueue, 250);
  }, Math.min(45000, 10000 + wordCount * 1500));

  try {
    speechEngine.speak(utterance);
    console.info('[TTS] Announcement queued.', { text, voice: voice?.name || 'browser default' });
  } catch (error) {
    finishSpeech(utterance, error);
  }
}

function cancelSpeechAnnouncements() {
  speechQueue = [];
  if (speechVoiceWaitTimer !== null) {
    clearTimeout(speechVoiceWaitTimer);
    speechVoiceWaitTimer = null;
  }
  if (speechWatchdogTimer !== null) {
    clearTimeout(speechWatchdogTimer);
    speechWatchdogTimer = null;
  }
  currentSpeechUtterance = null;
  if (speechEngine) {
    try {
      speechEngine.cancel();
    } catch (error) {
      console.warn('[TTS] Could not cancel speech announcements.', error);
    }
  }
}

function speakAnnouncement(text) {
  if (!soundEnabled || ui.getSettings().voiceVolume <= 0) return;
  if (!initializeSpeechSynthesis()) {
    if (!speechUnsupportedToastShown) {
      speechUnsupportedToastShown = true;
      ui.showToast('This browser does not support voice announcements.');
    }
    return;
  }

  speechQueue.push({ text, volume: ui.getSettings().voiceVolume });
  pumpSpeechQueue();
}

function resolveOpeningShot(bullet) {
  if (!bullet.openingShot) return;
  openingBulletsInFlight.delete(bullet);
  if (openingShotsSummaryPending && openingShotsRemaining === 0 && openingBulletsInFlight.size === 0 && state === 'PLAYING') {
    openingShotsSummaryPending = false;
    speakAnnouncement(`${openingShotsEliminated} ${openingShotsEliminated === 1 ? 'country' : 'countries'} eliminated`);
  }
}

function startBattle() {
  unlockGameAudio();
  state = 'STARTING';
  nextCycleTimer = 0;
  ui.showLaunch(false);
  ui.setState(state);
  resetBattle();
  const settings = ui.getSettings();
  if (settings.quality !== quality) setQuality(settings.quality);
  openingShotsRemaining = settings.openingShots;
  openingShotsFired = 0;
  openingShotsSummaryPending = settings.openingShots > 0;
  openingShotsEliminated = 0;
  openingBulletsInFlight.clear();
  appearanceShotsRemaining = 0;
  appearanceTargets.clear();
  const countries = getCountries();
  configuredCountryCount = settings.count;
  for (let i = 0; i < settings.count; i++) {
    const spawn = randomSpawn(i, settings.count);
    const country = countries[i % countries.length];
    const ball = new CountryBall(scene, physics, country, i, spawn.position, spawn.velocity);
    balls.push(ball);
  }
  elapsed = 0; shots = 0; hits = 0; eliminated = 0;
  const cycleNumber = completedCycles + 1;
  ui.updateCycle(cycleNumber);
  shotTimer = ui.getSettings().interval; soldierHideTimer = 0;
  lastCountdownSecond = Math.ceil(shotTimer);
  aimTarget = null; aimTimer = 0; victoryStarted = false;
  ui.updateReloadTimer(shotTimer, ui.getSettings().interval);
  ui.feed.textContent = 'Soldier is tracking targets';
  ui.resetEliminations(settings.count);
  ui.updateStats({ remaining: balls.length, eliminated, elapsed, shots, hits, total: settings.count });
  state = 'PLAYING';
  ui.setState(state);
  updateBackgroundMusic();
  speakAnnouncement(`Cycle ${cycleNumber} started`);
  playTone(440, 0.12);
  playCountdownTick(lastCountdownSecond);
}

function syncCountryCount(count) {
  const survivors = balls.filter((ball) => ball.active && !ball.eliminating);
  const targetSurvivors = Math.max(1, count - eliminated);
  if (targetSurvivors < survivors.length) {
    let removeCount = survivors.length - targetSurvivors;
    const removable = survivors.filter((ball) => ball !== aimTarget).sort(() => Math.random() - 0.5);
    for (const ball of removable) {
      if (!removeCount) break;
      ball.dispose(scene, physics);
      balls.splice(balls.indexOf(ball), 1);
      removeCount--;
    }
  } else if (targetSurvivors > survivors.length) {
    const countries = getCountries();
    let index = 0;
    while (balls.filter((ball) => ball.active && !ball.eliminating).length < targetSurvivors) {
      const spawn = randomSpawn(balls.length + index, count);
      const country = countries[(balls.length + index) % countries.length];
      balls.push(new CountryBall(scene, physics, country, balls.length + index, spawn.position, spawn.velocity));
      index++;
    }
  }
  configuredCountryCount = count;
  ui.feed.textContent = `Roster updated · ${eliminated + balls.filter((ball) => ball.active && !ball.eliminating).length} countries`;
}

function resetBattle() {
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

function handleAction(action) {
  if (action === 'start') {
    startBattle();
  } else if (action === 'sound') {
    soundEnabled = !soundEnabled;
    ui.toggleSound(soundEnabled);
    if (!soundEnabled) cancelSpeechAnnouncements();
    updateAudioVolumes();
    updateBackgroundMusic();
    if (soundEnabled) {
      unlockGameAudio();
      playTone(660, 0.09);
    }
  } else if (action === 'settings-change') {
    const settings = ui.getSettings();
    if ((!soundEnabled || settings.voiceVolume <= 0) && speechEngine) cancelSpeechAnnouncements();
    updateAudioVolumes();
    const requestedQuality = settings.quality;
    if (requestedQuality !== quality) setQuality(requestedQuality);
    if (state === 'PLAYING' && settings.count !== configuredCountryCount) syncCountryCount(settings.count);
    updateBackgroundMusic();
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
  const target = survivors[Math.floor(Math.random() * survivors.length)];
  aimTarget = target;
  if (!isOpeningShot) appearanceTargets.add(target);
  aimTimer = openingShotsRemaining > 0 && openingShotsFired > 0 ? OPENING_SHOT_AIM_DURATION : 1.2;
  soldier.emerge();
  soldier.aimAt(target.group.position);
  ui.feed.textContent = `Tracking ${target.name}`;
  ui.updateReloadTimer(0, ui.getSettings().interval, 'deploying');
  shake = 0.1;
  triggerArenaImpact();
  ui.triggerGoImpact();
  playGoJingle();
}

function fireAtTarget() {
  if (!aimTarget?.active || aimTarget.eliminating || balls.filter((ball) => ball.active && !ball.eliminating).length <= 1) {
    if (openingShotsRemaining === 0 && appearanceShotsRemaining > 0) {
      const candidates = balls.filter((ball) => ball.active && !ball.eliminating && !appearanceTargets.has(ball));
      if (candidates.length > 0) {
        aimTarget = candidates[Math.floor(Math.random() * candidates.length)];
        appearanceTargets.add(aimTarget);
        aimTimer = OPENING_SHOT_AIM_DURATION;
        shotTimer = OPENING_SHOT_INTERVAL;
        lastCountdownSecond = Math.ceil(shotTimer);
        soldier.aimAt(aimTarget.group.position);
        return;
      }
      appearanceShotsRemaining = 0;
    }
    aimTarget = null;
    soldier.hide();
    appearanceShotsRemaining = 0;
    shotTimer = ui.getSettings().interval;
    lastCountdownSecond = Math.ceil(shotTimer);
    return;
  }
  soldier.aimAt(aimTarget.group.position);
  soldier.fire();
  const start = soldier.getMuzzleWorld();
  const target = aimTarget.group.position.clone();
  target.y += 0.02;
  const miss = Math.random() > ui.getSettings().accuracy;
  const bullet = effects.spawnBullet(start, target, miss, aimTarget.name, openingShotsRemaining > 0);
  if (bullet.openingShot) openingBulletsInFlight.add(bullet);
  shots++;
  const isOpeningShot = openingShotsRemaining > 0;
  if (isOpeningShot) {
    openingShotsRemaining--;
    openingShotsFired++;
  } else {
    appearanceShotsRemaining--;
  }
  let nextAppearanceTarget = null;
  if (!isOpeningShot && appearanceShotsRemaining > 0) {
    const survivors = balls.filter((ball) => ball.active && !ball.eliminating && !appearanceTargets.has(ball));
    if (survivors.length > 0) {
      nextAppearanceTarget = survivors[Math.floor(Math.random() * survivors.length)];
      appearanceTargets.add(nextAppearanceTarget);
    } else {
      appearanceShotsRemaining = 0;
    }
  }
  const continueOpeningShots = isOpeningShot && openingShotsRemaining > 0;
  const continueAppearance = nextAppearanceTarget !== null;
  ui.feed.textContent = `Firing on ${aimTarget.name}`;
  playGunshot();
  shotTimer = continueOpeningShots || continueAppearance ? OPENING_SHOT_INTERVAL : ui.getSettings().interval;
  lastCountdownSecond = Math.ceil(shotTimer);
  soldierHideTimer = continueOpeningShots || continueAppearance ? 0 : 0.48;
  ui.updateReloadTimer(shotTimer, ui.getSettings().interval);
  if (continueAppearance) {
    aimTarget = nextAppearanceTarget;
    aimTimer = OPENING_SHOT_AIM_DURATION;
  } else {
    aimTarget = null;
  }
}

function triggerArenaImpact() {
  shake = Math.max(shake, 0.1);
}

function eliminateBall(ball, point, openingShot = false) {
  if (!ball?.active || ball.eliminating || balls.filter((item) => item.active && !item.eliminating).length <= 1) return;
  ball.eliminate();
  hits++;
  eliminated++;
  if (openingShot) openingShotsEliminated++;
  shake = 0.12;
  triggerArenaImpact();
  ui.triggerHitImpact();
  effects.burst(point, 22);
  ui.showElimination(ball);
  if (!openingShot) speakAnnouncement(`${ball.name} eliminated`);
  playTone(220, 0.22, 'sawtooth', 0.06);
  setTimeout(() => playTone(110, 0.22, 'triangle', 0.04), 55);
}

function triggerVictory(winner) {
  if (!winner || victoryStarted) return;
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
  ui.showWinner(winner, { eliminated, elapsed, cycle: completedCycles });
  speakAnnouncement(`${winner.name} wins`);
  nextCycleTimer = NEXT_CYCLE_DELAY;
  lastNextCycleSecond = NEXT_CYCLE_DELAY;
  ui.updateNextCycleCountdown(NEXT_CYCLE_DELAY);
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
  deltaTime = Math.min((now - lastFrame) / 1000, 0.06);
  lastFrame = now;
  const active = state === 'PLAYING';
  const gameSpeed = ui.getSettings().gameSpeed;
  simulationDelta = active ? deltaTime * gameSpeed : deltaTime;
  if (active) {
    elapsed += simulationDelta;
    shotTimer -= simulationDelta;
    if (!aimTarget) {
      ui.updateReloadTimer(shotTimer, ui.getSettings().interval);
      const countdownSecond = Math.ceil(Math.max(0, shotTimer));
      if (countdownSecond < lastCountdownSecond && countdownSecond > 0) {
        lastCountdownSecond = countdownSecond;
        playCountdownTick(countdownSecond);
      }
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

    for (const ball of balls) if (ball.active && !ball.eliminating) ball.nudge(ball.physics.body, elapsed, simulationDelta);
    physics.step(simulationDelta, balls);
    effects.updateBullets(simulationDelta, balls, (ball, point, bullet) => {
      eliminateBall(ball, point, bullet.openingShot);
      resolveOpeningShot(bullet);
    }, (bullet) => {
      resolveOpeningShot(bullet);
      triggerArenaImpact();
      ui.feed.textContent = bullet.miss ? `${bullet.targetName} evaded the shot` : 'Shot missed';
      playTone(180, 0.12, 'triangle', 0.02);
    });
    removeEliminated();
    const survivors = balls.filter((ball) => ball.active && !ball.eliminating);
    ui.updateStats({ remaining: survivors.length, eliminated, elapsed, shots, hits, total: eliminated + survivors.length });
    if (survivors.length === 1 && !aimTarget && effects.bullets.length === 0) triggerVictory(survivors[0]);
  }

  const animationDelta = active ? simulationDelta : deltaTime;
  arena.update(animationDelta, state !== 'PLAYING' && state !== 'VICTORY');
  soldier.update(animationDelta, elapsed, active);
  effects.update(animationDelta);
  if (state === 'VICTORY') {
    nextCycleTimer = Math.max(0, nextCycleTimer - deltaTime);
    const countdownSecond = Math.ceil(nextCycleTimer);
    if (countdownSecond !== lastNextCycleSecond) {
      lastNextCycleSecond = countdownSecond;
      ui.updateNextCycleCountdown(countdownSecond);
      if (countdownSecond > 0) playCountdownTick(countdownSecond);
    }
    if (nextCycleTimer <= 0) {
      playTone(880, 0.14, 'sine', 0.045);
      startBattle();
    } else {
      victoryTime += deltaTime;
      champion?.group.scale.setScalar(THREE.MathUtils.lerp(1, 2.5, Math.min(1, victoryTime / 0.8)));
    }
  }
  camera.lookAt(cameraTarget);
  if (shake > 0) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.z += (Math.random() - 0.5) * shake;
    shake = Math.max(0, shake - deltaTime);
  }
  renderer.render(scene, camera);
}

async function init() {
  try {
    initializeSpeechSynthesis();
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
    soldier.set3D(false);
    placeSoldierAtArenaCenter();
    effects = new Effects(scene, arena.floorGroup);
    effects.set3D(false);
    ui.setReady();
    ui.showLaunch(true);
    ui.setState('MENU');
    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state === 'PLAYING') {
        state = 'PAUSED';
        ui.setState(state);
        updateBackgroundMusic();
      } else if (!document.hidden && state === 'PAUSED') {
        state = 'PLAYING';
        ui.setState(state);
        lastFrame = performance.now();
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
