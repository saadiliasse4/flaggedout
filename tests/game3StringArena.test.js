import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountries } from '../src/flags.js';
import { StringArena as Game3StringArena } from '../src/game3StringArena.js';

function createArena() {
  const countries = getCountries().slice(0, 5);
  return new Game3StringArena({ getContext: () => ({}) }, { countries });
}

test('preserves the original 90-string fan layout for each country', () => {
  const arena = createArena();

  assert.equal(arena.initialStrings, 90);
  for (const ball of arena.balls) {
    assert.ok([89, 90, 91].includes(ball.s.length));
    assert.ok([5, 6].includes(ball.s.filter((string) => string.main).length));
    assert.ok([84, 85].includes(ball.s.filter((string) => !string.main).length));
  }
});

test('keeps the original arena speed and 1.5-second movement delay', () => {
  const arena = createArena();
  const startPositions = arena.balls.map(({ x, y }) => ({ x, y }));

  assert.equal(arena.speed, 0.45);
  arena.step(1.49);
  assert.deepEqual(arena.balls.map(({ x, y }) => ({ x, y })), startPositions);

  arena.step(0.02);
  assert.ok(arena.balls.some(({ x, y }, index) =>
    x !== startPositions[index].x || y !== startPositions[index].y
  ));
});
