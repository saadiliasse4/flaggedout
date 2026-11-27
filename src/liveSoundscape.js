import { getLiveAudioProfile } from './audioProfile.js';

export function createLiveSoundscape(context, output, onShotStateChange = () => {}, shotOutput = output) {
  const profile = getLiveAudioProfile();
  const shotBus = context.createGain();
  const musicBus = context.createGain();
  shotBus.gain.value = 1;
  musicBus.gain.value = 0;
  shotBus.connect(shotOutput);
  musicBus.connect(output);
  let activeShots = 0;
  let musicTimer = null;
  let musicEnabled = false;
  let musicVoices = 0;
  let previousShotStyle = profile.shotStyle;
  let previousEffectToneStyle = profile.toneStyle % 3;
  let previousMusicToneStyle = profile.toneStyle % 2;
  let previousEffectAlgorithm = Math.floor(profile.random() * 4);
  let previousMusicMidi = null;
  const effectAlgorithms = ['tone', 'harmonic', 'fm', 'noise'];

  function chooseDifferentStyle(previousStyle, styleCount) {
    let style = Math.floor(profile.random() * styleCount);
    if (style === previousStyle) {
      style = (style + 1 + Math.floor(profile.random() * (styleCount - 1))) % styleCount;
    }
    return style;
  }

  function nextEffectToneStyle() {
    previousEffectToneStyle = chooseDifferentStyle(previousEffectToneStyle, 3);
    return previousEffectToneStyle;
  }

  function nextMusicToneStyle() {
    previousMusicToneStyle = chooseDifferentStyle(previousMusicToneStyle, 2);
    return previousMusicToneStyle;
  }

  function getNextEffectAlgorithm() {
    previousEffectAlgorithm = chooseDifferentStyle(previousEffectAlgorithm, effectAlgorithms.length);
    return effectAlgorithms[previousEffectAlgorithm];
  }

  function playShot(volume, variation = null) {
    if (volume <= 0) return false;
    const now = context.currentTime;
    const random = profile.random;
    const shotStyle = variation ? variation.variant % 4 : chooseDifferentStyle(previousShotStyle, 4);
    previousShotStyle = shotStyle;
    const duration = 0.105 + random() * 0.055;
    const shotGain = context.createGain();
    shotGain.gain.setValueAtTime(Math.min(1, volume * (variation?.volume ?? (0.82 + random() * 0.36))), now);
    const noiseSamples = Math.ceil(context.sampleRate * duration);
    const noiseBuffer = context.createBuffer(1, noiseSamples, context.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    let previousNoiseSample = 0;
    for (let index = 0; index < samples.length; index++) {
      const whiteNoise = random() * 2 - 1;
      if (shotStyle === 1) {
        previousNoiseSample = previousNoiseSample * 0.84 + whiteNoise * 0.16;
        samples[index] = Math.max(-1, Math.min(1, previousNoiseSample * 2.5));
      } else if (shotStyle === 2) {
        samples[index] = whiteNoise - previousNoiseSample * 0.75;
        previousNoiseSample = whiteNoise;
      } else if (shotStyle === 3) {
        samples[index] = whiteNoise * (random() < 0.18 ? 1 : 0.3);
      } else {
        samples[index] = whiteNoise;
      }
    }

    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const noiseEnvelope = context.createGain();
    const pan = context.createStereoPanner();
    const styleFrequency = [700, 1150, 1850, 2700][shotStyle];
    noise.buffer = noiseBuffer;
    noise.playbackRate.setValueAtTime(variation?.playbackRate ?? (0.9 + random() * 0.2), now);
    filter.type = ['bandpass', 'lowpass', 'highpass', 'bandpass'][shotStyle];
    filter.frequency.setValueAtTime(variation?.frequency ?? styleFrequency * (0.88 + random() * 0.24), now);
    filter.Q.setValueAtTime(variation?.q ?? (0.55 + random() * 1.25), now);
    pan.pan.setValueAtTime((random() - 0.5) * 0.4, now);
    noiseEnvelope.gain.setValueAtTime(0.0001, now);
    noiseEnvelope.gain.linearRampToValueAtTime(0.3 + random() * 0.16, now + 0.003);
    noiseEnvelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    noise.connect(filter).connect(noiseEnvelope).connect(pan).connect(shotGain);
    shotGain.connect(shotBus);
    noise.start(now);
    noise.stop(now + duration);

    const body = context.createOscillator();
    const bodyEnvelope = context.createGain();
    const startFrequency = 58 + random() * 55;
    body.type = ['sine', 'triangle', 'sawtooth', 'sine'][shotStyle];
    body.frequency.setValueAtTime(startFrequency, now);
    body.frequency.exponentialRampToValueAtTime(30 + random() * 18, now + 0.09);
    bodyEnvelope.gain.setValueAtTime(0.0001, now);
    bodyEnvelope.gain.linearRampToValueAtTime(0.12 + random() * 0.09, now + 0.004);
    bodyEnvelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    body.connect(bodyEnvelope).connect(shotGain);
    body.start(now);
    body.stop(now + 0.125);

    activeShots++;
    onShotStateChange();
    let remainingSources = 2;
    const finishSource = () => {
      remainingSources--;
      if (remainingSources !== 0) return;
      noise.disconnect();
      filter.disconnect();
      noiseEnvelope.disconnect();
      pan.disconnect();
      body.disconnect();
      shotGain.disconnect();
      bodyEnvelope.disconnect();
      activeShots = Math.max(0, activeShots - 1);
      onShotStateChange();
    };
    noise.onended = finishSource;
    body.onended = finishSource;
    return true;
  }

  function playMusicNote() {
    if (!musicEnabled || musicVoices >= 8) return;
    const random = profile.random;
    const degree = profile.scale[Math.floor(random() * profile.scale.length)];
    const octave = random() < 0.22 ? 0 : random() < 0.72 ? 1 : 2;
    let midi = profile.rootMidi + degree + octave * 12;
    if (midi === previousMusicMidi) {
      const nextDegree = profile.scale[(profile.scale.indexOf(degree) + 1) % profile.scale.length];
      midi = profile.rootMidi + nextDegree + octave * 12;
    }
    previousMusicMidi = midi;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const duration = 1.2 + random() * 3.8;
    const volumeVariation = 0.72 + random() * 0.56;
    const startAt = context.currentTime + 0.015;
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    const toneStyle = nextMusicToneStyle();
    oscillator.type = toneStyle === 0 ? 'sine' : 'triangle';
    oscillator.frequency.setValueAtTime(frequency * (0.992 + random() * 0.016), startAt);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700 + random() * 1800, startAt);
    filter.Q.setValueAtTime(0.4 + random() * 1.2, startAt);
    envelope.gain.setValueAtTime(0.0001, startAt);
    envelope.gain.linearRampToValueAtTime((0.11 + random() * 0.08) * volumeVariation, startAt + 0.12 + random() * 0.18);
    envelope.gain.setTargetAtTime(0.0001, startAt + duration * 0.45, duration * 0.18);
    oscillator.connect(filter).connect(envelope).connect(musicBus);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration);
    musicVoices++;
    oscillator.onended = () => {
      oscillator.disconnect();
      filter.disconnect();
      envelope.disconnect();
      musicVoices = Math.max(0, musicVoices - 1);
    };

    if (random() < 0.24) {
      const harmonyMidi = midi + (random() < 0.5 ? 3 : 7);
      const harmony = context.createOscillator();
      const harmonyEnvelope = context.createGain();
      harmony.type = toneStyle === 0 ? 'triangle' : 'sine';
      harmony.frequency.setValueAtTime(440 * 2 ** ((harmonyMidi - 69) / 12), startAt);
      harmonyEnvelope.gain.setValueAtTime(0.0001, startAt);
      harmonyEnvelope.gain.linearRampToValueAtTime(0.045 * volumeVariation, startAt + 0.24);
      harmonyEnvelope.gain.setTargetAtTime(0.0001, startAt + duration * 0.45, duration * 0.18);
      harmony.connect(harmonyEnvelope).connect(musicBus);
      harmony.start(startAt);
      harmony.stop(startAt + duration);
      musicVoices++;
      harmony.onended = () => {
        harmony.disconnect();
        harmonyEnvelope.disconnect();
        musicVoices = Math.max(0, musicVoices - 1);
      };
    }
  }

  function scheduleMusicNote() {
    if (!musicEnabled) return;
    playMusicNote();
    musicTimer = setTimeout(scheduleMusicNote, profile.musicDelay * (0.65 + profile.random() * 0.9));
  }

  return {
    playShot,
    getNextEffectAlgorithm,
    isShotPlaying() {
      return activeShots > 0;
    },
    getToneType(baseType) {
      return ['sine', 'triangle', 'sawtooth'][nextEffectToneStyle()];
    },
    startMusic(level) {
      const boundedLevel = Math.max(0, Math.min(1, level));
      musicBus.gain.setTargetAtTime(boundedLevel, context.currentTime, 0.2);
      if (musicEnabled || boundedLevel <= 0) return;
      musicEnabled = true;
      scheduleMusicNote();
    },
    stopMusic() {
      musicEnabled = false;
      musicBus.gain.setTargetAtTime(0, context.currentTime, 0.08);
      if (musicTimer !== null) clearTimeout(musicTimer);
      musicTimer = null;
    },
    dispose() {
      this.stopMusic();
      shotBus.disconnect();
      musicBus.disconnect();
    }
  };
}
