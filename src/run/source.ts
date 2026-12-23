import vm from "node:vm";
import type { Source } from "./model.js";

/** Why code could not be read, at the author's line. */
export interface SyntaxProblem {
  message: string;
  line?: number;
}

export type Compiled = { script: vm.Script } | { problem: SyntaxProblem };

export type Wrapper = keyof typeof WRAPPERS;

// The sandbox's own wrappers: they decide what `return`, `await` and `this` mean in the code.
const WRAPPERS = {
  entry: { opening: "(async function () {", closing: "\n})()" },
  shared: { opening: "(function (input, wms, event) {'use strict';", closing: "\n})" },
};

const compiled = new Map<string, Compiled>();

export function compile(source: Source, wrapper: Wrapper): Compiled {
  const key = `${wrapper}\n${source.file}\n${source.code}`;
  const known = compiled.get(key);
  if (known) return known;
  const fresh = compileNew(source, wrapper);
  compiled.set(key, fresh);
  return fresh;
}

function compileNew({ file, code }: Source, wrapper: Wrapper): Compiled {
  const { opening, closing } = WRAPPERS[wrapper];
  try {
    return { script: new vm.Script(opening + code + closing, { filename: file, columnOffset: -opening.length }) };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { problem: problemOf(error, file) };
  }
}

/** V8 opens the stack of a syntax error with the file and the line. */
function problemOf(error: SyntaxError, file: string): SyntaxProblem {
  const message = `SyntaxError: ${error.message}`;
  const [place = ""] = (error.stack ?? "").split("\n", 1);
  const line = place.startsWith(`${file}:`) ? /^\d+$/.exec(place.slice(file.length + 1))?.[0] : undefined;
  return line === undefined ? { message } : { message, line: Number(line) };
}
