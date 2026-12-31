import { KitError } from "../errors.js";
import { Calls } from "./calls.js";
import { EventFields } from "./event-fields.js";
import type { Evidence } from "./failure.js";
import type { Job, LogLine } from "./model.js";
import type { SyntaxProblem } from "./source.js";

const MAX_LANGUAGE_LENGTH = 35;

/** The host side of one run: answers the prelude's requests and keeps what the run did. */
export class Session {
  readonly logs: LogLine[] = [];
  /** The first mistake of the test; it decides the run whatever the code did after it. */
  mistake: KitError | undefined;
  /** The shared snippets whose code could not be read. */
  readonly unreadable = new Map<string, SyntaxProblem>();
  readonly evidence: Evidence = {};
  readonly calls: Calls;
  readonly #job: Job;
  readonly #fields: EventFields | undefined;

  constructor(job: Job) {
    this.#job = job;
    this.calls = new Calls(job.connections, { closed: computes(job) });
    this.#fields = job.entry.kind === "subscription" ? new EventFields(job.entry.event, job.entry.fields) : undefined;
  }

  get language(): string | undefined {
    return this.#fields?.language;
  }

  /** The bridge function the prelude holds: a string answered by a string. */
  readonly bridge = (operation: string, payload: string): string => {
    if (this.mistake) throw this.mistake;
    try {
      return this.#dispatch(operation, payload);
    } catch (error) {
      this.mistake =
        error instanceof KitError ? error : new KitError(`The kit failed: ${String(error)}`, { cause: error });
      throw this.mistake;
    }
  };

  /** What a call of `import()` in the code does. */
  readonly importAtRunTime = (): never => {
    this.mistake ??= new KitError(
      "The code calls import(), which WMS does not accept: import the module at the top of the code",
    );
    throw this.mistake;
  };

  #dispatch(operation: string, payload: string): string {
    switch (operation) {
      case "setup":
        return this.#setup();
      case "log":
        return this.#log(payload);
      case "field":
        return JSON.stringify(this.#reads().get(payload));
      case "language":
        return this.#reads().choose(payload);
      case "call":
        return JSON.stringify(this.calls.call(payload));
      case "param":
        this.evidence.parameter = JSON.parse(payload) as NonNullable<Evidence["parameter"]>;
        return "";
      case "syntax":
        this.#calledUnreadable(payload);
        return "";
      case "chain":
        // The sandbox's engine keeps ten frames and needs the chain to name the rest; V8 keeps them all.
        return "";
      default:
        throw new Error(`the prelude asked for "${operation}"`);
    }
  }

  #setup(): string {
    const { entry, snippets, variables, connections } = this.#job;
    return JSON.stringify({
      event: entry.kind === "subscription" ? entry.event : {},
      reads: this.#fields !== undefined,
      compute: computes(this.#job),
      ...(entry.kind === "form" && { input: entry.input }),
      maxLanguageLength: MAX_LANGUAGE_LENGTH,
      connections: Object.keys(connections),
      variables,
      snippets: snippets.map(({ snippet, params }) => ({ code: snippet, params })),
    });
  }

  #calledUnreadable(snippet: string): void {
    const problem = this.unreadable.get(snippet);
    this.evidence.unreadable = problem && { snippet, problem };
  }

  #log(payload: string): string {
    const [level = "", source = "", ...text] = payload.split("\n");
    this.logs.push({ level: level as LogLine["level"], text: text.join("\n"), ...(source && { source }) });
    return "";
  }

  #reads(): EventFields {
    if (!this.#fields) throw new Error("only a subscription has an event");
    return this.#fields;
  }
}

const computes = ({ entry }: Job): boolean => entry.kind === "form" && entry.compute;
