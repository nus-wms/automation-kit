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

/** `file:line`, which an editor's terminal opens. */
export const placeOf = ({ file, line }: Problem): string => (line === undefined ? file : `${file}:${line}`);
