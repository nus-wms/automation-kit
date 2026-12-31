import { invalidJson, isStorable, notText, textOf, tooLarge } from "./descriptor.js";
import {
  CALCULATION,
  FORM_DESCRIPTOR,
  FORM_FILES,
  folders,
  isKey,
  LAYOUT,
  liesIn,
  MARKER,
  descriptorsIn,
  nameOf,
  type ObjectFolder,
  parentOf,
  PICTURES,
  PRINT_FORMS,
  SOURCE,
} from "./layout.js";
import { alike, codeProblems, descriptorOf, nameProblems, sourceProblems } from "./object-folder.js";
import { outline } from "./outline.js";
import { type PictureUse, pictureProblems } from "./pictures.js";
import type { Problem } from "./problem.js";

const MAX_FORMS = 500;
const MAX_LAYOUT_BYTES = 4_194_304;
const MAX_TABLE = 100;
const KEY_RULE = "The folder's name is the key of the form: a-z, digits and single hyphens between, at most 64";

/** The print forms of a project. */
export interface PrintForms {
  forms: ObjectFolder[];
  /** The folders with a form's files directly under `print-forms/`. */
  withoutTable: ObjectFolder[];
  /** The descriptors WMS would not see. */
  misplaced: string[];
}

export function printFormsOf(files: Map<string, Uint8Array>): PrintForms {
  const isForm = ({ path }: ObjectFolder) => path !== PICTURES && !path.startsWith(`${PICTURES}/`);
  const forms = folders(files, PRINT_FORMS, 3, FORM_FILES).filter(isForm);
  const withoutTable = folders(files, PRINT_FORMS, 2, FORM_FILES).filter(isForm);
  const known = new Set([...forms, ...withoutTable].map(({ path }) => path));
  const misplaced = descriptorsIn(files, PRINT_FORMS).filter((path) => !liesIn(path, known));
  return { forms, withoutTable, misplaced };
}

export function printFormLimit({ forms }: PrintForms): Problem | undefined {
  if (forms.length <= MAX_FORMS) return undefined;
  const message = `There are ${forms.length} print forms, and WMS takes at most ${MAX_FORMS}`;
  return { file: MARKER, code: "TooManyForms", message };
}

/** What is wrong with the print forms and their pictures. Of a layout only the pictures it names are looked at. */
export function printFormProblems(
  files: Map<string, Uint8Array>,
  { forms, withoutTable, misplaced }: PrintForms,
): Problem[] {
  const uses: PictureUse[] = [];
  const otherCase = Map.groupBy([...files.keys()].filter(isInOtherCase), parentOf);
  return [
    ...forms.flatMap((form) => formProblems(form, otherCase.get(form.path) ?? [], uses)),
    ...alike(forms, ({ path }) => nameOf(path)).map(([{ path }, first]) => ({
      file: path,
      code: "DuplicateKey",
      message: `${first.path} has the same key, and a key names one print form of the company: rename one of the folders`,
    })),
    ...withoutTable.map(({ path }) => ({
      file: path,
      code: "TableFolderMissing",
      message: `A print form lies one folder deeper, in the folder of its table: ${PRINT_FORMS}/<table>/${nameOf(path)}`,
    })),
    ...misplaced.map((file) => ({
      file,
      code: "MisplacedDescriptor",
      message: `WMS does not look here: the descriptor of a form is ${PRINT_FORMS}/<table>/<key>/${FORM_DESCRIPTOR}, in lower case`,
    })),
    ...pictureProblems(files, uses),
  ];
}

const isInOtherCase = (path: string): boolean =>
  !FORM_FILES.includes(nameOf(path)) && FORM_FILES.includes(nameOf(path).toLowerCase());

/** The pictures the form's layout names go into `uses`. */
function formProblems(form: ObjectFolder, otherCase: string[], uses: PictureUse[]): Problem[] {
  const { value, problems } = descriptorOf(form, FORM_DESCRIPTOR, "form");
  const { kind, table } = value ?? {};
  const found = [...nameProblems(form, isKey, KEY_RULE), ...problems, ...tableProblems(form, table)];
  if (kind === "SNIPPET") {
    found.push(...unexpected(form, otherCase, kind, [LAYOUT, CALCULATION]), ...sourceProblems(form, SOURCE));
  } else if (kind === "LAYOUT") {
    found.push(...unexpected(form, otherCase, kind, [SOURCE]), ...codeProblems(form, CALCULATION));
    found.push(...layoutProblems(form, uses));
  }
  return found;
}

function tableProblems({ path }: ObjectFolder, table: unknown): Problem[] {
  if (typeof table !== "string" || table.trim() === "" || table.length > MAX_TABLE || !isStorable(table)) return [];
  if (nameOf(parentOf(path)) === table) return [];
  const message = `The table is ${table}, so the folder belongs in ${PRINT_FORMS}/${table}/${nameOf(path)}`;
  return [{ file: path, code: "TableFolderMismatch", message }];
}

const KIND_FILES = {
  SNIPPET: `a form of the kind SNIPPET has ${FORM_DESCRIPTOR} and ${SOURCE}`,
  LAYOUT: `a form of the kind LAYOUT has ${FORM_DESCRIPTOR}, ${LAYOUT} and, when it computes, ${CALCULATION}`,
};

function unexpected(
  form: ObjectFolder,
  otherCase: string[],
  kind: keyof typeof KIND_FILES,
  names: string[],
): Problem[] {
  const files = [...names.filter((name) => form.files.has(name)).map((name) => `${form.path}/${name}`), ...otherCase];
  return files.map((file) => ({
    file,
    code: "UnexpectedFile",
    message: `WMS does not read this file here: ${KIND_FILES[kind]}, named in lower case`,
  }));
}

function layoutProblems({ path, files }: ObjectFolder, uses: PictureUse[]): Problem[] {
  const file = `${path}/${LAYOUT}`;
  const content = files.get(LAYOUT);
  if (!content) return [{ file, code: "LayoutMissing", message: `The folder has no ${LAYOUT} with the layout` }];
  if (content.length > MAX_LAYOUT_BYTES) return [tooLarge(file, content.length, MAX_LAYOUT_BYTES)];
  const text = textOf(content)?.replace(/^\uFEFF/, "");
  if (text === undefined) return [notText(file)];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [invalidJson(file, outline(text))];
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [{ file, code: "InvalidJson", line: 1, message: "A layout is a JSON object: { … }" }];
  }
  uses.push(...picturesOf(value).map((use) => ({ layout: file, ...use })));
  return [];
}

/**
 * The pictures a layout names, wherever its elements stand: no other object of a layout has the kind `image`. The walk is
 * a loop, for a file may nest deeper than calls can.
 */
export function picturesOf(layout: object): Omit<PictureUse, "layout">[] {
  const found: Omit<PictureUse, "layout">[] = [];
  const pending: unknown[] = [layout];
  while (pending.length > 0) {
    const value = pending.pop();
    if (typeof value !== "object" || value === null) continue;
    const { kind, id, image } = value as Record<string, unknown>;
    if (kind === "image" && typeof image === "string") {
      found.push({ element: typeof id === "string" ? id : "", name: image });
    }
    for (const child of Object.values(value).reverse()) pending.push(child);
  }
  return found;
}
