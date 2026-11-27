const SILENCE_THRESHOLD_DBFS = -60;

class FinalOutputMeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.windowSize = sampleRate;
    this.windowEnergySamples = new Float64Array(this.windowSize);
    this.windowEnergy = 0;
    this.windowIndex = 0;
    this.windowFrames = 0;
    this.sessionEnergy = 0;
    this.sessionFrames = 0;
    this.minimumActiveRmsDbfs = Infinity;
    this.maximumActiveRmsDbfs = -Infinity;
    this.samplePeak = 0;
    this.clippedSamples = 0;
    this.silentSeconds = 0;
    this.activeSeconds = 0;
    this.framesSinceReport = 0;
    this.hasFullWindowReport = false;
    this.port.onmessage = ({ data }) => {
      if (data?.type === 'reset') this.resetStatistics();
      else if (data?.type === 'account-silence') this.accountSilence(data.seconds);
    };
  }

  accountSilence(seconds) {
    const silentFrames = Math.max(0, Math.round(seconds * sampleRate));
    if (!silentFrames) return;
    this.sessionFrames += silentFrames;
    this.silentSeconds += silentFrames / sampleRate;
    if (silentFrames >= this.windowSize) {
      this.windowEnergySamples.fill(0);
      this.windowEnergy = 0;
      this.windowIndex = (this.windowIndex + silentFrames % this.windowSize) % this.windowSize;
      this.windowFrames = this.windowSize;
    } else {
      for (let frame = 0; frame < silentFrames; frame++) {
        this.windowEnergy -= this.windowEnergySamples[this.windowIndex];
        this.windowEnergySamples[this.windowIndex] = 0;
        this.windowIndex = (this.windowIndex + 1) % this.windowSize;
        this.windowFrames = Math.min(this.windowFrames + 1, this.windowSize);
      }
    }
    if (this.windowFrames === this.windowSize) this.hasFullWindowReport = true;
    this.framesSinceReport = 0;
    this.report();
  }

  resetStatistics() {
    this.windowEnergySamples.fill(0);
    this.windowEnergy = 0;
    this.windowIndex = 0;
    this.windowFrames = 0;
    this.sessionEnergy = 0;
    this.sessionFrames = 0;
    this.minimumActiveRmsDbfs = Infinity;
    this.maximumActiveRmsDbfs = -Infinity;
    this.samplePeak = 0;
    this.clippedSamples = 0;
    this.silentSeconds = 0;
    this.activeSeconds = 0;
    this.framesSinceReport = 0;
    this.hasFullWindowReport = false;
    this.report();
  }

  report() {
    const currentRmsDbfs = this.windowFrames === this.windowSize
      ? energyToDbfs(this.windowEnergy / this.windowSize)
      : null;
    if (currentRmsDbfs !== null) {
      const elapsed = this.hasFullWindowReport
        ? this.framesSinceReport / sampleRate
        : this.windowSize / sampleRate;
      if (currentRmsDbfs > SILENCE_THRESHOLD_DBFS) {
        this.activeSeconds += elapsed;
        this.minimumActiveRmsDbfs = Math.min(this.minimumActiveRmsDbfs, currentRmsDbfs);
        this.maximumActiveRmsDbfs = Math.max(this.maximumActiveRmsDbfs, currentRmsDbfs);
      } else {
        this.silentSeconds += elapsed;
      }
      this.hasFullWindowReport = true;
    }

    this.port.postMessage({
      type: 'statistics',
      data: {
        currentRmsDbfs,
        minimumActiveRmsDbfs: Number.isFinite(this.minimumActiveRmsDbfs) ? this.minimumActiveRmsDbfs : null,
        maximumActiveRmsDbfs: Number.isFinite(this.maximumActiveRmsDbfs) ? this.maximumActiveRmsDbfs : null,
        averageRmsDbfs: this.sessionFrames ? energyToDbfs(this.sessionEnergy / this.sessionFrames) : null,
        dynamicRangeDb: Number.isFinite(this.minimumActiveRmsDbfs) && Number.isFinite(this.maximumActiveRmsDbfs)
          ? this.maximumActiveRmsDbfs - this.minimumActiveRmsDbfs
          : null,
        samplePeakDbfs: this.samplePeak > 0 ? 20 * Math.log10(this.samplePeak) : null,
        truePeakDbtp: null,
        integratedLufs: null,
        clippedSamples: this.clippedSamples,
        activeSeconds: this.activeSeconds,
        silentSeconds: this.silentSeconds,
        sessionSeconds: this.sessionFrames / sampleRate
      }
    });
  }

  process(inputs, outputs) {
    const mixedInputs = inputs.filter((input) => input.length > 0);
    const output = outputs[0] ?? [];
    const frameCount = output[0]?.length
      ?? (mixedInputs.reduce((maximum, input) => Math.max(maximum, input[0]?.length ?? 0), 0) || 128);
    for (let channel = 0; channel < output.length; channel++) {
      const target = output[channel];
      target.fill(0);
      for (const input of mixedInputs) {
        const source = input[Math.min(channel, input.length - 1)];
        if (!source) continue;
        const frames = Math.min(frameCount, source.length);
        for (let frame = 0; frame < frames; frame++) target[frame] += source[frame];
      }
    }

    const channelCount = Math.max(1, output.length);
    for (let frame = 0; frame < frameCount; frame++) {
      let frameEnergy = 0;
      for (let channel = 0; channel < output.length; channel++) {
        const sample = output[channel][frame] ?? 0;
        const magnitude = Math.abs(sample);
        this.samplePeak = Math.max(this.samplePeak, magnitude);
        if (magnitude >= 1) this.clippedSamples++;
        frameEnergy += sample * sample;
      }
      frameEnergy /= channelCount;
      this.sessionEnergy += frameEnergy;
      this.sessionFrames++;
      this.windowEnergy += frameEnergy - this.windowEnergySamples[this.windowIndex];
      this.windowEnergySamples[this.windowIndex] = frameEnergy;
      this.windowIndex = (this.windowIndex + 1) % this.windowSize;
      this.windowFrames = Math.min(this.windowFrames + 1, this.windowSize);
      this.framesSinceReport++;
    }

    if (this.framesSinceReport >= sampleRate / 10) {
      this.report();
      this.framesSinceReport = 0;
    }
    return true;
  }
}

function energyToDbfs(energy) {
  return energy > 0 ? 10 * Math.log10(energy) : -Infinity;
}

registerProcessor('flaggedout-final-output-meter', FinalOutputMeterProcessor);
