import { type Descriptor, type DescriptorKind, notText, readDescriptor, textOf, tooLarge } from "./descriptor.js";
import { isReserved, MAX_FILE_BYTES, nameOf, type ObjectFolder } from "./layout.js";
import type { Problem } from "./problem.js";

/** What is wrong with the name of the folder; `rule` says which names WMS takes. */
export function nameProblems({ path }: ObjectFolder, isValid: (name: string) => boolean, rule: string): Problem[] {
  const name = nameOf(path);
  if (isReserved(name)) {
    const message = `Windows keeps the name "${name}" for a device, so the folder cannot be there: choose another name`;
    return [{ file: path, code: "ReservedFolderName", message }];
  }
  return isValid(name) ? [] : [{ file: path, code: "InvalidFolderName", message: rule }];
}

/** What is wrong with the file of the code `name`, which the object cannot do without. */
export function sourceProblems(folder: ObjectFolder, name: string): Problem[] {
  if (folder.files.has(name)) return codeProblems(folder, name);
  const file = `${folder.path}/${name}`;
  return [{ file, code: "SourceMissing", message: `The folder has no ${name} with the code` }];
}

/** What is wrong with the file of the code `name`; nothing when it is not there. */
export function codeProblems({ path, files }: ObjectFolder, name: string): Problem[] {
  const content = files.get(name);
  if (!content) return [];
  const file = `${path}/${name}`;
  const text = textOf(content);
  if (text === undefined) return [notText(file)];
  const bytes = Buffer.byteLength(text.replace(/\r\n?/g, "\n"));
  return bytes > MAX_FILE_BYTES ? [tooLarge(file, bytes)] : [];
}

export function descriptorOf({ path, files }: ObjectFolder, name: string, kind: DescriptorKind): Descriptor {
  const file = `${path}/${name}`;
  const content = files.get(name);
  if (content) return readDescriptor(file, content, kind);
  return { problems: [{ file, code: "DescriptorMissing", message: `The folder has no ${name}` }] };
}

/** Everything after the first of its group, with that first one. */
export function alike<T>(all: T[], group: (one: T) => string): [T, T][] {
  return [...Map.groupBy(all, group).values()].flatMap(([first, ...rest]) =>
    first === undefined ? [] : rest.map((one): [T, T] => [one, first]),
  );
}
