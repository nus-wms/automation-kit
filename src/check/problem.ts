import { compare } from "./layout.js";

/** How many problems of one project are told. */
export const MAX_PROBLEMS = 1000;

/** What WMS would refuse the folder for. */
export interface Problem {
  /** The path from the root of the project: of a file, or of the folder of a subscription or a shared snippet. */
  file: string;
  /** The stable name of the problem, such as `UnknownKey`. */
  code: string;
  /** The path of the key inside the descriptor, such as `params[1].type`. */
  key?: string;
  line?: number;
  message: string;
}

/** By the file, then by the line. */
export const byPlace = (a: Place, b: Place): number => compare(a.file, b.file) || (a.line ?? 0) - (b.line ?? 0);

type Place = Pick<Problem, "file" | "line">;

/** `file:line`, which an editor's terminal opens. */
export const placeOf = ({ file, line }: Place): string => (line === undefined ? file : `${file}:${line}`);
