import { getFlagUrl } from './flags.js';

const DEFAULT_COUNTRIES = [
  { code: 'MA', flag: '🇲🇦', name: 'Morocco' },
  { code: 'BR', flag: '🇧🇷', name: 'Brazil' },
  { code: 'US', flag: '🇺🇸', name: 'USA' },
  { code: 'JP', flag: '🇯🇵', name: 'Japan' },
  { code: 'FR', flag: '🇫🇷', name: 'France' }
];

const COUNTRY_COLOR_PALETTE = Array.from(
  { length: 360 },
  (_, hue) => `hsl(${hue} 88% 62%)`
);
const BALL_BASE_SPEED = 150;
const MAX_CATCH_UP_SECONDS = 0.6;
const MAX_SIMULATION_BATCH_SECONDS = 0.04;
const MAX_SIMULATION_BATCHES_PER_UPDATE = 2;
const SIMULATION_SUBSTEPS = 4;

const flagImages = new Map();

function getCountryFlagImage(code) {
  const normalizedCode = String(code || '').toUpperCase();
  if (!normalizedCode) return null;
  if (!flagImages.has(normalizedCode)) {
    const image = new Image();
    image.src = getFlagUrl(normalizedCode);
    flagImages.set(normalizedCode, image);
  }
  return flagImages.get(normalizedCode);
}

function drawCountryFlag(context, code, centerX, centerY, size) {
  const left = centerX - size / 2;
  const top = centerY - size / 2;
  const image = getCountryFlagImage(code);
  if (image?.complete && image.naturalWidth > 0) {
    context.save();
    context.beginPath();
    context.arc(centerX, centerY, size / 2, 0, Math.PI * 2);
    context.clip();
    context.drawImage(image, left, top, size, size);
    context.restore();
    return true;
  }

  context.save();
  context.beginPath();
  context.arc(centerX, centerY, size / 2, 0, Math.PI * 2);
  context.clip();

  if (code === 'MA') {
    context.fillStyle = '#c1272d';
    context.fillRect(left, top, size, size);
    context.strokeStyle = '#006233';
    context.lineWidth = size * 0.055;
    context.beginPath();
    for (let point = 0; point < 10; point++) {
      const angle = -Math.PI / 2 + point * Math.PI / 5;
      const radius = point % 2 === 0 ? size * 0.25 : size * 0.1;
      const x = centerX + Math.cos(angle) * radius;
      const y = centerY + Math.sin(angle) * radius;
      if (point === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.closePath();
    context.stroke();
  } else if (code === 'BR') {
    context.fillStyle = '#009739';
    context.fillRect(left, top, size, size);
    context.fillStyle = '#ffdf00';
    context.beginPath();
    context.moveTo(centerX, top + size * 0.18);
    context.lineTo(left + size * 0.86, centerY);
    context.lineTo(centerX, top + size * 0.82);
    context.lineTo(left + size * 0.14, centerY);
    context.closePath();
    context.fill();
    context.fillStyle = '#002776';
    context.beginPath();
    context.arc(centerX, centerY, size * 0.19, 0, Math.PI * 2);
    context.fill();
  } else if (code === 'US') {
    context.fillStyle = '#ffffff';
    context.fillRect(left, top, size, size);
    const stripeHeight = size / 13;
    context.fillStyle = '#b22234';
    for (let stripe = 0; stripe < 13; stripe += 2) {
      context.fillRect(left, top + stripe * stripeHeight, size, stripeHeight);
    }
    context.fillStyle = '#3c3b6e';
    context.fillRect(left, top, size * 0.48, stripeHeight * 7);
    context.fillStyle = '#ffffff';
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 3; column++) {
        context.beginPath();
        context.arc(
          left + size * (0.08 + column * 0.15),
          top + stripeHeight * (0.8 + row * 1.65),
          size * 0.022,
          0,
          Math.PI * 2
        );
        context.fill();
      }
    }
  } else if (code === 'JP') {
    context.fillStyle = '#ffffff';
    context.fillRect(left, top, size, size);
    context.fillStyle = '#bc002d';
    context.beginPath();
    context.arc(centerX, centerY, size * 0.23, 0, Math.PI * 2);
    context.fill();
  } else if (code === 'FR') {
    context.fillStyle = '#0055a4';
    context.fillRect(left, top, size / 3, size);
    context.fillStyle = '#ffffff';
    context.fillRect(left + size / 3, top, size / 3, size);
    context.fillStyle = '#ef4135';
    context.fillRect(left + size * 2 / 3, top, size / 3, size);
  } else {
    context.restore();
    return false;
  }

  context.restore();
  return true;
}

function drawFlagBall(context, ball, radius) {
  const { x, y } = ball;
  context.save();
  context.shadowColor = ball.color;
  context.shadowBlur = radius * 0.42;
  context.beginPath();
  context.arc(x, y, radius * 0.96, 0, Math.PI * 2);
  context.fillStyle = '#080d18';
  context.fill();
  context.restore();

  const flagRadius = radius * 0.82;
  if (!drawCountryFlag(context, ball.code, x, y, flagRadius * 2)) {
    context.beginPath();
    context.arc(x, y, flagRadius, 0, Math.PI * 2);
    context.fillStyle = ball.color;
    context.fill();
  }

  context.save();
  context.beginPath();
  context.arc(x, y, flagRadius, 0, Math.PI * 2);
  context.clip();
  const shine = context.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
  shine.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  shine.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)');
  shine.addColorStop(1, 'rgba(0, 0, 0, 0.2)');
  context.fillStyle = shine;
  context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  context.restore();

  context.beginPath();
  context.arc(x, y, flagRadius + radius * 0.035, 0, Math.PI * 2);
  context.strokeStyle = 'rgba(8, 13, 24, 0.9)';
  context.lineWidth = radius * 0.11;
  context.stroke();

  context.beginPath();
  context.arc(x, y, radius * 0.94, 0, Math.PI * 2);
  context.strokeStyle = ball.color;
  context.lineWidth = radius * 0.09;
  context.stroke();

  context.beginPath();
  context.arc(x, y, radius * 0.94, -Math.PI * 0.86, -Math.PI * 0.28);
  context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  context.lineWidth = Math.max(1, radius * 0.035);
  context.stroke();
}

function restoreBallSpeed(ball, fallbackAngle = 0) {
  const speed = Math.hypot(ball.vx, ball.vy);
  const targetSpeed = ball.baseSpeed * (1 + ball.speedBoostPercent / 100);
  if (speed <= 0) {
    ball.vx = Math.cos(fallbackAngle) * targetSpeed;
    ball.vy = Math.sin(fallbackAngle) * targetSpeed;
    return;
  }
  const scale = targetSpeed / speed;
  ball.vx *= scale;
  ball.vy *= scale;
}

const MELODY = [
  72, 76, 79, 76, 74, 76, 72, 67, 69, 72, 76, 81, 79, 76, 72, 69,
  71, 74, 77, 79, 77, 74, 71, 67, 72, 76, 79, 84, 83, 79, 76, 74,
  77, 81, 84, 81, 79, 77, 76, 72, 74, 77, 81, 86, 84, 81, 77, 74,
  71, 74, 79, 83, 81, 79, 74, 71, 72, 76, 79, 81, 79, 76, 74, 72
];

export class StringArena {
  constructor(canvas, {
    countries = DEFAULT_COUNTRIES,
    speed = 0.45,
    initialStrings = 90,
    onCut = () => {},
    onCollision = () => {},
    onEliminate = () => {},
    onWinner = () => {}
  } = {}) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not create the String Arena Canvas 2D context.');

    Object.assign(this, {
      canvas,
      g: context,
      countries,
      speed,
      initialStrings,
      onCut,
      onCollision,
      onEliminate,
      onWinner,
      battleLabel: '',
      C: 300,
      R: 280,
      BR: 28,
      closestResult: { x: 0, y: 0, d: 0 },
      eliminatedScratch: [],
      pendingSimulationTime: 0,
      introActive: false,
      introVisibleCodes: new Set(),
      samples: new Map(),
      voices: [],
      audio: false
    });
    this.reset();
  }

  rand(minimum, maximum) {
    return minimum + Math.random() * (maximum - minimum);
  }

  anchor(ball, angle, main) {
    ball.s.push({
      x: 300 + 280 * Math.cos(angle),
      y: 300 + 280 * Math.sin(angle),
      main,
      age: 0
    });
  }

  add(ball, angle) {
    const count = Math.random() < 0.5 ? 5 : 6;
    const angles = [0];
    for (let index = 1; index < count; index++) {
      angles.push(angles[index - 1] + this.rand(0.012, 0.045));
    }
    const midpoint = angles[count - 1] / 2;
    for (const offset of angles) this.anchor(ball, angle + offset - midpoint, true);
  }

  reset() {
    this.silence();
    this.cuts = 0;
    this.collisions = 0;
    this.elapsed = 0;
    this.pendingSimulationTime = 0;
    this.winner = null;
    this.fx = [];
    this.eliminatedScratch.length = 0;
    this.introActive = false;
    this.introVisibleCodes.clear();

    const rotation = this.rand(0, Math.PI * 2);
    const colorOffset = this.rand(0, COUNTRY_COLOR_PALETTE.length);
    this.balls = this.countries.map((country, index) => {
      const angle = index * Math.PI * 2 / this.countries.length + rotation;
      const direction = angle + this.rand(-0.55, 0.55);
      const ball = {
        ...country,
        color: COUNTRY_COLOR_PALETTE[
          Math.floor((colorOffset + index * 137.508) % COUNTRY_COLOR_PALETTE.length)
        ],
        style: index % 5,
        x: 300 + 85 * Math.cos(angle),
        y: 300 + 85 * Math.sin(angle),
        baseSpeed: BALL_BASE_SPEED,
        speedBoostPercent: 0,
        speedBoostActive: false,
        vx: BALL_BASE_SPEED * Math.cos(direction),
        vy: BALL_BASE_SPEED * Math.sin(direction),
        s: [],
        stringBuffer: [],
        dead: false,
        target: null,
        think: this.rand(0.1, 0.6)
      };
      const count = Math.random() < 0.5 ? 5 : 6;
      const span = this.rand(0.25, 0.48);
      const regularStringCount = this.initialStrings - count;
      for (let index = 0; index < regularStringCount; index++) {
        const offset = span * index / Math.max(1, regularStringCount - 1);
        this.anchor(ball, angle - span / 2 + offset + this.rand(-0.001, 0.001), false);
      }
      this.add(ball, angle + this.rand(-0.09, 0.09));
      return ball;
    });
  }

  prepareIntro(countries) {
    this.countries = countries;
    this.reset();
    this.introActive = true;
  }

  revealIntroBall(code) {
    if (this.introActive) this.introVisibleCodes.add(String(code).toUpperCase());
  }

  finishIntro() {
    this.introActive = false;
    this.introVisibleCodes.clear();
  }

  setBattleLabel(label) {
    this.battleLabel = label;
  }

  applySpeedBoost(countryCode, boostPercent = 10) {
    if (this.winner || !Number.isFinite(boostPercent) || boostPercent <= 0) return false;
    const code = String(countryCode || '').toUpperCase();
    const ball = this.balls.find((candidate) => candidate.code === code && !candidate.dead);
    if (!ball) return false;

    if (Math.hypot(ball.vx, ball.vy) <= 0) return false;
    ball.speedBoostPercent += boostPercent;
    restoreBallSpeed(ball);
    ball.speedBoostActive = true;
    this.fx.push({ x: ball.x, y: ball.y, t: 0, color: '#ff9c3d', style: 1 });
    return true;
  }

  async enableSound() {
    if (!this.ac) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error('Web Audio is not supported in this browser.');

      const context = this.ac = new AudioContext();
      this.master = context.createDynamicsCompressor();
      this.master.threshold.value = -18;
      this.master.ratio.value = 5;
      const volume = context.createGain();
      volume.gain.value = 0.82;
      this.master.connect(volume);
      volume.connect(context.destination);
      for (const note of new Set(MELODY)) this.piano(note);
    }

    await this.ac.resume();
    this.audio = true;
    this.nextNote = this.ac.currentTime;
  }

  disableSound() {
    this.audio = false;
    this.silence();
  }

  silence() {
    if (!this.ac) return;
    const now = this.ac.currentTime;
    for (const voice of this.voices) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0.00001, now, 0.005);
      voice.osc.stop(now + 0.025);
    }
    this.voices = [];
    this.nextNote = now;
  }

  piano(note) {
    if (this.samples.has(note)) return this.samples.get(note);

    const sampleRate = this.ac.sampleRate;
    const length = Math.floor(sampleRate * 1.1);
    const buffer = this.ac.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    const frequency = 440 * Math.pow(2, (note - 69) / 12);
    const partials = [
      [1, 1, 3.4], [2, 0.45, 5.8], [3, 0.22, 9], [4, 0.13, 14],
      [5, 0.065, 21], [6, 0.028, 30], [7, 0.012, 39]
    ];

    for (let index = 0; index < length; index++) {
      const time = index / sampleRate;
      let value = 0;
      for (const [harmonic, amplitude, decay] of partials) {
        const hz = frequency * harmonic * Math.sqrt(1 + 0.00009 * harmonic * harmonic);
        const phase = 2 * Math.PI * hz * time;
        value += amplitude * Math.exp(-time * decay) * (
          0.48 * Math.sin(phase)
          + 0.26 * Math.sin(phase * 0.9994)
          + 0.26 * Math.sin(phase * 1.0007)
        );
      }
      const attack = 1 - Math.exp(-time * 900);
      const release = Math.min(1, (1.1 - time) / 0.12);
      const hammer = (Math.random() * 2 - 1) * 0.026 * Math.exp(-time * 230);
      data[index] = (value * 0.46 + hammer) * attack * release;
    }

    this.samples.set(note, buffer);
    return buffer;
  }

  play() {
    const note = MELODY[this.cuts++ % MELODY.length];
    const context = this.ac;
    if (!this.audio || !context || context.state !== 'running') return;

    const now = context.currentTime;
    this.voices = this.voices.filter((voice) => voice.end > now);
    if (this.nextNote > now + 0.16 || this.voices.length >= 24) return;

    const startAt = Math.max(now + 0.005, this.nextNote);
    this.nextNote = startAt + 0.055;
    const oscillator = context.createBufferSource();
    const gain = context.createGain();
    oscillator.buffer = this.piano(note);
    gain.gain.setValueAtTime(this.rand(0.15, 0.19), startAt);
    gain.gain.exponentialRampToValueAtTime(0.035, startAt + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.00001, startAt + 0.48);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start(startAt);
    oscillator.stop(startAt + 0.49);
    this.voices.push({ osc: oscillator, gain, end: startAt + 0.49 });
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
  }

  closest(ball, string, owner, result = {}) {
    const dx = owner.x - string.x;
    const dy = owner.y - string.y;
    const progress = Math.max(0, Math.min(1,
      ((ball.x - string.x) * dx + (ball.y - string.y) * dy) / (dx * dx + dy * dy || 1)
    ));
    result.x = string.x + progress * dx;
    result.y = string.y + progress * dy;
    result.d = Math.hypot(ball.x - result.x, ball.y - result.y);
    return result;
  }

  steer(ball, delta) {
    if (this.elapsed < 4.5) return;

    ball.think -= delta;
    if (ball.think <= 0 || !ball.target) {
      ball.think = this.rand(1.5, 2.4);
      ball.target = null;
      const centerX = ball.x - this.C;
      const centerY = ball.y - this.C;
      const centerDistance = Math.hypot(centerX, centerY);
      const wallSeekChance = centerDistance < (this.R - this.BR) * 0.65 ? 0.65 : 0;
      const targetChoice = this.rand(0, 1);

      if (targetChoice < wallSeekChance) {
        const radialAngle = centerDistance > 0.001
          ? Math.atan2(centerY, centerX)
          : Math.atan2(ball.vy, ball.vx);
        const wallAngle = radialAngle + this.rand(-0.38, 0.38);
        const targetRadius = this.R - this.BR + 12;
        ball.target = {
          type: 'wall',
          x: this.C + Math.cos(wallAngle) * targetRadius,
          y: this.C + Math.sin(wallAngle) * targetRadius
        };
      } else if (targetChoice < wallSeekChance + 0.25) {
        let farthestOpponent = null;
        let farthestDistance = -Infinity;
        for (const opponent of this.balls) {
          if (opponent === ball || opponent.dead) continue;
          const distance = Math.hypot(opponent.x - ball.x, opponent.y - ball.y);
          if (distance > farthestDistance) {
            farthestDistance = distance;
            farthestOpponent = opponent;
          }
        }
        if (farthestOpponent) ball.target = { type: 'ball', owner: farthestOpponent };
      }

      if (!ball.target) {
        let best = Infinity;

        for (const opponent of this.balls) {
          if (opponent === ball || opponent.dead) continue;
          const stride = Math.max(1, Math.floor(opponent.s.length / 16));
          for (let index = 0; index < opponent.s.length; index += stride) {
            const string = opponent.s[index];
            const progress = this.rand(0.22, 0.72);
            const x = string.x + (opponent.x - string.x) * progress;
            const y = string.y + (opponent.y - string.y) * progress;
            const dx = x - ball.x;
            const dy = y - ball.y;
            const distance = Math.hypot(dx, dy);
            if (distance < 35 || Math.hypot(x - opponent.x, y - opponent.y) < 42) continue;

            const targetAngle = Math.atan2(dy, dx);
            const velocityAngle = Math.atan2(ball.vy, ball.vx);
            const difference = Math.atan2(
              Math.sin(targetAngle - velocityAngle),
              Math.cos(targetAngle - velocityAngle)
            );
            const score = distance + Math.abs(difference) * 85 + this.rand(0, 60);
            if (score < best) {
              best = score;
              ball.target = { type: 'string', owner: opponent, string, progress };
            }
          }
        }
      }
    }

    if (!ball.target) return;
    let targetX;
    let targetY;
    if (ball.target.type === 'wall') {
      const wallDistance = Math.hypot(ball.x - this.C, ball.y - this.C);
      if (wallDistance >= this.R - this.BR) {
        ball.target = null;
        return;
      }
      targetX = ball.target.x;
      targetY = ball.target.y;
    } else if (ball.target.type === 'ball') {
      if (ball.target.owner.dead) {
        ball.target = null;
        ball.think = 0;
        return;
      }
      targetX = ball.target.owner.x;
      targetY = ball.target.owner.y;
    } else {
      const { owner, string, progress } = ball.target;
      if (owner.dead || !owner.s.includes(string)) {
        ball.target = null;
        ball.think = 0;
        return;
      }
      targetX = string.x + (owner.x - string.x) * progress;
      targetY = string.y + (owner.y - string.y) * progress;
    }

    const targetAngle = Math.atan2(targetY - ball.y, targetX - ball.x);
    const velocityAngle = Math.atan2(ball.vy, ball.vx);
    const difference = Math.atan2(
      Math.sin(targetAngle - velocityAngle),
      Math.cos(targetAngle - velocityAngle)
    );
    const turn = Math.max(-0.9 * delta, Math.min(0.9 * delta, difference * 0.85 * delta));
    const speed = Math.hypot(ball.vx, ball.vy);
    ball.vx = Math.cos(velocityAngle + turn) * speed;
    ball.vy = Math.sin(velocityAngle + turn) * speed;
  }

  step(delta) {
    if (this.winner || this.introActive) return;
    this.elapsed += delta;
    if (this.elapsed < 1.5) return;

    for (const ball of this.balls) {
      if (ball.dead) continue;
      this.steer(ball, delta);
      ball.x += ball.vx * delta * this.speed;
      ball.y += ball.vy * delta * this.speed;

      const dx = ball.x - this.C;
      const dy = ball.y - this.C;
      const distance = Math.hypot(dx, dy);
      if (distance > this.R - this.BR) {
        const nx = dx / distance;
        const ny = dy / distance;
        const dot = ball.vx * nx + ball.vy * ny;
        ball.x = this.C + nx * (this.R - this.BR);
        ball.y = this.C + ny * (this.R - this.BR);
        if (dot > 0) {
          ball.vx -= 2 * dot * nx;
          ball.vy -= 2 * dot * ny;
          if (ball.target?.type === 'wall') ball.target = null;
          const angle = this.rand(-0.07, 0.07);
          const vx = ball.vx;
          ball.vx = vx * Math.cos(angle) - ball.vy * Math.sin(angle);
          ball.vy = vx * Math.sin(angle) + ball.vy * Math.cos(angle);
          this.add(ball, Math.atan2(ny, nx));
        }
      }
      for (const string of ball.s) string.age += delta;
    }

    for (let first = 0; first < this.balls.length; first++) {
      for (let second = first + 1; second < this.balls.length; second++) {
        const a = this.balls[first];
        const b = this.balls[second];
        if (a.dead || b.dead) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        if (distance < 2 * this.BR && distance > 0.001) {
          const nx = dx / distance;
          const ny = dy / distance;
          const overlap = (2 * this.BR - distance) / 2;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;
          const relativeVelocity = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
          if (relativeVelocity > 0) {
            const aFallbackAngle = Math.atan2(a.vy, a.vx) + Math.PI;
            const bFallbackAngle = Math.atan2(b.vy, b.vx) + Math.PI;
            a.vx -= relativeVelocity * nx;
            a.vy -= relativeVelocity * ny;
            b.vx += relativeVelocity * nx;
            b.vy += relativeVelocity * ny;
            restoreBallSpeed(a, aFallbackAngle);
            restoreBallSpeed(b, bFallbackAngle);
            this.collisions++;
            this.onCollision();
          }
        }
      }
    }

    const eliminated = this.eliminatedScratch;
    eliminated.length = 0;
    for (const ball of this.balls) {
      if (ball.dead) continue;
      const oldStringCount = ball.s.length;
      const remainingStrings = ball.stringBuffer;
      remainingStrings.length = 0;
      for (const string of ball.s) {
        let cut = false;
        if (string.age >= 0.12) {
          for (const attacker of this.balls) {
            if (attacker === ball || attacker.dead) continue;
            const hit = this.closest(attacker, string, ball, this.closestResult);
            if (hit.d < this.BR) {
              this.play();
              this.fx.push({ x: hit.x, y: hit.y, t: 0, color: ball.color, style: ball.style });
              this.onCut({ owner: ball.name, attacker: attacker.name, total: this.cuts });
              cut = true;
              break;
            }
          }
        }
        if (!cut) remainingStrings.push(string);
      }
      ball.stringBuffer = ball.s;
      ball.s = remainingStrings;
      if (oldStringCount && !ball.s.length) eliminated.push(ball);
    }

    for (const ball of eliminated) {
      ball.dead = true;
      this.fx.push({ x: ball.x, y: ball.y, t: 0, color: ball.color, style: ball.style, big: true });
      this.onEliminate(ball);
    }
    eliminated.length = 0;

    this.updateEffects(delta);
    let aliveCount = 0;
    let survivor = null;
    for (const ball of this.balls) {
      if (ball.dead) continue;
      aliveCount += 1;
      survivor = ball;
    }
    if (aliveCount <= 1) {
      this.winner = survivor?.name || 'Draw';
      this.onWinner(survivor);
    }
  }

  updateEffects(delta) {
    let writeIndex = 0;
    for (let readIndex = 0; readIndex < this.fx.length; readIndex += 1) {
      const effect = this.fx[readIndex];
      effect.t += delta;
      if (effect.t < 0.65) this.fx[writeIndex++] = effect;
    }
    this.fx.length = writeIndex;
  }

  update(delta) {
    const incomingDelta = Number.isFinite(delta) ? Math.max(0, delta) : 0;
    if (this.winner) {
      this.pendingSimulationTime = 0;
      this.updateEffects(Math.min(MAX_CATCH_UP_SECONDS, incomingDelta));
      return;
    }
    if (this.introActive) {
      this.pendingSimulationTime = 0;
      return;
    }

    this.pendingSimulationTime = Math.min(
      MAX_CATCH_UP_SECONDS,
      this.pendingSimulationTime + incomingDelta
    );
    const batchCount = Math.min(
      MAX_SIMULATION_BATCHES_PER_UPDATE,
      Math.max(1, Math.ceil(this.pendingSimulationTime / MAX_SIMULATION_BATCH_SECONDS))
    );
    const simulatedDelta = Math.min(
      this.pendingSimulationTime,
      batchCount * MAX_SIMULATION_BATCH_SECONDS
    );
    const stepDelta = simulatedDelta / (batchCount * SIMULATION_SUBSTEPS);
    for (let batch = 0; batch < batchCount; batch++) {
      for (let index = 0; index < SIMULATION_SUBSTEPS; index++) this.step(stepDelta);
    }
    this.pendingSimulationTime = Math.max(0, this.pendingSimulationTime - simulatedDelta);
  }

  clearPendingSimulationTime() {
    this.pendingSimulationTime = 0;
  }

  effect(effect) {
    const context = this.g;
    const progress = effect.t / 0.65;
    const radius = 3 + progress * (effect.big ? 65 : 19);
    context.save();
    context.translate(effect.x, effect.y);
    context.globalAlpha = (1 - progress) * 0.85;
    context.strokeStyle = effect.color;
    context.fillStyle = effect.color;
    context.lineWidth = 1.2;
    context.beginPath();
    context.arc(0, 0, radius, 0, Math.PI * 2);
    context.stroke();

    if (effect.style === 0) {
      context.beginPath();
      context.arc(0, 0, radius * 0.65, 0, Math.PI * 2);
      context.stroke();
    } else if (effect.style === 1) {
      for (let index = 0; index < 5; index++) {
        const angle = index * Math.PI * 2 / 5 + progress;
        context.beginPath();
        context.arc(Math.cos(angle) * radius, Math.sin(angle) * radius, 1.8 * (1 - progress) + 0.4, 0, Math.PI * 2);
        context.fill();
      }
    } else if (effect.style === 2) {
      context.setLineDash([3, 3]);
      context.beginPath();
      context.arc(0, 0, radius * 1.35, 0, Math.PI * 2);
      context.stroke();
    } else if (effect.style === 3) {
      for (let index = 0; index < 6; index++) {
        const angle = index * Math.PI / 3;
        context.beginPath();
        context.moveTo(Math.cos(angle) * radius * 0.7, Math.sin(angle) * radius * 0.7);
        context.lineTo(Math.cos(angle) * radius * 1.3, Math.sin(angle) * radius * 1.3);
        context.stroke();
      }
    } else {
      context.rotate(progress * 2);
      context.beginPath();
      for (let index = 0; index < 4; index++) {
        const angle = index * Math.PI / 2;
        const x = Math.cos(angle) * radius * 0.8;
        const y = Math.sin(angle) * radius * 0.8;
        if (index) context.lineTo(x, y);
        else context.moveTo(x, y);
      }
      context.closePath();
      context.stroke();
    }
    context.restore();
  }

  drawSpeedTrail(ball) {
    const context = this.g;
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed <= 0) return;
    const flicker = 0.86 + 0.14 * Math.sin(this.elapsed * 24 + ball.x * 0.1);
    const length = (38 + Math.min(20, ball.speedBoostPercent * 0.55)) * flicker;
    const halfWidth = this.BR * 0.42 * flicker;
    const start = -this.BR * 0.62;
    const tip = -this.BR - length;
    const gradient = context.createLinearGradient(start, 0, tip, 0);
    gradient.addColorStop(0, 'rgba(255, 255, 230, 1)');
    gradient.addColorStop(0.24, 'rgba(255, 225, 107, .98)');
    gradient.addColorStop(0.58, 'rgba(255, 116, 28, .94)');
    gradient.addColorStop(1, 'rgba(255, 65, 20, 0)');

    context.save();
    context.translate(ball.x, ball.y);
    context.rotate(Math.atan2(ball.vy, ball.vx));
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'lighter';
    context.fillStyle = gradient;
    context.shadowColor = '#ff7027';
    context.shadowBlur = 22;
    context.beginPath();
    context.moveTo(start, -halfWidth * 0.42);
    context.quadraticCurveTo(start - length * 0.38, -halfWidth * 1.35, tip, 0);
    context.quadraticCurveTo(start - length * 0.38, halfWidth * 1.35, start, halfWidth * 0.42);
    context.closePath();
    context.fill();

    const coreTip = tip * 0.55;
    const core = context.createLinearGradient(start, 0, coreTip, 0);
    core.addColorStop(0, 'rgba(255, 255, 245, 1)');
    core.addColorStop(0.5, 'rgba(255, 232, 128, .95)');
    core.addColorStop(1, 'rgba(255, 119, 24, 0)');
    context.fillStyle = core;
    context.beginPath();
    context.moveTo(start, -halfWidth * 0.22);
    context.quadraticCurveTo(start - length * 0.2, -halfWidth * 0.62, coreTip, 0);
    context.quadraticCurveTo(start - length * 0.2, halfWidth * 0.62, start, halfWidth * 0.22);
    context.closePath();
    context.fill();

    context.fillStyle = '#fff2a1';
    for (let index = 0; index < 3; index += 1) {
      const sparkX = tip * (0.42 + index * 0.14);
      const sparkY = Math.sin(this.elapsed * 20 + index * 2.4 + ball.y) * halfWidth * 0.6;
      context.beginPath();
      context.arc(sparkX, sparkY, 1.1 + (index % 2) * 0.6, 0, Math.PI * 2);
      context.fill();
    }

    context.strokeStyle = 'rgba(255, 246, 191, .96)';
    context.lineWidth = 2.2;
    context.beginPath();
    context.moveTo(start, 0);
    context.lineTo(tip * 0.8, 0);
    context.stroke();
    context.restore();
  }

  drawBattleLabel(context) {
    if (!this.battleLabel) return;

    context.save();
    context.font = '900 30px Manrope, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.lineWidth = 4;
    context.lineJoin = 'round';
    context.strokeStyle = 'rgba(0, 0, 0, 0.95)';
    context.strokeText(this.battleLabel, this.C, this.C);
    context.fillStyle = '#ffe27a';
    context.shadowColor = '#ffcf54';
    context.shadowBlur = 14;
    context.fillText(this.battleLabel, this.C, this.C);
    context.restore();
  }

  draw() {
    const context = this.g;
    const { width, height } = this.canvas;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    const scale = Math.min(width, height) / 600;
    context.translate((width - 600 * scale) / 2, (height - 600 * scale) / 2);
    context.scale(scale, scale);

    context.beginPath();
    context.arc(this.C, this.C, this.R, 0, Math.PI * 2);
    context.strokeStyle = '#9299a5';
    context.lineWidth = 3.5;
    context.stroke();

    if (this.introActive) {
      this.drawBattleLabel(context);
      for (const ball of this.balls) {
        if (!ball.dead && this.introVisibleCodes.has(ball.code)) {
          drawFlagBall(context, ball, this.BR);
        }
      }
      context.restore();
      return;
    }

    for (const ball of this.balls) {
      if (ball.dead) continue;
      context.strokeStyle = ball.color;
      for (const main of [false, true]) {
        context.globalAlpha = main ? 0.9 : 0.35;
        context.lineWidth = main ? 0.9 : 0.45;
        context.beginPath();
        for (const string of ball.s) {
          if (string.main !== main) continue;
          context.moveTo(string.x, string.y);
          context.lineTo(ball.x, ball.y);
        }
        context.stroke();
      }
    }

    context.globalAlpha = 1;
    for (const effect of this.fx) this.effect(effect);
    this.drawBattleLabel(context);
    for (const ball of this.balls) {
      if (!ball.dead && ball.speedBoostActive) this.drawSpeedTrail(ball);
    }
    for (const ball of this.balls) {
      if (ball.dead) continue;
      drawFlagBall(context, ball, this.BR);
    }
    context.restore();
  }
}
