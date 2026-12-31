import { type Dirent, existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { checkFiles, EXPORT_AGAIN, type Problem } from "./check/check.js";
import { type Review, reviewCode } from "./check/code.js";
import { type DescriptorKind, readDescriptor } from "./check/descriptor.js";
import {
  CALCULATION,
  FORM_DESCRIPTOR,
  FORM_FILES,
  MARKER,
  nameOf,
  OLD_MARKER,
  PRINT_FORMS,
  SHARED,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
  SUBSCRIPTIONS,
} from "./check/layout.js";
import { placeOf } from "./check/problem.js";
import { extract } from "./check/source/extract.js";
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
import { collected, missingValue, object, PRINT_OPTIONS, printData, type PrintOptions } from "./run/print-data.js";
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

/** The print data of a run beside what every run takes; the calculation of a layout has no `connections`. */
export interface PrintFormOptions extends Setup, PrintOptions {}

/** What the code did. */
export interface Run {
  requests: SentRequest[];
  logs: LogLine[];
  /** What a shared snippet or the calculation of a layout returned; absent when it returned nothing. */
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

export interface RunnablePrintForm {
  /** Runs the code of the form, or the calculation of its layout; throws a `SnippetError` for an error it did not catch. */
  run(options?: PrintFormOptions): Run;
}

/** A folder with the code of a company's automations and print forms. */
export interface Project {
  readonly root: string;
  subscription(key: string): RunnableSubscription;
  snippet(code: string): RunnableSnippet;
  printForm(key: string): RunnablePrintForm;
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
    const folder = this.#keyed(SUBSCRIPTIONS, [SUBSCRIPTION_DESCRIPTOR, SOURCE], "subscription", key);
    const file = `${folder}/${SOURCE}`;
    const source = this.#source(file);
    const { event: type } = this.#descriptor(`${folder}/${SUBSCRIPTION_DESCRIPTOR}`, "subscription", ["event"]);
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

  printForm(key: string): RunnablePrintForm {
    const folder = this.#keyed(PRINT_FORMS, FORM_FILES, "print form", key);
    const { kind, name } = this.#descriptor(`${folder}/${FORM_DESCRIPTOR}`, "form", ["kind", "name"]);
    const compute = kind === "LAYOUT";
    const file = `${folder}/${compute ? CALCULATION : SOURCE}`;
    if (compute && !existsSync(join(this.root, file))) {
      throw new KitError(`Print form "${key}" has no code to run: a layout has it in ${file}`);
    }
    const source = this.#source(file);
    const extraction = extract(source.code);
    return {
      run: (options = {}) => {
        const given = printData(known(options, PRINT_OPTIONS), String(name));
        if (compute && Object.hasOwn(options, "connections")) {
          throw new KitError(`A run of "${key}" has no option "connections": the calculation of a layout calls none`);
        }
        const input = collected(given, extraction);
        const mistake = (message: string) => missingValue(message, given, input);
        return this.#run({ kind: "form", source, input, compute }, options, file, mistake);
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

  /** `mistake` tells an error of the run that is one of the test. */
  #run(
    entry: Job["entry"],
    { variables = {}, connections = {}, limitMs = TIME_LIMIT_MS }: Setup,
    file: string,
    mistake?: (message: string) => KitError | undefined,
  ): Run {
    object("connections", connections);
    for (const [name, value] of Object.entries(object("variables", variables))) {
      if (typeof value !== "string") throw new KitError(`Variable "${name}" is ${typeof value}; WMS keeps a string`);
    }
    if (typeof limitMs !== "number" || !(limitMs > 0)) throw new KitError(`limitMs is ${String(limitMs)}, not a time`);
    const { error, ...outcome } = execute({ entry, snippets: this.#shared(), variables, connections, limitMs });
    const { requests, logs, result } = outcome;
    if (!error) return { requests, logs, ...(result !== undefined && { result }) };
    const own = mistake?.(error.message);
    if (own) throw own;
    const places: Places = {
      root: this.root,
      fileOf: (frame) => (frame?.snippet === undefined ? file : sharedFile(frame.snippet)),
    };
    throw new SnippetError(error, outcome, places);
  }

  /** Every shared snippet of the working tree: the code may call any of them. */
  #shared(): SharedSource[] {
    this.#snippets ??= this.#folders(SHARED, [SNIPPET_DESCRIPTOR, SOURCE]).map((snippet) => {
      const { params = [] } = this.#descriptor(`${SHARED}/${snippet}/snippet.json`, "snippet", ["params"]);
      return { snippet, params: params as SharedSource["params"], ...this.#source(sharedFile(snippet)) };
    });
    return this.#snippets;
  }

  /** The folder named `key` two levels under `root`; a key is unique whatever the folder above it. */
  #keyed(root: string, files: string[], what: string, key: string): string {
    const found = this.#folders(root).flatMap((group) =>
      this.#folders(`${root}/${group}`, files).map((name) => `${root}/${group}/${name}`),
    );
    const alike = found.filter((path) => nameOf(path) === key);
    const [folder] = alike;
    if (folder === undefined) throw unknown(what, key, found.map(nameOf));
    if (alike.length > 1) throw new KitError(`The ${what} "${key}" is there twice: ${alike.join(", ")}`);
    return folder;
  }

  #source(file: string): { file: string; code: string } {
    return { file: join(this.root, file), code: this.#text(file) };
  }

  /** The names of the folders in `path`; with `files`, of those WMS reads: they hold any of these. */
  #folders(path: string, files?: string[]): string[] {
    const names = this.#entries(path)
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => name)
      .sort();
    if (files === undefined) return names;
    return names.filter((name) => this.#entries(`${path}/${name}`).some((entry) => files.includes(entry.name)));
  }

  #entries(path: string): Dirent[] {
    try {
      return readdirSync(join(this.root, path), { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /** The descriptor, once the `keys` the run needs are in order; the rest is for the check to judge. */
  #descriptor(file: string, kind: DescriptorKind, keys: string[]): Record<string, unknown> {
    const { value, problems } = readDescriptor(file, this.#bytes(file), kind);
    const problem = problems.find(
      (found) => found.key === undefined || new RegExp(`^(${keys.join("|")})\\b`).test(found.key),
    );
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

function unknown(what: string, name: string, there: string[]): KitError {
  const list = there.length === 0 ? "has none" : `has ${[...new Set(there)].sort().join(", ")}`;
  return new KitError(`The project has no ${what} "${name}": it ${list}`);
}
