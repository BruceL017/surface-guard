export function stabilityRate(hashes: string[]): number {
  if (hashes.length === 0) {
    return 0;
  }

  const counts = new Map<string, number>();
  for (const hash of hashes) {
    counts.set(hash, (counts.get(hash) ?? 0) + 1);
  }

  return Math.max(...counts.values()) / hashes.length;
}

export function stableHash(hashes: string[]): string {
  if (hashes.length === 0) {
    return "missing";
  }

  const counts = new Map<string, number>();
  for (const hash of hashes) {
    counts.set(hash, (counts.get(hash) ?? 0) + 1);
  }

  return [...counts.entries()].sort((left, right) => {
    const countDelta = right[1] - left[1];
    return countDelta === 0 ? left[0].localeCompare(right[0]) : countDelta;
  })[0][0];
}
