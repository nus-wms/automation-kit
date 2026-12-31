/** The layout and the limits of the format, version 2. */
export const FORMAT = 2;
export const MARKER = "wms-config.json";
/** The root file of format 1. */
export const OLD_MARKER = "wms-automation.json";
export const SHARED = "shared";
export const SUBSCRIPTIONS = "subscriptions";
export const SNIPPET_DESCRIPTOR = "snippet.json";
export const SUBSCRIPTION_DESCRIPTOR = "subscription.json";
export const SOURCE = "index.js";
export const PRINT_FORMS = "print-forms";
/** The folder of the pictures of every form. */
export const PICTURES = `${PRINT_FORMS}/images`;
export const FORM_DESCRIPTOR = "form.json";
export const LAYOUT = "layout.json";
export const CALCULATION = "calculation.js";
export const FORM_FILES = [FORM_DESCRIPTOR, LAYOUT, CALCULATION, SOURCE];

export const MAX_FILE_BYTES = 65_536;
export const MAX_OBJECTS = 500;
export const MAX_SET_BYTES = 5_242_880;

const MAX_NAME = 64;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Windows has no folder of such a name: it is one of its devices. */
export const isReserved = (name: string): boolean => RESERVED.test(name);
/** The code of a shared snippet and the name of its parameter. */
export const isIdentifier = (name: string): boolean => name.length <= MAX_NAME && IDENTIFIER.test(name);
/** The key of a subscription and of a print form. */
export const isKey = (name: string): boolean => name.length <= MAX_NAME && KEY.test(name);

/** The folder that holds the subscriptions of one entity: `catalog.barcode` for `catalog.barcode.created`. */
export function entityOf(event: string): string {
  const dot = event.lastIndexOf(".");
  return dot === -1 ? event : event.slice(0, dot);
}

export const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
export const parentOf = (path: string): string => path.slice(0, Math.max(path.lastIndexOf("/"), 0));

/** The folder of a subscription, a shared snippet or a print form, with those of its files the format reads, by their names. */
export interface ObjectFolder {
  path: string;
  files: Map<string, Uint8Array>;
}

export interface Layout {
  snippets: ObjectFolder[];
  subscriptions: ObjectFolder[];
  /** The folders with a subscription's files directly under `subscriptions/`. */
  withoutEntity: ObjectFolder[];
  /** The descriptors WMS would not see. */
  misplaced: string[];
}

export function layoutOf(files: Map<string, Uint8Array>): Layout {
  const snippets = folders(files, SHARED, 2, [SNIPPET_DESCRIPTOR, SOURCE]);
  const subscriptions = folders(files, SUBSCRIPTIONS, 3, [SUBSCRIPTION_DESCRIPTOR, SOURCE]);
  const withoutEntity = folders(files, SUBSCRIPTIONS, 2, [SUBSCRIPTION_DESCRIPTOR, SOURCE]);
  const known = new Set([...snippets, ...subscriptions, ...withoutEntity].map(({ path }) => path));
  const misplaced = [SHARED, SUBSCRIPTIONS]
    .flatMap((root) => descriptorsIn(files, root))
    .filter((path) => !liesIn(path, known));
  return { snippets, subscriptions, withoutEntity, misplaced };
}

const DESCRIPTORS: Record<string, string[]> = {
  [SHARED]: [SNIPPET_DESCRIPTOR, SUBSCRIPTION_DESCRIPTOR],
  [SUBSCRIPTIONS]: [SNIPPET_DESCRIPTOR, SUBSCRIPTION_DESCRIPTOR],
  [PRINT_FORMS]: [FORM_DESCRIPTOR, SNIPPET_DESCRIPTOR, SUBSCRIPTION_DESCRIPTOR],
};

/** Whether a person would take the file for a descriptor under `root`; in any letter case, as a person takes it. */
export const isDescriptorUnder = (path: string, root: string): boolean =>
  path.split("/", 1)[0]?.toLowerCase() === root && (DESCRIPTORS[root] ?? []).includes(nameOf(path).toLowerCase());

/** The descriptors under `root`, in any letter case of it, wherever they stand. */
export const descriptorsIn = (files: Map<string, Uint8Array>, root: string): string[] =>
  [...files.keys()].filter((path) => isDescriptorUnder(path, root));

export function liesIn(path: string, folders: Set<string>): boolean {
  for (let folder = parentOf(path); folder !== ""; folder = parentOf(folder)) if (folders.has(folder)) return true;
  return false;
}

/** The folders at `depth` under `root` that have any file of `names`, in the order of their paths. */
export function folders(files: Map<string, Uint8Array>, root: string, depth: number, names: string[]): ObjectFolder[] {
  const found = new Map<string, ObjectFolder>();
  for (const [path, content] of files) {
    if (!path.startsWith(`${root}/`) || path.split("/").length !== depth + 1 || !names.includes(nameOf(path))) continue;
    const folder = parentOf(path);
    const object = found.get(folder) ?? { path: folder, files: new Map() };
    object.files.set(nameOf(path), content);
    found.set(folder, object);
  }
  return [...found.values()].sort((a, b) => compare(a.path, b.path));
}

export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
