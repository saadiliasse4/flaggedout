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

test('draws the configured battle label inside the arena', () => {
  const drawnTexts = [];
  const outlinedTexts = [];
  const drawnBoxes = [];
  const context = new Proxy({
    fillText: (...args) => drawnTexts.push(args),
    strokeText: (...args) => outlinedTexts.push(args),
    fillRect: (...args) => drawnBoxes.push(args),
    strokeRect: (...args) => drawnBoxes.push(args)
  }, {
    get(target, property) {
      return property in target ? target[property] : () => {};
    }
  });
  const arena = new StringArena({
    width: 600,
    height: 600,
    getContext: () => context
  }, { countries: getCountries().slice(0, 5) });
  arena.balls = [];
  arena.introActive = true;
  arena.setBattleLabel('GRAND FINAL');

  arena.draw();

  assert.deepEqual(drawnTexts, [['GRAND FINAL', arena.C, arena.C]]);
  assert.deepEqual(outlinedTexts, [['GRAND FINAL', arena.C, arena.C]]);
  assert.deepEqual(drawnBoxes, []);
});

test('steers balls out of the arena center toward the wall', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries });
  const [ball, ...otherBalls] = arena.balls;
  for (const other of otherBalls) other.dead = true;
  ball.x = arena.C + 40;
  ball.y = arena.C;
  ball.vx = 0;
  ball.vy = ball.baseSpeed;
  ball.think = 0;
  arena.elapsed = 4.5;
  arena.rand = (minimum) => minimum;

  arena.steer(ball, 0.1);

  assert.equal(ball.target.type, 'wall');
  assert.ok(ball.vx * (ball.x - arena.C) + ball.vy * (ball.y - arena.C) > 0);
});

test('periodically steers toward the farthest opponent to encourage head-on encounters', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries });
  const [ball, nearbyOpponent, farOpponent, ...otherBalls] = arena.balls;
  for (const other of otherBalls) other.dead = true;
  ball.x = arena.C;
  ball.y = arena.C + 40;
  ball.vx = ball.baseSpeed;
  ball.vy = 0;
  nearbyOpponent.x = arena.C + 60;
  nearbyOpponent.y = arena.C + 40;
  farOpponent.x = arena.C - 180;
  farOpponent.y = arena.C + 40;
  ball.think = 0;
  arena.elapsed = 4.5;
  arena.rand = (minimum, maximum) => minimum + (maximum - minimum) * 0.8;

  arena.steer(ball, 0.1);

  assert.equal(ball.target.type, 'ball');
  assert.equal(ball.target.owner, farOpponent);
  assert.ok(ball.vy > 0);
});

test('reflects a wall-bound ball and releases its wall target on impact', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena({ getContext: () => ({}) }, { countries, speed: 1 });
  const [ball, ...otherBalls] = arena.balls;
  for (const other of otherBalls) other.dead = true;
  ball.x = arena.C + arena.R - arena.BR - 1;
  ball.y = arena.C;
  ball.vx = ball.baseSpeed;
  ball.vy = 0;
  ball.target = { type: 'wall', x: arena.C + arena.R, y: arena.C };
  ball.think = 1;
  arena.elapsed = 4.5;
  arena.rand = (minimum) => minimum;

  arena.step(0.1);

  assert.ok(ball.vx < 0);
  assert.equal(ball.target, null);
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

test('cuts a string at the same point while reusing the arena scratch result', () => {
  const countries = getCountries().slice(0, 5);
  const cuts = [];
  const arena = new StringArena({ getContext: () => ({}) }, {
    countries,
    onCut: (cut) => cuts.push(cut)
  });
  const [owner, attacker, ...otherBalls] = arena.balls;
  for (const ball of otherBalls) ball.dead = true;
  owner.x = 240;
  owner.y = 300;
  owner.s = [{ x: 360, y: 300, age: 0.2 }];
  attacker.x = 300;
  attacker.y = 300;
  attacker.s = [];
  arena.elapsed = 1.5;

  arena.step(0);

  assert.equal(owner.s.length, 0);
  assert.deepEqual(cuts, [{ owner: owner.name, attacker: attacker.name, total: 1 }]);
  assert.deepEqual(
    { x: arena.fx[0].x, y: arena.fx[0].y },
    { x: 300, y: 300 }
  );
});

test('catches up delayed frames in bounded ten-millisecond substeps across updates', () => {
  const arena = new StringArena({ getContext: () => ({}) }, { countries: getCountries().slice(0, 5) });
  const stepDeltas = [];
  const stepsPerUpdate = [];
  arena.step = (delta) => stepDeltas.push(delta);
  const updateAndRecord = (delta) => {
    const previousStepCount = stepDeltas.length;
    arena.update(delta);
    stepsPerUpdate.push(stepDeltas.length - previousStepCount);
  };

  updateAndRecord(0.55);
  for (let update = 0; update < 6; update++) updateAndRecord(0);

  assert.equal(stepDeltas.length, 56);
  assert.ok(Math.max(...stepDeltas) <= 0.01);
  assert.ok(Math.abs(stepDeltas.reduce((total, delta) => total + delta, 0) - 0.55) < 1e-12);
  assert.ok(Math.max(...stepsPerUpdate) <= 8);

  stepDeltas.length = 0;
  stepsPerUpdate.length = 0;
  updateAndRecord(1);
  for (let update = 0; update < 7; update++) updateAndRecord(0);

  assert.equal(stepDeltas.length, 60);
  assert.ok(Math.max(...stepDeltas) <= 0.01);
  assert.ok(Math.abs(stepDeltas.reduce((total, delta) => total + delta, 0) - 0.6) < 1e-12);
  assert.ok(Math.max(...stepsPerUpdate) <= 8);
});
