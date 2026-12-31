import { textOf } from "../check/descriptor.js";
import type { Problem } from "../check/problem.js";

/** Where the export puts the description of the company. */
export const DESCRIPTION = ".wms/company.json";

const FORMAT = 1;

/** One field of an object, as a path reads it. */
export interface CompanyField {
  /** The segment of a path that reads the field; `attributes.<name>` for an attribute the company added. */
  code: string;
  /** `REFERENCE` and `OBJECT` are entered; any other type, a new one too, is a value. */
  type: string;
  target?: string;
  /** The objects the reference may lead to, each with the value a path names it by. */
  targets?: { when: string; object: string }[];
  /** The segment after the field that reads the name of its value. */
  label?: string;
  localized: boolean;
  attribute: boolean;
}

/** A table print forms are written for. */
export interface PrintTable {
  /** The object a path of the header starts from. */
  object: string;
  /** By the code of a list, the object a path of its row starts from and how many references such a path may follow. */
  lists: Map<string, { object: string; depth: number }>;
}

/** What the description says of a company. */
export interface Company {
  /** The data languages, in lower case. */
  languages: string[];
  /** The object a path of an event starts from, by the key of the event. */
  events: Map<string, string>;
  objects: Map<string, CompanyField[]>;
  connections: Set<string>;
  variables: Set<string>;
  /** By the name of the table; absent in a description older than print forms. */
  printTables?: Map<string, PrintTable>;
}

export type CompanyFile = { company: Company } | { problem: Problem } | { absent: true };

/** Reads the description; keys the kit does not know are skipped, as a newer WMS may write them. */
export function readCompany(content: Uint8Array | undefined): CompanyFile {
  if (!content) return { absent: true };
  let value: unknown;
  try {
    value = JSON.parse((textOf(content) ?? "").replace(/^\uFEFF/, ""));
  } catch {
    return refused("InvalidJson", "This is not JSON");
  }
  if (!isObject(value)) return refused("InvalidJson", "The description is a JSON object: { … }");
  const { format } = value;
  if (typeof format === "number" && format !== FORMAT) {
    const message = `The kit knows format ${FORMAT} of the description, and the file has ${format}: update @nus-wms/automation-kit`;
    return { problem: { file: DESCRIPTION, code: "UnsupportedFormat", key: "format", message } };
  }
  try {
    return { company: company(new Part(value, "")) };
  } catch (error) {
    if (!(error instanceof WrongShape)) throw error;
    return refused("InvalidDescription", `"${error.key}" is missing or has a wrong value`, error.key);
  }
}

function refused(code: string, what: string, key?: string): CompanyFile {
  const message = `${what}: export the project from WMS again`;
  return { problem: { file: DESCRIPTION, code, ...(key !== undefined && { key }), message } };
}

function company(root: Part): Company {
  root.number("format");
  const languages = root.texts("dataLanguages");
  const events = root.objects("events").map((event): [string, string] => [event.text("key"), event.text("object")]);
  const objects = root.entries("objects").map(([key, object]): [string, CompanyField[]] => {
    return [key, object.objects("fields").map(field)];
  });
  return {
    languages: [...new Set(languages.map((language) => language.trim().toLowerCase()))].sort(),
    events: new Map(events),
    objects: new Map(objects),
    connections: new Set(root.texts("connections")),
    variables: new Set(root.texts("variables")),
    ...(root.has("printTables") && { printTables: new Map(root.objects("printTables").map(printTable)) }),
  };
}

function printTable(part: Part): [string, PrintTable] {
  const lists = part.objects("lists").map((list): [string, { object: string; depth: number }] => {
    return [list.text("code"), { object: list.text("object"), depth: list.number("depth") }];
  });
  return [part.text("table"), { object: part.text("object"), lists: new Map(lists) }];
}

function field(part: Part): CompanyField {
  const target = part.has("target") ? part.text("target") : undefined;
  const label = part.has("label") ? part.text("label") : undefined;
  const targets = part.has("targets")
    ? part.objects("targets").map((one) => ({ when: one.text("when"), object: one.text("object") }))
    : undefined;
  return {
    code: part.text("code"),
    type: part.text("type"),
    ...(target !== undefined && { target }),
    ...(targets && { targets }),
    ...(label !== undefined && { label }),
    localized: part.flag("localized"),
    attribute: part.flag("attribute"),
  };
}

class WrongShape extends Error {
  constructor(readonly key: string) {
    super(key);
  }
}

/** An object of the description with its place in it. */
class Part {
  constructor(
    private readonly value: Record<string, unknown>,
    private readonly place: string,
  ) {}

  has = (key: string): boolean => this.value[key] !== undefined && this.value[key] !== null;

  text = (key: string): string => text(this.value[key], this.at(key));

  number(key: string): number {
    const value = this.value[key];
    if (typeof value !== "number") throw new WrongShape(this.at(key));
    return value;
  }

  /** An absent flag is false. */
  flag(key: string): boolean {
    const value = this.value[key] ?? false;
    if (typeof value !== "boolean") throw new WrongShape(this.at(key));
    return value;
  }

  /** The elements, each beside its place. */
  list(key: string): { value: unknown; place: string }[] {
    const value = this.value[key];
    if (!Array.isArray(value)) throw new WrongShape(this.at(key));
    return value.map((one: unknown, index) => ({ value: one, place: `${this.at(key)}[${index}]` }));
  }

  texts = (key: string): string[] => this.list(key).map(({ value, place }) => text(value, place));

  objects = (key: string): Part[] => this.list(key).map(({ value, place }) => part(value, place));

  entries(key: string): [string, Part][] {
    const value = this.value[key];
    if (!isObject(value)) throw new WrongShape(this.at(key));
    return Object.entries(value).map(([name, one]) => [name, part(one, `${this.at(key)}.${name}`)]);
  }

  private at = (key: string): string => (this.place === "" ? key : `${this.place}.${key}`);
}

function part(value: unknown, place: string): Part {
  if (!isObject(value)) throw new WrongShape(place);
  return new Part(value, place);
}

function text(value: unknown, place: string): string {
  if (typeof value !== "string") throw new WrongShape(place);
  return value;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
