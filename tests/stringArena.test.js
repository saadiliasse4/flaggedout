import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountries } from '../src/flags.js';
import { StringArena } from '../src/stringArena.js';

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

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

test('prepares exactly 120 strings for regular and final rounds', () => {
  for (const countryCount of [5, 6]) {
    const countries = getCountries().slice(0, countryCount);
    const arena = new StringArena(
      { getContext: () => ({}) },
      { countries, layoutRandom: seededRandom(2026 + countryCount) }
    );
    arena.prepareIntro(countries);

    for (const ball of arena.balls) {
      const mainCount = ball.s.filter((string) => string.layoutGroup === 'main').length;
      const extraCount = ball.s.filter((string) => string.layoutGroup === 'extra').length;
      assert.equal(ball.s.length, 120);
      assert.equal(mainCount, 120 - ball.stringLayout.extraCount);
      assert.equal(extraCount, ball.stringLayout.extraCount);
      assert.ok([5, 6].includes(extraCount));
      assert.equal(ball.stringLayout.mainCount + extraCount, 120);
      assert.equal(ball.wallStringPatterns.length, 4);
      assert.ok(ball.stringLayout.mainSpan >= 0.266);
      assert.ok(ball.stringLayout.mainSpan <= 1);
      assert.ok(ball.stringLayout.densityExponent >= 0.65);
      assert.ok(ball.stringLayout.densityExponent <= 2.2);
      assert.ok(Math.abs(ball.stringLayout.angularOffset) <= 0.15);
      if (ball.stringLayout.splitFan) {
        assert.ok(ball.stringLayout.splitGap >= 0.04);
        assert.ok(ball.stringLayout.splitGap <= 0.176);
      }
    }
  }
});

test('preserves configurable string totals and varies layouts per ball and round', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena(
    { getContext: () => ({}) },
    {
      countries,
      initialStrings: 137,
      layoutRandom: seededRandom(5519)
    }
  );
  arena.prepareIntro(countries);
  const firstRound = arena.balls.map((ball) => ball.stringLayout.signature);

  assert.ok(arena.balls.every((ball) => ball.s.length === 137));
  assert.equal(new Set(firstRound.map((signature) => JSON.stringify(signature))).size, 5);

  arena.prepareIntro(countries);
  const secondRound = arena.balls.map((ball) => ball.stringLayout.signature);
  assert.ok(secondRound.some((signature, index) => (
    JSON.stringify(signature) !== JSON.stringify(firstRound[index])
  )));
});

test('rejects repeated layouts with bounded attempts and keeps bounded round history', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena(
    { getContext: () => ({}) },
    { countries, layoutRandom: () => 0.5 }
  );

  for (let round = 0; round < 8; round += 1) {
    arena.prepareIntro(countries);
    assert.ok(arena.layoutGenerationStats.maxAttemptsPerBall <= 8);
    assert.ok(arena.layoutGenerationStats.candidateAttempts <= countries.length * 8);
    assert.ok(arena.layoutGenerationStats.rejectedCandidates > 0);
    assert.equal(
      arena.layoutGenerationStats.fallbackLayouts,
      round === 0 ? countries.length - 1 : countries.length
    );
    assert.ok(arena.stringLayoutHistory.length <= 4);
    arena.finishIntro();
  }

  assert.equal(arena.stringLayoutHistory.length, 4);
  assert.ok(arena.layoutGenerationStats.fallbackLayouts > 0);
});

test('keeps prepared anchors stable through the intro and battle transition', () => {
  const countries = getCountries().slice(0, 5);
  const arena = new StringArena(
    { getContext: () => ({}) },
    { countries, layoutRandom: seededRandom(247) }
  );
  arena.prepareIntro(countries);
  const layoutSignatures = arena.balls.map((ball) => ball.stringLayout.signature);
  const anchors = arena.balls.map((ball) => ball.s.map(({ x, y, layoutGroup }) => (
    { x, y, layoutGroup }
  )));

  arena.finishIntro();
  arena.step(0.01);

  assert.deepEqual(arena.balls.map((ball) => ball.stringLayout.signature), layoutSignatures);
  assert.deepEqual(
    arena.balls.map((ball) => ball.s.map(({ x, y, layoutGroup }) => (
      { x, y, layoutGroup }
    ))),
    anchors
  );
});

test('keeps layout randomness independent from the piano random stream', () => {
  const countries = getCountries().slice(0, 5);
  const audioRandomA = seededRandom(701);
  const audioRandomB = seededRandom(701);
  const first = new StringArena(
    { getContext: () => ({}) },
    {
      countries,
      audioRandom: audioRandomA,
      layoutRandom: seededRandom(11)
    }
  );
  const second = new StringArena(
    { getContext: () => ({}) },
    {
      countries,
      audioRandom: audioRandomB,
      layoutRandom: seededRandom(12)
    }
  );

  first.prepareIntro(countries);
  second.prepareIntro(countries);

  assert.equal(audioRandomA(), audioRandomB());
  assert.notDeepEqual(
    first.balls[0].stringLayout.signature,
    second.balls[0].stringLayout.signature
  );
});

test('generates varied in-range melodies for each round without using gameplay randomness', () => {
  const arena = new StringArena(
    { getContext: () => ({}) },
    { countries: getCountries().slice(0, 5), audioRandom: seededRandom(9142) }
  );
  const getNotesWithoutGameplayRandom = () => {
    const originalRandom = Math.random;
    Math.random = () => {
      throw new Error('Melody generation must not consume gameplay randomness.');
    };
    try {
      return Array.from({ length: 256 }, () => arena.melody.next());
    } finally {
      Math.random = originalRandom;
    }
  };

  const firstRound = getNotesWithoutGameplayRandom();
  arena.reset();
  const nextRound = getNotesWithoutGameplayRandom();

  for (const melody of [firstRound, nextRound]) {
    assert.ok(melody.every((note) => note >= 60 && note <= 95));
    assert.ok(new Set(melody).size >= 20);
    assert.ok(melody.every((note, index) => index === 0 || note !== melody[index - 1]));
    assert.notDeepEqual(melody.slice(0, 64), melody.slice(64, 128));
  }
  assert.notDeepEqual(firstRound, nextRound);
});

test('pre-generates and caches all 36 piano buffers before playback', async () => {
  let audioContext;
  class MockAudioContext {
    constructor() {
      audioContext = this;
      this.sampleRate = 1000;
      this.currentTime = 0;
      this.state = 'suspended';
      this.destination = {};
      this.createdBuffers = 0;
    }

    createNode(properties = {}) {
      return {
        ...properties,
        connect() { return this; },
        disconnect() {},
        start() {},
        stop() {}
      };
    }

    createDynamicsCompressor() {
      return this.createNode({ threshold: { value: 0 }, ratio: { value: 0 } });
    }

    createGain() {
      return this.createNode({
        gain: {
          value: 0,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
          cancelScheduledValues() {},
          setTargetAtTime() {}
        }
      });
    }

    createBuffer(_channels, length) {
      this.createdBuffers += 1;
      return { getChannelData: () => new Float32Array(length) };
    }

    createBufferSource() {
      return this.createNode({ buffer: null, onended: null });
    }

    resume() {
      this.state = 'running';
      return Promise.resolve();
    }
  }

  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { AudioContext: MockAudioContext }
  });
  const arena = new StringArena(
    { getContext: () => ({}) },
    { countries: getCountries().slice(0, 5), audioRandom: seededRandom(42) }
  );
  const originalRandom = Math.random;

  try {
    Math.random = () => {
      throw new Error('Piano buffer generation and playback must not consume gameplay randomness.');
    };
    await arena.enableSound();
    assert.equal(audioContext.createdBuffers, 36);
    assert.deepEqual(
      [...arena.samples.keys()],
      Array.from({ length: 36 }, (_, index) => index + 60)
    );

    arena.play();
    assert.equal(audioContext.createdBuffers, 36);
  } finally {
    Math.random = originalRandom;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  }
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
  const layoutAttempts = arena.layoutGenerationStats.candidateAttempts;
  const initialStringCount = ball.s.length;
  const wallPatternCount = ball.wallStringPatterns[0].length;

  arena.step(0.1);

  assert.ok(ball.vx < 0);
  assert.equal(ball.target, null);
  assert.equal(ball.s.length, initialStringCount + wallPatternCount);
  assert.equal(arena.layoutGenerationStats.candidateAttempts, layoutAttempts);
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
