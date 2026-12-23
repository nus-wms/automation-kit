import type { Scan } from "./scan.js";

/** What a name holds of `wms`; `module` is an `import * as` namespace, whose `default` is the `whole` object. */
export type WmsPart = "whole" | "module" | "connection" | "variable" | "snippet" | "other";

export const hasMembers = (part: WmsPart | undefined): boolean => part === "whole" || part === "module";

const DIRECTORIES = new Map<string, WmsPart>([
  ["connections", "connection"],
  ["variables", "variable"],
  ["snippets", "snippet"],
]);

export function memberOf(part: WmsPart, name: string): WmsPart {
  return DIRECTORIES.get(name) ?? (part === "module" && name === "default" ? "whole" : "other");
}

/** `module` is absent when the declaration names none; `atStart` is false for one placed after other code. */
export interface Import {
  line: number;
  module?: string;
  atStart: boolean;
}

export interface Bindings {
  imports: Import[];
  dynamicImports: { line: number; argument: string }[];
  /** The names of the code that stand for a part of `wms`. */
  aliases: Map<string, WmsPart>;
  /** The tokens of the declarations that were followed. */
  consumed: Set<number>;
  /** The names a declaration gives to a part of `wms` in a way that cannot be followed. */
  refused: number[];
}

const DECLARATIONS = ["var", "let", "const"];

export const isDeclaration = (word: string | undefined): boolean => DECLARATIONS.includes(word ?? "");

interface Declaration {
  last: number;
  module?: string;
  /** `imported` is absent for a namespace import. */
  names: { token: number; imported?: string }[];
}

/** Reads what the imports and the destructurings of `wms` name. */
export function readBindings(scan: Scan): Bindings {
  return new BindingReader(scan).read();
}

class BindingReader {
  readonly #scan: Scan;
  readonly #aliases = new Map<string, WmsPart>();
  readonly #consumed = new Set<number>();
  readonly #refused: number[] = [];

  constructor(scan: Scan) {
    this.#scan = scan;
  }

  read(): Bindings {
    const scan = this.#scan;
    const imports: Import[] = [];
    const dynamicImports: Bindings["dynamicImports"] = [];
    let headerEnd = 0;
    scan.tokens.forEach(({ line }, keyword) => {
      if (scan.wordAt(keyword) !== "import" || scan.isMemberDot(keyword - 1)) return;
      if (scan.isPunct(keyword + 1, "(")) {
        dynamicImports.push({ line, argument: scan.argumentOf(keyword + 1) });
        return;
      }
      if (this.#consumed.has(keyword)) return;
      const declaration = this.#declarationAt(keyword);
      if (!declaration) return;
      const { last, module, names } = declaration;
      const atStart = keyword === headerEnd;
      if (atStart) headerEnd = last + 1;
      imports.push({ line, ...(module !== undefined && { module }), atStart });
      this.#consume(keyword, last);
      for (const { token, imported } of names) this.#bind(token, importedPart(module, imported));
    });
    this.#followDestructurings();
    return {
      imports,
      dynamicImports,
      aliases: this.#aliases,
      consumed: this.#consumed,
      refused: this.#refused,
    };
  }

  #declarationAt(keyword: number): Declaration | undefined {
    const scan = this.#scan;
    const from = keyword + 1;
    const startsClause = scan.nameAt(from) !== undefined || scan.isPunct(from, "{") || scan.isPunct(from, "*");
    if (!startsClause) return undefined;
    let depth = 0;
    for (let index = from; index < scan.tokens.length; index++) {
      const module = scan.valueAt(index);
      if (module !== undefined && depth === 0) {
        return { last: this.#closedAt(index), module, names: this.#namesIn(from, index) };
      }
      if (scan.isPunct(index, ";") && depth <= 0) return { last: index, names: this.#namesIn(from, index) };
      if (scan.isPunct(index, "{")) depth++;
      if (scan.isPunct(index, "}")) depth--;
    }
    return { last: scan.tokens.length - 1, names: this.#namesIn(from, scan.tokens.length) };
  }

  /** A `;` belongs to the declaration only when spaces or tabs alone part it from the module's name. */
  #closedAt(module: number): number {
    const next = module + 1;
    if (!this.#scan.isPunct(next, ";")) return module;
    const gap = this.#scan.code.slice(this.#scan.tokens[module]?.end, this.#scan.tokens[next]?.start);
    return /^[ \t]*$/.test(gap) ? next : module;
  }

  #namesIn(from: number, to: number): Declaration["names"] {
    const scan = this.#scan;
    const names: Declaration["names"] = [];
    let index = from;
    while (index < to) {
      const word = scan.wordAt(index);
      if (scan.isPunct(index, "*") && this.#isRenamed(index)) {
        names.push({ token: index + 2 });
        index += 3;
      } else if (scan.isPunct(index, "{")) {
        index = this.#namesInBraces(index + 1, to, names);
      } else {
        if (word !== undefined && word !== "from") names.push({ token: index, imported: "default" });
        index++;
      }
    }
    return names;
  }

  #namesInBraces(from: number, to: number, names: Declaration["names"]): number {
    const scan = this.#scan;
    let index = from;
    while (index < to && !scan.isPunct(index, "}")) {
      const imported = scan.nameAt(index);
      if (imported !== undefined && this.#isRenamed(index)) {
        names.push({ token: index + 2, imported });
        index += 3;
      } else {
        if (imported !== undefined && scan.wordAt(index) !== undefined) names.push({ token: index, imported });
        index++;
      }
    }
    return index + 1;
  }

  #isRenamed = (index: number): boolean =>
    this.#scan.wordAt(index + 1) === "as" && this.#scan.wordAt(index + 2) !== undefined;

  #bind(token: number, part: WmsPart | undefined): void {
    const name = this.#scan.wordAt(token);
    if (name === undefined) return;
    if (name === "wms") {
      if (part !== "whole") this.#refused.push(token);
      return;
    }
    if (part === undefined) return;
    const known = this.#aliases.get(name);
    if (known === undefined) this.#aliases.set(name, part);
    else if (known !== part) this.#refused.push(token);
  }

  #consume(from: number, to: number): void {
    for (let index = from; index <= to; index++) this.#consumed.add(index);
  }

  /** One may read a name another gives, wherever that one stands, so they are gone over until none is added. */
  #followDestructurings(): void {
    const scan = this.#scan;
    let pending = [...scan.tokens.keys()].filter(
      (index) =>
        isDeclaration(scan.wordAt(index)) &&
        scan.isPunct(index + 1, "{") &&
        scan.isAssignmentAfter(scan.closing(scan.closingBraces, index + 1)),
    );
    let before: number;
    do {
      before = pending.length;
      pending = pending.filter((index) => !this.#follow(index));
    } while (pending.length < before);
  }

  #follow(declaration: number): boolean {
    const scan = this.#scan;
    const open = declaration + 1;
    const close = scan.closing(scan.closingBraces, open);
    const root = this.#rootAt(close + 2);
    if (root === undefined) return false;
    const part = this.#partOf(root);
    const entries = this.#patternEntries(open, close);
    if (part === undefined || !entries || !this.#endsStatement(root + 1, scan.line(root))) return false;
    this.#consume(declaration, root);
    for (const [key, binding] of entries) this.#bind(binding, memberOf(part, key));
    return true;
  }

  #rootAt(index: number): number | undefined {
    const scan = this.#scan;
    const isGlobal = scan.isGlobalOwner(index) && scan.isPunct(index + 1, ".") && scan.wordAt(index + 2) === "wms";
    if (isGlobal) return index + 2;
    return scan.wordAt(index) === undefined ? undefined : index;
  }

  #partOf(root: number): WmsPart | undefined {
    if (this.#scan.isWmsAt(root)) return "whole";
    const part = this.#aliases.get(this.#scan.wordAt(root) ?? "");
    return hasMembers(part) ? part : undefined;
  }

  /** The key and the name's token of each entry; nothing unless every entry is a plain name, renamed or not. */
  #patternEntries(open: number, close: number): [string, number][] | undefined {
    const scan = this.#scan;
    const entries: [string, number][] = [];
    let index = open + 1;
    while (index < close) {
      const key = scan.nameAt(index);
      const binding = scan.isPunct(index + 1, ":") ? index + 2 : index;
      if (key === undefined || scan.wordAt(binding) === undefined) return undefined;
      entries.push([key, binding]);
      index = binding + 1;
      if (index < close && !scan.isPunct(index, ",")) return undefined;
      index++;
    }
    return entries;
  }

  #endsStatement(index: number, line: number): boolean {
    const token = this.#scan.tokens[index];
    if (!token) return true;
    return token.kind === "punct" ? [";", ",", "}"].includes(token.text) : token.line > line;
  }
}

function importedPart(module: string | undefined, imported: string | undefined): WmsPart | undefined {
  if (module !== "wms") return undefined;
  return imported === undefined ? "module" : memberOf("module", imported);
}
