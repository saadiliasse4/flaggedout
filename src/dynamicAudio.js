export const AUDIO_CATEGORY_CONFIG = Object.freeze({
  shot: { variations: 25, volumeRange: [0.75, 1], rateRange: [0.9, 1.1], maxVoices: 6 },
  collision: { variations: 20, volumeRange: [0.32, 0.72], rateRange: [0.85, 1.15], maxVoices: 4, cooldown: 70 },
  timer: { variations: 10, volumeRange: [0.4, 0.65], rateRange: [0.95, 1.05], maxVoices: 12 },
  soldier: { variations: 10, volumeRange: [0.4, 0.75], rateRange: [0.9, 1.1], maxVoices: 1 },
  elimination: { variations: 15, volumeRange: [0.6, 0.9], rateRange: [0.95, 1.05], maxVoices: 3 },
  winner: { variations: 10, volumeRange: [0.7, 1], rateRange: [0.95, 1.05], maxVoices: 4 }
});
const CATEGORY_CONFIG = AUDIO_CATEGORY_CONFIG;

function createSeededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    let value = state += 0x6D2B79F5;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function hashCategory(category) {
  let hash = 2166136261;
  for (const character of category) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return hash >>> 0;
}

function createSessionRandoms(categories) {
  const seedBuffer = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(seedBuffer);
  } else {
    seedBuffer[0] = Math.floor(Math.random() * 4294967296);
  }
  const seed = seedBuffer[0] || 1;
  return {
    categories: new Map(categories.map((category) => [
      category,
      createSeededRandom(seed ^ hashCategory(category))
    ])),
    dips: createSeededRandom(seed ^ 0x9E3779B9)
  };
}

export function createVariationPicker(count, random = Math.random) {
  if (!Number.isInteger(count) || count < 1) throw new RangeError('Variation count must be a positive integer.');
  let bag = [];
  let recent = [];
  let last = -1;

  function refill() {
    bag = Array.from({ length: count }, (_, index) => index);
    for (let index = bag.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      [bag[index], bag[swapIndex]] = [bag[swapIndex], bag[index]];
    }
    if (bag.length > 1 && recent.includes(bag[bag.length - 1])) {
      const alternativeIndex = bag.findIndex((value) => !recent.includes(value));
      if (alternativeIndex >= 0) [bag[alternativeIndex], bag[bag.length - 1]] = [bag[bag.length - 1], bag[alternativeIndex]];
    }
  }

  return {
    next(antiRepetition = true) {
      if (!antiRepetition) {
        const value = Math.floor(random() * count);
        last = value;
        return value;
      }
      if (bag.length === 0) refill();
      let index = bag.length - 1;
      if (bag.length > recent.length) {
        const available = bag.reduce((indices, value, candidateIndex) => {
          if (!recent.includes(value)) indices.push(candidateIndex);
          return indices;
        }, []);
        if (available.length) index = available[Math.floor(random() * available.length)];
      }
      const [value] = bag.splice(index, 1);
      recent.push(value);
      if (recent.length > Math.min(3, count - 1)) recent.shift();
      last = value;
      return value;
    }
  };
}

export function createDynamicAudioEngine(context, output, getSettings, legacyOutput = output) {
  const buses = new Map();
  const busOutputs = new Map();
  const activeVoices = new Map();
  const activeSources = new Set();
  const variationPickers = new Map();
  const buffers = new Map();
  const mediaRoutes = new WeakMap();
  const mediaRouteEntries = new Set();
  const dipLevels = new Map();
  const dipRecoveryTimers = new Map();
  const warnedAssets = new Set();
  const categories = Object.keys(CATEGORY_CONFIG);
  const randoms = createSessionRandoms(categories);
  let disposed = false;
  let dipTimer = null;
  let lastCollisionTime = -Infinity;

  for (const [category, config] of Object.entries(CATEGORY_CONFIG)) {
    buses.set(category, context.createGain());
    buses.get(category).connect(output);
    busOutputs.set(category, output);
    activeVoices.set(category, 0);
    variationPickers.set(category, createVariationPicker(config.variations, randoms.categories.get(category)));
    dipLevels.set(category, 1);
  }

  function settings() {
    return getSettings();
  }

  function getVariation(category) {
    const config = CATEGORY_CONFIG[category];
    if (!config) throw new RangeError(`Unknown audio category: ${category}`);
    const options = settings();
    const random = randoms.categories.get(category);
    const variant = options.dynamicAudio && options.randomSoundVariations
      ? variationPickers.get(category).next(options.antiRepetition)
      : 0;
    const randomVolume = options.dynamicAudio && options.randomVolume
      ? config.volumeRange[0] + random() * (config.volumeRange[1] - config.volumeRange[0])
      : 1;
    const playbackRate = options.dynamicAudio && options.randomPitch
      ? config.rateRange[0] + random() * (config.rateRange[1] - config.rateRange[0])
      : 1;
    return {
      variant,
      volume: randomVolume,
      playbackRate,
      frequency: 850 * 2 ** ((variant % 9 - 4) / 8),
      q: 0.45 + (variant % 5) * 0.16,
      gainDb: ((variant % 7) - 3) * 0.45,
      pan: ((variant % 9) - 4) * 0.045
    };
  }

  function categorySlider(category, options) {
    return options[`${category}CategoryVolume`] ?? 1;
  }

  function routeBuses(dynamicAudio) {
    const target = dynamicAudio ? output : legacyOutput;
    for (const [category, bus] of buses) {
      if (busOutputs.get(category) === target) continue;
      bus.disconnect(busOutputs.get(category));
      bus.connect(target);
      busOutputs.set(category, target);
    }
  }

  function setBusLevels(transition = {}) {
    const options = settings();
    routeBuses(options.dynamicAudio);
    const master = options.masterVolume ?? 1;
    for (const [category, bus] of buses) {
      if (transition.category && transition.category !== category) continue;
      const dynamicLevel = options.dynamicAudio ? master * categorySlider(category, options) : 1;
      const dipLevel = options.dynamicAudio && options.deepVolumeDips ? dipLevels.get(category) ?? 1 : 1;
      const level = dynamicLevel
        * (options.soundEnabled === false ? 0 : 1)
        * dipLevel;
      const target = Math.max(0, Math.min(1, level));
      if (transition.rampDuration) {
        bus.gain.cancelScheduledValues(context.currentTime);
        bus.gain.setValueAtTime(bus.gain.value, context.currentTime);
        bus.gain.linearRampToValueAtTime(target, context.currentTime + transition.rampDuration);
      } else {
        bus.gain.setTargetAtTime(target, context.currentTime, 0.04);
      }
    }
  }

  function scheduleDip() {
    if (disposed) return;
    const delay = 18000 + randoms.dips() * 42000;
    dipTimer = setTimeout(() => {
      dipTimer = null;
      const current = settings();
      if (current.dynamicAudio && current.deepVolumeDips) {
        const eligible = ['collision'].filter((category) => (dipLevels.get(category) ?? 1) === 1);
        if (eligible.length) {
          const category = eligible[Math.floor(randoms.dips() * eligible.length)];
          const depthDb = 6 + randoms.dips() * 6;
          const duration = 2 + randoms.dips() * 6;
          const attackDuration = 0.2 + randoms.dips();
          const recoveryDuration = 0.5 + randoms.dips() * 2;
          const dipLevel = 10 ** (-depthDb / 20);
          dipLevels.set(category, dipLevel);
          setBusLevels({ category, rampDuration: attackDuration });
          const recoveryTimer = setTimeout(() => {
            dipLevels.set(category, 1);
            dipRecoveryTimers.delete(category);
            setBusLevels({ category, rampDuration: recoveryDuration });
          }, (attackDuration + duration) * 1000);
          dipRecoveryTimers.set(category, recoveryTimer);
        }
      }
      scheduleDip();
    }, delay);
  }

  function loadBuffer(url) {
    let pending = buffers.get(url);
    if (!pending) {
      pending = fetch(url)
        .then((response) => {
          if (!response.ok) throw new Error(`Audio request failed (${response.status}): ${url}`);
          return response.arrayBuffer();
        })
        .then((data) => context.decodeAudioData(data));
      buffers.set(url, pending);
      pending.catch(() => buffers.delete(url));
    }
    return pending;
  }

  function preload(urls) {
    return Promise.all(urls.map((url) => loadBuffer(url)));
  }

  function legacySampleEnabled(category, options) {
    if (category === 'collision') return Boolean(options.collisionSounds);
    if (category === 'shot') return options.shotVolume > 0;
    return (category === 'elimination' || category === 'winner') && options.soundEnabled !== false;
  }

  function playSample(category, url, { baseVolume = 1, intensity = 1, maxVoices, onEnded } = {}) {
    const config = CATEGORY_CONFIG[category];
    if (!config) throw new RangeError(`Unknown audio category: ${category}`);
    const options = settings();
    if ((!options.dynamicAudio && !legacySampleEnabled(category, options)) || disposed) return false;
    const now = performance.now();
    if (category === 'collision') {
      if (now - lastCollisionTime < config.cooldown) return false;
      lastCollisionTime = now;
    }
    const limit = maxVoices ?? config.maxVoices;
    if (activeVoices.get(category) >= limit) return false;
    const variation = options.dynamicAudio
      ? getVariation(category)
      : { volume: 1, playbackRate: 1, frequency: 850, q: 1, gainDb: 0, pan: 0 };
    activeVoices.set(category, activeVoices.get(category) + 1);
    loadBuffer(url).then((buffer) => {
      const currentSettings = settings();
      if (disposed || (!currentSettings.dynamicAudio && !legacySampleEnabled(category, currentSettings))) {
        activeVoices.set(category, Math.max(0, activeVoices.get(category) - 1));
        return;
      }
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = context.createGain();
      const panner = context.createStereoPanner();
      const categoryBus = buses.get(category);
      const level = baseVolume * variation.volume * Math.max(0, Math.min(1, intensity));
      filter.type = options.randomSoundVariations ? 'peaking' : 'allpass';
      filter.frequency.value = variation.frequency;
      filter.Q.value = variation.q;
      filter.gain.value = options.randomSoundVariations ? variation.gainDb : 0;
      source.buffer = buffer;
      source.playbackRate.value = variation.playbackRate;
      gain.gain.value = level;
      panner.pan.value = options.randomSoundVariations ? variation.pan : 0;
      source.connect(filter).connect(gain).connect(panner).connect(categoryBus);
      source.onended = () => {
        activeSources.delete(source);
        source.disconnect();
        filter.disconnect();
        gain.disconnect();
        panner.disconnect();
        activeVoices.set(category, Math.max(0, activeVoices.get(category) - 1));
        onEnded?.();
      };
      source.start();
      activeSources.add(source);
    }).catch((error) => {
      activeVoices.set(category, Math.max(0, activeVoices.get(category) - 1));
      if (!warnedAssets.has(url)) {
        warnedAssets.add(url);
        console.warn(`Could not load ${category} audio.`, error);
      }
    });
    return true;
  }

  function prepareMediaElement(audio, category) {
    const config = CATEGORY_CONFIG[category];
    if (!config) throw new RangeError(`Unknown audio category: ${category}`);
    let route = mediaRoutes.get(audio);
    if (!route) {
      try {
        const source = context.createMediaElementSource(audio);
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        const panner = context.createStereoPanner();
        source.connect(filter).connect(gain).connect(panner).connect(buses.get(category));
        route = { audio, source, filter, gain, panner, category };
        mediaRoutes.set(audio, route);
        mediaRouteEntries.add(route);
      } catch (error) {
        console.warn(`Could not route ${category} audio through the dynamic mixer.`, error);
        return null;
      }
    }
    const variation = getVariation(category);
    const options = settings();
    audio.playbackRate = variation.playbackRate;
    if ('preservesPitch' in audio) audio.preservesPitch = false;
    if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = false;
    if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
    route.filter.type = options.dynamicAudio && options.randomSoundVariations ? 'peaking' : 'allpass';
    route.filter.frequency.value = variation.frequency;
    route.filter.Q.value = variation.q;
    route.filter.gain.value = options.dynamicAudio && options.randomSoundVariations ? variation.gainDb : 0;
    route.gain.gain.value = options.dynamicAudio ? variation.volume : 1;
    route.panner.pan.value = options.dynamicAudio && options.randomSoundVariations ? variation.pan : 0;
    return route;
  }

  function isMediaElementPrepared(audio) {
    return mediaRoutes.has(audio);
  }

  function applySettings() {
    const options = settings();
    if (!options.dynamicAudio || !options.deepVolumeDips) {
      if (dipTimer !== null) clearTimeout(dipTimer);
      dipTimer = null;
      for (const timer of dipRecoveryTimers.values()) clearTimeout(timer);
      dipRecoveryTimers.clear();
      for (const category of dipLevels.keys()) dipLevels.set(category, 1);
    }
    setBusLevels();
    if (!options.dynamicAudio) {
      for (const route of mediaRouteEntries) {
        route.audio.playbackRate = 1;
        if ('preservesPitch' in route.audio) route.audio.preservesPitch = true;
        if ('mozPreservesPitch' in route.audio) route.audio.mozPreservesPitch = true;
        if ('webkitPreservesPitch' in route.audio) route.audio.webkitPreservesPitch = true;
        route.filter.type = 'allpass';
        route.filter.gain.setTargetAtTime(0, context.currentTime, 0.04);
        route.gain.gain.setTargetAtTime(1, context.currentTime, 0.04);
        route.panner.pan.setTargetAtTime(0, context.currentTime, 0.04);
      }
    }
    if (options.dynamicAudio && options.deepVolumeDips && dipTimer === null) scheduleDip();
  }

  applySettings();

  return {
    categories: Object.keys(CATEGORY_CONFIG),
    getBus(category) {
      return buses.get(category) ?? null;
    },
    getVariation,
    loadBuffer,
    playSample,
    preload,
    prepareMediaElement,
    isMediaElementPrepared,
    applySettings,
    getActiveVoices(category) {
      return activeVoices.get(category) ?? 0;
    },
    dispose() {
      disposed = true;
      if (dipTimer !== null) clearTimeout(dipTimer);
      dipTimer = null;
      for (const timer of dipRecoveryTimers.values()) clearTimeout(timer);
      dipRecoveryTimers.clear();
      for (const source of activeSources) source.stop();
      activeSources.clear();
      for (const bus of buses.values()) bus.disconnect();
      busOutputs.clear();
      for (const route of mediaRouteEntries) {
        route.source.disconnect();
        route.filter.disconnect();
        route.gain.disconnect();
        route.panner.disconnect();
      }
      mediaRouteEntries.clear();
      buffers.clear();
    }
  };
}
