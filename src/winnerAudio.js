export function createWinnerAudioPlayer() {
  const audio = new Audio();
  audio.preload = 'none';
  let volume = 1;
  let playbackGeneration = 0;
  let failureWarningShown = false;
  let activeCountry = null;

  audio.addEventListener('error', () => {
    activeCountry = null;
    if (failureWarningShown) return;
    failureWarningShown = true;
    console.warn('Winner announcement could not be loaded or played.');
  });
  audio.addEventListener('ended', () => {
    activeCountry = null;
  });

  return {
    play(countryName) {
      if (activeCountry === countryName) return;
      playbackGeneration++;
      const currentGeneration = playbackGeneration;
      audio.pause();
      audio.currentTime = 0;
      activeCountry = countryName;
      audio.src = `/audio/winners/${countryName.trim().toLowerCase().replace(/\s+/g, '_')}.mp3`;
      audio.volume = volume;

      try {
        audio.play()?.catch(() => {
          if (currentGeneration === playbackGeneration) {
            audio.pause();
            activeCountry = null;
          }
        });
      } catch {
        audio.pause();
        activeCountry = null;
      }
    },
    setVolume(level) {
      volume = Math.max(0, Math.min(1, level));
      audio.volume = volume;
    },
    isPlaying() {
      return activeCountry !== null;
    },
    stop() {
      playbackGeneration++;
      activeCountry = null;
      audio.pause();
      audio.currentTime = 0;
    }
  };
}
