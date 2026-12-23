import type { SyntaxProblem } from "./source.js";

/** One name an import gives the code: an export of the module, or all of them for `* as name`. */
export interface Binding {
  module: string;
  export: string;
  local: string;
  line: number;
}

/** What code opens with when its first statement is an import. */
export interface Header {
  /** Module names as written, escapes included. */
  modules: { name: string; line: number }[];
  bindings: Binding[];
  /** Why an import could not be read. */
  problem?: SyntaxProblem;
  /** Where the rest of the code starts. */
  end: number;
}

export const NAMESPACE = "*";

const TRIVIA = /(?:[\s\uFEFF]|\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?(?:\*\/|$))*/y;
const KEYWORD = /import(?![\p{L}\p{Nd}_$])/uy;
const WORD = /[\p{L}_$][\p{L}\p{Nd}_$]*/uy;
const TEXT = /"((?:[^"\\\n\r\u2028\u2029]|\\[\s\S])*)"|'((?:[^'\\\n\r\u2028\u2029]|\\[\s\S])*)'/y;
const END = /[ \t]*;/y;

/** The global function a call of `import()` becomes: Node answers such a call only after the run. */
export const RUN_TIME_IMPORT = "__wmsImport";

// Texts and comments are matched only to be left alone; a method called `import` is not a call of import().
const IMPORT_CALL =
  /\/\/.*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|`(?:[^`\\]|\\[\s\S])*`|(?<![\w$.])import(?=\s*\(\s*[^\s)])/g;

export function withoutRunTimeImports(code: string): string {
  return code.replace(IMPORT_CALL, (found) => (found === "import" ? RUN_TIME_IMPORT : found));
}

/** The import declarations the code opens with; undefined when its first statement is something else. */
export function readHeader(code: string): Header | undefined {
  const reader = new Reader(code);
  const header: Header = { modules: [], bindings: [], end: 0 };
  while (true) {
    reader.take(TRIVIA);
    const start = reader.at;
    if (reader.take(KEYWORD) === undefined) break;
    reader.take(TRIVIA);
    // `import(…)` and `import.meta` are expressions of the code.
    if (reader.next === "(" || reader.next === ".") break;
    const line = reader.lineOf(start);
    const declaration = reader.declaration(line);
    if (!declaration) {
      header.problem = { message: "SyntaxError: The import declaration cannot be read", line };
      header.end = reader.at;
      return header;
    }
    header.modules.push({ name: declaration.module, line });
    for (const binding of declaration.bindings) {
      if (header.bindings.some(({ local }) => local === binding.local)) {
        header.problem ??= { message: `SyntaxError: Identifier '${binding.local}' has already been declared`, line };
      }
      header.bindings.push(binding);
    }
    header.end = reader.at;
  }
  return header.end === 0 ? undefined : header;
}

class Reader {
  at = 0;
  readonly #code: string;

  constructor(code: string) {
    this.#code = code;
  }

  get next(): string {
    return this.#code.charAt(this.at);
  }

  /** Lines are counted by the line feed alone, as the engine counts them. */
  lineOf(position: number): number {
    return this.#code.slice(0, position).split("\n").length;
  }

  take(token: RegExp): RegExpExecArray | undefined {
    token.lastIndex = this.at;
    const found = token.exec(this.#code) ?? undefined;
    if (found) this.at = token.lastIndex;
    return found;
  }

  declaration(line: number): { module: string; bindings: Binding[] } | undefined {
    const names = this.#clause();
    if (!names) return undefined;
    const module = this.#text();
    if (module === undefined) return undefined;
    this.take(END);
    return { module, bindings: names.map((name) => ({ ...name, module, line })) };
  }

  /** The names between `import` and the module, `from` included; none for `import "module"`. */
  #clause(): { export: string; local: string }[] | undefined {
    this.take(TRIVIA);
    if (this.next === '"' || this.next === "'") return [];
    const names: { export: string; local: string }[] = [];
    const first = this.#word();
    if (first !== undefined) names.push({ export: "default", local: first });
    if (first === undefined || this.#mark(",")) {
      const more = this.#mark("*") ? this.#namespace() : this.#mark("{") ? this.#list() : undefined;
      if (!more) return undefined;
      names.push(...more);
    }
    return this.#word() === "from" ? names : undefined;
  }

  #namespace(): { export: string; local: string }[] | undefined {
    if (this.#word() !== "as") return undefined;
    const local = this.#word();
    return local === undefined ? undefined : [{ export: NAMESPACE, local }];
  }

  #list(): { export: string; local: string }[] | undefined {
    const names: { export: string; local: string }[] = [];
    while (!this.#mark("}")) {
      const word = this.#word();
      const name = word ?? this.#text();
      if (name === undefined) return undefined;
      const before = this.at;
      const local = this.#word() === "as" ? this.#word() : ((this.at = before), word);
      if (local === undefined) return undefined;
      names.push({ export: name, local });
      if (this.#mark(",")) continue;
      return this.#mark("}") ? names : undefined;
    }
    return names;
  }

  #word(): string | undefined {
    this.take(TRIVIA);
    return this.take(WORD)?.[0];
  }

  #text(): string | undefined {
    this.take(TRIVIA);
    const found = this.take(TEXT);
    return found?.[1] ?? found?.[2];
  }

  #mark(mark: string): boolean {
    this.take(TRIVIA);
    if (this.next !== mark) return false;
    this.at++;
    return true;
  }
}
