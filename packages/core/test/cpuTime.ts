/**
 * The CPU time this test process spends running `fn`, in milliseconds. Budgets check this rather than wall time:
 * it measures the code, and doesn't grow when other programs share the machine.
 */
export function cpuMs(fn: () => unknown): number {
  const start = process.cpuUsage();
  fn();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}
