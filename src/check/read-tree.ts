import { type Dirent, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  FORM_FILES,
  MARKER,
  nameOf,
  parentOf,
  PICTURES,
  PRINT_FORMS,
  SHARED,
  SNIPPET_DESCRIPTOR,
  SUBSCRIPTION_DESCRIPTOR,
  SUBSCRIPTIONS,
} from "./layout.js";
import { isPicture, MAX_READ_BYTES } from "./pictures.js";

/** What of a folder on disk the format is about. */
export interface Tree {
  files: Map<string, Uint8Array>;
  /** The symbolic links under the folders of the format, and the one in place of the root file. */
  links: string[];
}

const NAMES = [...FORM_FILES, SNIPPET_DESCRIPTOR, SUBSCRIPTION_DESCRIPTOR];

/** Reads the root file and the `roots`, the folders of the format, whatever else lies beside them. */
export function readTree(root: string, roots: string[] = [SHARED, SUBSCRIPTIONS, PRINT_FORMS]): Tree {
  const tree: Tree = { files: new Map(), links: [] };
  for (const entry of entriesOf(root)) {
    // In any letter case, as a person who sees the folder takes it.
    const isRoot = roots.includes(entry.name.toLowerCase()) && !entry.isFile();
    if (entry.name === MARKER || isRoot) add(tree, root, entry.name, entry);
  }
  return tree;
}

function add(tree: Tree, root: string, path: string, entry: Dirent): void {
  if (entry.isSymbolicLink()) {
    tree.links.push(path);
  } else if (entry.isDirectory()) {
    if (entry.name === "node_modules") return;
    for (const child of entriesOf(join(root, path))) add(tree, root, `${path}/${child.name}`, child);
  } else if (path === MARKER || NAMES.includes(entry.name.toLowerCase()) || isPictureFile(path)) {
    tree.files.set(path, readFileSync(join(root, path)));
  } else if (parentOf(path) === PICTURES) {
    // Its name and size alone are judged, so what is in it is not read.
    const { size } = statSync(join(root, path));
    tree.files.set(path, new Uint8Array(Math.min(size, MAX_READ_BYTES + 1)));
  }
}

const isPictureFile = (path: string): boolean => parentOf(path) === PICTURES && isPicture(nameOf(path));

const entriesOf = (path: string): Dirent[] => readdirSync(path, { withFileTypes: true });
