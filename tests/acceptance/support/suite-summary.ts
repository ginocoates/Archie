import type { Reporter, Suite } from "@playwright/test/reporter";

export default class SuiteSummary implements Reporter {
  private root?: Suite;

  onBegin(_config: unknown, suite: Suite) {
    this.root = suite;
  }

  onEnd() {
    console.log("\nVerification by suite:");
    for (const suite of this.root?.suites ?? []) {
      const counts = { passed: 0, failed: 0, skipped: 0, notRun: 0 };
      let elapsed = 0;
      for (const test of suite.allTests()) {
        elapsed += test.results.reduce((ms, result) => ms + result.duration, 0);
        if (!test.results.length || test.results.every((r) => r.status === "interrupted")) {
          counts.notRun++;
        } else if (test.outcome() === "skipped") {
          counts.skipped++;
        } else if (test.outcome() === "unexpected" || test.outcome() === "flaky") {
          counts.failed++;
        } else {
          counts.passed++;
        }
      }
      const status = counts.failed
        ? "FAIL"
        : counts.notRun || !counts.passed
          ? "INCOMPLETE"
          : "PASS";
      console.log(
        `  ${suite.title}: ${status} (${counts.passed} passed, ${counts.failed} failed, ${counts.skipped} skipped, ${counts.notRun} not run; ${(elapsed / 1000).toFixed(1)}s tests)`,
      );
    }
  }
}
