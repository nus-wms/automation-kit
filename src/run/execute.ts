import { readFileSync } from "node:fs";
import vm from "node:vm";
import type { Failure, Job, Outcome } from "./model.js";
import { Realm, TimeLimitError } from "./realm.js";
import { Session } from "./session.js";

export type * from "./model.js";

type Bridge = Session["bridge"];
type Prelude = (bridge: Bridge) => object;

const PRELUDE = new vm.Script(readFileSync(new URL("../../../runtime/prelude.js", import.meta.url), "utf8"), {
  filename: "prelude.js",
});

// Compiled in the run's own realm: a handler of another realm would wait in that realm's queue, past the end of the run.
const WATCH = new vm.Script(
  "(promise, fulfilled, rejected) => { promise.then((value) => fulfilled(value), (reason) => rejected(reason)); }",
  { filename: "automation-kit" },
);
type Watch = (
  promise: Promise<unknown>,
  fulfilled: (value: unknown) => void,
  rejected: (reason: unknown) => void,
) => void;

/** Runs the job's entry once in a new global object; throws a `KitError` for a mistake of the test. */
export function execute(job: Job): Outcome {
  const session = new Session(job);
  let error: Failure | undefined;
  try {
    error = run(job, session);
  } catch (thrown) {
    if (session.mistake) throw session.mistake;
    if (!(thrown instanceof TimeLimitError)) throw thrown;
    error = { kind: "LIMIT_EXCEEDED", message: "The code ran too long", limit: "CPU", frames: [] };
  }
  if (session.mistake) throw session.mistake;
  return {
    ...(error && { error }),
    logs: session.logs,
    requests: session.requests,
    ...(session.language !== undefined && { language: session.language }),
  };
}

function run(job: Job, session: Session): Failure | undefined {
  if (job.entry.kind !== "subscription") throw new Error("not yet");
  const { source } = job.entry;
  const realm = new Realm(job.limitMs);
  realm.within(() => (PRELUDE.runInContext(realm.context) as Prelude)(session.bridge));
  const opening = "(async function () {";
  const script = new vm.Script(`${opening}${source.code}\n})()`, {
    filename: source.file,
    columnOffset: -opening.length,
  });
  const promise = realm.within(() => script.runInContext(realm.context) as Promise<unknown>);
  let failure: Failure | undefined;
  realm.within(() =>
    (WATCH.runInContext(realm.context) as Watch)(
      promise,
      () => {},
      (reason) => {
        failure = { kind: "SCRIPT_ERROR", message: String(reason), frames: [] };
      },
    ),
  );
  return failure;
}
