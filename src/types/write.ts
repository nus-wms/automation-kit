import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { symbolicLink } from "../check/check.js";
import { noSuchTable, reasonHiddenTable, reasonNoDescription, reasonNoEvent, reasonNoTables } from "../check/code.js";
import { type DescriptorKind, readDescriptor } from "../check/descriptor.js";
import {
  CALCULATION,
  FORM_DESCRIPTOR,
  isIdentifier,
  layoutOf,
  nameOf,
  type ObjectFolder,
  PRINT_FORMS,
  SHARED,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
  SUBSCRIPTIONS,
} from "../check/layout.js";
import { linksInPlace } from "../check/links.js";
import { printFormsOf } from "../check/print-forms.js";
import { readTree, type Tree } from "../check/read-tree.js";
import { type Company, type CompanyFile, DESCRIPTION, readCompany } from "../company/description.js";
import { KitError } from "../errors.js";
import { isFileName, type TypedProject, type TypedSnippet, typeFiles } from "./generate.js";

export const TYPES = ".wms/types";

const IGNORE = ".gitignore";
/** Says that the folder is the kit's own to delete, and keeps it out of git. */
const IGNORED = "# Written by `wms-automation types`; the next run deletes this folder.\n*\n";

/** Something the types take any name for, and why. */
export interface LeftOpen {
  file: string;
  line?: number;
  message: string;
}

/** Writes the types of the project in `root` anew and answers what they leave open. */
export function generateTypes(root: string): LeftOpen[] {
  const left: LeftOpen[] = [];
  const { files, links } = readFolder(root, left);
  left.push(
    ...linksInPlace(links, files)
      .filter((link) => mayHideCode(root, link))
      .map(symbolicLink),
  );
  const { snippets, subscriptions } = layoutOf(files);
  const read = readDescription(root);
  const company = "company" in read ? read.company : undefined;
  if ("problem" in read) left.push(read.problem);
  if ("absent" in read) left.push({ file: DESCRIPTION, message: reasonNoDescription });

  const project: TypedProject = { subscriptions: [], snippets: [], sources: new Set(), forms: [] };
  for (const folder of snippets) {
    const code = nameOf(folder.path);
    if (!isIdentifier(code)) {
      left.push({ file: folder.path, message: "WMS takes no shared snippet of this name" });
      continue;
    }
    const { value, place, problem } = descriptor(folder, SNIPPET_DESCRIPTOR, "snippet", "params");
    if (problem !== undefined) left.push({ ...place, message: problem });
    const { name, description, params = [] } = (value ?? {}) as Partial<TypedSnippet>;
    project.snippets.push({
      folder: folder.path,
      code,
      ...(typeof name === "string" && { name }),
      ...(typeof description === "string" && { description }),
      ...(problem === undefined && { params }),
    });
    if (folder.files.has(SOURCE)) project.sources.add(code);
  }
  for (const folder of subscriptions) {
    const { value, place, problem } = descriptor(folder, SUBSCRIPTION_DESCRIPTOR, "subscription", "event");
    const event = String(value?.event);
    if (problem !== undefined) left.push({ ...place, message: problem });
    else if (!isFileName(event)) left.push({ ...place, message: `"${event}" is no key of an event` });
    else {
      if (company && !company.objects.has(company.events.get(event) ?? "")) {
        left.push({ ...place, message: `the field paths of ${event}: ${reasonNoEvent}` });
      }
      if (folder.files.has(SOURCE)) project.subscriptions.push({ folder: folder.path, event });
    }
  }
  for (const folder of printFormsOf(files).forms) {
    const code = [SOURCE, CALCULATION].filter((name) => folder.files.has(name));
    if (code.length === 0) continue;
    const { value, place, problem } = descriptor(folder, FORM_DESCRIPTOR, "form", "table");
    const table = String(value?.table);
    const message = problem ?? openTable(table, company);
    if (message !== undefined) left.push({ ...place, message });
    if (problem !== undefined || !isFileName(table)) continue;
    project.forms.push(...code.map((name) => ({ file: `${folder.path}/${name}`, table })));
  }
  writeTypes(root, typeFiles(company, project));
  return left;
}

/** Why any path is taken in the code of the table's forms. */
function openTable(table: string, company: Company | undefined): string | undefined {
  if (!isFileName(table)) return `"${table}" is no name of a table`;
  if (!company) return undefined;
  if (!company.printTables) return `the fields and lists of ${table}: ${reasonNoTables}`;
  const found = company.printTables.get(table);
  if (!found) return noSuchTable(table, company.printTables);
  return company.objects.has(found.object) ? undefined : `the field paths of ${table}: ${reasonHiddenTable}`;
}

/** Whether the types could miss something behind the link: any other file is none of theirs. */
const mayHideCode = (root: string, link: string): boolean =>
  [SOURCE, CALCULATION, SNIPPET_DESCRIPTOR, SUBSCRIPTION_DESCRIPTOR, FORM_DESCRIPTOR].includes(nameOf(link)) ||
  !statSync(join(root, link), { throwIfNoEntry: false })?.isFile();

/** The files of the code the types are for; when one cannot be read, none is judged, or its absence would look like a mistake. */
function readFolder(root: string, left: LeftOpen[]): Tree {
  try {
    return readTree(root, [SHARED, SUBSCRIPTIONS, PRINT_FORMS]);
  } catch (error) {
    const { path, message } = error as NodeJS.ErrnoException;
    if (path === undefined) throw error;
    const file = relative(root, path).split(sep).join("/");
    left.push({ file, message: `It cannot be read, so the code has no types: ${message}` });
    return { files: new Map(), links: [] };
  }
}

function readDescription(root: string): CompanyFile {
  try {
    return readCompany(readFileSync(join(root, DESCRIPTION)));
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") return { absent: true };
    return { problem: { file: DESCRIPTION, code: "Unreadable", message: `The file cannot be read: ${message}` } };
  }
}

/** The descriptor as far as the types need it: a mistake in another key than `key` is for the check to tell. */
function descriptor({ path, files }: ObjectFolder, name: string, kind: DescriptorKind, key: string) {
  const file = `${path}/${name}`;
  const content = files.get(name);
  if (!content) return { place: { file }, problem: "The file is missing" };
  const { value, outline, problems } = readDescriptor(file, content, kind);
  const problem = problems.find((one) => one.key === undefined || new RegExp(`^${key}\\b`).test(one.key));
  const line = problem ? problem.line : outline?.lines.get(key);
  return { value, place: { file, ...(line !== undefined && { line }) }, problem: problem?.message };
}

/** Puts the files in the place of what the kit wrote before; a folder that is not the kit's own is kept. */
export function writeTypes(root: string, files: Map<string, string>): void {
  const folder = join(root, TYPES);
  try {
    if (!isOwn(folder)) {
      throw new KitError(`${TYPES} is not written by the kit, so it is kept: move it away and run the command again`);
    }
    mkdirSync(folder, { recursive: true });
    // The mark comes first and goes last: a run that was broken off leaves a folder the next one takes.
    writeFileSync(join(folder, IGNORE), IGNORED);
    for (const name of readdirSync(folder))
      if (name !== IGNORE) rmSync(join(folder, name), { recursive: true, force: true });
    for (const [name, text] of files) writeFileSync(join(folder, name), text);
  } catch (cause) {
    if (cause instanceof KitError) throw cause;
    throw new KitError(`${TYPES} cannot be written: ${(cause as Error).message}`, { cause });
  }
}

function isOwn(folder: string): boolean {
  const found = lstatSync(folder, { throwIfNoEntry: false });
  if (!found) return true;
  if (!found.isDirectory()) return false;
  const names = readdirSync(folder);
  return names.length === 0 || (names.includes(IGNORE) && readFileSync(join(folder, IGNORE), "utf8") === IGNORED);
}
