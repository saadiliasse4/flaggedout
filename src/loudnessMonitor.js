export function calculateRmsDbfs(samples) {
  if (samples.length === 0) return -Infinity;
  let sumSquares = 0;
  for (const sample of samples) sumSquares += sample * sample;
  const rms = Math.sqrt(sumSquares / samples.length);
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

export async function connectFinalOutputMonitor(context, source, output, onStatistics, additionalSources = []) {
  if (!context.audioWorklet || typeof AudioWorkletNode === 'undefined') {
    throw new Error('AudioWorklet is not supported in this browser.');
  }
  await context.audioWorklet.addModule(new URL('./finalOutputMeterProcessor.js', import.meta.url));
  if (context.state === 'closed') throw new Error('Audio context closed before loudness monitoring started.');
  const node = new AudioWorkletNode(context, 'flaggedout-final-output-meter', {
    numberOfInputs: 1 + additionalSources.length,
    numberOfOutputs: 1,
    channelCount: 2,
    channelCountMode: 'max',
    outputChannelCount: [2]
  });
  node.port.onmessage = ({ data }) => {
    if (data?.type === 'statistics') onStatistics(data.data);
  };
  let suspendedAt = context.state === 'suspended' ? performance.now() : null;
  const onStateChange = () => {
    if (context.state === 'suspended') {
      if (suspendedAt === null) suspendedAt = performance.now();
    } else if (context.state === 'running' && suspendedAt !== null) {
      const seconds = (performance.now() - suspendedAt) / 1000;
      suspendedAt = null;
      node.port.postMessage({ type: 'account-silence', seconds });
    }
  };
  context.addEventListener('statechange', onStateChange);
  try {
    source.connect(node, 0, 0);
    additionalSources.forEach((additionalSource, index) => {
      additionalSource.connect(node, 0, index + 1);
    });
    node.connect(output);
    source.disconnect(output);
    additionalSources.forEach((additionalSource) => additionalSource.disconnect(output));
  } catch (error) {
    context.removeEventListener('statechange', onStateChange);
    source.disconnect(node);
    additionalSources.forEach((additionalSource) => additionalSource.disconnect(node));
    node.disconnect();
    node.port.close();
    throw error;
  }
  let disposed = false;
  return {
    reset() {
      if (disposed) return;
      if (suspendedAt !== null) suspendedAt = performance.now();
      node.port.postMessage({ type: 'reset' });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      context.removeEventListener('statechange', onStateChange);
      node.port.onmessage = null;
      source.disconnect(node);
      additionalSources.forEach((additionalSource) => additionalSource.disconnect(node));
      node.disconnect();
      node.port.close();
      if (context.state !== 'closed') {
        source.connect(output);
        additionalSources.forEach((additionalSource) => additionalSource.connect(output));
      }
    }
  };
}
