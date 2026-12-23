import { types } from "node:util";
import vm from "node:vm";
import { EXPORTED, readDefaultExport } from "./default-export.js";
import { type Binding, type Header, readHeader } from "./imports.js";
import type { Source } from "./model.js";
import { linkProblem } from "./modules.js";
import { withoutRunTimeImports } from "./run-time-imports.js";

/** Why code could not be read, at the author's line. */
export interface SyntaxProblem {
  message: string;
  line?: number;
}

/**
 * A script of the code; with `imports` its value is a function that takes their values and gives what the code gives.
 * With `exports` a shared snippet's function gives the function the code exports.
 */
export type Compiled = { script: vm.Script; exports: boolean; imports?: Binding[] } | { problem: SyntaxProblem };

export type Wrapper = keyof typeof WRAPPERS;

/** The function around code that exports its own; a place in it is none of the code's. */
export const WRAPPER_NAME = "__wmsCode";

const NOT_A_FUNCTION = "What the code exports by default is not a function";

// The sandbox's own wrappers: they decide what `return`, `await` and `this` mean in the code.
const WRAPPERS = {
  entry: { opening: "(async function () {", closing: "\n})()" },
  shared: { opening: "(function (input, wms, event) {'use strict';", closing: "\n})" },
};

/** A class counts as no function: it cannot be called. No other function has a `prototype` that takes no value. */
const NO_FUNCTION = `typeof ${EXPORTED} !== 'function' || Object.getOwnPropertyDescriptor(${EXPORTED}, 'prototype')?.writable === false`;

// The class is an expression, so that code with a bracket too few ends in an error about the bracket.
// A static block takes no `return` and no `await`, as the top level of a module does not.
const EXPORTING = `'use strict';let ${EXPORTED};(class {static {`;
const EXPORTING_WRAPPERS = {
  entry: {
    opening: `(async function ${WRAPPER_NAME}() {${EXPORTING}`,
    closing: `}});if (${NO_FUNCTION}) throw new TypeError('${NOT_A_FUNCTION}');return ${EXPORTED}();})()`,
  },
  shared: {
    opening: `(function ${WRAPPER_NAME}(input, wms, event) {${EXPORTING}`,
    closing: `}});return ${EXPORTED};})`,
  },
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
  const header = readHeader(source.code);
  const start = header?.end ?? 0;
  const exported = readDefaultExport(source.code.slice(start));
  const code = exported?.code ?? source.code.slice(start);
  const { opening, closing } = exported ? EXPORTING_WRAPPERS[wrapper] : WRAPPERS[wrapper];
  const part: Part = { source, start, code, exports: exported !== undefined };
  const end = exported ? `\n;${exported.assign}${closing}` : closing;
  if (!header) return compileScript(part, opening, end);
  const linked = linkProblem(header);
  if (linked && "missing" in linked) return { problem: linked.missing };
  if (header.problem) return { problem: header.problem };
  // The code of a module is strict, and an imported name is a constant around it.
  const script = compileScript(
    part,
    `(function () {'use strict'; ${constants(header)}return ${opening}`,
    `${end};\n})`,
  );
  // The engine links a module only once it has read all of it.
  if (linked && "script" in script) return { problem: linked.unlinked };
  return "script" in script ? { ...script, imports: header.bindings } : script;
}

function constants({ bindings }: Header): string {
  if (bindings.length === 0) return "";
  return `const ${bindings.map(({ local }, index) => `${local} = arguments[${index}]`).join(", ")}; `;
}

/** What the wrapper holds: the code of `source` from `start` on, each of its characters in its own place. */
interface Part {
  source: Source;
  start: number;
  code: string;
  exports: boolean;
}

/** Compiles the part between `opening` and `closing`, at the lines and columns its author wrote. */
function compileScript({ source, start, code, exports }: Part, opening: string, closing: string): Compiled {
  const { file } = source;
  const before = source.code.slice(0, start).split("\n");
  try {
    const script = new vm.Script(opening + withoutRunTimeImports(code) + closing, {
      filename: file,
      lineOffset: before.length - 1,
      columnOffset: (before.at(-1) ?? "").length - opening.length,
    });
    return { script, exports };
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
