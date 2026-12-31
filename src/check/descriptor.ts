import { readFileSync } from "node:fs";
import { Ajv, type ErrorObject, type ValidateFunction } from "ajv";
import { isIdentifier, MAX_FILE_BYTES } from "./layout.js";
import { type Outline, outline } from "./outline.js";
import type { Problem } from "./problem.js";

export type DescriptorKind = "snippet" | "subscription" | "wms-config" | "form";

/** A descriptor as far as it could be read. */
export interface Descriptor {
  /** Absent when the file is no JSON object. */
  value?: Record<string, unknown>;
  outline?: Outline;
  problems: Problem[];
}

// WMS counts a rare character as two, as a JavaScript string does; the checker warns that the choice is an old one.
const ajv = new Ajv({ allErrors: true, verbose: true, unicode: false, logger: false });
const schemas = new Map<DescriptorKind, ValidateFunction>();

/** Judges the descriptor by its JSON Schema and by what a schema cannot say. */
export function readDescriptor(file: string, content: Uint8Array, kind: DescriptorKind): Descriptor {
  if (content.length > MAX_FILE_BYTES) return { problems: [tooLarge(file, content.length)] };
  const decoded = textOf(content);
  if (decoded === undefined) return { problems: [notText(file)] };
  const text = decoded.replace(/^\uFEFF/, "");
  const places = outline(text, kind !== "form");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problems: [invalidJson(file, places)] };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { problems: [{ file, code: "InvalidJson", line: 1, message: "A descriptor is a JSON object: { … }" }] };
  }
  const found = [...repeatedKeys(places), ...schemaProblems(value, kind), ...contentProblems(value, kind)];
  const problems = new Map<string, Problem>();
  for (const { code, key, message } of found) {
    const line = places.lines.get(key) ?? places.lines.get(parentKey(key));
    // One problem for a key and a code: a name both too long and with a wrong letter is still one name to change.
    const id = `${code} ${key}`;
    if (!problems.has(id)) problems.set(id, { file, code, key, ...(line !== undefined && { line }), message });
  }
  return { value: value as Record<string, unknown>, outline: places, problems: [...problems.values()] };
}

/** The text of a file, or nothing when WMS could not keep it. */
export function textOf(content: Uint8Array): string | undefined {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(content);
    return text.includes("\u0000") ? undefined : text;
  } catch {
    return undefined;
  }
}

export function notText(file: string): Problem {
  return { file, code: "NotText", message: "WMS reads text in UTF-8 without NUL characters: save the file in UTF-8" };
}

export function invalidJson(file: string, { brokenAt: line }: Outline): Problem {
  const message = "This is not JSON: look for a missing comma, quote or bracket near this place";
  return { file, code: "InvalidJson", ...(line !== undefined && { line }), message };
}

export function tooLarge(file: string, bytes: number, limit = MAX_FILE_BYTES): Problem {
  const message = `The file has ${bytes} bytes, and WMS takes at most ${limit}`;
  return { file, code: "FileTooLarge", message };
}

interface KeyProblem {
  code: string;
  key: string;
  message: string;
}

function repeatedKeys({ repeated }: Outline): KeyProblem[] {
  return [...repeated].map((key) => ({
    code: "RepeatedKey",
    key,
    message: `"${key}" is written twice, so one of its values is lost: leave one`,
  }));
}

function schemaProblems(value: object, kind: DescriptorKind): KeyProblem[] {
  const validate = schema(kind);
  if (validate(value)) return [];
  return (validate.errors ?? []).map(keyProblem);
}

function schema(kind: DescriptorKind): ValidateFunction {
  let validate = schemas.get(kind);
  if (!validate) {
    const file = new URL(`../../../schemas/${kind}.schema.json`, import.meta.url);
    validate = ajv.compile(JSON.parse(readFileSync(file, "utf8")) as object);
    schemas.set(kind, validate);
  }
  return validate;
}

function keyProblem({ keyword, instancePath, params, parentSchema, data }: ErrorObject): KeyProblem {
  const at = pathOf(instancePath);
  const inside = at === "" ? "" : `${at}.`;
  switch (keyword) {
    case "additionalProperties": {
      const key = `${inside}${String(params.additionalProperty)}`;
      const known = Object.keys((parentSchema?.properties ?? {}) as object).filter((name) => name !== "$schema");
      return { code: "UnknownKey", key, message: `There is no key "${key}" here: the keys are ${known.join(", ")}` };
    }
    case "required": {
      const key = `${inside}${String(params.missingProperty)}`;
      return { code: "RequiredKeyMissing", key, message: `The key "${key}" is missing` };
    }
    case "type":
      return { code: "WrongType", key: at, message: `"${at}" must be ${NOUNS[String(params.type)] ?? params.type}` };
    case "enum": {
      const list = `"${at}" must be one of ${(params.allowedValues as unknown[]).join(", ")}`;
      return { code: typeof data === "string" ? "InvalidValue" : "WrongType", key: at, message: list };
    }
    case "const":
      return { code: "UnsupportedFormat", key: at, message: `"${at}" must be ${String(params.allowedValue)}` };
    case "maxLength":
      return { code: "InvalidValue", key: at, message: `"${at}" is longer than ${String(params.limit)} characters` };
    default:
      return { code: "InvalidValue", key: at, message: patternMessage(at, String(params.pattern)) };
  }
}

const NOUNS: Record<string, string> = {
  string: 'a text in quotes: "…"',
  boolean: "true or false, without quotes",
  array: "a list: [ … ]",
  object: "an object: { … }",
};

function patternMessage(key: string, pattern: string): string {
  return pattern === "\\S"
    ? `"${key}" must not be blank`
    : `"${key}" must have only Latin letters, digits and underscores, and not start with a digit`;
}

/** What a schema cannot say: a parameter's name is its own, and a text can be stored. */
function contentProblems(value: object, kind: DescriptorKind): KeyProblem[] {
  const { params } = value as { params?: unknown };
  const list = Array.isArray(params) ? (params as unknown[]) : [];
  const names = new Set<string>();
  const problems = [...unstorable(value, TEXTS[kind], ""), ...invisible(value, NOT_BLANK[kind])];
  if (kind === "form") return problems;
  list.forEach((param, index) => {
    if (typeof param !== "object" || param === null) return;
    problems.push(...unstorable(param, PARAM_TEXTS, `params[${index}].`));
    const { name } = param as { name?: unknown };
    if (typeof name !== "string" || !isIdentifier(name)) return;
    const key = `params[${index}].name`;
    if (names.has(name)) problems.push({ code: "InvalidValue", key, message: `Another parameter is named "${name}"` });
    names.add(name);
  });
  return problems;
}

const TEXTS: Record<DescriptorKind, string[]> = {
  "wms-config": ["$schema"],
  snippet: ["$schema", "name", "description"],
  subscription: ["$schema", "name", "event"],
  form: ["$schema", "name", "description", "table", "purpose", "dataLanguage"],
};
/** The texts WMS cleans of what nobody sees before it looks whether they are blank. */
const NOT_BLANK: Record<DescriptorKind, string[]> = {
  "wms-config": [],
  snippet: ["name"],
  subscription: ["name"],
  form: ["name", "dataLanguage"],
};
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu;

function invisible(value: object, texts: string[]): KeyProblem[] {
  return Object.entries(value)
    .filter(
      ([key, text]) => texts.includes(key) && typeof text === "string" && text.replace(INVISIBLE, " ").trim() === "",
    )
    .map(([key]) => ({ code: "InvalidValue", key, message: patternMessage(key, "\\S") }));
}

const PARAM_TEXTS = ["name", "type", "description"];

function unstorable(value: object, texts: string[], inside: string): KeyProblem[] {
  return Object.entries(value)
    .filter(([key, text]) => texts.includes(key) && typeof text === "string" && !isStorable(text))
    .map(([key]) => ({
      code: "InvalidValue",
      key: inside + key,
      message: `"${inside}${key}" has a character WMS cannot store: \\u0000 or half of a pair such as \\ud83d`,
    }));
}

export const isStorable = (text: string): boolean => !text.includes("\u0000") && text.isWellFormed();

/** `/params/1/type` as `params[1].type`. */
function pathOf(pointer: string): string {
  return pointer
    .split("/")
    .slice(1)
    .map((part) => (/^\d+$/.test(part) ? `[${part}]` : `.${part}`))
    .join("")
    .replace(/^\./, "");
}

const parentKey = (key: string): string => /^(params\[\d+\])\./.exec(key)?.[1] ?? "";
