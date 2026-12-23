import { KitError } from "../errors.js";

/** What Node's global object has and the sandbox's lacks. */
export const EXTRA_GLOBALS = ["Temporal"];

/** Calls `run` in the time zone of the sandbox and puts the test's own back. */
export function inUtc<T>(run: () => T): T {
  const zone = timeZone();
  if (zone === "UTC") return run();
  const own = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    if (timeZone() !== "UTC") {
      throw new KitError(
        "WMS runs code in UTC, and a worker thread cannot change its time zone: run the tests in processes " +
          '(in Vitest, pool: "forks"), or start the test runner with TZ=UTC',
      );
    }
    return run();
  } finally {
    // On Windows removing the variable does not bring the zone back, only setting one does.
    process.env.TZ = own ?? zone;
    if (own === undefined) delete process.env.TZ;
  }
}

function timeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
