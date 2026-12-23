import { KitError } from "../errors.js";

/** What Node's global object has and the sandbox's lacks. */
export const EXTRA_GLOBALS = ["Temporal"];

/** Calls `run` in the time zone of the sandbox and puts the test's own back. */
export function inUtc<T>(run: () => T): T {
  if (isUtc()) return run();
  const own = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    if (!isUtc()) {
      throw new KitError(
        "WMS runs code in UTC, and a worker thread cannot change its time zone: run the tests in processes " +
          '(in Vitest, pool: "forks"), or start the test runner with TZ=UTC',
      );
    }
    return run();
  } finally {
    if (own === undefined) delete process.env.TZ;
    else process.env.TZ = own;
  }
}

function isUtc(): boolean {
  return Intl.DateTimeFormat().resolvedOptions().timeZone === "UTC";
}
