import { EXPORT_AGAIN, type PathVerdict } from "../check/source/judge.js";
import type { PrintScope } from "../check/source/print.js";
import type { Company, CompanyField, PrintTable } from "./description.js";

const MAX_REFERENCES = 4;
const ATTRIBUTES = "attributes";
const OPTION_NAME = "name";

/** One of several kinds of objects a reference leads to: `documentId[RECEIPT]`. */
const NAMED_TARGET = /^(\w+)\[(\w+)\]$/;
/** A data language after a text, in the last segment: `name[en]`. */
const LANGUAGE = /^(.+)\[([^[\]]*)\]$/;

const OK: PathVerdict = { ok: true };

/** Whether the path of `event.get` leads to a field of the event. */
export function eventPath(company: Company, event: string, path: string): PathVerdict {
  const root = company.events.get(event);
  if (root === undefined || !company.objects.has(root)) {
    return { unchecked: `the description of the company does not have the event ${event}` };
  }
  const segments = path.split(".");
  const verdict = walk(company, root, segments);
  return "code" in verdict ? verdict : (ownFieldProblem(company, root, segments) ?? verdict);
}

/** What a print form of the table reads; a path of the header is taken when the description does not show its object. */
export function printScope(company: Company, table: PrintTable): PrintScope {
  return {
    path: (path) => (company.objects.has(table.object) ? walk(company, table.object, path.split(".")) : OK),
    lists: new Set(table.lists.keys()),
    row: (opened, path) => rowPath(company, table, opened, path),
  };
}

/** The path is right when any of the opened lists has it. */
function rowPath(company: Company, { lists }: PrintTable, opened: string[], path: string): PathVerdict {
  const verdicts = opened.map((code): PathVerdict => {
    const list = lists.get(code);
    if (!list || !company.objects.has(list.object)) {
      return { unchecked: `the description of the company does not show the fields of the list "${code}"` };
    }
    return walk(company, list.object, path.split("."), list.depth);
  });
  const verdict =
    verdicts.find((one) => "ok" in one) ?? verdicts.find((one) => "unchecked" in one) ?? verdicts[0] ?? OK;
  if (!("code" in verdict)) return verdict;
  return { ...verdict, message: `In the rows of ${opened.map((code) => `"${code}"`).join(", ")}: ${verdict.message}` };
}

/** WMS starts a path from a value of the event or from a reference to one kind of objects, and from nothing else. */
function ownFieldProblem(company: Company, root: string, segments: string[]): PathVerdict | undefined {
  const [part = "", code = ""] = segments;
  const object = company.objects.get(root)?.find((field) => field.code === part)?.target;
  const fields = company.objects.get(object ?? "");
  if (!fields) return undefined;
  const field = fields.find((one) => one.code === code);
  if (!field) return unknownField(part, code);
  const isReference = field.type === "REFERENCE" && field.target !== undefined && !field.targets;
  return segments.length === 2 || isReference ? undefined : pastScalar(`${part}.${code}`);
}

/** Whether the path leads from the object to a field, as WMS follows it: over at most `max` references. */
export function walk(company: Company, object: string, segments: string[], max = MAX_REFERENCES): PathVerdict {
  let key = object;
  let references = 0;
  for (const index of segments.keys()) {
    const fields = company.objects.get(key);
    const at = segments.slice(0, index).join(".");
    if (!fields) return { unchecked: `the description of the company does not show what "${at}" leads to` };
    const next = step(company, fields, segments, index);
    if (!("object" in next)) return next;
    if (next.isReference) references++;
    if (references > max) {
      const count = references + referencesAfter(segments.slice(index + 1));
      const message = `The path "${segments.join(".")}" follows ${count} references, and WMS follows at most ${max} here`;
      return { code: "TooDeep", message };
    }
    key = next.object;
  }
  return OK;
}

/** Every segment but the last follows one, and none does from `attributes` on. */
function referencesAfter(rest: string[]): number {
  const attributes = rest.indexOf(ATTRIBUTES);
  return attributes < 0 ? Math.max(0, rest.length - 1) : attributes;
}

type Next = PathVerdict | { object: string; isReference: boolean };

function step(company: Company, fields: CompanyField[], segments: string[], index: number): Next {
  const segment = segments[index] ?? "";
  const at = segments.slice(0, index).join(".");
  const through = segments.slice(0, index + 1).join(".");
  const isLast = index === segments.length - 1;
  if (segment === ATTRIBUTES && fields.some(({ attribute }) => attribute))
    return attribute(company, fields, segments, index);
  const find = (code: string) => fields.find((field) => !field.attribute && field.code === code);
  const inLanguage = isLast ? LANGUAGE.exec(segment) : null;
  if (inLanguage) {
    const [, code = "", language = ""] = inLanguage;
    const field = find(code);
    if (!field || field.targets) return unknownField(at, segment);
    const isKept = field.localized && field.label === undefined;
    return isKept ? languageVerdict(company, language) : notLocalized(join(at, code));
  }
  const [, code = segment, kind] = NAMED_TARGET.exec(segment) ?? [];
  const field = find(code);
  if (!field) return unknownField(at, segment);
  if (kind !== undefined) {
    if (!field.targets) return unknownField(at, segment);
    const target = field.targets.find(({ when }) => when === kind);
    return target ? { object: target.object, isReference: true } : unknownTarget(join(at, code), kind, field.targets);
  }
  if (field.type === "OBJECT") {
    if (isLast) {
      const message = `"${through}" is a group of fields and no value: name one of its fields after it`;
      return { code: "ObjectNotValue", message };
    }
    return field.target === undefined ? pastScalar(through) : { object: field.target, isReference: false };
  }
  if (isLast) return OK;
  if (field.type !== "REFERENCE") return pastScalar(through);
  if (field.targets) {
    const [{ when } = { when: "KIND" }] = field.targets;
    const message = `"${through}" leads to objects of several kinds, so the path names one, as "${through}[${when}]": ${kindsOf(field.targets)}`;
    return { code: "TargetNotNamed", message };
  }
  return field.target === undefined
    ? unknownField(through, segments[index + 1] ?? "")
    : { object: field.target, isReference: true };
}

/** `attributes.<name>`, for a list of options also its `name`, and a data language at the end of either. */
function attribute(company: Company, fields: CompanyField[], segments: string[], index: number): PathVerdict {
  const [name, after, ...rest] = segments.slice(index + 1);
  const at = segments.slice(0, index).join(".");
  if (name === undefined) return unknownField(at, ATTRIBUTES);
  const place = join(at, ATTRIBUTES);
  const find = (code: string) => fields.find((field) => field.attribute && field.code === `${ATTRIBUTES}.${code}`);
  const inLanguage = after === undefined ? LANGUAGE.exec(name) : null;
  if (inLanguage) {
    const [, code = "", language = ""] = inLanguage;
    const field = find(code);
    if (!field) return unknownField(place, name);
    const isKept = field.type === "TEXT" && field.localized;
    return isKept ? languageVerdict(company, language) : notLocalized(join(place, code));
  }
  const field = find(name);
  const through = join(place, name);
  if (!field) return unknownField(place, name);
  if (after === undefined) return OK;
  const [, word, language] = (rest.length === 0 && LANGUAGE.exec(after)) || [];
  const isNameInLanguage = word === OPTION_NAME && language !== undefined;
  if (after !== OPTION_NAME && !isNameInLanguage) return pastScalar(through);
  if (field.type !== "ENUM") {
    const message = `The attribute "${through}" has no options, so there is no name after it`;
    return { code: "NoOptionName", message };
  }
  if (isNameInLanguage) return languageVerdict(company, language);
  return rest.length === 0 ? OK : pastScalar(`${through}.${after}`);
}

function languageVerdict({ languages }: Company, language: string): PathVerdict {
  const code = language.trim();
  if (languages.includes(code.toLowerCase())) return OK;
  const there = languages.length === 0 ? "none" : languages.join(", ");
  const message = `The company has no data language "${code}": it has ${there}. ${EXPORT_AGAIN}`;
  return { code: "PathUnknownLanguage", message };
}

const join = (path: string, segment: string): string => (path === "" ? segment : `${path}.${segment}`);

const kindsOf = (targets: { when: string }[]): string => `there are ${targets.map(({ when }) => when).join(", ")}`;

function unknownField(at: string, segment: string): PathVerdict & { code: string } {
  const where = at === "" ? "The object" : `"${at}"`;
  return { code: "UnknownField", message: `${where} has no field "${segment}". ${EXPORT_AGAIN}` };
}

function unknownTarget(path: string, kind: string, targets: { when: string }[]): PathVerdict {
  return { code: "UnknownTarget", message: `"${path}" does not lead to ${kind}: ${kindsOf(targets)}. ${EXPORT_AGAIN}` };
}

function pastScalar(path: string): PathVerdict {
  return { code: "PastScalar", message: `"${path}" is a value, and the path leads no further than it` };
}

function notLocalized(path: string): PathVerdict {
  const message = `"${path}" is not kept in several languages, so no language is named after it`;
  return { code: "PathNotLocalized", message };
}
