export function createCycleAnnouncementAudio() {
  const audio = new Audio();
  audio.preload = 'auto';
  let volume = 1;
  let warningShown = false;
  let playing = false;

  audio.addEventListener('error', () => {
    playing = false;
    if (warningShown) return;
    warningShown = true;
    console.warn('Round-start sound could not be loaded or played.');
  });
  audio.addEventListener('ended', () => { playing = false; });
  audio.src = '/audio/round-start-whoosh.wav';

  return {
    play() {
      if (volume <= 0) return;
      audio.pause();
      audio.currentTime = 0;
      audio.playbackRate = 1;
      audio.volume = volume;
      playing = true;
      try {
        audio.play()?.catch(() => {
          playing = false;
          if (!warningShown) {
            warningShown = true;
            console.warn('Round-start sound could not be loaded or played.');
          }
        });
      } catch {
        playing = false;
        if (!warningShown) {
          warningShown = true;
          console.warn('Round-start sound could not be loaded or played.');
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
