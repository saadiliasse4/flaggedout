const randomBetween = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);
const CYCLE_EFFECTS = ['meteors', 'snow', 'rain', 'leaves', 'embers'];

export function createShootingStars(container) {
  if (!container) return null;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const maxActiveMeteors = reducedMotion ? 3 : 5;
  const spawnDelayRange = reducedMotion ? [800, 1500] : [250, 850];
  const durationRange = reducedMotion ? [3500, 5500] : [1700, 3800];
  const effectLayer = document.createElement('div');
  effectLayer.className = 'cycle-effect-layer';
  container.appendChild(effectLayer);
  let activeMeteors = 0;
  let lastMeteorHue = null;
  let spawnTimeout = null;
  let generation = 0;
  let ambientEffectsEnabled = true;
  let randomThemeEnabled = false;

  function chooseMeteorColor() {
    let hue = randomBetween(0, 360);
    if (lastMeteorHue !== null) {
      const hueDistance = Math.abs(hue - lastMeteorHue);
      if (Math.min(hueDistance, 360 - hueDistance) < 24) hue = (hue + 180) % 360;
    }
    lastMeteorHue = hue;
    const saturation = randomBetween(78, 100);
    const lightness = randomBetween(58, 78);
    return `hsla(${hue} ${saturation}% ${lightness}% / .82)`;
  }

  function spawnMeteor(cycleGeneration) {
    if (cycleGeneration !== generation || !container.isConnected) return;

    if (activeMeteors < maxActiveMeteors) {
      activeMeteors++;
      const meteor = document.createElement('span');
      meteor.className = 'shooting-star';
      const direction = Math.floor(Math.random() * 3);
      const fromTop = direction === 0;
      const fromLeft = direction === 1;
      const travelX = fromTop ? randomBetween(-24, 24) : randomBetween(85, 120) * (fromLeft ? 1 : -1);
      const travelY = fromTop ? randomBetween(50, 90) : randomBetween(24, 66);
      const angle = Math.atan2(
        (travelY / 100) * window.innerHeight,
        (travelX / 100) * window.innerWidth
      ) * 180 / Math.PI;
      const peakOpacity = randomBetween(0.55, 0.95);
      const color = chooseMeteorColor();

      meteor.style.left = `${fromTop ? randomBetween(3, 97) : fromLeft ? randomBetween(-14, -8) : randomBetween(108, 114)}%`;
      meteor.style.top = `${fromTop ? randomBetween(-12, -6) : randomBetween(3, 74)}%`;
      meteor.style.width = `${randomBetween(50, 145)}px`;
      meteor.style.height = `${randomBetween(1, 2.5)}px`;
      meteor.style.background = `linear-gradient(90deg, transparent, ${color}, rgba(240, 251, 255, 1))`;
      meteor.style.boxShadow = `0 0 ${randomBetween(5, 10)}px ${color}`;
      effectLayer.appendChild(meteor);

      const animation = meteor.animate([
        { opacity: 0, transform: `translate3d(0, 0, 0) rotate(${angle}deg) scaleX(.25)` },
        { offset: 0.08, opacity: peakOpacity },
        { offset: 0.72, opacity: peakOpacity * 0.65 },
        {
          opacity: 0,
          transform: `translate3d(${travelX}vw, ${travelY}vh, 0) rotate(${angle}deg) scaleX(1)`
        }
      ], {
        duration: randomBetween(...durationRange),
        easing: 'linear',
        fill: 'forwards'
      });

      animation.onfinish = () => {
        meteor.remove();
        activeMeteors = Math.max(0, activeMeteors - 1);
      };
    }

    spawnTimeout = window.setTimeout(() => spawnMeteor(cycleGeneration), randomBetween(...spawnDelayRange));
  }

  function clearCycleEffect() {
    generation++;
    if (spawnTimeout !== null) window.clearTimeout(spawnTimeout);
    spawnTimeout = null;
    for (const element of effectLayer.querySelectorAll('*')) {
      for (const animation of element.getAnimations()) animation.cancel();
    }
    effectLayer.replaceChildren();
    activeMeteors = 0;
  }

  function createParticlePath(effect) {
    const waypointCount = Math.floor(randomBetween(4, 8));
    const startY = effect === 'embers' ? randomBetween(102, 120) : randomBetween(-18, -6);
    const endY = effect === 'embers' ? randomBetween(-22, -4) : randomBetween(106, 122);
    const spinDirection = Math.random() < 0.5 ? -1 : 1;
    const spinAmount = randomBetween(360, 1080) * spinDirection;
    return Array.from({ length: waypointCount }, (_, index) => {
      const progress = index / (waypointCount - 1);
      const y = startY + (endY - startY) * progress + randomBetween(-8, 8);
      const x = randomBetween(-10, 110);
      const rotation = effect === 'leaves'
        ? spinAmount * progress + randomBetween(-35, 35)
        : randomBetween(-40, 40);
      const frame = {
        offset: progress,
        transform: `translate3d(${x}vw, ${y}vh, 0) rotate(${rotation}deg)`
      };
      if (effect === 'embers') frame.opacity = Math.sin(progress * Math.PI) * randomBetween(0.55, 0.95);
      else frame.opacity = randomBetween(0.45, 0.9);
      return frame;
    });
  }

  function createWeather(effect) {
    const regularCounts = { snow: 32, rain: 48, leaves: 20, embers: 24 };
    const particleCount = reducedMotion ? Math.ceil(regularCounts[effect] * 0.55) : regularCounts[effect];
    for (let index = 0; index < particleCount; index++) {
      const particle = document.createElement('span');
      particle.className = `cycle-effect-particle cycle-effect-${effect}`;
      const duration = effect === 'rain' ? randomBetween(0.7, 1.4) : randomBetween(5, 14);
      const animationDuration = reducedMotion ? duration * 1.7 : duration;
      const animationDelay = -randomBetween(0, animationDuration);
      if (effect === 'snow') {
        const size = randomBetween(2, 5);
        particle.style.width = `${size}px`;
        particle.style.height = `${size}px`;
      } else if (effect === 'rain') {
        particle.style.height = `${randomBetween(8, 18)}px`;
      } else if (effect === 'leaves') {
        particle.style.backgroundColor = ['#e7aa4d', '#d97548', '#9c573e'][Math.floor(Math.random() * 3)];
      } else {
        const hue = randomBetween(18, 48);
        particle.style.setProperty('--ember-color', `hsl(${hue} 100% 68%)`);
      }
      effectLayer.appendChild(particle);
      particle.animate(createParticlePath(effect), {
        duration: animationDuration * 1000,
        delay: animationDelay * 1000,
        easing: 'linear',
        iterations: Infinity
      });
    }
  }

  return {
    startCycle(randomTheme, enabled = true) {
      randomThemeEnabled = randomTheme;
      ambientEffectsEnabled = enabled;
      clearCycleEffect();
      if (!ambientEffectsEnabled) {
        delete effectLayer.dataset.effect;
        return null;
      }
      const effect = randomThemeEnabled
        ? CYCLE_EFFECTS[Math.floor(Math.random() * CYCLE_EFFECTS.length)]
        : 'meteors';
      const cycleGeneration = generation;
      effectLayer.dataset.effect = effect;
      if (effect === 'meteors') {
        for (let index = 0; index < 3; index++) {
          window.setTimeout(() => spawnMeteor(cycleGeneration), index * 220);
        }
      } else {
        createWeather(effect);
      }
      return effect;
    },
    setEnabled(enabled) {
      if (ambientEffectsEnabled === enabled) return;
      ambientEffectsEnabled = enabled;
      if (ambientEffectsEnabled) {
        this.startCycle(randomThemeEnabled, true);
      } else {
        clearCycleEffect();
        delete effectLayer.dataset.effect;
      }
    },
    get currentEffect() {
      return effectLayer.dataset.effect || null;
    }
  };
}
