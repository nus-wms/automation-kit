import type { Company, CompanyField } from "../company/description.js";
import type { Param } from "../run/model.js";

/** What of a project the types are written for. */
export interface TypedProject {
  /** The subscriptions whose event is known, each with its folder. */
  subscriptions: { folder: string; event: string }[];
  snippets: TypedSnippet[];
  /** The shared snippets that have code, by their codes: the others are only called. */
  sources: Set<string>;
  /** The files with the code of print forms, each with the table of its form. */
  forms: { file: string; table: string }[];
}

export interface TypedSnippet {
  folder: string;
  code: string;
  name?: string;
  description?: string;
  /** Absent when the descriptor cannot be read: any parameters are taken. */
  params?: (Param & { description?: string })[];
}

/** Whether the key of an event or the name of a table can be the name of a file. */
export const isFileName = (key: string): boolean => /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(key);

/**
 * The files of `.wms/types`, by their names: the names and fields of the company, and a project of the compiler for each
 * event, each shared snippet and each table of print forms, because `event` and `input` differ from one to another.
 */
export function typeFiles(company: Company | undefined, project: TypedProject): Map<string, string> {
  const files = new Map<string, string>();
  const projects: string[] = [];
  const add = (name: string, declaration: string, code: string[]): void => {
    const sources = code.map((file) => `../../${file}`);
    files.set(`${name}.d.ts`, declaration);
    files.set(`${name}.json`, json({ compilerOptions: OPTIONS, files: [COMPANY, `${name}.d.ts`, ...sources] }));
    projects.push(name);
  };
  files.set(COMPANY, companyTypes(company, project.snippets));
  const byEvent = Map.groupBy(project.subscriptions, ({ event }) => event);
  for (const [event, subscriptions] of byEvent) {
    const code = subscriptions.map(({ folder }) => `${folder}/index.js`);
    add(`event.${event}`, eventTypes(company, event), code);
  }
  for (const snippet of project.snippets) {
    if (!project.sources.has(snippet.code)) continue;
    add(`snippet.${snippet.code}`, inputTypes(snippet), [`${snippet.folder}/index.js`]);
  }
  for (const [table, forms] of Map.groupBy(project.forms, ({ table }) => table)) {
    const code = forms.map(({ file }) => file);
    add(`print.${table}`, printTypes(company, table), code);
  }
  // The compiler takes no project that names neither a file nor another project.
  const root =
    projects.length === 0
      ? { compilerOptions: OPTIONS, files: [COMPANY] }
      : { files: [], references: projects.map((name) => ({ path: `./${name}.json` })) };
  return files.set("tsconfig.json", json(root));
}

const COMPANY = "company.d.ts";

const OPTIONS = {
  allowJs: true,
  checkJs: true,
  composite: true,
  noEmit: true,
  strict: false,
  target: "esnext",
  module: "esnext",
  moduleDetection: "force",
  lib: ["esnext"],
  types: ["@nus-wms/automation-kit/types/company"],
};

function companyTypes(company: Company | undefined, snippets: TypedSnippet[]): string {
  const objects = [...(company?.objects ?? [])].map(([key, fields]) => {
    return property(key, block(fieldsOf(fields, (field) => kindOf(field, company))));
  });
  const calls = snippets.flatMap((snippet) => [
    ...comment([snippet.name, snippet.description]),
    property(snippet.code, callOf(snippet)),
  ]);
  return [
    "// The company as the last export described it, and the shared snippets of this project.",
    `interface WmsCompany ${block([
      property("language", oneOf(company?.languages)),
      property("connection", oneOf(company?.connections)),
      property("variable", oneOf(company?.variables)),
    ])}`,
    `interface WmsObjects ${block(objects)}`,
    `interface WmsSharedSnippets ${block(calls)}`,
    "",
  ].join("\n");
}

/** Any name is right when the company is not known. */
function oneOf(names: Iterable<string> | undefined): string {
  if (!names) return "string";
  return [...names].map(quoted).join(" | ") || "never";
}

/** The fields by their codes; of two with one code a path reads the first. */
function fieldsOf(fields: CompanyField[], kind: (field: CompanyField) => string): string[] {
  const kinds = new Map<string, string>();
  for (const field of fields) if (!kinds.has(field.code)) kinds.set(field.code, kind(field));
  return [...kinds].map(([code, one]) => property(code, one));
}

/** What a path may write after the field; the walk of `company/paths.ts` says the same of a path as it is written. */
function kindOf(field: CompanyField, company: Company | undefined): string {
  const { type, target, targets } = field;
  if (field.attribute) {
    if (type === "ENUM") return "WmsOption";
    return type === "TEXT" && field.localized ? "WmsLocalized" : "WmsValue";
  }
  if (targets) {
    return `WmsMany<${block(targets.map(({ when, object }) => property(when, objectOf(object, company))))}>`;
  }
  if (type === "OBJECT") return target === undefined ? "WmsGroup" : `WmsPart<${objectOf(target, company)}>`;
  if (type === "REFERENCE") return target === undefined ? "WmsValue" : `WmsRef<${objectOf(target, company)}>`;
  return field.localized && field.label === undefined ? "WmsLocalized" : "WmsValue";
}

/** An object the description does not show takes any path. */
const objectOf = (key: string, company: Company | undefined): string =>
  company?.objects.has(key) ? quoted(key) : "unknown";

/** The own fields of an event are followed only when they lead to one kind of objects. */
function ownKindOf(field: CompanyField, company: Company): string {
  if (field.type === "OBJECT") return "WmsGroup";
  const isFollowed = field.type === "REFERENCE" && !field.targets;
  return isFollowed ? kindOf(field, company) : "WmsValue";
}

function eventTypes(company: Company | undefined, event: string): string {
  const parts = company?.objects.get(company.events.get(event) ?? "");
  const declared = "declare var event: WmsEvent;\n";
  if (!company || !parts) return `interface WmsEvent extends WmsOpenEvent {}\n${declared}`;
  const own: string[] = [];
  const root = ["context", "data"].flatMap((name) => {
    const part = parts.find(({ code }) => code === name);
    if (!part) return [];
    const fields = company.objects.get(part.target ?? "");
    if (!fields) return [property(name, "WmsPart<unknown>")];
    own.push(property(`event.${name}`, block(fieldsOf(fields, (field) => ownKindOf(field, company)))));
    return [property(name, `WmsPart<${quoted(`event.${name}`)}>`)];
  });
  return [
    `interface WmsObjects ${block([property("event.", block(root)), ...own])}`,
    'interface WmsEvent extends WmsEventOf<"event."> {}',
    declared,
  ].join("\n");
}

function printTypes(company: Company | undefined, table: string): string {
  const known = company?.printTables?.get(table);
  const lists = [...(known?.lists ?? [])].map(([code, { object }]) => property(code, objectOf(object, company)));
  const print = known ? `WmsPrintInputOf<${objectOf(known.object, company)}, ${block(lists)}>` : "WmsOpenPrintInput";
  return `interface WmsPrintInput extends ${print} {}\ndeclare var input: WmsPrintInput;\n`;
}

const PASSED: Record<Param["type"], string> = {
  STRING: "string",
  DATE: "string",
  NUMBER: "number",
  BOOLEAN: "boolean",
  OBJECT: "object",
  ARRAY: "any[]",
};

/** Inside the snippet the fields of an object are read, and WMS judges none of them. */
const RECEIVED: Record<Param["type"], string> = { ...PASSED, OBJECT: "{ readonly [key: string]: any }" };

function callOf({ params }: TypedSnippet): string {
  if (!params) return "(input?: object) => any";
  if (params.length === 0) return "(input?: WmsNoParameters) => any";
  const isNeeded = params.some(({ required }) => required);
  return `(input${isNeeded ? "" : "?"}: ${block(paramsOf(params, PASSED, ""))}) => any`;
}

function inputTypes({ params }: TypedSnippet): string {
  const fields = params ? paramsOf(params, RECEIVED, "readonly ") : ["readonly [parameter: string]: any;"];
  return `interface WmsInput ${block(fields)}\ndeclare var input: WmsInput;\n`;
}

const paramsOf = (params: NonNullable<TypedSnippet["params"]>, types: typeof PASSED, before: string): string[] =>
  params.flatMap(({ name, type, required, description }) => [
    ...comment([description]),
    `${before}${quoted(name)}${required ? "" : "?"}: ${types[type]};`,
  ]);

const property = (name: string, type: string): string => `${quoted(name)}: ${type};`;

const block = (lines: string[]): string =>
  lines.length === 0 ? "{}" : `{\n${lines.map((line) => line.replace(/^/gm, "  ")).join("\n")}\n}`;

/** A comment the editor shows, on one line whatever the texts hold. */
function comment(texts: (string | undefined)[]): string[] {
  const text = texts
    .filter((one) => one !== undefined)
    .join(" — ")
    .replace(/\s+/g, " ")
    .replaceAll("*/", "*\\/");
  return text.trim() === "" ? [] : [`/** ${text} */`];
}

/** As a literal of the language; JSON leaves two line breaks of Unicode as they are. */
const quoted = (text: string): string =>
  JSON.stringify(text).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");

const json = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;
