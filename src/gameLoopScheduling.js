export const DEFAULT_RENDER_FPS = 30;

export function createRenderScheduler(targetFps = DEFAULT_RENDER_FPS) {
  if (!Number.isFinite(targetFps) || targetFps <= 0) {
    throw new RangeError('Render FPS target must be a positive finite number.');
  }

  const frameInterval = 1 / targetFps;
  let accumulatedTime = 0;

  return {
    reset() {
      accumulatedTime = 0;
    },
    shouldRender(deltaTime) {
      accumulatedTime += deltaTime;
      if (accumulatedTime < frameInterval) return false;
      accumulatedTime %= frameInterval;
      return true;
    }
  };
}

export function isClassicSimulationActive(state, benchmarkFrozen, gameMode) {
  return state === 'PLAYING' && !benchmarkFrozen && gameMode === 'game1';
}
