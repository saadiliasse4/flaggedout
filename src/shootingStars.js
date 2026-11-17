import { chooseNonRepeatingValue, isRandomingEnabled } from './randoming.js';

const randomBetween = (minimum, maximum) => minimum + Math.random() * (maximum - minimum);

export function createShootingStars(container) {
  if (!container) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const maxActiveMeteors = reducedMotion ? 3 : 5;
  const spawnDelayRange = reducedMotion ? [800, 1500] : [250, 850];
  const durationRange = reducedMotion ? [3500, 5500] : [1700, 3800];
  const meteorColors = [
    'rgba(116, 216, 255, .82)',
    'rgba(178, 160, 255, .78)',
    'rgba(255, 255, 255, .82)',
    'rgba(255, 127, 145, .82)',
    'rgba(255, 209, 102, .82)',
    'rgba(89, 234, 176, .82)',
    'rgba(255, 153, 217, .82)',
    'rgba(103, 169, 255, .82)'
  ];
  let activeMeteors = 0;
  let lastMeteorColor = null;
  const activeMeteorColors = new Set();

  function spawnMeteor() {
    if (!container.isConnected) return;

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
      const availableColors = meteorColors.filter((color) => color !== lastMeteorColor && !activeMeteorColors.has(color));
      const color = isRandomingEnabled()
        ? chooseNonRepeatingValue('shooting-star-color', availableColors)
        : availableColors[Math.floor(Math.random() * availableColors.length)];
      activeMeteorColors.add(color);
      lastMeteorColor = color;

      meteor.style.left = `${fromTop ? randomBetween(3, 97) : fromLeft ? randomBetween(-14, -8) : randomBetween(108, 114)}%`;
      meteor.style.top = `${fromTop ? randomBetween(-12, -6) : randomBetween(3, 74)}%`;
      meteor.style.width = `${randomBetween(50, 145)}px`;
      meteor.style.height = `${randomBetween(1, 2.5)}px`;
      meteor.style.background = `linear-gradient(90deg, transparent, ${color}, rgba(240, 251, 255, 1))`;
      meteor.style.boxShadow = `0 0 ${randomBetween(5, 10)}px ${color}`;
      container.appendChild(meteor);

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
        activeMeteors--;
        activeMeteorColors.delete(color);
      };
    }

    window.setTimeout(spawnMeteor, randomBetween(...spawnDelayRange));
  }

  for (let index = 0; index < 3; index++) {
    window.setTimeout(spawnMeteor, index * 220);
  }
}
