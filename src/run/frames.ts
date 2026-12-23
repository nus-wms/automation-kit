import type { Frame } from "./model.js";
import { WRAPPER_NAME } from "./source.js";

/** The function around the code: a place in it is none of the code's. */
const WRAPPER = new RegExp(`^    at (?:async )?${WRAPPER_NAME} `);

/** Which code a file of the run holds: a shared snippet's, or the entry's when `snippet` is absent. */
export type Files = ReadonlyMap<string, { snippet?: string }>;

/**
 * The places of the run's own code in a V8 stack, from the innermost outwards. What follows the entry's first place is
 * the kit's. A file is found by its exact name, so no character of a path can hide a place.
 */
export function framesOf(stack: string, message: string, files: Files): Frame[] {
  const frames: Frame[] = [];
  // The stack opens with the message, whose lines may look like places.
  for (const text of stack.split("\n").slice(message.split("\n").length)) {
    if (!text.startsWith("    at ")) continue;
    for (const [file, { snippet }] of files) {
      const line = lineIn(text, file);
      if (line === undefined) continue;
      if (!WRAPPER.test(text)) frames.push(snippet === undefined ? { line } : { snippet, line });
      if (snippet === undefined) return frames;
      break;
    }
  }
  return frames;
}

function lineIn(text: string, file: string): number | undefined {
  const at = text.lastIndexOf(`${file}:`);
  if (at < 1 || !" (".includes(text.charAt(at - 1))) return undefined;
  const line = /^(\d+):\d+\)?$/.exec(text.slice(at + file.length + 1))?.[1];
  return line === undefined ? undefined : Number(line);
}
