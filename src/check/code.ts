import { DESCRIPTION, readCompany } from "../company/description.js";
import { eventPath } from "../company/paths.js";
import type { Param } from "../run/model.js";
import { readDescriptor, textOf } from "./descriptor.js";
import {
  CALCULATION,
  layoutOf,
  nameOf,
  type ObjectFolder,
  PRINT_FORMS,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
} from "./layout.js";
import { printFormsOf } from "./print-forms.js";
import { byPlace, MAX_PROBLEMS, type Problem } from "./problem.js";
import { extract } from "./source/extract.js";
import { type Code, judge, type PathVerdict, type Surroundings } from "./source/judge.js";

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

const reasonPrintForms = "the kit checks the files of a form and not its code, which WMS judges when it takes it";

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
  const codeIn = (folder: ObjectFolder) => ({ code: codeOf(folder), file: `${folder.path}/${SOURCE}` });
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
  if (printFormsOf(files).forms.some((form) => form.files.has(SOURCE) || form.files.has(CALCULATION))) {
    unchecked.push({ file: PRINT_FORMS, what: "the code of print forms", reason: reasonPrintForms });
  }
  if ("absent" in read && layout.snippets.length + layout.subscriptions.length > 0) {
    const what = "field paths and the names of connections and variables";
    unchecked.push({ file: DESCRIPTION, what, reason: reasonNoDescription });
  }
  return { problems: problems.sort(byPlace).slice(0, MAX_PROBLEMS), unchecked: unchecked.sort(byPlace) };
}

const codeOf = ({ files }: ObjectFolder): string => textOf(files.get(SOURCE) ?? new Uint8Array()) ?? "";

const descriptorOf = (
  { path, files }: ObjectFolder,
  name: typeof SNIPPET_DESCRIPTOR | typeof SUBSCRIPTION_DESCRIPTOR,
) =>
  readDescriptor(
    `${path}/${name}`,
    files.get(name) ?? new Uint8Array(),
    name === SNIPPET_DESCRIPTOR ? "snippet" : "subscription",
  );
