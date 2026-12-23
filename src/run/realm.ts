import { inspect, types } from "node:util";
import { promiseHooks } from "node:v8";
import vm from "node:vm";
import { removeExtras } from "./surroundings.js";

const HOOK = "\u0000run";
const DRIVER = new vm.Script(
  `(() => { const run = globalThis[${JSON.stringify(HOOK)}]; delete globalThis[${JSON.stringify(HOOK)}]; run(); })()`,
  { filename: "automation-kit" },
);

// A loop that awaits settles millions of promises: they are looked through in portions, never kept.
const SWEEP_AT = 4096;
const STATE_ONLY = { depth: 0, customInspect: false, maxStringLength: 0, maxArrayLength: 0 } as const;

/** The code ran longer than its limit. */
export class TimeLimitError extends Error {}

/** One run's own global object. Whatever runs in it shares one time limit. */
export class Realm {
  readonly context: vm.Context = vm.createContext(vm.constants.DONT_CONTEXTIFY, { microtaskMode: "afterEvaluate" });
  readonly #promise: object = vm.runInContext("Promise.prototype", this.context) as object;
  /** Taken before the code runs, which may replace any global. */
  readonly syntaxError: object = vm.runInContext("SyntaxError.prototype", this.context) as object;
  readonly #deadline: number;
  #settled: Promise<unknown>[] = [];

  constructor(limitMs: number) {
    this.#deadline = performance.now() + limitMs;
    removeExtras(this.context);
  }

  /** Calls `action`, then settles the promises of the code, all within what is left of the time limit. */
  within<T>(action: () => T): T {
    let result: { value: T } | undefined;
    const run = () => {
      result = { value: action() };
    };
    Object.defineProperty(this.context, HOOK, { configurable: true, value: run });
    const left = Math.ceil(this.#deadline - performance.now());
    if (left <= 0) throw new TimeLimitError();
    const stop = promiseHooks.onSettled((promise) => this.#settling(promise));
    try {
      DRIVER.runInContext(this.context, Number.isFinite(left) ? { timeout: left } : {});
    } catch (error) {
      // Node makes this error in the realm that ran out of time, so it is not an instance of this realm's Error.
      if ((error as { code?: unknown } | null)?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
        throw new TimeLimitError();
      }
      throw error;
    } finally {
      stop();
      this.#ignoreRejected();
    }
    if (!result) throw new Error(`The run did not start: ${inspect(result)}`);
    return result.value;
  }

  #settling(promise: Promise<unknown>): void {
    if (!Object.prototype.isPrototypeOf.call(this.#promise, promise)) return;
    this.#settled.push(promise);
    if (this.#settled.length >= SWEEP_AT) this.#ignoreRejected();
  }

  /** WMS ignores a promise the code left rejected; Node would end the test runner for it. */
  #ignoreRejected(): void {
    const settled = this.#settled;
    this.#settled = [];
    for (const promise of settled) {
      const state = inspect(promise, STATE_ONLY);
      if (state.includes("<pending>")) this.#settled.push(promise);
      if (state.includes("<rejected>")) handled(promise);
    }
  }
}

/** Marks the rejected promise as handled without a call of the code: `then` would ask the promise for its class. */
function handled(promise: Promise<unknown>): void {
  if (!types.isPromise(promise)) return;
  const own = Object.getOwnPropertyDescriptor(promise, "constructor");
  const hidden = Reflect.defineProperty(promise, "constructor", { configurable: true, value: undefined });
  Promise.prototype.then.call(promise, undefined, () => {});
  if (!hidden) return;
  if (own) Reflect.defineProperty(promise, "constructor", own);
  else Reflect.deleteProperty(promise, "constructor");
}
