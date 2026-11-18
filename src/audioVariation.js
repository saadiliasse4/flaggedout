import { chooseNonRepeatingNumber, isRandomingEnabled } from './randoming.js';

let previousPlaybackRate = null;

export function getRandomPlaybackRate(minimum = 0.85, maximum = 1.15, useRandoming = true) {
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum <= 0 || maximum <= minimum) {
    throw new RangeError('Playback-rate bounds must be finite, positive, and increasing.');
  }

  if (useRandoming && isRandomingEnabled()) {
    return chooseNonRepeatingNumber('audio-playback-rate', 0.8, 1.2, 0.01);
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

export function randomizeAudioPitch(audio, minimum = 0.9, maximum = 1.1, useRandoming = true) {
  if ('preservesPitch' in audio) audio.preservesPitch = false;
  if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = false;
  if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = false;
  audio.playbackRate = getRandomPlaybackRate(minimum, maximum, useRandoming);
}
