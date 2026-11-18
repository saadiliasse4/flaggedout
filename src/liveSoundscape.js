import { getLiveAudioProfile } from './audioProfile.js';

export function createLiveSoundscape(context, output, onShotStateChange = () => {}) {
  const profile = getLiveAudioProfile();
  const shotBus = context.createGain();
  const musicBus = context.createGain();
  shotBus.gain.value = 1;
  musicBus.gain.value = 0;
  shotBus.connect(output);
  musicBus.connect(output);
  let activeShots = 0;
  let musicTimer = null;
  let musicEnabled = false;
  let musicVoices = 0;

  function playShot(volume) {
    if (volume <= 0) return false;
    const now = context.currentTime;
    const random = profile.random;
    const duration = 0.105 + random() * 0.055;
    const shotGain = context.createGain();
    shotGain.gain.setValueAtTime(Math.min(1, volume * (0.82 + random() * 0.36)), now);
    const noiseSamples = Math.ceil(context.sampleRate * duration);
    const noiseBuffer = context.createBuffer(1, noiseSamples, context.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = random() * 2 - 1;

    const noise = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const noiseEnvelope = context.createGain();
    const pan = context.createStereoPanner();
    const styleFrequency = [900, 1350, 1900, 2450][profile.shotStyle];
    noise.buffer = noiseBuffer;
    noise.playbackRate.setValueAtTime(0.82 + random() * 0.36, now);
    filter.type = profile.shotStyle === 3 ? 'highpass' : 'bandpass';
    filter.frequency.setValueAtTime(styleFrequency * (0.78 + random() * 0.44), now);
    filter.Q.setValueAtTime(0.55 + random() * 1.25, now);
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
    body.type = 'sine';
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
      filter.disconnect();
      noiseEnvelope.disconnect();
      pan.disconnect();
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
    const midi = profile.rootMidi + degree + octave * 12;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const duration = 1.2 + random() * 3.8;
    const volumeVariation = 0.72 + random() * 0.56;
    const startAt = context.currentTime + 0.015;
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    oscillator.type = profile.toneStyle === 0 ? 'sine' : profile.toneStyle === 1 ? 'triangle' : 'sine';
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
      harmony.type = 'sine';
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
    isShotPlaying() {
      return activeShots > 0;
    },
    getToneType(baseType) {
      if (profile.toneStyle === 0 || baseType === 'sine') return baseType;
      if (baseType === 'triangle') return profile.toneStyle === 1 ? 'sine' : 'triangle';
      return profile.toneStyle === 1 ? 'triangle' : baseType;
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
