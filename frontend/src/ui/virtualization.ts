/**
 * Fixed-height tree row virtualization is enabled by default. The benchmark
 * harness can disable it to reproducibly measure the non-virtualized baseline.
 */
let virtualizationEnabled = true;

export function isVirtualizationEnabled(): boolean {
  return virtualizationEnabled;
}

export function setVirtualizationEnabledForBenchmark(enabled: boolean): void {
  virtualizationEnabled = enabled;
}
