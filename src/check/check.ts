import { type Descriptor, isStorable, notText, readDescriptor, textOf, tooLarge } from "./descriptor.js";
import {
  entityOf,
  FORMAT,
  isIdentifier,
  isReserved,
  isSubscriptionKey,
  type Layout,
  layoutOf,
  MARKER,
  MAX_FILE_BYTES,
  MAX_OBJECTS,
  MAX_SET_BYTES,
  nameOf,
  OLD_MARKER,
  type ObjectFolder,
  parentOf,
  SNIPPET_DESCRIPTOR,
  SOURCE,
  SUBSCRIPTION_DESCRIPTOR,
  SUBSCRIPTIONS,
} from "./layout.js";
import { byPlace, MAX_PROBLEMS, type Problem } from "./problem.js";

export type { Problem } from "./problem.js";

/**
 * What WMS would refuse the folder for, in the order of the paths, no more than a thousand. A problem of the root file or
 * of the size of the whole folder comes alone. `links` are the symbolic links that stand where the format has a file.
 */
export function checkFiles(files: Map<string, Uint8Array>, links: string[] = []): Problem[] {
  if (links.includes(MARKER)) return [symbolicLink(MARKER)];
  const layout = layoutOf(files);
  const refusal = markerProblem(files) ?? limitProblem(layout);
  if (refusal) return [refusal];
  const linked = new Set(links);
  const problems = [
    ...links.map(symbolicLink),
    ...layout.snippets.flatMap((folder) => snippetProblems(folder, linked)),
    ...layout.subscriptions.flatMap((folder) => subscriptionProblems(folder, linked)),
    ...caseClashes(layout.snippets),
    ...repeatedSubscriptions(layout.subscriptions),
    ...layout.withoutEntity.map(({ path }) => ({
      file: path,
      code: "EntityFolderMissing",
      message: `A subscription lies one folder deeper, in the folder of its entity: ${SUBSCRIPTIONS}/catalog.barcode/${nameOf(path)}`,
    })),
    ...layout.misplaced.map((file) => ({
      file,
      code: "MisplacedDescriptor",
      message:
        "WMS does not look here: a descriptor is shared/<code>/snippet.json or " +
        "subscriptions/<entity>/<key>/subscription.json, in lower case",
    })),
  ];
  return problems.slice(0, MAX_PROBLEMS).sort(byPlace);
}

/** What to do with a project of an older format. */
export const EXPORT_AGAIN =
  "export the project from WMS again, or keep the version 1.x of @nus-wms/automation-kit until WMS writes the new format";

function markerProblem(files: Map<string, Uint8Array>): Problem | undefined {
  const content = files.get(MARKER);
  if (!content) {
    if (files.has(OLD_MARKER)) {
      const message = `This is a project of format 1, and the kit reads format ${FORMAT}: ${EXPORT_AGAIN}`;
      return { file: OLD_MARKER, code: "UnsupportedFormat", message };
    }
    const message = `The folder has no ${MARKER}: create it with { "format": ${FORMAT} }`;
    return { file: MARKER, code: "MarkerMissing", message };
  }
  const { value, outline, problems } = readDescriptor(MARKER, content, "wms-config");
  if (!value || !("format" in value)) return problems.find(({ key }) => key === undefined || key === "format");
  const line = outline?.lines.get("format");
  const at = { file: MARKER, ...(line !== undefined && { line }) };
  if (typeof value.format !== "number") {
    return { ...at, code: "WrongType", key: "format", message: `"format" must be a number: ${FORMAT}` };
  }
  // The version is compared as it is written, and a newer one may have keys of its own.
  const version = outline?.literals.get("format");
  if (version === String(FORMAT)) return problems[0];
  const advice =
    value.format === FORMAT
      ? `write it as ${FORMAT}`
      : value.format < FORMAT
        ? EXPORT_AGAIN
        : "update @nus-wms/automation-kit";
  const message = `The kit reads format ${FORMAT}, and the folder has ${version}: ${advice}`;
  return { ...at, code: "UnsupportedFormat", message };
}

function limitProblem(layout: Layout): Problem | undefined {
  const objects = [...layout.snippets, ...layout.subscriptions];
  const read = [...objects, ...layout.withoutEntity].flatMap((folder) => [...folder.files.values()]);
  const bytes = read.reduce((sum, { length }) => sum + length, 0);
  if (bytes > MAX_SET_BYTES) {
    const message = `The code and its descriptors have ${bytes} bytes together, and WMS takes at most ${MAX_SET_BYTES}`;
    return { file: MARKER, code: "SetTooLarge", message };
  }
  if (objects.length > MAX_OBJECTS) {
    const message = `There are ${objects.length} subscriptions and shared snippets, and WMS takes at most ${MAX_OBJECTS}`;
    return { file: MARKER, code: "TooManyObjects", message };
  }
  return undefined;
}

function snippetProblems(folder: ObjectFolder, linked: Set<string>): Problem[] {
  const rule = "The folder's name is the code of the snippet: Latin letters, digits and underscores, at most 64";
  return [
    ...nameProblems(folder, isIdentifier, rule),
    ...sourceProblems(folder, linked),
    ...descriptor(folder, SNIPPET_DESCRIPTOR, linked).problems,
  ];
}

function subscriptionProblems(folder: ObjectFolder, linked: Set<string>): Problem[] {
  const rule = "The folder's name is the key of the subscription: a-z, digits and single hyphens between, at most 64";
  const { value, problems } = descriptor(folder, SUBSCRIPTION_DESCRIPTOR, linked);
  return [
    ...nameProblems(folder, isSubscriptionKey, rule),
    ...sourceProblems(folder, linked),
    ...problems,
    ...entityProblems(folder, value?.event),
  ];
}

function entityProblems({ path }: ObjectFolder, event: unknown): Problem[] {
  if (typeof event !== "string" || event.trim() === "" || !isStorable(event)) return [];
  const entity = entityOf(event);
  if (nameOf(parentOf(path)) === entity) return [];
  const message = `The event is ${event}, so the folder belongs in ${SUBSCRIPTIONS}/${entity}/${nameOf(path)}`;
  return [{ file: path, code: "EntityFolderMismatch", message }];
}

function nameProblems({ path }: ObjectFolder, isValid: (name: string) => boolean, rule: string): Problem[] {
  const name = nameOf(path);
  if (isReserved(name)) {
    const message = `Windows keeps the name "${name}" for a device, so the folder cannot be there: choose another name`;
    return [{ file: path, code: "ReservedFolderName", message }];
  }
  return isValid(name) ? [] : [{ file: path, code: "InvalidFolderName", message: rule }];
}

function sourceProblems({ path, files }: ObjectFolder, linked: Set<string>): Problem[] {
  const file = `${path}/${SOURCE}`;
  const content = files.get(SOURCE);
  if (!content) {
    return linked.has(file)
      ? []
      : [{ file, code: "SourceMissing", message: `The folder has no ${SOURCE} with the code` }];
  }
  const text = textOf(content);
  if (text === undefined) return [notText(file)];
  const bytes = Buffer.byteLength(text.replace(/\r\n?/g, "\n"));
  return bytes > MAX_FILE_BYTES ? [tooLarge(file, bytes)] : [];
}

function descriptor({ path, files }: ObjectFolder, name: string, linked: Set<string>): Descriptor {
  const file = `${path}/${name}`;
  const content = files.get(name);
  if (content) return readDescriptor(file, content, name === SNIPPET_DESCRIPTOR ? "snippet" : "subscription");
  if (linked.has(file)) return { problems: [] };
  return { problems: [{ file, code: "DescriptorMissing", message: `The folder has no ${name}` }] };
}

function caseClashes(snippets: ObjectFolder[]): Problem[] {
  return alike(snippets, ({ path }) => nameOf(path).toLowerCase()).map(([{ path }, first]) => ({
    file: path,
    code: "FolderCaseClash",
    message: `It differs from ${first.path} only by letter case, and Windows and macOS take the two for one folder`,
  }));
}

function repeatedSubscriptions(subscriptions: ObjectFolder[]): Problem[] {
  return alike(subscriptions, ({ path }) => nameOf(path)).map(([{ path }, first]) => ({
    file: path,
    code: "DuplicateSubscriptionKey",
    message: `${first.path} has the same key, and a key names one subscription of the company: rename one of the folders`,
  }));
}

/** Every folder after the first of its group, with that first one. */
function alike(folders: ObjectFolder[], group: (folder: ObjectFolder) => string): [ObjectFolder, ObjectFolder][] {
  return [...Map.groupBy(folders, group).values()].flatMap(([first, ...rest]) =>
    first ? rest.map((folder): [ObjectFolder, ObjectFolder] => [folder, first]) : [],
  );
}

export function symbolicLink(file: string): Problem {
  const message = "This is a symbolic link, and WMS does not follow links: put the file or the folder itself here";
  return { file, code: "SymbolicLink", message };
}
