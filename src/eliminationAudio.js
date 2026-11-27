import { randomizeAudioPitch, randomizeAudioVolume } from './audioVariation.js';

const MAX_PENDING_ANNOUNCEMENTS = 8;

export function createEliminationAudioPlayer() {
  const audio = new Audio();
  audio.preload = 'auto';
  const queue = [];
  let playing = false;
  let playbackBlocked = false;
  let pausedForPriority = false;
  let volume = 1;
  let announcementGapEnabled = true;
  let audioPreparer = null;
  let audioRouted = false;
  let generation = 0;
  let nextAnnouncementTimer = null;

  function finishCurrent() {
    if (!playing) return;
    playing = false;
    if (announcementGapEnabled) {
      nextAnnouncementTimer = setTimeout(() => {
        nextAnnouncementTimer = null;
        playNext();
      }, 1000);
    } else {
      playNext();
    }
  }

  function playNext() {
    if (playing || playbackBlocked || nextAnnouncementTimer !== null || queue.length === 0) return;
    const countryName = queue.shift();
    const playbackGeneration = generation;
    playing = true;
    audio.src = `/audio/eliminations/${countryName.trim().toLowerCase().replace(/\s+/g, '_')}.mp3`;
    audioRouted = audioPreparer?.(audio, 'elimination') ?? false;
    if (!audioRouted) {
      randomizeAudioPitch(audio, 0.9, 0.96);
      randomizeAudioVolume(audio, volume);
    }

    try {
      const playback = audio.play();
      playback?.catch(() => {
        if (playbackGeneration === generation) finishCurrent();
      });
    } catch {
      if (playbackGeneration === generation) finishCurrent();
    }
  }

  audio.addEventListener('ended', finishCurrent);
  audio.addEventListener('error', finishCurrent);

  return {
    enqueue(countryName) {
      if (volume <= 0 || queue.length >= MAX_PENDING_ANNOUNCEMENTS) return;
      queue.push(countryName);
      playNext();
    },
    setVolume(level) {
      volume = Math.max(0, Math.min(1, level));
      audio.volume = volume;
    },
    setAudioPreparer(prepare) {
      audioPreparer = prepare;
    },
    setAnnouncementGapEnabled(enabled) {
      announcementGapEnabled = enabled;
      if (!announcementGapEnabled && nextAnnouncementTimer !== null) {
        clearTimeout(nextAnnouncementTimer);
        nextAnnouncementTimer = null;
        playNext();
      }
    },
    setPlaybackBlocked(blocked) {
      playbackBlocked = blocked;
      if (!playbackBlocked) playNext();
    },
    pauseForPriority() {
      if (!playing || pausedForPriority) return;
      pausedForPriority = true;
      audio.pause();
    },
    resumeAfterPriority() {
      if (!pausedForPriority) return;
      pausedForPriority = false;
      const playbackGeneration = generation;
      try {
        audioRouted = audioPreparer?.(audio, 'elimination') ?? false;
        if (!audioRouted) {
          randomizeAudioPitch(audio, 0.9, 0.96);
          randomizeAudioVolume(audio, volume);
        }
        audio.play()?.catch(() => {
          if (playbackGeneration === generation) finishCurrent();
        });
      } catch {
        if (playbackGeneration === generation) finishCurrent();
      }
    },
    isPlaying() {
      return playing;
    },
    stopAndClear() {
      generation++;
      queue.length = 0;
      playing = false;
      pausedForPriority = false;
      if (nextAnnouncementTimer !== null) clearTimeout(nextAnnouncementTimer);
      nextAnnouncementTimer = null;
      audio.pause();
      audio.currentTime = 0;
    }
  };
}
