import { type Dirent, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  isDescriptorName,
  isFormatRoot,
  MARKER,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
} from "./layout.js";

/** What of a folder on disk the format is about. */
export interface Tree {
  files: Map<string, Uint8Array>;
  /** The symbolic links that stand where the format has a file or a folder. */
  links: string[];
}

// shared/<code> and subscriptions/<entity>/<key>: a folder deeper than that is the author's own.
const FOLDER_DEPTH = 3;

/** Reads the root file and the two folders of the format, whatever else lies beside them. */
export function readTree(root: string): Tree {
  const tree: Tree = { files: new Map(), links: [] };
  for (const entry of entriesOf(root)) {
    if (entry.name === MARKER || (isFormatRoot(entry.name) && !entry.isFile())) add(tree, root, entry.name, entry);
  }
  return tree;
}

function add(tree: Tree, root: string, path: string, entry: Dirent): void {
  if (entry.isSymbolicLink()) {
    if (isRead(entry.name) || (path.split("/").length <= FOLDER_DEPTH && isFolder(join(root, path))))
      tree.links.push(path);
  } else if (entry.isDirectory()) {
    if (entry.name === "node_modules") return;
    for (const child of entriesOf(join(root, path))) add(tree, root, `${path}/${child.name}`, child);
  } else if (isRead(entry.name)) {
    tree.files.set(path, readFileSync(join(root, path)));
  } else if (isDescriptorName(entry.name)) {
    // Its place alone is judged: the name is in other letter case.
    tree.files.set(path, new Uint8Array());
  }
}

const isRead = (name: string): boolean => [MARKER, SNIPPET_DESCRIPTOR, SUBSCRIPTION_DESCRIPTOR, SOURCE].includes(name);

/** Whether the link leads to a folder; one that leads nowhere does not. */
function isFolder(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
}

const entriesOf = (path: string): Dirent[] => readdirSync(path, { withFileTypes: true });
