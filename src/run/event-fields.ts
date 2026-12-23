import { KitError } from "../errors.js";
import type { FieldValues } from "./model.js";

const LANGUAGE_AFTER_FIRST_GET =
  "event.language must come before the first event.get, which fixed this run's data language";

export type Own = { value: unknown } | "ask";

/**
 * The value the event itself gives a path, or `"ask"` when only WMS can answer: the path goes on below a reference, or
 * names its target or a language. WMS leaves an empty field out of the event, so an absent or null field reads `null`,
 * and so does everything below it.
 */
export function ownValue(event: object, path: string): Own {
  let node: unknown = event;
  for (const segment of path.split(".")) {
    if (node === null || typeof node !== "object" || Array.isArray(node)) return "ask";
    const [field = ""] = segment.split("[", 1);
    const next: unknown = Object.hasOwn(node, field) ? (node as Record<string, unknown>)[field] : null;
    if (next === null || next === undefined) return { value: null };
    if (field !== segment) return "ask";
    node = next;
  }
  return { value: node };
}

/** What `event.get` and `event.language` answer in one run. */
export class EventFields {
  readonly #event: object;
  readonly #fields: FieldValues;
  #fixed = false;
  language: string | undefined;

  constructor(event: object, fields: FieldValues) {
    this.#event = event;
    this.#fields = fields;
    if (typeof fields !== "function") {
      for (const path of Object.keys(fields)) refuseOwn(path, ownValue(event, path));
    }
  }

  /** An empty string, or why the language cannot change any more. */
  choose(language: string): string {
    if (this.#fixed) return LANGUAGE_AFTER_FIRST_GET;
    this.language = language;
    return "";
  }

  get(path: string): { value: unknown } | { missing: true } {
    this.#fixed = true;
    // The prelude passes a path that is not a string as an empty one.
    if (path === "") return { missing: true };
    const own = ownValue(this.#event, path);
    if (own !== "ask") return own;
    const value = this.#given(path);
    if (value === undefined) {
      throw new KitError(
        `The code reads event.get("${path}"), which neither the event nor "fields" of this run answers. ` +
          `Add it: fields: { "${path}": … }`,
      );
    }
    return { value };
  }

  #given(path: string): unknown {
    if (typeof this.#fields !== "function") {
      return Object.hasOwn(this.#fields, path) ? this.#fields[path] : undefined;
    }
    try {
      return this.#fields(path, this.language);
    } catch (cause) {
      if (cause instanceof KitError) throw cause;
      throw new KitError(`"fields" of this run threw an error for "${path}": ${String(cause)}`, { cause });
    }
  }
}

function refuseOwn(path: string, own: Own): void {
  if (own === "ask") return;
  const reads = own.value === null ? "null, because the field above it is empty in the event" : "the event's own value";
  throw new KitError(
    `"fields" of this run gives "${path}", but WMS answers it from the event itself: the code would read ${reads}. ` +
      `Change the event instead.`,
  );
}
