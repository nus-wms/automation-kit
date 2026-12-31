import { KitError } from "../errors.js";
import type { PrintData, PrintRef, PrintRow } from "./model.js";

/** What a print form reads as `input`; the kit fills in what the test leaves out. */
export interface PrintOptions {
  /** Values of `input.get` by path; an empty one is `null`. */
  fields?: Record<string, unknown>;
  /** Texts of `input.label` by path. */
  labels?: Record<string, string | null>;
  /** The rows of each list `input.rows` opens, by its code. */
  lists?: Record<string, PrintRow[]>;
  /** The parameters of each page; one page without any by default. */
  pages?: Record<string, string>[];
  /** 1 by default. */
  copies?: number;
  /** Who prints. */
  user?: Partial<PrintRef>;
  /** The form itself; its name is that of `form.json` by default. */
  form?: Partial<PrintRef>;
  /** The data language of the print. */
  language?: string;
}

/** The options of a run that make its print data. */
export const PRINT_OPTIONS = ["fields", "labels", "lists", "pages", "copies", "user", "form", "language"];

const USER: PrintRef = { id: "00000000-0000-0000-0000-000000000001", name: "Test user" };
const FORM_ID = "00000000-0000-0000-0000-000000000002";

/** The whole print data; throws a `KitError` for a part of a wrong shape. */
export function printData(options: PrintOptions, formName: string): PrintData {
  const { fields = {}, labels = {}, lists = {}, pages = [], copies = 1, language } = options;
  if (!Number.isInteger(copies) || copies < 1)
    throw new KitError(`copies is ${String(copies)}, not a number of copies`);
  if (language !== undefined && typeof language !== "string") {
    throw new KitError(`language is ${String(language)}, not a language code such as "en"`);
  }
  const data: PrintData = {
    fields: values("fields", fields),
    labels: texts("labels", labels),
    lists: Object.fromEntries(
      Object.entries(object("lists", lists)).map(([code, rows]) => [code, rowsOf(`lists, "${code}"`, rows)]),
    ),
    pages: list("pages", pages).map((page) => pageOf(page)),
    copies,
    user: reference("user", options.user, USER),
    form: reference("form", options.form, { id: FORM_ID, name: formName }),
    language: language ?? null,
  };
  // A print without parameters of pages still has a page, as in WMS.
  if (data.pages.length === 0) data.pages.push({});
  return data;
}

function rowsOf(what: string, rows: unknown): PrintRow[] {
  return list(what, rows).map((row) => {
    const { fields = {}, labels = {} } = only(what, row, ["fields", "labels"]);
    return { fields: values(`${what}, fields`, fields), labels: texts(`${what}, labels`, labels) };
  });
}

function pageOf(page: unknown): Record<string, string> {
  for (const [name, value] of Object.entries(object("pages", page))) {
    if (typeof value !== "string") throw new KitError(`pages: "${name}" is ${typeof value}; WMS gives a page texts`);
  }
  return page as Record<string, string>;
}

function reference(what: string, given: unknown, usual: PrintRef): PrintRef {
  const own = only(what, given ?? {}, ["id", "name"]);
  for (const [key, value] of Object.entries(own)) {
    if (typeof value !== "string") throw new KitError(`${what}.${key} is ${String(value)}; WMS gives a text`);
  }
  return { ...usual, ...own };
}

/** Values the code can get: those JSON can carry. */
function values(what: string, given: unknown): Record<string, unknown> {
  const found = object(what, given);
  try {
    JSON.stringify(found);
  } catch (cause) {
    throw new KitError(`${what}: a value cannot be written as JSON: ${(cause as Error).message}`, { cause });
  }
  return found;
}

function texts(what: string, given: unknown): Record<string, string | null> {
  const found = object(what, given);
  for (const [path, value] of Object.entries(found)) {
    if (value !== null && typeof value !== "string") {
      throw new KitError(`${what}: "${path}" is ${typeof value}; a label is a text, or null when the field is empty`);
    }
  }
  return found as Record<string, string | null>;
}

function only(what: string, given: unknown, keys: string[]): Record<string, unknown> {
  const found = object(what, given);
  const wrong = Object.keys(found).find((key) => !keys.includes(key));
  if (wrong !== undefined)
    throw new KitError(`${what}: there is no key "${wrong}" here: the keys are ${keys.join(", ")}`);
  return found;
}

function list(what: string, value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  throw new KitError(`${what}: a list is expected, not ${typeof value === "object" ? "an object" : String(value)}`);
}

export function object(what: string, value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  throw new KitError(`${what}: an object is expected, not ${Array.isArray(value) ? "a list" : String(value)}`);
}

// The words of the prelude for what `input` does not hold.
const MISSING: [RegExp, (name: string, list: string) => string][] = [
  [
    /Field "(.*)" is not in this print's input/s,
    (name) => `input.get("${name}"): add it to fields: { "${name}": … }, null when it is empty`,
  ],
  [
    /Label of "(.*)" is not in this print's input/s,
    (name) => `input.label("${name}"): add it to labels: { "${name}": … }, null when it is empty`,
  ],
  [
    /List "(.*)" is not in this print's input/s,
    (name) => `input.rows("${name}"): add it to lists: { "${name}": [ … ] }, [] when it has no rows`,
  ],
  [
    /Field "(.*)" is not in the rows of list "(.*)"/s,
    (name, code) => `field("${name}") of a row of "${code}": add it to the fields of the row, null when it is empty`,
  ],
  [
    /Label of "(.*)" is not in the rows of list "(.*)"/s,
    (name, code) => `label("${name}") of a row of "${code}": add it to the labels of the row, null when it is empty`,
  ],
];

/** The mistake of the test behind an error of `input`: WMS always gives what the code names, empty or not. */
export function missingValue(message: string): KitError | undefined {
  for (const [words, hint] of MISSING) {
    const found = words.exec(message);
    if (found) {
      return new KitError(`The test gives nothing for ${hint(found[1] ?? "", found[2] ?? "")}`);
    }
  }
  return undefined;
}
