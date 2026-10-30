export function chooseRandomShotCount(random = Math.random) {
  const roll = random();
  if (roll < 0.85) return 1;
  return roll < 0.97 ? 2 : 3;
}

export function getSafeShotCount(desiredCount, survivorCount, eligibleTargetCount) {
  return Math.max(0, Math.min(desiredCount, survivorCount - 1, eligibleTargetCount + 1));
}

export function selectDistinctShotTargets(candidates, count, random = Math.random) {
  const available = candidates.slice();
  const selected = [];
  const selectionCount = Math.min(Math.max(0, Math.floor(count)), available.length);
  for (let i = 0; i < selectionCount; i++) {
    const index = i + Math.floor(random() * (available.length - i));
    [available[i], available[index]] = [available[index], available[i]];
    selected.push(available[i]);
  }
  return selected;
}
