import { randomizeAudioPitch, randomizeAudioVolume } from './audioVariation.js';

export function createWinnerAudioPlayer(onPlaybackStateChange = () => {}) {
  const audio = new Audio();
  audio.preload = 'auto';
  let volume = 1;
  let playbackGeneration = 0;
  let failureWarningShown = false;
  let activeCountry = null;
  let audioPreparer = null;
  let audioRouted = false;

  audio.addEventListener('error', () => {
    const wasPlaying = activeCountry !== null;
    activeCountry = null;
    if (wasPlaying) onPlaybackStateChange();
    if (failureWarningShown) return;
    failureWarningShown = true;
    console.warn('Winner announcement could not be loaded or played.');
  });
  audio.addEventListener('ended', () => {
    const wasPlaying = activeCountry !== null;
    activeCountry = null;
    if (wasPlaying) onPlaybackStateChange();
  });

  return {
    play(countryName) {
      if (activeCountry === countryName) return;
      playbackGeneration++;
      const currentGeneration = playbackGeneration;
      audio.pause();
      audio.currentTime = 0;
      activeCountry = countryName;
      onPlaybackStateChange();
      audio.src = `/audio/winners/${countryName.trim().toLowerCase().replace(/\s+/g, '_')}.mp3`;
      audioRouted = audioPreparer?.(audio, 'winner') ?? false;
      if (!audioRouted) {
        randomizeAudioPitch(audio, 0.9, 1.1);
        randomizeAudioVolume(audio, volume);
      }

      try {
        audio.play()?.catch(() => {
          if (currentGeneration === playbackGeneration) {
            audio.pause();
            const wasPlaying = activeCountry !== null;
            activeCountry = null;
            if (wasPlaying) onPlaybackStateChange();
          }
        });
      } catch {
        audio.pause();
        const wasPlaying = activeCountry !== null;
        activeCountry = null;
        if (wasPlaying) onPlaybackStateChange();
      }
    },
    setVolume(level) {
      volume = Math.max(0, Math.min(1, level));
      audio.volume = volume;
    },
    setAudioPreparer(prepare) {
      audioPreparer = prepare;
    },
    isPlaying() {
      return activeCountry !== null;
    },
    stop() {
      playbackGeneration++;
      const wasPlaying = activeCountry !== null;
      activeCountry = null;
      audio.pause();
      audio.currentTime = 0;
      if (wasPlaying) onPlaybackStateChange();
    }
  };
}
