import { types } from "node:util";
import vm from "node:vm";
import { type Binding, type Header, readHeader } from "./imports.js";
import type { Source } from "./model.js";
import { linkProblem } from "./modules.js";
import { withoutRunTimeImports } from "./run-time-imports.js";

/** Why code could not be read, at the author's line. */
export interface SyntaxProblem {
  message: string;
  line?: number;
}

/** A script of the code; with `imports` its value is a function that takes their values and gives what the code gives. */
export type Compiled = { script: vm.Script; imports?: Binding[] } | { problem: SyntaxProblem };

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

function compileNew(source: Source, wrapper: Wrapper): Compiled {
  const { opening, closing } = WRAPPERS[wrapper];
  const header = readHeader(source.code);
  if (!header) return compileScript(source, 0, opening, closing);
  const linked = linkProblem(header);
  if (linked && "missing" in linked) return { problem: linked.missing };
  if (header.problem) return { problem: header.problem };
  // The code of a module is strict, and an imported name is a constant around it.
  const code = compileScript(
    source,
    header.end,
    `(function () {'use strict'; ${constants(header)}return ${opening}`,
    `${closing};\n})`,
  );
  // The engine links a module only once it has read all of it.
  if (linked && "script" in code) return { problem: linked.unlinked };
  return "script" in code ? { ...code, imports: header.bindings } : code;
}

function constants({ bindings }: Header): string {
  if (bindings.length === 0) return "";
  return `const ${bindings.map(({ local }, index) => `${local} = arguments[${index}]`).join(", ")}; `;
}

/** Compiles the code from `start` on between `opening` and `closing`, at the lines and columns its author wrote. */
function compileScript({ file, code }: Source, start: number, opening: string, closing: string): Compiled {
  const before = code.slice(0, start).split("\n");
  try {
    const script = new vm.Script(opening + withoutRunTimeImports(code.slice(start)) + closing, {
      filename: file,
      lineOffset: before.length - 1,
      columnOffset: (before.at(-1) ?? "").length - opening.length,
    });
    return { script };
  } catch (error) {
    // A test runner may give the kit global objects of its own, and Node throws its own SyntaxError.
    if (!types.isNativeError(error) || error.name !== "SyntaxError") throw error;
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
