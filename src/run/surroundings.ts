import vm from "node:vm";
import { isMainThread } from "node:worker_threads";
import { KitError } from "../errors.js";

/** What Node's engine has and the sandbox's lacks. */
const REMOVE_EXTRAS = new vm.Script(
  `for (const name of ["AsyncDisposableStack", "DisposableStack", "SuppressedError", "Temporal", "WebAssembly"]) {
    delete globalThis[name];
  }
  delete Atomics.pause;
  delete Date.prototype.toTemporalInstant;
  delete Error.captureStackTrace;`,
  { filename: "automation-kit" },
);

/** Leaves a new global object with what the code finds in the sandbox. */
export function removeExtras(context: vm.Context): void {
  REMOVE_EXTRAS.runInContext(context);
}

/** Calls `run` in the time zone of the sandbox and puts the test's own back. */
export function inUtc<T>(run: () => T): T {
  const zone = timeZone();
  if (zone === "UTC") return run();
  const own = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    if (timeZone() !== "UTC") {
      throw new KitError(
        isMainThread
          ? "WMS runs code in UTC, and this test runner gives tests an environment of their own, where the time zone " +
              "cannot be changed: start the runner with TZ=UTC"
          : "WMS runs code in UTC, and a worker thread cannot change its time zone: run the tests in processes " +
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
