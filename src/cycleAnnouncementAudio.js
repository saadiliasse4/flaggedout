export function createCycleAnnouncementAudio() {
  const audio = new Audio();
  audio.preload = 'none';
  let volume = 1;
  let warningShown = false;

  audio.addEventListener('error', () => {
    if (warningShown) return;
    warningShown = true;
    console.warn('Cycle-start announcement could not be loaded or played.');
  });

  return {
    play() {
      if (volume <= 0) return;
      audio.pause();
      audio.currentTime = 0;
      audio.src = '/audio/cycle-start.mp3';
      audio.volume = volume;
      try {
        audio.play()?.catch(() => {
          if (!warningShown) {
            warningShown = true;
            console.warn('Cycle-start announcement could not be loaded or played.');
          }
        });
      } catch {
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
    stop() {
      audio.pause();
      audio.currentTime = 0;
    }
  };
}
