import { getFlagUrl } from './flags.js';
import { setRandomingEnabled } from './randoming.js';

export function createUI(onAction) {
  const byId = (id) => document.getElementById(id);
  const settingsStorageKey = 'flaggedout.settings.v1';
  const lastWinnerStorageKey = 'flaggedout.lastWinner.v1';
  const musicDatabaseName = 'flaggedout.audio.v1';
  const renderEngineOptions = [...document.querySelectorAll('[data-render-engine]')];
  const gameModeSelection = byId('game-mode-selection');
  const chooseGame1Button = byId('choose-game-1');
  const chooseGame2Button = byId('choose-game-2');
  const chooseGame3Button = byId('choose-game-3');
  const changeGameButton = byId('change-game-button');
  let launchCountdownTimer;
  let settingsVisible = false;
  let settingsTrigger = null;
  let persistAudioDefaultMigration = false;
  const ui = {
    app: byId('app'),
    launch: byId('launch-overlay'), settingsBackdrop: byId('settings-backdrop'),
    launchCountdown: byId('launch-countdown'),
    game2Mode: byId('game-2-mode-input'),
    game3Mode: byId('game-3-mode-input'),
    gear: byId('settings-gear'), hud: byId('hud'), victoryPanel: byId('victory-panel'), winnerConfetti: byId('winner-confetti'),
    count: byId('count-input'), interval: byId('interval-input'), openingShots: byId('opening-shots-input'), appearanceShots: byId('appearance-shots-input'), accuracy: byId('accuracy-input'),
    randomShotMode: byId('random-shot-mode-input'),
    randoming: byId('randoming-input'),
    randomArenaTheme: byId('random-arena-theme-input'),
    ambientEffects: byId('ambient-effects-input'),
    saveMode: byId('save-mode-input'),
    showLastWinner: byId('show-last-winner-input'),
    showAnnouncements: byId('show-announcements-input'),
    announcementVolume: byId('announcement-volume-input'),
    eliminationAnnouncementGap: byId('elimination-announcement-gap-input'),
    timerVolume: byId('timer-volume-input'),
    effectsVolume: byId('effects-volume-input'),
    shotVolume: byId('shot-volume-input'), speed: byId('speed-input'),
    gameViewZoom: byId('game-view-zoom'), gameViewZoomValue: byId('game-view-zoom-value'),
    gameViewPosition: byId('game-view-position'), gameViewPositionValue: byId('game-view-position-value'),
    gameViewReset: byId('game-view-reset'),
    arenaViewZoom: byId('arena-view-zoom'), arenaViewZoomValue: byId('arena-view-zoom-value'),
    arenaViewPosition: byId('arena-view-position'), arenaViewPositionValue: byId('arena-view-position-value'),
    arenaViewReset: byId('arena-view-reset'),
    voiceAnnouncements: byId('voice-announcements-input'),
    dynamicAudio: byId('dynamic-audio-input'),
    randomSoundVariations: byId('random-sound-variations-input'),
    randomVolume: byId('random-volume-input'),
    randomPitch: byId('random-pitch-input'),
    deepVolumeDips: byId('deep-volume-dips-input'),
    antiRepetition: byId('anti-repetition-input'),
    masterVolume: byId('master-volume-input'),
    collisionSounds: byId('collision-sounds-input'),
    audioMonitorStatus: byId('audio-monitor-status'),
    audioLoudnessHistory: byId('audio-loudness-history'),
    audioStatistics: {
      currentRms: byId('audio-stat-current-rms'),
      minimumRms: byId('audio-stat-minimum-rms'),
      maximumRms: byId('audio-stat-maximum-rms'),
      averageRms: byId('audio-stat-average-rms'),
      dynamicRange: byId('audio-stat-dynamic-range'),
      samplePeak: byId('audio-stat-sample-peak'),
      truePeak: byId('audio-stat-true-peak'),
      integratedLufs: byId('audio-stat-integrated-lufs'),
      compressorReduction: byId('audio-stat-compressor-reduction'),
      clippedSamples: byId('audio-stat-clipped-samples'),
      activeSilence: byId('audio-stat-active-silence'),
      sessionDuration: byId('audio-stat-session-duration')
    },
    resetAudioStatistics: byId('reset-audio-statistics'),
    categoryVolumes: Object.fromEntries(['shot', 'collision', 'timer', 'soldier', 'elimination', 'winner']
      .map((category) => [category, byId(`${category}-category-volume-input`)])),
    musicEnabled: byId('music-enabled-input'), musicVolume: byId('music-volume-input'),
    settingsGrid: document.querySelector('.settings-grid'), settingsFooter: document.querySelector('.settings-footer'),
    performanceShow: byId('show-performance-statistics'), performanceClose: byId('close-performance-statistics'),
    performancePanel: byId('performance-statistics-panel'),
    liveBenchmarkStart: byId('start-live-performance-benchmark'),
    benchmarkStart: byId('start-renderer-benchmark'), benchmarkResume: byId('resume-renderer-game'),
    musicFile: byId('music-file-input'), musicFileName: byId('music-file-name'), removeMusicFile: byId('remove-music-file'),
    reload: byId('shot-reload'), reloadLabel: byId('shot-reload-label'),
    reloadTime: byId('shot-reload-time'), reloadProgress: byId('shot-reload-progress'),
    settingsCta: byId('settings-cta'),
    sound: byId('sound-button'), status: byId('status-label'), toast: byId('toast'),
    countryTotal: byId('country-total-stat'), remaining: byId('remaining-stat'),
    eliminationAlert: byId('elimination-alert'), eliminationName: byId('elimination-name'),
    feed: byId('feed-text'), feedFlag: byId('feed-flag'),
    eliminatedFlags: byId('eliminated-flags'), eliminatedTotal: byId('eliminated-total'),
    eliminationTarget: byId('elimination-target'), eliminationProgress: byId('elimination-progress-bar'),
    winnerName: byId('winner-name'), winnerFlag: byId('winner-flag'),
    finalEliminations: byId('final-eliminations'), finalTime: byId('final-time'),
    cycleLabel: byId('cycle-label'), nextCycleCountdown: byId('next-cycle-countdown'),
    saveModeNotice: byId('save-mode-notice'),
    lastWinnerAlert: byId('last-winner-alert'), lastWinnerMarquee: document.querySelector('.last-winner-marquee'),
    lastWinnerFlag: byId('last-winner-flag'),
    lastWinnerName: byId('last-winner-name')
  };
  let soundEnabled = true;
  let backgroundMusicFile = null;
  let performanceStatsVisible = false;
  let renderingEnginePreference = 'webgl';
  let reloadTimerHue = null;
  let nextCycleCountdownHue = null;
  let saveModeNoticeTimer = null;
  let saveModeNoticeCountry = '';
  let rmsHistory = [];
  function chooseDifferentHue(previousHue) {
    const hue = Math.random() * 360;
    if (previousHue === null) return hue;
    const difference = Math.abs(hue - previousHue);
    return Math.min(difference, 360 - difference) < 35 ? (hue + 180) % 360 : hue;
  }
  const winnerThemes = [
    'cyber', 'gold', 'inferno', 'ice', 'royal', 'arcade', 'military', 'emerald', 'cosmic', 'monochrome',
    'solar', 'ocean', 'copper', 'prism', 'obsidian'
  ];
  let lastWinnerPopupTheme = null;
  let lastWinnerAlertTheme = null;
  function getRandomWinnerTheme(previousTheme) {
    const choices = winnerThemes.filter((theme) => theme !== previousTheme);
    return choices[Math.floor(Math.random() * choices.length)];
  }
  try {
    const savedSettings = JSON.parse(localStorage.getItem(settingsStorageKey) || 'null');
    if (savedSettings && typeof savedSettings === 'object' && !Array.isArray(savedSettings)) {
      const inputs = {
        count: ui.count,
        interval: ui.interval,
        openingShots: ui.openingShots,
        appearanceShots: ui.appearanceShots,
        accuracy: ui.accuracy,
        gameSpeed: ui.speed,
        gameViewZoom: ui.gameViewZoom,
        gameViewPosition: ui.gameViewPosition,
        arenaViewZoom: ui.arenaViewZoom,
        arenaViewPosition: ui.arenaViewPosition
      };
      for (const [key, input] of Object.entries(inputs)) {
        const value = savedSettings[key];
        if (typeof value === 'number' && Number.isFinite(value)) {
          input.value = String(Math.min(Number(input.max), Math.max(Number(input.min), value)));
        }
      }
      if (savedSettings.audioProfile >= 3) {
        const audioInputs = {
          shotVolume: ui.shotVolume,
          musicVolume: ui.musicVolume
        };
        for (const [key, input] of Object.entries(audioInputs)) {
          const value = savedSettings[key];
          if (typeof value === 'number' && Number.isFinite(value)) {
            input.value = String(Math.min(Number(input.max), Math.max(Number(input.min), value)));
          }
        }
        if (savedSettings.audioProfile < 5 && savedSettings.musicVolume === 50) {
          ui.musicVolume.value = '35';
          persistAudioDefaultMigration = true;
        }
        const legacyVolume = savedSettings.volume;
        const announcementVolume = savedSettings.announcementVolume ?? legacyVolume;
        if (typeof announcementVolume === 'number' && Number.isFinite(announcementVolume)) {
          ui.announcementVolume.value = String(Math.min(100, Math.max(0, announcementVolume)));
        }
        for (const input of [ui.timerVolume, ui.effectsVolume]) {
          const value = savedSettings[input === ui.timerVolume ? 'timerVolume' : 'effectsVolume'];
          const migratedValue = typeof value === 'number' && Number.isFinite(value) ? value : legacyVolume;
          if (typeof migratedValue === 'number' && Number.isFinite(migratedValue)) {
            input.value = String(Math.min(100, Math.max(0, migratedValue)));
          }
        }
      }
      if (typeof savedSettings.voiceAnnouncements === 'boolean') {
        ui.voiceAnnouncements.checked = savedSettings.voiceAnnouncements;
      }
      for (const [key, input] of Object.entries({
        dynamicAudio: ui.dynamicAudio,
        randomSoundVariations: ui.randomSoundVariations,
        randomVolume: ui.randomVolume,
        randomPitch: ui.randomPitch,
        deepVolumeDips: ui.deepVolumeDips,
        antiRepetition: ui.antiRepetition,
        collisionSounds: ui.collisionSounds
      })) {
        if (typeof savedSettings[key] === 'boolean') input.checked = savedSettings[key];
      }
      for (const [category, input] of Object.entries(ui.categoryVolumes)) {
        const value = savedSettings[`${category}CategoryVolume`];
        if (typeof value === 'number' && Number.isFinite(value)) {
          input.value = String(Math.min(100, Math.max(0, value)));
        }
      }
      if (typeof savedSettings.masterVolume === 'number' && Number.isFinite(savedSettings.masterVolume)) {
        ui.masterVolume.value = String(Math.min(100, Math.max(0, savedSettings.masterVolume)));
      }
      if (typeof savedSettings.eliminationAnnouncementGap === 'boolean') {
        ui.eliminationAnnouncementGap.checked = savedSettings.eliminationAnnouncementGap;
      }
      if (typeof savedSettings.randomShotMode === 'boolean') ui.randomShotMode.checked = savedSettings.randomShotMode;
      if (typeof savedSettings.randoming === 'boolean') ui.randoming.checked = savedSettings.randoming;
      if (typeof savedSettings.randomArenaTheme === 'boolean') ui.randomArenaTheme.checked = savedSettings.randomArenaTheme;
      if (typeof savedSettings.ambientEffects === 'boolean') ui.ambientEffects.checked = savedSettings.ambientEffects;
      if (typeof savedSettings.saveMode === 'boolean') ui.saveMode.checked = savedSettings.saveMode;
      if (typeof savedSettings.showLastWinner === 'boolean') ui.showLastWinner.checked = savedSettings.showLastWinner;
      if (typeof savedSettings.showAnnouncements === 'boolean') {
        ui.showAnnouncements.checked = savedSettings.showAnnouncements;
      }
      if (typeof savedSettings.backgroundMusic === 'boolean') ui.musicEnabled.checked = savedSettings.backgroundMusic;
      if (typeof savedSettings.soundEnabled === 'boolean') soundEnabled = savedSettings.soundEnabled;
      if (['game1', 'game2', 'game3'].includes(savedSettings.gameMode)) {
        ui.game2Mode.checked = savedSettings.gameMode === 'game2';
        ui.game3Mode.checked = savedSettings.gameMode === 'game3';
      } else if (savedSettings.game3Mode === true) {
        ui.game2Mode.checked = false;
        ui.game3Mode.checked = true;
      } else if (typeof savedSettings.game2Mode === 'boolean') {
        ui.game2Mode.checked = savedSettings.game2Mode;
        ui.game3Mode.checked = false;
      }
      if (savedSettings.renderingEngine === 'canvas2d') renderingEnginePreference = 'canvas2d';
    }
  } catch (error) {
    console.error('Could not load saved game settings.', error);
  }
  function applyGameMode() {
    ui.gameMode = ui.game3Mode.checked ? 'game3' : ui.game2Mode.checked ? 'game2' : 'game1';
    ui.app.dataset.gameMode = ui.gameMode;
  }
  function showGameModeSelection(open) {
    if (open && !ui.settingsBackdrop.classList.contains('hidden')) showSettings(false);
    if (!open && gameModeSelection.contains(document.activeElement)) document.activeElement.blur();
    gameModeSelection.classList.toggle('hidden', !open);
    gameModeSelection.setAttribute('aria-hidden', String(!open));
    if (open) chooseGame1Button.focus();
  }
  function selectGameMode(gameMode) {
    const gameWasStarted = ui.app.classList.contains('started');
    clearInterval(launchCountdownTimer);
    ui.game2Mode.checked = gameMode === 'game2';
    ui.game3Mode.checked = gameMode === 'game3';
    applyGameMode();
    saveSettings();
    showGameModeSelection(false);
    onAction('game-mode-selected', gameMode);
    if (gameWasStarted) onAction('start-selected-game');
    else showSettings(true);
    if (gameWasStarted) {
      const focusTarget = window.getComputedStyle(ui.gear).display !== 'none'
        ? ui.gear
        : ui.settingsCta;
      focusTarget.focus();
    }
  }
  applyGameMode();
  setRandomingEnabled(ui.randoming.checked);
  for (const input of renderEngineOptions) input.checked = input.value === renderingEnginePreference;

  function saveSettings() {
    try {
      localStorage.setItem(settingsStorageKey, JSON.stringify({
        count: Number(ui.count.value),
        interval: Number(ui.interval.value),
        openingShots: Number(ui.openingShots.value),
        appearanceShots: Number(ui.appearanceShots.value),
        accuracy: Number(ui.accuracy.value),
        volume: Number(ui.announcementVolume.value),
        timerVolume: Number(ui.timerVolume.value),
        effectsVolume: Number(ui.effectsVolume.value),
        shotVolume: Number(ui.shotVolume.value),
        voiceAnnouncements: ui.voiceAnnouncements.checked,
        dynamicAudio: ui.dynamicAudio.checked,
        randomSoundVariations: ui.randomSoundVariations.checked,
        randomVolume: ui.randomVolume.checked,
        randomPitch: ui.randomPitch.checked,
        deepVolumeDips: ui.deepVolumeDips.checked,
        antiRepetition: ui.antiRepetition.checked,
        masterVolume: Number(ui.masterVolume.value),
        collisionSounds: ui.collisionSounds.checked,
        ...Object.fromEntries(Object.entries(ui.categoryVolumes)
          .map(([category, input]) => [`${category}CategoryVolume`, Number(input.value)])),
        eliminationAnnouncementGap: ui.eliminationAnnouncementGap.checked,
        randomShotMode: ui.randomShotMode.checked,
        randoming: ui.randoming.checked,
        randomArenaTheme: ui.randomArenaTheme.checked,
        ambientEffects: ui.ambientEffects.checked,
        saveMode: ui.saveMode.checked,
        showLastWinner: ui.showLastWinner.checked,
        showAnnouncements: ui.showAnnouncements.checked,
        backgroundMusic: ui.musicEnabled.checked,
        musicVolume: Number(ui.musicVolume.value),
        gameSpeed: Number(ui.speed.value),
        gameViewZoom: Number(ui.gameViewZoom.value),
        gameViewPosition: Number(ui.gameViewPosition.value),
        arenaViewZoom: Number(ui.arenaViewZoom.value),
        arenaViewPosition: Number(ui.arenaViewPosition.value),
        audioProfile: 5,
        soundEnabled,
        renderingEngine: renderingEnginePreference,
        gameMode: ui.gameMode,
        game2Mode: ui.gameMode === 'game2',
        game3Mode: ui.gameMode === 'game3'
      }));
    } catch (error) {
      console.error('Could not save game settings to this browser.', error);
      showToast('Settings could not be saved in this browser.');
    }
  }

  if (persistAudioDefaultMigration) saveSettings();

  function openMusicDatabase() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('This browser does not support local audio storage.'));
        return;
      }
      const request = indexedDB.open(musicDatabaseName, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('tracks')) request.result.createObjectStore('tracks');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open local audio storage.'));
    });
  }

  async function saveMusicFile(file) {
    const database = await openMusicDatabase();
    try {
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('tracks', 'readwrite');
        transaction.objectStore('tracks').put({ blob: file, name: file.name }, 'background');
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error('Could not save the audio file.'));
        transaction.onabort = () => reject(transaction.error || new Error('Audio file storage was cancelled.'));
      });
    } finally {
      database.close();
    }
  }

  async function deleteMusicFile() {
    const database = await openMusicDatabase();
    try {
      await new Promise((resolve, reject) => {
        const transaction = database.transaction('tracks', 'readwrite');
        transaction.objectStore('tracks').delete('background');
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error || new Error('Could not remove the audio file.'));
        transaction.onabort = () => reject(transaction.error || new Error('Audio file removal was cancelled.'));
      });
    } finally {
      database.close();
    }
  }

  async function loadMusicFile() {
    const database = await openMusicDatabase();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('tracks', 'readonly');
        const request = transaction.objectStore('tracks').get('background');
        request.onsuccess = () => {
          const savedTrack = request.result;
          if (savedTrack?.blob instanceof Blob && typeof savedTrack.name === 'string') {
            backgroundMusicFile = { blob: savedTrack.blob, name: savedTrack.name };
            updateMusicFileName();
          }
          resolve(backgroundMusicFile);
        };
        request.onerror = () => reject(request.error || new Error('Could not restore the saved audio file.'));
      });
    } finally {
      database.close();
    }
  }

  function updateMusicFileName() {
    ui.musicFileName.textContent = backgroundMusicFile?.name || 'Keep Climbing - The Soundings (default)';
    ui.removeMusicFile.classList.toggle('hidden', !backgroundMusicFile);
  }

  const playButton = byId('play-button');
  playButton.addEventListener('click', () => {
    clearInterval(launchCountdownTimer);
    onAction('start');
  });
  chooseGame1Button.addEventListener('click', () => selectGameMode('game1'));
  chooseGame2Button.addEventListener('click', () => selectGameMode('game2'));
  chooseGame3Button.addEventListener('click', () => selectGameMode('game3'));
  changeGameButton.addEventListener('click', () => showGameModeSelection(true));
  byId('start-selected-game').addEventListener('click', () => {
    showSettings(false);
    onAction('start-selected-game');
  });
  ui.gear.addEventListener('click', () => {
    settingsTrigger = ui.gear;
    showSettings(true);
    if (ui.gameMode !== 'game1' && soundEnabled) onAction('game2-audio-unlock');
  });
  ui.settingsCta.addEventListener('click', () => {
    settingsTrigger = ui.settingsCta;
    showSettings(true);
  });
  byId('close-settings-button').addEventListener('click', () => showSettings(false));
  ui.performanceShow.addEventListener('click', () => setPerformanceStatsVisible(true));
  ui.performanceClose.addEventListener('click', () => setPerformanceStatsVisible(false));
  ui.benchmarkStart.addEventListener('click', () => onAction('benchmark-start'));
  ui.benchmarkResume.addEventListener('click', () => onAction('benchmark-resume'));
  ui.liveBenchmarkStart.addEventListener('click', () => onAction('live-benchmark-start'));
  for (const input of renderEngineOptions) {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      renderingEnginePreference = input.value;
      saveSettings();
      onAction('render-engine', renderingEnginePreference);
    });
  }
  ui.settingsBackdrop.addEventListener('click', (event) => {
    if (event.target === ui.settingsBackdrop) showSettings(false);
  });
  ui.sound.addEventListener('click', () => onAction('sound'));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !ui.settingsBackdrop.classList.contains('hidden')) {
      if (performanceStatsVisible) setPerformanceStatsVisible(false);
      else showSettings(false);
    }
  });

  const settingsInputs = [
    ui.count, ui.interval, ui.openingShots, ui.appearanceShots, ui.accuracy,
    ui.announcementVolume, ui.timerVolume, ui.effectsVolume, ui.shotVolume, ui.musicVolume, ui.speed
  ];
  for (const input of settingsInputs) input.addEventListener('input', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  for (const input of [ui.gameViewZoom, ui.gameViewPosition]) input.addEventListener('input', () => {
    updateSettingLabels();
    saveSettings();
    onAction('game-view-change');
  });
  for (const input of [ui.arenaViewZoom, ui.arenaViewPosition]) input.addEventListener('input', () => {
    updateSettingLabels();
    saveSettings();
    onAction('arena-view-change');
  });
  ui.gameViewReset.addEventListener('click', () => {
    ui.gameViewZoom.value = '100';
    ui.gameViewPosition.value = '0';
    updateSettingLabels();
    saveSettings();
    onAction('game-view-change');
  });
  ui.arenaViewReset.addEventListener('click', () => {
    ui.arenaViewZoom.value = '100';
    ui.arenaViewPosition.value = '0';
    updateSettingLabels();
    saveSettings();
    onAction('arena-view-change');
  });
  ui.musicEnabled.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.voiceAnnouncements.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  for (const input of [
    ui.dynamicAudio, ui.randomSoundVariations, ui.randomVolume, ui.randomPitch,
    ui.deepVolumeDips, ui.antiRepetition, ui.collisionSounds
  ]) {
    input.addEventListener('change', () => {
      updateSettingLabels();
      saveSettings();
      onAction('settings-change');
    });
  }
  for (const input of [ui.masterVolume, ...Object.values(ui.categoryVolumes)]) {
    input.addEventListener('input', () => {
      updateSettingLabels();
      saveSettings();
      onAction('settings-change');
    });
  }
  byId('reset-advanced-audio').addEventListener('click', () => {
    ui.dynamicAudio.checked = true;
    ui.randomSoundVariations.checked = true;
    ui.randomVolume.checked = true;
    ui.randomPitch.checked = true;
    ui.deepVolumeDips.checked = true;
    ui.antiRepetition.checked = true;
    ui.collisionSounds.checked = true;
    ui.masterVolume.value = '100';
    for (const input of Object.values(ui.categoryVolumes)) input.value = '100';
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.eliminationAnnouncementGap.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.resetAudioStatistics.addEventListener('click', () => onAction('reset-audio-statistics'));
  ui.randomShotMode.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.randoming.addEventListener('change', () => {
    setRandomingEnabled(ui.randoming.checked);
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.randomArenaTheme.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.ambientEffects.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.saveMode.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('settings-change');
  });
  ui.showLastWinner.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('last-winner-setting', ui.showLastWinner.checked);
  });
  ui.showAnnouncements.addEventListener('change', () => {
    updateSettingLabels();
    saveSettings();
    onAction('show-announcements-setting', ui.showAnnouncements.checked);
  });
  ui.musicFile.addEventListener('change', async () => {
    const file = ui.musicFile.files?.[0];
    if (!file) return;
    if (file.type && !file.type.startsWith('audio/')) {
      showToast('Choose a valid audio file.');
      ui.musicFile.value = '';
      return;
    }
    backgroundMusicFile = { blob: file, name: file.name };
    updateMusicFileName();
    onAction('background-music-selected');
    try {
      await saveMusicFile(file);
    } catch (error) {
      console.error('Could not save the background music file.', error);
      showToast('The music is selected for this session, but could not be saved in this browser.');
    } finally {
      ui.musicFile.value = '';
    }
  });
  ui.removeMusicFile.addEventListener('click', async () => {
    try {
      await deleteMusicFile();
      backgroundMusicFile = null;
      updateMusicFileName();
      onAction('settings-change');
    } catch (error) {
      console.error('Could not remove the background music file.', error);
      showToast(error.message || 'The audio file could not be removed.');
    }
  });
  let toastTimer;
  let eliminationTimer;
  let lastWinnerAlertTimer = null;
  let lastWinnerMotionFrame = null;
  let lastWinnerAvailable = false;
  let lastWinnerAlertsRequested = false;
  try {
    const savedWinner = JSON.parse(localStorage.getItem(lastWinnerStorageKey) || 'null');
    if (savedWinner && typeof savedWinner === 'object' && !Array.isArray(savedWinner)
      && typeof savedWinner.name === 'string' && savedWinner.name.trim()
      && typeof savedWinner.code === 'string' && /^[A-Z]{2}$/.test(savedWinner.code)) {
      ui.lastWinnerName.textContent = savedWinner.name.toUpperCase();
      ui.lastWinnerFlag.style.backgroundImage = `url(${getFlagUrl(savedWinner.code)})`;
      lastWinnerAvailable = true;
    }
  } catch (error) {
    console.error('Could not restore the previous cycle winner.', error);
  }
  function updateSettingLabels() {
    byId('count-value').textContent = ui.count.value;
    byId('interval-value').textContent = `${Number(ui.interval.value).toFixed(1)}s`;
    byId('opening-shots-value').textContent = ui.openingShots.value;
    byId('appearance-shots-value').textContent = ui.appearanceShots.value;
    byId('accuracy-value').textContent = `${ui.accuracy.value}%`;
    byId('announcement-volume-value').textContent = `${ui.announcementVolume.value}%`;
    byId('elimination-announcement-gap-value').textContent = ui.eliminationAnnouncementGap.checked ? 'ON' : 'OFF';
    byId('timer-volume-value').textContent = `${ui.timerVolume.value}%`;
    byId('effects-volume-value').textContent = `${ui.effectsVolume.value}%`;
    byId('shot-volume-value').textContent = `${ui.shotVolume.value}%`;
    byId('voice-announcements-value').textContent = ui.voiceAnnouncements.checked ? 'ON' : 'OFF';
    for (const [id, input] of [
      ['dynamic-audio-value', ui.dynamicAudio],
      ['random-sound-variations-value', ui.randomSoundVariations],
      ['random-volume-value', ui.randomVolume],
      ['random-pitch-value', ui.randomPitch],
      ['deep-volume-dips-value', ui.deepVolumeDips],
      ['anti-repetition-value', ui.antiRepetition]
    ]) byId(id).textContent = input.checked ? 'ON' : 'OFF';
    byId('collision-sounds-value').textContent = ui.collisionSounds.checked ? 'ON' : 'OFF';
    byId('master-volume-value').textContent = `${ui.masterVolume.value}%`;
    for (const [category, input] of Object.entries(ui.categoryVolumes)) {
      byId(`${category}-category-volume-value`).textContent = `${input.value}%`;
    }
    byId('random-shot-mode-value').textContent = ui.randomShotMode.checked ? 'ON' : 'OFF';
    byId('randoming-value').textContent = ui.randoming.checked ? 'ON' : 'OFF';
    byId('random-arena-theme-value').textContent = ui.randomArenaTheme.checked ? 'ON' : 'OFF';
    byId('ambient-effects-value').textContent = ui.ambientEffects.checked ? 'ON' : 'OFF';
    byId('save-mode-value').textContent = ui.saveMode.checked ? 'ON' : 'OFF';
    byId('show-last-winner-value').textContent = ui.showLastWinner.checked ? 'ON' : 'OFF';
    byId('show-announcements-value').textContent = ui.showAnnouncements.checked ? 'ON' : 'OFF';
    byId('music-enabled-value').textContent = ui.musicEnabled.checked ? 'ON' : 'OFF';
    byId('music-volume-value').textContent = `${ui.musicVolume.value}%`;
    byId('speed-value').textContent = `${Number(ui.speed.value).toFixed(1)}×`;
    ui.gameViewZoomValue.textContent = `${ui.gameViewZoom.value}%`;
    const gameViewPosition = Number(ui.gameViewPosition.value);
    ui.gameViewPositionValue.textContent = gameViewPosition === 0
      ? 'CENTER'
      : `${gameViewPosition > 0 ? 'UP' : 'DOWN'} ${Math.abs(gameViewPosition)}%`;
    ui.arenaViewZoomValue.textContent = `${ui.arenaViewZoom.value}%`;
    const arenaViewPosition = Number(ui.arenaViewPosition.value);
    ui.arenaViewPositionValue.textContent = arenaViewPosition === 0
      ? 'CENTER'
      : `${arenaViewPosition > 0 ? 'UP' : 'DOWN'} ${Math.abs(arenaViewPosition)}%`;
  }
  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.add('hidden'), 5000);
  }
  function showSettings(open) {
    if (!open && performanceStatsVisible) setPerformanceStatsVisible(false);
    settingsVisible = open;
    byId('settings-description').textContent = ui.app.classList.contains('started')
      ? 'Changes apply to the ongoing battle.'
      : 'Choose settings for the selected game.';
    if (open) pauseLastWinnerAlerts();
    else resumeLastWinnerAlerts();
    ui.settingsBackdrop.classList.toggle('hidden', !open);
    ui.settingsBackdrop.setAttribute('aria-hidden', String(!open));
    ui.gear.setAttribute('aria-expanded', String(open && settingsTrigger === ui.gear));
    ui.settingsCta.setAttribute('aria-expanded', String(open && settingsTrigger === ui.settingsCta));
    if (open) {
      const startLabel = ui.app.classList.contains('started')
        ? 'RESTART SELECTED GAME'
        : 'START SELECTED GAME';
      byId('start-selected-game').querySelector('span').textContent = startLabel;
      byId('close-settings-button').focus();
    } else {
      const activeElement = document.activeElement;
      if (ui.settingsBackdrop.contains(activeElement)) activeElement.blur();
      const focusTarget = settingsTrigger
        || (window.getComputedStyle(ui.gear).display !== 'none' ? ui.gear : ui.settingsCta);
      if (focusTarget && window.getComputedStyle(focusTarget).display !== 'none') focusTarget.focus();
    }
  }
  function setPerformanceStatsVisible(visible) {
    if (performanceStatsVisible === visible) return;
    performanceStatsVisible = visible;
    ui.settingsGrid.classList.toggle('hidden', visible);
    ui.settingsFooter.classList.toggle('hidden', visible);
    ui.performancePanel.classList.toggle('hidden', !visible);
    ui.performancePanel.setAttribute('aria-hidden', String(!visible));
    onAction('performance-stats', visible);
    if (visible) ui.performanceClose.focus();
    else if (!ui.settingsBackdrop.classList.contains('hidden')) ui.performanceShow.focus();
  }
  function updatePerformanceStatistics(stats) {
    byId('performance-current-fps').textContent = stats.currentFps;
    byId('performance-average-fps').textContent = stats.averageFps;
    byId('performance-frame-time').textContent = stats.frameTime;
    byId('performance-low-fps').textContent = stats.lowFps;
    byId('performance-callback-interval').textContent = stats.callbackInterval;
    byId('performance-update-time').textContent = stats.updateTime;
    byId('performance-physics-time').textContent = stats.physicsTime;
    byId('performance-hud-time').textContent = stats.hudTime;
    byId('performance-settings-fps').textContent = stats.settingsFps;
    byId('performance-settings-frame-time').textContent = stats.settingsFrameTime;
    byId('performance-statistics-fps').textContent = stats.statisticsFps;
    byId('performance-statistics-frame-time').textContent = stats.statisticsFrameTime;
    byId('performance-render-time').textContent = stats.renderTime;
    byId('performance-render-time-label').textContent = stats.renderTimeLabel;
    byId('performance-canvas-resolution').textContent = stats.canvasResolution;
    byId('performance-device-pixel-ratio').textContent = stats.devicePixelRatio;
    byId('performance-render-mode').textContent = stats.renderMode;
    byId('performance-draw-calls').textContent = stats.drawCalls;
    byId('performance-draw-calls-label').textContent = stats.drawCallsLabel;
    byId('performance-triangles').textContent = stats.triangles;
    byId('renderer-benchmark-status').textContent = stats.benchmarkStatus;
    byId('live-performance-benchmark-status').textContent = stats.liveBenchmarkStatus;
    byId('benchmark-webgl-result').textContent = stats.webglBenchmarkResult;
    byId('benchmark-canvas2d-result').textContent = stats.canvas2DBenchmarkResult;
    updatePerformanceSampleStatus(stats.sampleStatus);
    setPerformanceSampleStatus('performance-settings-sample-status', stats.settingsSampleStatus);
    setPerformanceSampleStatus('performance-statistics-sample-status', stats.statisticsSampleStatus);
  }
  function updatePerformanceSampleStatus(sampleStatusText) {
    setPerformanceSampleStatus('performance-sample-status', sampleStatusText);
  }
  function setPerformanceSampleStatus(id, sampleStatusText) {
    const sampleStatus = byId(id);
    sampleStatus.textContent = sampleStatusText;
    sampleStatus.dataset.state = sampleStatusText.startsWith('LIVE')
      ? 'live'
      : sampleStatusText.startsWith('STALE')
        ? 'stale'
        : 'waiting';
  }
  function showLaunch(open) {
    if (!open) clearInterval(launchCountdownTimer);
    ui.launch.classList.toggle('hidden', !open);
    ui.launch.setAttribute('aria-hidden', String(!open));
    ui.app.classList.toggle('started', !open);
  }
  function startLaunchCountdown() {
    let secondsRemaining = 5;
    ui.launchCountdown.textContent = `GAME STARTS IN ${secondsRemaining} SECONDS`;
    launchCountdownTimer = setInterval(() => {
      secondsRemaining -= 1;
      if (secondsRemaining === 0) {
        clearInterval(launchCountdownTimer);
        ui.launchCountdown.textContent = 'STARTING GAME…';
        onAction('start');
        return;
      }
      ui.launchCountdown.textContent = `GAME STARTS IN ${secondsRemaining} SECONDS`;
    }, 1000);
  }
  function setState(state) {
    ui.victoryPanel.classList.toggle('hidden', state !== 'VICTORY');
    if (state !== 'VICTORY') {
      ui.winnerConfetti.classList.remove('active');
      onAction('winner-popup-closed');
    }
    const labels = { MENU: 'SYSTEM READY', STARTING: 'INITIALIZING', PLAYING: 'LIVE BATTLE', PAUSED: 'BATTLE PAUSED', VICTORY: 'BATTLE COMPLETE' };
    ui.status.textContent = labels[state] || 'SYSTEM READY';
  }
  function updateStats(stats) {
    ui.remaining.textContent = String(stats.remaining).padStart(2, '0');
    ui.countryTotal.textContent = String(stats.total).padStart(2, '0');
    updateEliminationProgress(stats.eliminated, stats.total);
  }
  function updateCycle(cycle = null, status = 'LIVE') {
    ui.cycleLabel.textContent = cycle === null ? 'LIVE BATTLE' : `CYCLE ${cycle}  •  ${status}`;
  }
  function updateReloadTimer(remaining, duration, mode = 'reloading') {
    const safeDuration = Math.max(0, duration);
    const progress = safeDuration > 0 ? Math.min(1, Math.max(0, 1 - remaining / safeDuration)) : 1;
    const hidden = mode === 'hidden';
    const label = mode === 'deploying' ? 'FIRE' : 'RELOAD';
    const time = mode === 'deploying' ? 'GO' : String(Math.ceil(Math.max(0, remaining)));
    const progressValue = `${progress * 100}%`;
    if (ui.reloadTime.textContent !== time || ui.reload.dataset.mode !== mode) {
      reloadTimerHue = chooseDifferentHue(reloadTimerHue);
      ui.reload.style.setProperty('--reload-hue', reloadTimerHue.toFixed(1));
    }
    if (ui.reload.classList.contains('hidden') !== hidden) ui.reload.classList.toggle('hidden', hidden);
    if (ui.reload.dataset.mode !== mode) ui.reload.dataset.mode = mode;
    if (ui.reloadLabel.textContent !== label) ui.reloadLabel.textContent = label;
    if (ui.reloadTime.textContent !== time) ui.reloadTime.textContent = time;
    if (ui.reload.style.getPropertyValue('--reload-progress') !== progressValue) {
      ui.reload.style.setProperty('--reload-progress', progressValue);
    }
  }
  function triggerHitImpact() {
    for (const element of [ui.reload, byId('elimination-board')]) {
      element.classList.remove('hit-impact');
      void element.offsetWidth;
      element.classList.add('hit-impact');
      element.addEventListener('animationend', () => element.classList.remove('hit-impact'), { once: true });
    }
    for (const element of [ui.countryTotal.parentElement, ui.remaining.parentElement]) {
      element.classList.remove('stats-bounce');
      void element.offsetWidth;
      element.classList.add('stats-bounce');
      element.addEventListener('animationend', () => element.classList.remove('stats-bounce'), { once: true });
    }
  }
  function triggerGoImpact() {
    ui.reload.classList.remove('hit-impact');
    void ui.reload.offsetWidth;
    ui.reload.classList.add('hit-impact');
    ui.reload.addEventListener('animationend', () => ui.reload.classList.remove('hit-impact'), { once: true });
  }
  function updateEliminationProgress(count, total) {
    ui.eliminatedTotal.textContent = String(count).padStart(2, '0');
    ui.eliminationTarget.textContent = String(total).padStart(2, '0');
    ui.eliminationProgress.style.width = `${total ? Math.min(100, count / total * 100) : 0}%`;
  }
  function resetEliminations(total) {
    ui.eliminatedFlags.replaceChildren();
    ui.feedFlag.style.backgroundImage = '';
    ui.feedFlag.classList.remove('visible');
    ui.eliminationAlert.classList.remove('visible');
    clearTimeout(eliminationTimer);
    updateEliminationProgress(0, total);
  }
  function hideLastWinnerAlert() {
    ui.lastWinnerAlert.classList.remove('visible');
    ui.lastWinnerAlert.classList.remove('powering-off');
    ui.lastWinnerAlert.setAttribute('aria-hidden', 'true');
    if (lastWinnerMotionFrame !== null) cancelAnimationFrame(lastWinnerMotionFrame);
    lastWinnerMotionFrame = null;
    ui.lastWinnerMarquee.style.transform = '';
  }
  function pauseLastWinnerAlerts() {
    if (lastWinnerAlertTimer !== null) clearTimeout(lastWinnerAlertTimer);
    lastWinnerAlertTimer = null;
    hideLastWinnerAlert();
  }
  function startLastWinnerMotion() {
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const card = ui.lastWinnerMarquee.querySelector('.last-winner-card');
    const { width, height } = card.getBoundingClientRect();
    const rotation = 9 * Math.PI / 180;
    const rotatedWidth = width * Math.cos(rotation) + height * Math.sin(rotation);
    const rotatedHeight = width * Math.sin(rotation) + height * Math.cos(rotation);
    const margin = 18;
    const minX = margin + (rotatedWidth - width) / 2;
    const minY = margin + (rotatedHeight - height) / 2;
    const maxX = Math.max(minX, ui.lastWinnerAlert.clientWidth - margin - (rotatedWidth + width) / 2);
    const maxY = Math.max(minY, ui.lastWinnerAlert.clientHeight - margin - (rotatedHeight + height) / 2);
    let x = minX + Math.random() * (maxX - minX);
    let y = minY + Math.random() * (maxY - minY);
    const angle = Math.random() * Math.PI * 2;
    const speed = reducedMotion ? 12 + Math.random() * 6 : 34 + Math.random() * 18;
    let velocityX = Math.cos(angle) * speed;
    let velocityY = Math.sin(angle) * speed;
    let previousTime = null;
    const move = (time) => {
      if (previousTime !== null) {
        const delta = Math.min((time - previousTime) / 1000, 0.05);
        x += velocityX * delta;
        y += velocityY * delta;
        let bounced = false;
        if (x <= minX || x >= maxX) {
          x = Math.min(maxX, Math.max(minX, x));
          velocityX *= -1;
          bounced = true;
        }
        if (y <= minY || y >= maxY) {
          y = Math.min(maxY, Math.max(minY, y));
          velocityY *= -1;
          bounced = true;
        }
        if (bounced) onAction('last-winner-alert-bounce');
      }
      previousTime = time;
      ui.lastWinnerMarquee.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      lastWinnerMotionFrame = requestAnimationFrame(move);
    };
    lastWinnerMotionFrame = requestAnimationFrame(move);
  }
  function scheduleLastWinnerAlert() {
    if (!ui.showLastWinner.checked || !lastWinnerAlertsRequested || !lastWinnerAvailable || settingsVisible || document.hidden) return;
    lastWinnerAlertTimer = setTimeout(() => {
      lastWinnerAlertTimer = null;
      if (!ui.showLastWinner.checked || !lastWinnerAlertsRequested || settingsVisible || document.hidden) return;
      ui.lastWinnerAlert.dataset.theme = getRandomWinnerTheme(lastWinnerAlertTheme);
      lastWinnerAlertTheme = ui.lastWinnerAlert.dataset.theme;
      startLastWinnerMotion();
      ui.lastWinnerAlert.classList.add('visible');
      ui.lastWinnerAlert.setAttribute('aria-hidden', 'false');
      onAction('last-winner-alert');
      lastWinnerAlertTimer = setTimeout(() => {
        lastWinnerAlertTimer = null;
        ui.lastWinnerAlert.classList.add('powering-off');
        ui.lastWinnerAlert.setAttribute('aria-hidden', 'true');
        onAction('last-winner-alert-hide');
        lastWinnerAlertTimer = setTimeout(() => {
          lastWinnerAlertTimer = null;
          hideLastWinnerAlert();
          scheduleLastWinnerAlert();
        }, 280);
      }, 4000 + Math.random() * 3000);
    }, 3000 + Math.random() * 7000);
  }
  function startLastWinnerAlerts() {
    if (!ui.showLastWinner.checked) {
      stopLastWinnerAlerts();
      return;
    }
    lastWinnerAlertsRequested = true;
    pauseLastWinnerAlerts();
    scheduleLastWinnerAlert();
  }
  function stopLastWinnerAlerts() {
    lastWinnerAlertsRequested = false;
    pauseLastWinnerAlerts();
  }
  function resumeLastWinnerAlerts() {
    if (lastWinnerAlertsRequested) {
      pauseLastWinnerAlerts();
      scheduleLastWinnerAlert();
    }
  }
  function setLastWinner(winner) {
    ui.lastWinnerName.textContent = winner.name.toUpperCase();
    ui.lastWinnerFlag.style.backgroundImage = `url(${getFlagUrl(winner.code)})`;
    lastWinnerAvailable = true;
    try {
      localStorage.setItem(lastWinnerStorageKey, JSON.stringify({ name: winner.name, code: winner.code }));
    } catch (error) {
      console.error('Could not save the previous cycle winner.', error);
      showToast('The previous cycle winner could not be saved in this browser.');
    }
  }
  function showElimination(ball) {
    ui.eliminationName.textContent = ball.name;
    const image = getFlagUrl(ball.code);
    ui.feedFlag.style.backgroundImage = `url(${image})`;
    ui.feedFlag.classList.add('visible');
    const badge = document.createElement('span');
    badge.className = 'eliminated-flag';
    badge.setAttribute('role', 'listitem');
    badge.setAttribute('aria-label', `${ball.name} eliminated`);
    badge.title = ball.name;
    badge.style.backgroundImage = `url(${image})`;
    ui.eliminatedFlags.prepend(badge);
    ui.eliminationAlert.classList.remove('visible');
    ui.eliminationAlert.dataset.direction = Math.random() < 0.5 ? 'left' : 'right';
    requestAnimationFrame(() => ui.eliminationAlert.classList.add('visible'));
    onAction('elimination-alert');
    clearTimeout(eliminationTimer);
    eliminationTimer = setTimeout(() => ui.eliminationAlert.classList.remove('visible'), 2400);
  }
  function showWinner(ball, stats) {
    ui.winnerName.textContent = ball.name.toUpperCase();
    ui.finalEliminations.textContent = String(stats.eliminated);
    ui.finalTime.textContent = formatTime(stats.elapsed);
    byId('winner-cycle').textContent = `CYCLE ${stats.cycle} COMPLETE`;
    ui.winnerFlag.style.backgroundImage = `url(${getFlagUrl(ball.code)})`;
    ui.winnerFlag.style.backgroundSize = 'cover';
    ui.victoryPanel.dataset.theme = getRandomWinnerTheme(lastWinnerPopupTheme);
    lastWinnerPopupTheme = ui.victoryPanel.dataset.theme;
    startWinnerConfetti();
    onAction('winner-popup-shown', ball.name);
  }
  function startWinnerConfetti() {
    const colors = ['#35dff5', '#ff9b54', '#f4f8ff', '#ffd166', '#8b7bff', '#ff6384'];
    const pieces = Array.from({ length: 56 }, () => {
      const piece = document.createElement('span');
      piece.className = 'winner-confetti-piece';
      piece.style.setProperty('--left', `${Math.random() * 100}%`);
      piece.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 180)}px`);
      piece.style.setProperty('--duration', `${2.7 + Math.random() * 1.8}s`);
      piece.style.setProperty('--delay', `${Math.random() * 0.65}s`);
      piece.style.setProperty('--spin', `${Math.round(360 + Math.random() * 1080)}deg`);
      piece.style.setProperty('--width', `${4 + Math.random() * 5}px`);
      piece.style.setProperty('--height', `${8 + Math.random() * 8}px`);
      piece.style.setProperty('--color', colors[Math.floor(Math.random() * colors.length)]);
      return piece;
    });
    ui.winnerConfetti.classList.remove('active');
    ui.winnerConfetti.replaceChildren(...pieces);
    ui.winnerConfetti.classList.add('active');
  }
  function updateNextCycleCountdown(seconds) {
    const displayedSeconds = Number.isInteger(seconds) ? seconds : seconds.toFixed(1);
    ui.nextCycleCountdown.textContent = seconds > 0 ? `NEXT CYCLE IN ${displayedSeconds}` : 'NEXT CYCLE STARTING';
    nextCycleCountdownHue = chooseDifferentHue(nextCycleCountdownHue);
    ui.nextCycleCountdown.style.setProperty('--countdown-hue', nextCycleCountdownHue.toFixed(1));
  }
  function showSaveModeNotice(countryName, seconds) {
    clearTimeout(saveModeNoticeTimer);
    saveModeNoticeCountry = countryName;
    ui.saveModeNotice.textContent = `SAVE MODE ACTIVE · ${countryName} · ${seconds}s`;
    ui.saveModeNotice.classList.remove('hidden', 'ending');
  }
  function finishSaveModeNotice() {
    clearTimeout(saveModeNoticeTimer);
    saveModeNoticeCountry = '';
    ui.saveModeNotice.textContent = 'SAVE MODE ENDED';
    ui.saveModeNotice.classList.remove('hidden');
    ui.saveModeNotice.classList.add('ending');
    saveModeNoticeTimer = setTimeout(() => {
      ui.saveModeNotice.classList.add('hidden');
      ui.saveModeNotice.classList.remove('ending');
    }, 1200);
  }
  function hideSaveModeNotice() {
    clearTimeout(saveModeNoticeTimer);
    saveModeNoticeCountry = '';
    ui.saveModeNotice.classList.add('hidden');
    ui.saveModeNotice.classList.remove('ending');
  }
  function updateSaveModeNotice(seconds) {
    if (!saveModeNoticeCountry) return;
    ui.saveModeNotice.textContent = `SAVE MODE ACTIVE · ${saveModeNoticeCountry} · ${seconds}s`;
  }
  function drawAudioHistory() {
    const canvas = ui.audioLoudnessHistory;
    const context = canvas.getContext('2d');
    if (!context) return;
    const { width, height } = canvas;
    const yForDb = (value) => height - ((Math.max(-60, Math.min(0, value)) + 60) / 60) * height;
    context.clearRect(0, 0, width, height);
    context.fillStyle = 'rgba(7, 16, 29, .75)';
    context.fillRect(0, 0, width, height);
    for (const value of [-60, -45, -30, -15, 0]) {
      const y = yForDb(value);
      context.beginPath();
      context.strokeStyle = 'rgba(132, 166, 190, .16)';
      context.lineWidth = 1;
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
    if (rmsHistory.length < 2) return;
    context.beginPath();
    context.strokeStyle = '#83e7d0';
    context.lineWidth = 1.5;
    let drawing = false;
    rmsHistory.forEach((value, index) => {
      if (!Number.isFinite(value)) {
        drawing = false;
        return;
      }
      const x = (index / Math.max(1, rmsHistory.length - 1)) * width;
      const y = yForDb(value);
      if (drawing) context.lineTo(x, y);
      else context.moveTo(x, y);
      drawing = true;
    });
    context.stroke();
  }
  function formatDb(value, unit = 'dBFS') {
    if (value === -Infinity) return `SILENCE`;
    return Number.isFinite(value) ? `${value.toFixed(2)} ${unit}` : '—';
  }
  function resetAudioStatisticsDisplay() {
    rmsHistory = [];
    ui.audioStatistics.currentRms.textContent = 'WARMING UP';
    ui.audioStatistics.minimumRms.textContent = '—';
    ui.audioStatistics.maximumRms.textContent = '—';
    ui.audioStatistics.averageRms.textContent = '—';
    ui.audioStatistics.dynamicRange.textContent = '—';
    ui.audioStatistics.samplePeak.textContent = '—';
    ui.audioStatistics.truePeak.textContent = 'NOT SUPPORTED';
    ui.audioStatistics.integratedLufs.textContent = 'NOT SUPPORTED';
    ui.audioStatistics.compressorReduction.textContent = '—';
    ui.audioStatistics.clippedSamples.textContent = '0';
    ui.audioStatistics.activeSilence.textContent = '—';
    ui.audioStatistics.sessionDuration.textContent = '00:00';
    drawAudioHistory();
  }
  updateSettingLabels();

  return {
    ...ui, showToast, showSettings, showLaunch, setState, updateStats, updateCycle, updateReloadTimer, updateNextCycleCountdown, showSaveModeNotice, updateSaveModeNotice, finishSaveModeNotice, hideSaveModeNotice, triggerHitImpact, triggerGoImpact, resetEliminations, showElimination, showWinner, setLastWinner, startLastWinnerAlerts, stopLastWinnerAlerts, pauseLastWinnerAlerts, setPerformanceStatsVisible, updatePerformanceStatistics, updatePerformanceSampleStatus,
    setReady() {
      playButton.disabled = false;
      chooseGame1Button.disabled = false;
      chooseGame2Button.disabled = false;
      chooseGame3Button.disabled = false;
    },
    loadMusicFile,
    getBackgroundMusicFile() { return backgroundMusicFile?.blob || null; },
    getSoundEnabled() { return soundEnabled; },
    getPerformanceStatsEnabled() { return performanceStatsVisible; },
    getPerformanceSampleContext() {
      if (!settingsVisible) return 'closed';
      return performanceStatsVisible ? 'statistics' : 'settings';
    },
    getGameMode() { return ui.gameMode; },
    getRenderingEnginePreference() { return renderingEnginePreference; },
    setRenderingEngine(engine) {
      renderingEnginePreference = engine;
      for (const input of renderEngineOptions) input.checked = input.value === engine;
    },
    persistRenderingEnginePreference(engine) {
      renderingEnginePreference = engine;
      for (const input of renderEngineOptions) input.checked = input.value === engine;
      saveSettings();
    },
    getSettings() {
      return {
        count: Number(ui.count.value),
        interval: Number(ui.interval.value),
        openingShots: Number(ui.openingShots.value),
        appearanceShots: Number(ui.appearanceShots.value),
        accuracy: Number(ui.accuracy.value) / 100,
        announcementVolume: Number(ui.announcementVolume.value) / 100,
        eliminationAnnouncementGap: ui.eliminationAnnouncementGap.checked,
        timerVolume: Number(ui.timerVolume.value) / 100,
        effectsVolume: Number(ui.effectsVolume.value) / 100,
        shotVolume: Number(ui.shotVolume.value) / 100,
        voiceAnnouncements: ui.voiceAnnouncements.checked,
        dynamicAudio: ui.dynamicAudio.checked,
        randomSoundVariations: ui.randomSoundVariations.checked,
        randomVolume: ui.randomVolume.checked,
        randomPitch: ui.randomPitch.checked,
        deepVolumeDips: ui.deepVolumeDips.checked,
        antiRepetition: ui.antiRepetition.checked,
        collisionSounds: ui.collisionSounds.checked,
        masterVolume: Number(ui.masterVolume.value) / 100,
        ...Object.fromEntries(Object.entries(ui.categoryVolumes)
          .map(([category, input]) => [`${category}CategoryVolume`, Number(input.value) / 100])),
        backgroundMusic: ui.musicEnabled.checked,
        musicVolume: Number(ui.musicVolume.value) / 100,
        gameSpeed: Number(ui.speed.value),
        randomShotMode: ui.randomShotMode.checked,
        randoming: ui.randoming.checked,
        randomArenaTheme: ui.randomArenaTheme.checked,
        ambientEffects: ui.ambientEffects.checked,
        saveMode: ui.saveMode.checked,
        showLastWinner: ui.showLastWinner.checked,
        showAnnouncements: ui.showAnnouncements.checked
      };
    },
    setAudioMonitorStatus(status) {
      ui.audioMonitorStatus.textContent = status;
    },
    updateAudioStatistics(statistics) {
      const current = statistics.currentRmsDbfs;
      rmsHistory.push(Number.isFinite(current) && current > -60 ? current : null);
      if (rmsHistory.length > 120) rmsHistory.shift();
      ui.audioStatistics.currentRms.textContent = current === null ? 'WARMING UP' : formatDb(current);
      ui.audioStatistics.minimumRms.textContent = formatDb(statistics.minimumActiveRmsDbfs);
      ui.audioStatistics.maximumRms.textContent = formatDb(statistics.maximumActiveRmsDbfs);
      ui.audioStatistics.averageRms.textContent = formatDb(statistics.averageRmsDbfs);
      ui.audioStatistics.dynamicRange.textContent = Number.isFinite(statistics.dynamicRangeDb)
        ? `${statistics.dynamicRangeDb.toFixed(2)} dB`
        : '—';
      ui.audioStatistics.samplePeak.textContent = formatDb(statistics.samplePeakDbfs);
      ui.audioStatistics.truePeak.textContent = Number.isFinite(statistics.truePeakDbtp)
        ? formatDb(statistics.truePeakDbtp, 'dBTP')
        : 'NOT SUPPORTED';
      ui.audioStatistics.integratedLufs.textContent = Number.isFinite(statistics.integratedLufs)
        ? `${statistics.integratedLufs.toFixed(2)} LUFS`
        : 'NOT SUPPORTED';
      const currentReduction = Number.isFinite(statistics.compressorGainReductionDb)
        ? Math.abs(statistics.compressorGainReductionDb)
        : null;
      const maximumReduction = Number.isFinite(statistics.maximumCompressorGainReductionDb)
        ? Math.abs(statistics.maximumCompressorGainReductionDb)
        : null;
      ui.audioStatistics.compressorReduction.textContent = currentReduction === null
        ? '—'
        : `${currentReduction.toFixed(2)} dB now · max ${(maximumReduction ?? currentReduction).toFixed(2)} dB`;
      ui.audioStatistics.clippedSamples.textContent = String(statistics.clippedSamples ?? 0);
      ui.audioStatistics.activeSilence.textContent =
        `${formatTime(statistics.activeSeconds ?? 0)} active · ${formatTime(statistics.silentSeconds ?? 0)} silent`;
      ui.audioStatistics.sessionDuration.textContent = formatTime(statistics.sessionSeconds ?? 0);
      drawAudioHistory();
    },
    resetAudioStatisticsDisplay,
    toggleSound(enabled) {
      soundEnabled = enabled;
      ui.sound.setAttribute('aria-pressed', String(enabled));
      ui.sound.querySelector('span:last-child').textContent = enabled ? 'SOUND ON' : 'SOUND OFF';
      saveSettings();
    }
  };
}

export function formatTime(seconds) {
  const total = Math.floor(seconds);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
