import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountries } from '../src/flags.js';
import { StringArena } from '../src/stringArena.js';

test('holds the selected balls at their spawn points until their entry flags land', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries });
  arena.prepareIntro(countries);
  const spawnPositions = arena.balls.map(({ x, y }) => ({ x, y }));

  assert.equal(arena.introActive, true);
  arena.step(2);
  assert.equal(arena.elapsed, 0);
  assert.deepEqual(arena.balls.map(({ x, y }) => ({ x, y })), spawnPositions);

  arena.revealIntroBall(countries[0].code);
  assert.deepEqual([...arena.introVisibleCodes], [countries[0].code]);
  arena.finishIntro();
  assert.equal(arena.introActive, false);
  assert.equal(arena.introVisibleCodes.size, 0);
  arena.step(0.1);
  assert.equal(arena.elapsed, 0.1);
});

test('adds ten percent of base speed and starts a visible boost trail', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries });
  const ball = arena.balls[0];
  const initialSpeed = Math.hypot(ball.vx, ball.vy);

  assert.equal(arena.applySpeedBoost(ball.code.toLowerCase()), true);
  assert.equal(Math.round(Math.hypot(ball.vx, ball.vy) - initialSpeed), 15);
  assert.equal(ball.speedBoostPercent, 10);
  assert.equal(ball.speedBoostActive, true);
  assert.equal(arena.fx.at(-1).color, '#ff9c3d');
  assert.equal(arena.applySpeedBoost('unknown'), false);

  arena.update(1);
  assert.equal(ball.speedBoostActive, true);
  arena.reset();
  assert.equal(arena.balls[0].speedBoostActive, false);
});

test('stacks separate boosts on the same country without changing other countries', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries });
  const [boostedBall, untouchedBall] = arena.balls;
  const initialBoostedSpeed = Math.hypot(boostedBall.vx, boostedBall.vy);
  const initialUntouchedSpeed = Math.hypot(untouchedBall.vx, untouchedBall.vy);

  assert.equal(arena.applySpeedBoost(boostedBall.code, 10), true);
  assert.equal(arena.applySpeedBoost(boostedBall.code, 10), true);

  assert.equal(boostedBall.speedBoostPercent, 20);
  assert.equal(Math.round(Math.hypot(boostedBall.vx, boostedBall.vy) - initialBoostedSpeed), 30);
  assert.equal(Math.hypot(untouchedBall.vx, untouchedBall.vy), initialUntouchedSpeed);
});

test('preserves each country speed through a head-on collision', () => {
  const countries = getCountries().slice(0, 5);
  let collisionSounds = 0;
  const arena = new StringArena({ getContext: () => ({}) }, {
    countries,
    onCollision: () => { collisionSounds += 1; }
  });
  const [boostedBall, normalBall, ...otherBalls] = arena.balls;
  for (const ball of otherBalls) ball.dead = true;
  assert.equal(arena.applySpeedBoost(boostedBall.code, 10), true);
  assert.equal(arena.applySpeedBoost(boostedBall.code, 10), true);

  boostedBall.x = 300;
  boostedBall.y = 300;
  boostedBall.vx = 180;
  boostedBall.vy = 0;
  normalBall.x = 350;
  normalBall.y = 300;
  normalBall.vx = -150;
  normalBall.vy = 0;
  arena.elapsed = 1.5;

  arena.step(0);

  assert.ok(Math.abs(Math.hypot(boostedBall.vx, boostedBall.vy) - 180) < 1e-9);
  assert.ok(Math.abs(Math.hypot(normalBall.vx, normalBall.vy) - 150) < 1e-9);
  assert.ok(boostedBall.vx < 0);
  assert.ok(normalBall.vx > 0);
  assert.equal(collisionSounds, 1);

  boostedBall.x = 300;
  normalBall.x = 350;
  boostedBall.vx = -180;
  normalBall.vx = 150;
  arena.step(0);
  assert.equal(collisionSounds, 1);
});

test('restores a country speed when a collision momentarily stops its velocity', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries });
  const [boostedBall, normalBall, ...otherBalls] = arena.balls;
  for (const ball of otherBalls) ball.dead = true;
  assert.equal(arena.applySpeedBoost(boostedBall.code, 10), true);

  boostedBall.x = 300;
  boostedBall.y = 300;
  boostedBall.vx = 165;
  boostedBall.vy = 0;
  normalBall.x = 350;
  normalBall.y = 300;
  normalBall.vx = 0;
  normalBall.vy = 0;
  arena.elapsed = 1.5;

  arena.step(0);

  assert.ok(Math.abs(Math.hypot(boostedBall.vx, boostedBall.vy) - 165) < 1e-9);
  assert.ok(Math.abs(Math.hypot(normalBall.vx, normalBall.vy) - 150) < 1e-9);
});
