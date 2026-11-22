import { chooseNonRepeatingNumber, isRandomingEnabled } from './randoming.js';
import { getLiveAudioProfile } from './audioProfile.js';

let previousPlaybackRate = null;

export function getRandomPlaybackRate(minimum = 0.85, maximum = 1.15, useRandoming = true) {
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum <= 0 || maximum <= minimum) {
    throw new RangeError('Playback-rate bounds must be finite, positive, and increasing.');
  }

  if (useRandoming && isRandomingEnabled()) {
    const poolKey = `audio-playback-rate:${minimum}:${maximum}`;
    return chooseNonRepeatingNumber(poolKey, minimum, maximum, 0.01, getLiveAudioProfile().random);
  }

  let playbackRate = minimum + Math.random() * (maximum - minimum);
  if (previousPlaybackRate !== null && Math.abs(playbackRate - previousPlaybackRate) < 0.02) {
    const alternatives = [
      previousPlaybackRate + 0.025,
      previousPlaybackRate - 0.025
    ].filter((rate) => rate >= minimum && rate <= maximum);
    if (alternatives.length > 0) {
      playbackRate = alternatives[Math.floor(Math.random() * alternatives.length)];
    } else {
      playbackRate = Math.abs(previousPlaybackRate - minimum) >= Math.abs(previousPlaybackRate - maximum)
        ? minimum
        : maximum;
    }
  }
  previousPlaybackRate = playbackRate;
  return playbackRate;
}

export function getRandomAudioVolumeScale(minimum = 0.82, maximum = 1.18, alwaysRandom = false) {
  if (![minimum, maximum].every(Number.isFinite) || minimum < 0 || maximum < minimum) {
    throw new RangeError('Audio-volume variation bounds must be finite and increasing.');
  }
  const randomingEnabled = isRandomingEnabled();
  if (!randomingEnabled && !alwaysRandom) return 1;
  const random = randomingEnabled ? getLiveAudioProfile().random() : Math.random();
  return minimum + random * (maximum - minimum);
}

export function randomizeAudioVolume(audio, baseVolume, minimum = 0.82, maximum = 1.18, alwaysRandom = false) {
  if (!Number.isFinite(baseVolume) || baseVolume < 0 || baseVolume > 1) {
    throw new RangeError('Base audio volume must be between zero and one.');
  }
  audio.volume = Math.min(1, baseVolume * getRandomAudioVolumeScale(minimum, maximum, alwaysRandom));
}

export function randomizeAudioPitch(audio, minimum = 0.9, maximum = 1.1, useRandoming = true) {
  if ('preservesPitch' in audio) audio.preservesPitch = false;
  if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = false;
  if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
  audio.playbackRate = getRandomPlaybackRate(minimum, maximum, useRandoming);
}
