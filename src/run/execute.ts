import { readFileSync } from "node:fs";
import vm from "node:vm";
import { CLOSED_BODY, named, NEVER_SETTLED, returned, scriptError, syntaxFailure, thrownFailure } from "./failure.js";
import type { Files } from "./frames.js";
import type { Failure, Job, Outcome, Source } from "./model.js";
import { Modules } from "./modules.js";
import { Realm, TimeLimitError } from "./realm.js";
import { RUN_TIME_IMPORT, withoutRunTimeImports } from "./run-time-imports.js";
import { Session } from "./session.js";
import { compile, type Compiled } from "./source.js";
import { inUtc } from "./surroundings.js";

export type * from "./model.js";

/** What the prelude hands the host. */
interface Prelude {
  register(snippet: string, body: unknown, exports: boolean): void;
  call(snippet: string, input: string): string | null;
  /** The JSON text of a computed value; null for none. */
  result(value: unknown): string | null;
}

/** How the code ended: its error, or the JSON text of its value. */
interface Ending {
  error?: Failure;
  result?: string;
}

const PRELUDE = new vm.Script(readFileSync(new URL("../../../runtime/prelude.js", import.meta.url), "utf8"), {
  filename: "prelude.js",
});

// Compiled in the run's own realm: a handler of another realm would wait in that realm's queue, past the end of the run.
const WATCH = new vm.Script(
  "(promise, fulfilled, rejected) => { promise.then((value) => fulfilled(value), (reason) => rejected(reason)); }",
  { filename: "automation-kit" },
);
type Watch = (
  promise: PromiseLike<unknown>,
  fulfilled: (value: unknown) => void,
  rejected: (reason: unknown) => void,
) => void;

/** Frames of the code to keep: a chain of shared snippets takes several each. */
const STACK_FRAMES = 200;

/** Runs the job's entry once in a new global object; throws a `KitError` for a mistake of the test. */
export function execute(job: Job): Outcome {
  const session = new Session(job);
  const files = filesOf(job);
  const ending = inUtc(() => new Run(job, session, files).end());
  if (session.mistake) throw session.mistake;
  const error = decided(ending.error, session);
  return {
    ...(error && { error: returned(error, files) }),
    logs: session.logs,
    requests: session.calls.requests,
    ...(ending.result !== undefined && { result: JSON.parse(ending.result) as unknown }),
    ...(session.language !== undefined && { language: session.language }),
  };
}

/** What decides the run: a call that left its connection's address before anything the code did next. */
function decided(error: Failure | undefined, { calls, evidence }: Session): Failure | undefined {
  const { violation, failed } = calls;
  if (!violation) return error && named(error, { ...evidence, failed });
  return error && error.frames.length > 0 ? { ...violation, frames: error.frames } : violation;
}

class Run {
  readonly #job: Job;
  readonly #session: Session;
  readonly #files: Files;
  readonly #realm: Realm;
  readonly #modules: Modules;

  constructor(job: Job, session: Session, files: Files) {
    this.#job = job;
    this.#session = session;
    this.#files = files;
    this.#realm = new Realm(job.limitMs);
    this.#modules = new Modules(this.#realm.context);
  }

  end(): Ending {
    const { entry } = this.#job;
    try {
      const prelude = this.#prepare();
      if (entry.kind === "snippet") return this.#snippet(prelude, entry);
      const computes = entry.kind === "form" && entry.compute;
      return this.#code(entry.source, computes ? (value) => prelude.result(value) : () => null);
    } catch (thrown) {
      if (this.#session.mistake) return {};
      if (!(thrown instanceof TimeLimitError)) throw thrown;
      return { error: { kind: "LIMIT_EXCEEDED", limit: "CPU", message: timeLimit(this.#job.limitMs), frames: [] } };
    }
  }

  #prepare(): Prelude {
    const { context } = this.#realm;
    vm.runInContext(`Error.stackTraceLimit = ${STACK_FRAMES}`, context);
    if (usesRunTimeImports(this.#job)) context[RUN_TIME_IMPORT] = this.#session.importAtRunTime;
    const prelude = this.#realm.within(() =>
      (PRELUDE.runInContext(context) as (bridge: Session["bridge"]) => Prelude)(this.#session.bridge),
    );
    for (const source of this.#job.snippets) {
      const code = compile(source, "shared");
      if ("problem" in code) this.#session.unreadable.set(source.snippet, code.problem);
      else
        prelude.register(
          source.snippet,
          this.#realm.within(() => this.#load(code)),
          code.exports,
        );
    }
    return prelude;
  }

  /** The value the code gives: the promise of the code that runs, or a shared snippet's function. */
  #load({ script, imports }: Extract<Compiled, { script: unknown }>): unknown {
    const value = script.runInContext(this.#realm.context) as unknown;
    if (!imports) return value;
    return (value as (...values: unknown[]) => unknown)(...imports.map((binding) => this.#modules.valueOf(binding)));
  }

  /** Runs the code to its end; `result` writes what it answers. */
  #code(source: Source, result: (value: unknown) => string | null): Ending {
    const code = compile(source, "entry");
    if ("problem" in code) return { error: syntaxFailure(code.problem) };
    const started = this.#attempt(() => this.#load(code));
    if ("error" in started) return started;
    const promise = started.value;
    if (!isThenable(promise)) return { error: scriptError(CLOSED_BODY) };
    let ending: Ending = { error: scriptError(NEVER_SETTLED) };
    this.#realm.within(() =>
      (WATCH.runInContext(this.#realm.context) as Watch)(
        promise,
        (value) => (ending = this.#written(() => result(value))),
        (reason) => (ending = { error: this.#thrown(reason) }),
      ),
    );
    return ending;
  }

  #snippet(prelude: Prelude, { snippet, input }: { snippet: string; input: object }): Ending {
    return this.#realm.within(() => this.#written(() => prelude.call(snippet, JSON.stringify(input))));
  }

  /** How a run ends whose value `write` gives; writing it may run the code. */
  #written(write: () => string | null): Ending {
    try {
      const result = write();
      return result === null ? {} : { result };
    } catch (thrown) {
      return { error: this.#thrown(thrown) };
    }
  }

  #thrown(thrown: unknown): Failure {
    const { syntaxError } = this.#realm;
    return thrownFailure(thrown, { files: this.#files, calls: this.#session.calls, syntaxError });
  }

  /** The value of `action`, or the failure of what the code threw. */
  #attempt<T>(action: () => T): { value: T } | { error: Failure } {
    return this.#realm.within(() => {
      try {
        return { value: action() };
      } catch (thrown) {
        return { error: this.#thrown(thrown) };
      }
    });
  }
}

function usesRunTimeImports({ entry, snippets }: Job): boolean {
  const sources = entry.kind === "snippet" ? snippets : [entry.source, ...snippets];
  return sources.some(({ code }) => withoutRunTimeImports(code) !== code);
}

function filesOf({ entry, snippets }: Job): Files {
  const files = new Map<string, { snippet?: string }>();
  if (entry.kind !== "snippet") files.set(entry.source.file, {});
  for (const { file, snippet } of snippets) files.set(file, { snippet });
  return files;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && "then" in value && typeof value.then === "function";
}

function timeLimit(limitMs: number): string {
  return `The code did not finish within ${limitMs / 1000} s of processor time`;
}
