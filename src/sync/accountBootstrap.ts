/** Cancel stale account bootstrap between asynchronous stages, before Guest ownership changes. */
export async function bootstrapAccountData(steps: {
  isCurrent: () => boolean;
  pull: () => Promise<unknown>;
  mergeGuest: () => Promise<unknown>;
  seed: () => Promise<unknown>;
  push: () => Promise<unknown>;
}): Promise<boolean> {
  for (const run of [steps.pull, steps.mergeGuest, steps.seed, steps.push]) {
    if (!steps.isCurrent()) return false;
    await run();
  }
  return steps.isCurrent();
}
