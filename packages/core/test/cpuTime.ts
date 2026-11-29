/**
 * The CPU time this test process spends running `fn`, in milliseconds. Budgets check this rather than wall time:
 * it measures the code, and doesn't grow when other programs share the machine.
 *
 * With `runs` above 1, `fn` runs that many times and the fastest run counts. On a busy machine CPU time still grows
 * (cache misses, frequency drops), and the fastest of a few runs is the one closest to what the code costs. Pass
 * `runs` only when `fn` gives the same result each time.
 */
export function cpuMs(fn: () => unknown, runs = 1): number {
  let fastest = Infinity;
  for (let i = 0; i < runs; i++) {
    const start = process.cpuUsage();
    fn();
    const { user, system } = process.cpuUsage(start);
    fastest = Math.min(fastest, (user + system) / 1000);
  }
  return fastest;
}
