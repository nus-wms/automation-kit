import { type Company, DESCRIPTION, readCompany } from "../company/description.js";
import { eventPath, printScope } from "../company/paths.js";
import type { Param } from "../run/model.js";
import { computedOf } from "./computed.js";
import { type DescriptorKind, readDescriptor, textOf } from "./descriptor.js";
import {
  CALCULATION,
  FORM_DESCRIPTOR,
  LAYOUT,
  layoutOf,
  nameOf,
  type ObjectFolder,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
} from "./layout.js";
import { printFormsOf } from "./print-forms.js";
import { byPlace, MAX_PROBLEMS, type Problem } from "./problem.js";
import { extract } from "./source/extract.js";
import { type Code, EXPORT_AGAIN, judge, type PathVerdict, type Surroundings } from "./source/judge.js";
import type { PrintScope } from "./source/print.js";

/** Something the check could not judge, and why; it is no problem. */
export interface Unchecked {
  /** The path from the root of the project. */
  file: string;
  line?: number;
  what: string;
  reason: string;
}

/** What WMS would refuse a project for, and what of it could not be judged here. */
export interface Review {
  problems: Problem[];
  unchecked: Unchecked[];
}

export const reasonNoDescription = "there is no such file: export the project from WMS again";
export const reasonNoEvent =
  "the description has no such event: it is misspelt, or the user who exported the project may not read it, or it is newer than the description: then export the project again";

export const reasonNoTables =
  "the description of the company is older than print forms: export the project from WMS again";
export const reasonHiddenTable =
  "the description of the company does not show its fields: the user who exported the project may not read them";
const reasonNoComputed = `"computed" is not written as the kit knows it, and WMS judges the layout`;

/**
 * Judges the code of a folder whose structure is in order, by the `description` of the company and by the shared snippets
 * of the folder itself. Without a description the names of the company and the paths are left out.
 */
export function reviewCode(files: Map<string, Uint8Array>, description: Uint8Array | undefined): Review {
  const layout = layoutOf(files);
  const read = readCompany(description);
  const company = "company" in read ? read.company : undefined;
  const problems: Problem[] = "problem" in read ? [read.problem] : [];
  const unchecked: Unchecked[] = [];
  const snippets: Surroundings["snippets"] = new Map(
    layout.snippets.map((folder) => {
      const { params = [] } = descriptorOf(folder, SNIPPET_DESCRIPTOR).value as { params?: Param[] };
      return [nameOf(folder.path), { params, extraction: extract(codeOf(folder)) }];
    }),
  );
  const around: Surroundings = {
    ...(company && { connections: company.connections, variables: company.variables }),
    snippets,
  };
  const review = (source: Code): void => {
    const { file } = source;
    const found = judge(source, around);
    problems.push(...found.problems.map((problem) => ({ file, ...problem })));
    unchecked.push(...found.unchecked.map(({ line, path: what, reason }) => ({ file, line, what, reason })));
  };
  const codeIn = (folder: ObjectFolder, name = SOURCE) => {
    return { code: codeOf(folder, name), file: `${folder.path}/${name}` };
  };
  for (const folder of layout.snippets) review({ kind: "snippet", snippet: nameOf(folder.path), ...codeIn(folder) });
  for (const folder of layout.subscriptions) {
    const { value, outline } = descriptorOf(folder, SUBSCRIPTION_DESCRIPTOR);
    const { event } = value as { event: string };
    const isKnown = company?.objects.has(company.events.get(event) ?? "") ?? false;
    const path = (path: string): PathVerdict => (company && isKnown ? eventPath(company, event, path) : { ok: true });
    review({ kind: "subscription", path, ...codeIn(folder) });
    if (!company || isKnown) continue;
    const line = outline?.lines.get("event");
    unchecked.push({
      file: `${folder.path}/${SUBSCRIPTION_DESCRIPTOR}`,
      ...(line !== undefined && { line }),
      what: `the field paths of ${event}`,
      reason: reasonNoEvent,
    });
  }
  const { forms } = printFormsOf(files);
  for (const form of forms) {
    const table = tableOf(form, company);
    problems.push(...table.problems);
    unchecked.push(...table.unchecked);
    const { scope } = table;
    if (!scope) continue;
    if (form.files.has(SOURCE)) review({ kind: "form", scope, ...codeIn(form) });
    if (!form.files.has(CALCULATION)) continue;
    const computed = computedOf(form.files.get(LAYOUT) ?? new Uint8Array());
    review({ kind: "calculation", scope, ...(computed && { computed }), ...codeIn(form, CALCULATION) });
    if (computed) continue;
    unchecked.push({ file: `${form.path}/${LAYOUT}`, what: "what the calculation returns", reason: reasonNoComputed });
  }
  const isCode = (form: ObjectFolder) => form.files.has(SOURCE) || form.files.has(CALCULATION);
  if ("absent" in read && layout.snippets.length + layout.subscriptions.length + forms.filter(isCode).length > 0) {
    const what = "field paths and the names of connections and variables";
    unchecked.push({ file: DESCRIPTION, what, reason: reasonNoDescription });
  }
  return { problems: problems.sort(byPlace).slice(0, MAX_PROBLEMS), unchecked: unchecked.sort(byPlace) };
}

/** Every path and every list is taken. */
const ANY: PrintScope = { path: () => ({ ok: true }), row: () => ({ ok: true }) };

/** What the code of the form reads by the table of the form; no scope when WMS prints no such table. */
function tableOf(form: ObjectFolder, company: Company | undefined): Review & { scope?: PrintScope } {
  const { value, outline } = descriptorOf(form, FORM_DESCRIPTOR);
  const { table, kind } = value as { table: string; kind: string };
  const line = outline?.lines.get("table");
  const place = { file: `${form.path}/${FORM_DESCRIPTOR}`, ...(line !== undefined && { line }) };
  if (!company) return { problems: [], unchecked: [], scope: ANY };
  if (!company.printTables) {
    const what = `the table ${table}, its fields and lists`;
    return { problems: [], unchecked: [{ ...place, what, reason: reasonNoTables }], scope: ANY };
  }
  const found = company.printTables.get(table);
  if (!found) {
    const message = noSuchTable(table, company.printTables);
    const code = kind === "LAYOUT" ? "LayoutTableUnsupported" : "SnippetTableUnsupported";
    return { problems: [{ ...place, code, key: "table", message }], unchecked: [] };
  }
  const isShown = company.objects.has(found.object) || !(form.files.has(SOURCE) || form.files.has(CALCULATION));
  const unchecked = isShown ? [] : [{ ...place, what: `the field paths of ${table}`, reason: reasonHiddenTable }];
  return { problems: [], unchecked, scope: printScope(company, found) };
}

export function noSuchTable(table: string, known: NonNullable<Company["printTables"]>): string {
  const there = [...known.keys()].sort().join(", ") || "none";
  return `WMS has no print forms of the table "${table}": it has them of ${there}. ${EXPORT_AGAIN}`;
}

const codeOf = ({ files }: ObjectFolder, name = SOURCE): string => textOf(files.get(name) ?? new Uint8Array()) ?? "";

const KINDS = {
  [SNIPPET_DESCRIPTOR]: "snippet",
  [SUBSCRIPTION_DESCRIPTOR]: "subscription",
  [FORM_DESCRIPTOR]: "form",
} satisfies Record<string, DescriptorKind>;

const descriptorOf = ({ path, files }: ObjectFolder, name: keyof typeof KINDS) =>
  readDescriptor(`${path}/${name}`, files.get(name) ?? new Uint8Array(), KINDS[name]);
