const PROFILE_HISTORY_KEY = 'flaggedout.liveAudioProfiles.v1';
const MAX_PROFILE_HISTORY = 512;
const SCALE_MODES = [
  [0, 2, 3, 7, 10],
  [0, 2, 5, 7, 9],
  [0, 3, 5, 7, 10],
  [0, 2, 4, 7, 9],
  [0, 3, 5, 8, 10]
];

function randomUint32() {
  const value = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(value);
    return value[0];
  }
  return Math.floor(Math.random() * 0x100000000);
}

function createLiveAudioProfile() {
  let history = [];
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = JSON.parse(localStorage.getItem(PROFILE_HISTORY_KEY) || '[]');
      if (Array.isArray(saved)) history = saved.filter((entry) => typeof entry === 'string');
    } catch (error) {
      console.warn('Previous live audio profiles could not be loaded.', error);
    }
  }

  let id;
  do {
    id = Array.from({ length: 4 }, () => randomUint32().toString(16).padStart(8, '0')).join('');
  } while (history.includes(id));

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PROFILE_HISTORY_KEY, JSON.stringify([...history, id].slice(-MAX_PROFILE_HISTORY)));
    } catch (error) {
      console.warn('The current live audio profile could not be saved.', error);
    }
  }

  let seed = 0;
  for (let index = 0; index < id.length; index += 8) {
    seed ^= Number.parseInt(id.slice(index, index + 8), 16);
  }
  let randomState = seed || 1;
  const random = () => {
    randomState ^= randomState << 13;
    randomState ^= randomState >>> 17;
    randomState ^= randomState << 5;
    return (randomState >>> 0) / 0x100000000;
  };
  return {
    id,
    random,
    scale: SCALE_MODES[Math.floor(random() * SCALE_MODES.length)],
    rootMidi: 40 + Math.floor(random() * 13),
    shotStyle: Math.floor(random() * 4),
    toneStyle: Math.floor(random() * 3),
    musicDelay: 320 + random() * 420
  };
}

let liveAudioProfile = null;

export function getLiveAudioProfile() {
  if (!liveAudioProfile) liveAudioProfile = createLiveAudioProfile();
  return liveAudioProfile;
}
