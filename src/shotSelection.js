export function chooseRandomShotCount(random = Math.random) {
  return 1 + Math.floor(random() * 7);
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
