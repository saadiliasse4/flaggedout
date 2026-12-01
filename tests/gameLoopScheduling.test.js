import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRenderScheduler,
  DEFAULT_RENDER_FPS,
  isClassicSimulationActive
} from '../src/gameLoopScheduling.js';

test('defaults to 30 rendered frames per second while preserving callback updates', () => {
  assert.equal(DEFAULT_RENDER_FPS, 30);

  for (const callbackFps of [30, 60, 120]) {
    const scheduler = createRenderScheduler();
    let updateCount = 0;
    let renderCount = 0;

    for (let frame = 0; frame < callbackFps; frame++) {
      updateCount++;
      if (scheduler.shouldRender(1 / callbackFps)) renderCount++;
    }

    assert.equal(updateCount, callbackFps);
    assert.equal(renderCount, 30);
  }
});

test('render schedule can be reset when switching render modes', () => {
  const scheduler = createRenderScheduler();
  assert.equal(scheduler.shouldRender(1 / 60), false);

  scheduler.reset();

  assert.equal(scheduler.shouldRender(1 / 60), false);
  assert.equal(scheduler.shouldRender(1 / 60), true);
});

test('a delayed callback renders once without accumulating catch-up renders', () => {
  const scheduler = createRenderScheduler();

  assert.equal(scheduler.shouldRender(0.06), true);
  assert.equal(scheduler.shouldRender(0), false);
});

test('supports an explicit render FPS target', () => {
  const scheduler = createRenderScheduler(20);
  let renderCount = 0;

  for (let frame = 0; frame < 60; frame++) {
    if (scheduler.shouldRender(1 / 60)) renderCount++;
  }

  assert.equal(renderCount, 20);
});

test('only the selected game simulation is considered active', () => {
  assert.equal(isClassicSimulationActive('PLAYING', false, 'game1'), true);
  assert.equal(isClassicSimulationActive('PLAYING', false, 'game2'), false);
  assert.equal(isClassicSimulationActive('PLAYING', false, 'game3'), false);
  assert.equal(isClassicSimulationActive('MENU', false, 'game1'), false);
  assert.equal(isClassicSimulationActive('PLAYING', true, 'game1'), false);
});
