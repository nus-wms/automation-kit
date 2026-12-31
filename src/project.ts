import { type Dirent, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkFiles, EXPORT_AGAIN, type Problem } from "./check/check.js";
import { type Review, reviewCode } from "./check/code.js";
import { type DescriptorKind, readDescriptor } from "./check/descriptor.js";
import {
  MARKER,
  nameOf,
  OLD_MARKER,
  SHARED,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
  SUBSCRIPTIONS,
} from "./check/layout.js";
import { placeOf } from "./check/problem.js";
import { readTree } from "./check/read-tree.js";
import { DESCRIPTION } from "./company/description.js";
import { KitError } from "./errors.js";
import {
  execute,
  type FieldValues,
  type Job,
  type LogLine,
  type SentRequest,
  type SharedSource,
  type Stub,
} from "./run/execute.js";
import { type Places, SnippetError } from "./snippet-error.js";

const TIME_LIMIT_MS = 5000;

/** What the code finds around it. */
export interface Setup {
  /** Values of `wms.variables`; a variable that is not here does not exist. */
  variables?: Record<string, string>;
  /** What each connection answers; a connection that is not here does not exist. */
  connections?: Record<string, Stub>;
  /** How long the code may run, 5000 by default; `Infinity` for a debugger. */
  limitMs?: number;
}

export interface SubscriptionOptions extends Setup {
  /** The parts of the event that matter to the test; the kit fills in the rest. */
  event?: object;
  /** Values of `event.get` for the paths only WMS can answer, such as `data.productId.article`. */
  fields?: FieldValues;
}

export interface SnippetOptions extends Setup {
  /** What the caller passes. */
  input?: object;
}

/** What the code did. */
export interface Run {
  requests: SentRequest[];
  logs: LogLine[];
  /** What a shared snippet returned; absent when it returned nothing. */
  result?: unknown;
}

export interface RunnableSubscription {
  /** Runs the code once; throws a `SnippetError` for an error the code did not catch. */
  run(options?: SubscriptionOptions): Run;
}

export interface RunnableSnippet {
  /** Runs the code once as a call does; throws a `SnippetError` for an error the code did not catch. */
  run(options?: SnippetOptions): Run;
}

/** A folder with the code of a company's automations. */
export interface Project {
  readonly root: string;
  subscription(key: string): RunnableSubscription;
  snippet(code: string): RunnableSnippet;
  /** What WMS would refuse the folder for; nothing when it is in order. */
  check(): Problem[];
  /** The same problems with what could not be checked, such as field paths without a description of the company. */
  review(): Review;
}

/** The project `directory` lies in: the nearest folder with `wms-config.json`, from it up. */
export function loadProject(directory: string = process.cwd()): Project {
  const from = resolve(directory);
  let root = from;
  while (!existsSync(join(root, MARKER))) {
    if (existsSync(join(root, OLD_MARKER))) {
      throw new KitError(`${root} is a project of format 1, by its ${OLD_MARKER}: ${EXPORT_AGAIN}`);
    }
    const parent = dirname(root);
    if (parent === root) throw new KitError(`Neither ${from} nor a folder above it has ${MARKER}`);
    root = parent;
  }
  return new Folder(root);
}

class Folder implements Project {
  readonly root: string;
  #snippets: SharedSource[] | undefined;

  constructor(root: string) {
    this.root = root;
  }

  subscription(key: string): RunnableSubscription {
    const found = this.#folders(SUBSCRIPTIONS).flatMap((entity) =>
      this.#folders(`${SUBSCRIPTIONS}/${entity}`, SUBSCRIPTION_DESCRIPTOR).map((name) => `${entity}/${name}`),
    );
    const alike = found.filter((path) => nameOf(path) === key);
    const [folder] = alike;
    if (folder === undefined) throw unknown("subscription", key, found.map(nameOf));
    if (alike.length > 1) throw new KitError(`Subscription "${key}" is there twice: ${alike.map(under).join(", ")}`);
    const file = `${under(folder)}/index.js`;
    const source = { file: join(this.root, file), code: this.#text(file) };
    const { event: type } = this.#descriptor(`${under(folder)}/subscription.json`, "subscription", "event");
    return {
      run: (options = {}) => {
        const { event = {}, fields = {}, ...setup } = known(options, ["event", "fields"]);
        if (typeof fields !== "function") object("fields", fields);
        const entry = { kind: "subscription", source, event: completed(event, type), fields } as const;
        return this.#run(entry, setup, file);
      },
    };
  }

  snippet(code: string): RunnableSnippet {
    const found = this.#shared();
    if (!found.some(({ snippet }) => snippet === code)) {
      throw unknown(
        "shared snippet",
        code,
        found.map(({ snippet }) => snippet),
      );
    }
    return {
      run: (options = {}) => {
        const { input = {}, ...setup } = known(options, ["input"]);
        const entry = { kind: "snippet", snippet: code, input: object("input", input) } as const;
        return this.#run(entry, setup, sharedFile(code));
      },
    };
  }

  check(): Problem[] {
    return this.review().problems;
  }

  review(): Review {
    const { files, links } = readTree(this.root);
    const problems = checkFiles(files, links);
    // The code of a folder WMS cannot read is not judged, there as here.
    if (problems.length > 0) return { problems, unchecked: [] };
    return reviewCode(files, existsSync(join(this.root, DESCRIPTION)) ? this.#bytes(DESCRIPTION) : undefined);
  }

  #run(entry: Job["entry"], { variables = {}, connections = {}, limitMs = TIME_LIMIT_MS }: Setup, file: string): Run {
    object("connections", connections);
    for (const [name, value] of Object.entries(object("variables", variables))) {
      if (typeof value !== "string") throw new KitError(`Variable "${name}" is ${typeof value}; WMS keeps a string`);
    }
    if (typeof limitMs !== "number" || !(limitMs > 0)) throw new KitError(`limitMs is ${String(limitMs)}, not a time`);
    const { error, ...outcome } = execute({ entry, snippets: this.#shared(), variables, connections, limitMs });
    const { requests, logs, result } = outcome;
    if (!error) return { requests, logs, ...(result !== undefined && { result }) };
    const places: Places = {
      root: this.root,
      fileOf: (frame) => (frame?.snippet === undefined ? file : sharedFile(frame.snippet)),
    };
    throw new SnippetError(error, outcome, places);
  }

  /** Every shared snippet of the working tree: the code may call any of them. */
  #shared(): SharedSource[] {
    this.#snippets ??= this.#folders(SHARED, SNIPPET_DESCRIPTOR).map((snippet) => {
      const { params = [] } = this.#descriptor(`${SHARED}/${snippet}/snippet.json`, "snippet", "params");
      const file = sharedFile(snippet);
      return { snippet, params: params as SharedSource["params"], file: join(this.root, file), code: this.#text(file) };
    });
    return this.#snippets;
  }

  /** The names of the folders in `path`; with a `descriptor`, of those WMS reads: they hold it or the code. */
  #folders(path: string, descriptor?: string): string[] {
    const names = this.#entries(path)
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name)
      .sort();
    if (descriptor === undefined) return names;
    return names.filter((name) =>
      this.#entries(`${path}/${name}`).some((entry) => [descriptor, SOURCE].includes(entry.name)),
    );
  }

  #entries(path: string): Dirent[] {
    try {
      return readdirSync(join(this.root, path), { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /** The descriptor, once `key`, the one the run needs, is in order; the rest is for the check to judge. */
  #descriptor(file: string, kind: DescriptorKind, key: string): Record<string, unknown> {
    const { value, problems } = readDescriptor(file, this.#bytes(file), kind);
    const problem = problems.find((found) => found.key === undefined || new RegExp(`^${key}\\b`).test(found.key));
    if (!value || problem) throw new KitError(problem ? `${placeOf(problem)}  ${problem.message}` : file);
    return value;
  }

  /** The text as WMS keeps it: with line feeds alone. */
  #text(file: string): string {
    return this.#bytes(file).toString("utf8").replace(/\r\n?/g, "\n");
  }

  #bytes(file: string): Buffer {
    try {
      return readFileSync(join(this.root, file));
    } catch (cause) {
      throw new KitError(`${file} cannot be read: ${(cause as Error).message}`, { cause });
    }
  }
}

const under = (path: string): string => `${SUBSCRIPTIONS}/${path}`;
const sharedFile = (snippet: string): string => `${SHARED}/${snippet}/index.js`;

/** The event with what WMS puts into every one. */
function completed(event: object, type: unknown): object {
  const { context = {}, ...own } = object("event", event) as { context?: object };
  return {
    eventId: "00000000-0000-0000-0000-000000000001",
    type,
    schemaVersion: 1,
    occurredAt: "2026-01-01T00:00:00Z",
    context: { offline: false, dataLanguage: "en", ...object("event.context", context) },
    data: {},
    ...own,
  };
}

/** The options, once every key is one the run takes: a misspelt one would be skipped in silence. */
function known<T extends Setup>(options: T, own: string[]): T {
  const keys = [...own, "variables", "connections", "limitMs"];
  const wrong = Object.keys(object("The options of a run", options)).find((key) => !keys.includes(key));
  if (wrong !== undefined) throw new KitError(`A run has no option "${wrong}": it takes ${keys.join(", ")}`);
  return options;
}

function object(what: string, value: unknown): object {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return value;
  throw new KitError(`${what}: an object is expected, not ${Array.isArray(value) ? "a list" : String(value)}`);
}

function unknown(what: string, name: string, there: string[]): KitError {
  const list = there.length === 0 ? "has none" : `has ${[...new Set(there)].sort().join(", ")}`;
  return new KitError(`The project has no ${what} "${name}": it ${list}`);
}
