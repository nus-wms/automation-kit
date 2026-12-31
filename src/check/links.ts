import {
  FORM_FILES,
  isDescriptorUnder,
  layoutOf,
  liesIn,
  MARKER,
  nameOf,
  type ObjectFolder,
  PICTURES,
  PRINT_FORMS,
  SHARED,
  SOURCE,
  SUBSCRIPTIONS,
} from "./layout.js";
import { isPicture } from "./pictures.js";
import { printFormsOf } from "./print-forms.js";

/** How deep the folder of an object lies under each root. */
const FOLDER_DEPTH: Record<string, number> = { [SHARED]: 2, [SUBSCRIPTIONS]: 3, [PRINT_FORMS]: 3 };

/**
 * Those of the symbolic `links` that stand where the format has a folder or a file. WMS cannot tell what is behind one,
 * and taken for nothing it would delete the object; any other link is nobody's business, as any other file is.
 */
export function linksInPlace(links: string[], files: Map<string, Uint8Array>): string[] {
  const { snippets, subscriptions, withoutEntity } = layoutOf(files);
  const { forms, withoutTable } = printFormsOf(files);
  const paths = (folders: ObjectFolder[]) => folders.map(({ path }) => path);
  const known = new Set(paths([...snippets, ...subscriptions, ...withoutEntity]));
  const knownForms = new Set(paths([...forms, ...withoutTable]));
  return links.filter((path) => {
    if (path === MARKER) return true;
    const segments = path.split("/");
    const root = segments[0]?.toLowerCase() ?? "";
    const depth = FOLDER_DEPTH[root];
    if (depth === undefined) return false;
    if (isDescriptorUnder(path, root) && !liesIn(path, root === PRINT_FORMS ? knownForms : known)) return true;
    if (root === PRINT_FORMS && segments.length > 2 && segments[1] === nameOf(PICTURES)) {
      return segments.length === 3 && isPicture(nameOf(path));
    }
    if (segments.length <= depth) return true;
    if (segments.length > depth + 1) return false;
    const name = nameOf(path);
    return root === PRINT_FORMS
      ? FORM_FILES.includes(name.toLowerCase())
      : name === SOURCE || isDescriptorUnder(path, root);
  });
}
