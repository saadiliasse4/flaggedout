let randomingEnabled = false;
const choicePools = new Map();
const previousChoices = new Map();

export function setRandomingEnabled(enabled) {
  if (typeof enabled !== 'boolean') throw new TypeError('Randoming state must be a boolean.');
  if (randomingEnabled === enabled) return;
  randomingEnabled = enabled;
  choicePools.clear();
  previousChoices.clear();
}

export function isRandomingEnabled() {
  return randomingEnabled;
}

export function chooseNonRepeatingValue(key, values, random = Math.random) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new RangeError('Randoming requires at least one available value.');
  }
  const signature = JSON.stringify(values);
  let pool = choicePools.get(key);
  if (!pool || pool.signature !== signature || pool.values.length === 0) {
    const shuffled = values.slice();
    for (let index = shuffled.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
    }
    const previous = previousChoices.get(key);
    if (shuffled.length > 1 && Object.is(shuffled[shuffled.length - 1], previous)) {
      [shuffled[0], shuffled[shuffled.length - 1]] = [shuffled[shuffled.length - 1], shuffled[0]];
    }
    pool = { signature, values: shuffled };
    choicePools.set(key, pool);
  }

  const choice = pool.values.pop();
  previousChoices.set(key, choice);
  return choice;
}

export function chooseNonRepeatingNumber(key, minimum, maximum, step, random = Math.random) {
  if (![minimum, maximum, step].every(Number.isFinite) || step <= 0 || maximum < minimum) {
    throw new RangeError('Randoming number bounds must be finite and increasing.');
  }
  const precision = Math.max(0, (String(step).split('.')[1] || '').length);
  const values = [];
  for (let value = minimum; value <= maximum + step * 1e-8; value += step) {
    values.push(Number(value.toFixed(precision)));
  }
  if (values.length === 0 || values[values.length - 1] < maximum - step * 1e-8) {
    values.push(Number(maximum.toFixed(precision)));
  }
  return chooseNonRepeatingValue(key, values, random);
}
