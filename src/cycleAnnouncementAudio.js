import { randomizeAudioPitch, randomizeAudioVolume } from './audioVariation.js';

export function createCycleAnnouncementAudio() {
  const audio = new Audio();
  audio.preload = 'none';
  let volume = 1;
  let warningShown = false;
  let playing = false;

  audio.addEventListener('error', () => {
    playing = false;
    if (warningShown) return;
    warningShown = true;
    console.warn('Cycle-start announcement could not be loaded or played.');
  });
  audio.addEventListener('ended', () => { playing = false; });

  return {
    play() {
      if (volume <= 0) return;
      audio.pause();
      audio.currentTime = 0;
      audio.src = '/audio/cycle-start.mp3';
      randomizeAudioPitch(audio);
      randomizeAudioVolume(audio, volume);
      playing = true;
      try {
        audio.play()?.catch(() => {
          playing = false;
          if (!warningShown) {
            warningShown = true;
            console.warn('Cycle-start announcement could not be loaded or played.');
          }
        });
      } catch {
        playing = false;
        if (!warningShown) {
          warningShown = true;
          console.warn('Cycle-start announcement could not be loaded or played.');
        }
      }
    },
    setVolume(level) {
      volume = Math.max(0, Math.min(1, level));
      audio.volume = volume;
    },
    isPlaying() {
      return playing;
    },
    stop() {
      playing = false;
      audio.pause();
      audio.currentTime = 0;
    }
  };
}
