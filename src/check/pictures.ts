import { createHash } from "node:crypto";
import { compare, isReserved, nameOf, parentOf, PICTURES } from "./layout.js";
import { alike } from "./object-folder.js";
import type { Problem } from "./problem.js";

const MAX_NAME = 64;
const NAME = /^[a-z0-9._-]+\.(png|jpg|jpeg)$/;
const EXTENSION = /\.(png|jpg|jpeg)$/i;
const MAX_PNG_BYTES = 1_048_576;
const MAX_JPEG_BYTES = 4_194_304;
/** WMS reads every file of the folder, whatever it is, and gives the whole read up at a larger one. */
export const MAX_READ_BYTES = 4_194_304;

/** Whether the file is taken for a picture, with a valid name or not. */
export const isPicture = (name: string): boolean => EXTENSION.test(name);

/** A picture as a layout names it. */
export interface PictureUse {
  /** The path of the layout. */
  layout: string;
  /** The id of the element that shows the picture. */
  element: string;
  name: string;
}

/** What is wrong with the pictures of the project, and with the `uses` the layouts make of them. */
export function pictureProblems(files: Map<string, Uint8Array>, uses: PictureUse[]): Problem[] {
  const folder = new Map(
    [...files].filter(([path]) => parentOf(path) === PICTURES).map(([p, bytes]) => [nameOf(p), bytes]),
  );
  const names = [...folder.keys()].filter(isPicture).sort(compare);
  const used = new Set(uses.map(({ name }) => name).filter((name) => folder.has(name)));
  const invalid = [...names.filter((name) => !isValid(name)), ...[...used].filter((name) => !isPicture(name))];
  const printed = names.filter((name) => used.has(name));
  return [
    ...uses.filter(({ name }) => !folder.has(name)).map(missing),
    ...invalid.map((name) => problem(name, "InvalidPictureName", NAME_RULE)),
    ...alike(names, (name) => name.toLowerCase()).map(([name, first]) =>
      problem(
        name,
        "PictureNameClash",
        `It differs from ${first} only by letter case, and Windows and macOS take the two for one file`,
      ),
    ),
    ...alike(printed, (name) => hashOf(folder.get(name))).map(([name, first]) =>
      problem(name, "DuplicatePicture", `${first} is the same picture: keep one, and name it in every layout`),
    ),
    ...printed.flatMap((name) => sizeProblems(name, folder.get(name)?.length ?? 0)),
    ...[...folder].filter(([name, { length }]) => length > MAX_READ_BYTES && !printed.includes(name)).map(unreadable),
  ];
}

const NAME_RULE =
  "The name of a picture has a-z, digits, hyphens, underscores and dots, ends with .png, .jpg or .jpeg, " +
  "has at most 64 characters, and is none Windows keeps for a device";

const isValid = (name: string): boolean =>
  name.length <= MAX_NAME && NAME.test(name) && !isReserved(name.split(".", 1)[0] ?? "");

function missing({ layout, element, name }: PictureUse): Problem {
  const message = `The element "${element}" shows "${name}", and there is no such file in ${PICTURES}`;
  return { file: layout, code: "PictureMissing", message };
}

function unreadable([name]: [string, Uint8Array]): Problem {
  const message = `WMS reads every file of this folder, used or not, of at most ${MAX_READ_BYTES} bytes: move this one out`;
  return problem(name, "FileTooLarge", message);
}

function sizeProblems(name: string, bytes: number): Problem[] {
  const [type, limit] = name.toLowerCase().endsWith(".png") ? ["PNG", MAX_PNG_BYTES] : ["JPEG", MAX_JPEG_BYTES];
  if (bytes <= limit) return [];
  return [
    problem(name, "PictureRefused", `The picture has ${bytes} bytes, and WMS takes a ${type} of at most ${limit}`),
  ];
}

const problem = (name: string, code: string, message: string): Problem => ({
  file: `${PICTURES}/${name}`,
  code,
  message,
});

const hashOf = (bytes: Uint8Array = new Uint8Array()): string => createHash("sha256").update(bytes).digest("hex");
