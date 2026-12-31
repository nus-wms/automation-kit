import {
  type Bindings,
  hasMembers,
  type Import,
  isDeclaration,
  memberOf,
  readBindings,
  type WmsPart,
} from "./bindings.js";
import { readExported } from "./exported.js";
import { type ObjectShape, readReturns } from "./returns.js";
import { isSpace, normalized, type Scan, scan, type Token } from "./scan.js";

export type ReferenceKind = "connection" | "variable" | "snippet";

export interface Reference {
  line: number;
  kind: ReferenceKind;
  name: string;
}

/** `keys` are those of the call's argument; absent when it is not a plain object literal. */
export interface SnippetCall {
  line: number;
  snippet: string;
  keys?: Set<string>;
}

/** What a print form asks its print data for: a field or a label of the header, a list, a field or a label of a row. */
export interface PrintCall {
  line: number;
  kind: "header" | "headerLabel" | "list" | "row" | "rowLabel";
  path: string;
}

/** What the code names of the event, of the company and of its own input, with the lines. */
export interface Extraction {
  calls: { line: number; path: string }[];
  /** Calls of `event.get` whose path is not a text in quotes. */
  dynamicCalls: { line: number; argument: string }[];
  references: Reference[];
  dynamicReferences: { line: number; kind: ReferenceKind }[];
  snippetCalls: SnippetCall[];
  eventUses: number[];
  /** Uses of `wms` that hide what the code reaches through it. */
  indirectWms: { line: number; excerpt: string }[];
  imports: Import[];
  dynamicImports: { line: number; argument: string }[];
  inputUses: { line: number; name: string }[];
  printCalls: PrintCall[];
  /** Calls of `input` or of a row whose path is not a text in quotes. */
  dynamicPrintCalls: { line: number; call: string; argument: string }[];
  /** The objects the code returns, as far as its text tells. */
  returns: ObjectShape[];
  /** Where the exported function declares parameters; absent when it has none. */
  parametersLine?: number;
}

/** Reads the code as WMS does when it checks a save. */
export function extract(code: string): Extraction {
  const scanned = scan(normalized(code));
  return new Extractor(scanned, readBindings(scanned)).extract();
}

const OBJECT_PROTOTYPE = [
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toString",
  "toLocaleString",
  "valueOf",
  "constructor",
];
const OPENING = ["(", "[", "{"];
const CLOSING = [")", "]", "}"];
const EXCERPT_LENGTH = 60;
const HEADER_CALLS = new Map<string, PrintCall["kind"]>([
  ["get", "header"],
  ["label", "headerLabel"],
  ["rows", "list"],
]);
const ROW_CALLS = new Map<string, PrintCall["kind"]>([
  ["field", "row"],
  ["label", "rowLabel"],
]);

class Extractor {
  readonly #scan: Scan;
  readonly #tokens: Token[];
  readonly #indices: number[];
  readonly #bindings: Bindings;
  /** The part of `wms` each token stands for. */
  readonly #parts: (WmsPart | undefined)[] = [];
  /** For each token, the bracket it stands in; for each bracket, its pair. */
  readonly #parents: number[] = [];
  readonly #closers: number[] = [];
  /** The brackets that open a destructuring pattern. */
  readonly #patterns: boolean[] = [];

  constructor(scanned: Scan, bindings: Bindings) {
    this.#scan = scanned;
    this.#tokens = scanned.tokens;
    this.#indices = [...scanned.tokens.keys()];
    this.#bindings = bindings;
    for (const index of this.#indices) this.#parts.push(this.#partAt(index));
    this.#pairBrackets();
    for (const index of this.#indices) {
      const opens = scanned.isPunct(index, "{") || scanned.isPunct(index, "[");
      this.#patterns.push(opens && this.#opensPattern(index));
    }
  }

  extract(): Extraction {
    const scanned = this.#scan;
    const line = scanned.line;
    const calls: Extraction["calls"] = [];
    const dynamicCalls: Extraction["dynamicCalls"] = [];
    const references: Reference[] = [];
    const dynamicReferences: Extraction["dynamicReferences"] = [];
    const snippetCalls: SnippetCall[] = [];
    for (const index of this.#indices) {
      if (this.#isEventGet(index)) {
        const open = index + 3;
        const path = this.#literalArgument(open);
        if (path !== undefined) calls.push({ line: line(index), path });
        else {
          const argument = scanned.isPunct(open, "(") ? scanned.argumentOf(open) : "";
          dynamicCalls.push({ line: line(index), argument });
        }
      }
      const kind = this.#parts[index];
      if (kind !== "connection" && kind !== "variable" && kind !== "snippet") continue;
      const at = line(this.#chainStart(index));
      const name = this.#memberName(index);
      if (name === undefined) {
        dynamicReferences.push({ line: at, kind });
        continue;
      }
      references.push({ line: at, kind, name });
      const open = index + (scanned.isPunct(index + 1, "[") ? 4 : 3);
      if (kind === "snippet" && scanned.isPunct(open, "(")) {
        const keys = this.#literalKeys(open);
        snippetCalls.push({ line: at, snippet: name, ...(keys && { keys }) });
      }
    }
    const indirect = [...this.#indices.filter((index) => this.#isIndirect(index)), ...this.#bindings.refused];
    const exported = readExported(scanned);
    return {
      calls,
      dynamicCalls,
      references,
      dynamicReferences,
      snippetCalls,
      eventUses: this.#declares("event") ? [] : this.#indices.filter((index) => this.#isFreeEvent(index)).map(line),
      indirectWms: indirect
        .sort((a, b) => a - b)
        .map((index) => ({ line: line(index), excerpt: this.#excerpt(index) })),
      imports: this.#bindings.imports,
      dynamicImports: this.#bindings.dynamicImports,
      inputUses: this.#declares("input") ? [] : this.#indices.flatMap((index) => this.#inputUse(index)),
      ...this.#printCalls(),
      returns: readReturns(scanned, exported),
      ...(exported?.parametersLine !== undefined && { parametersLine: exported.parametersLine }),
    };
  }

  #printCalls(): Pick<Extraction, "printCalls" | "dynamicPrintCalls"> {
    const printCalls: PrintCall[] = [];
    const dynamicPrintCalls: Extraction["dynamicPrintCalls"] = [];
    if (this.#declares("input")) return { printCalls, dynamicPrintCalls };
    for (const index of this.#indices) {
      const found = this.#printCallAt(index);
      if (!found) continue;
      const { kind, call, open } = found;
      const line = this.#scan.line(index);
      const path = this.#literalArgument(open);
      if (path !== undefined) printCalls.push({ line, kind, path });
      else dynamicPrintCalls.push({ line, call, argument: this.#scan.argumentOf(open) });
    }
    return { printCalls, dynamicPrintCalls };
  }

  /** `input.get(…)`, `input.label(…)` or `input.rows(…)`; `.field(…)` or `.label(…)` of anything but `input` is a row's. */
  #printCallAt(index: number): { kind: PrintCall["kind"]; call: string; open: number } | undefined {
    const scanned = this.#scan;
    const name = scanned.wordAt(index) ?? "";
    if (name === "input" && !scanned.isMemberDot(index - 1)) {
      const member = scanned.wordAt(index + 2) ?? "";
      const isCall = scanned.isPunct(index + 1, ".") && scanned.isPunct(index + 3, "(");
      const kind = isCall ? HEADER_CALLS.get(member) : undefined;
      return kind && { kind, call: `input.${member}`, open: index + 3 };
    }
    const kind = ROW_CALLS.get(name);
    if (!kind || !scanned.isMemberDot(index - 1) || !scanned.isPunct(index + 1, "(")) return undefined;
    const isOfInput = scanned.wordAt(index - 2) === "input" && !scanned.isMemberDot(index - 3);
    return isOfInput ? undefined : { kind, call: name, open: index + 1 };
  }

  /** The text in quotes that is the only argument of the call at `open`. */
  #literalArgument(open: number): string | undefined {
    const isOnly = this.#scan.isPunct(open, "(") && this.#scan.isPunct(open + 2, ")");
    return isOnly ? this.#scan.valueAt(open + 1) : undefined;
  }

  #partAt(index: number): WmsPart | undefined {
    const scanned = this.#scan;
    if (this.#bindings.consumed.has(index)) return undefined;
    if (scanned.isWmsAt(index)) return "whole";
    const word = scanned.wordAt(index);
    if (word === undefined) return undefined;
    if (scanned.isMemberDot(index - 1)) {
      const owner = this.#parts[index - 2];
      return owner !== undefined && hasMembers(owner) ? memberOf(owner, word) : undefined;
    }
    return scanned.isObjectKey(index) ? undefined : this.#bindings.aliases.get(word);
  }

  #chainStart(index: number): number {
    let start = index;
    while (!this.#scan.isWmsAt(start) && this.#scan.isMemberDot(start - 1) && hasMembers(this.#parts[start - 2])) {
      start -= 2;
    }
    return start;
  }

  #memberName(index: number): string | undefined {
    const key = index + 2;
    if (this.#scan.isPunct(key - 1, "[") && this.#scan.isPunct(key + 1, "]")) return this.#scan.valueAt(key);
    return this.#scan.isPunct(key - 1, ".") ? this.#scan.wordAt(key) : undefined;
  }

  #isIndirect(index: number): boolean {
    const scanned = this.#scan;
    if (this.#bindings.consumed.has(index)) return false;
    if (this.#isPatternKey(index)) return true;
    if (!hasMembers(this.#parts[index])) return false;
    const isMemberAccess = scanned.isPunct(index + 1, ".") && scanned.wordAt(index + 2) !== undefined;
    return !isMemberAccess && !scanned.isObjectKey(index);
  }

  /** `{ wms: api } = globalThis` takes `wms` from whatever the pattern reads. */
  #isPatternKey(index: number): boolean {
    if (this.#scan.nameAt(index) !== "wms" || !this.#scan.isObjectKey(index)) return false;
    const parent = this.#parents[index] ?? -1;
    return this.#scan.isPunct(parent, "{") && this.#patterns[parent] === true;
  }

  #opensPattern(open: number): boolean {
    const scanned = this.#scan;
    const parent = this.#parents[open] ?? -1;
    if (scanned.isAssignmentAfter(this.#closers[open] ?? -1) || isDeclaration(scanned.wordAt(open - 1))) return true;
    if (parent < 0) return false;
    if (scanned.isPunct(parent, "(")) return this.#isListed(open - 1, "(") && this.#isParameterList(parent);
    const isValue = scanned.isPunct(parent, "{") ? scanned.isPunct(open - 1, ":") : this.#isListed(open - 1, "[");
    return isValue && this.#patterns[parent] === true;
  }

  #pairBrackets(): void {
    const open: number[] = [];
    this.#tokens.forEach(({ kind, text }, index) => {
      this.#parents.push(open.at(-1) ?? -1);
      this.#closers.push(-1);
      if (kind !== "punct") return;
      if (OPENING.includes(text)) open.push(index);
      const opener = OPENING[CLOSING.indexOf(text)];
      const top = open.at(-1);
      if (opener === undefined || top === undefined || !this.#scan.isPunct(top, opener)) return;
      this.#closers[top] = index;
      open.pop();
    });
  }

  /**
   * The line of the use, cut from its start when the cut still shows the whole use, and else from half the length before
   * it. Only what is near is read, or a long line would be read again for each of its uses.
   */
  #excerpt(index: number): string {
    const { code } = this.#scan;
    const token = this.#tokens[index];
    if (!token) return "";
    let start = token.start;
    for (let cursor = token.start - 1; cursor >= 0 && code[cursor] !== "\n"; cursor--) {
      if (isSpace(code.charAt(cursor))) continue;
      if (cursor < token.end - EXCERPT_LENGTH) {
        start = Math.max(cursor, token.start - EXCERPT_LENGTH / 2);
        break;
      }
      start = cursor;
    }
    return (code.slice(start, start + EXCERPT_LENGTH).split("\n", 1)[0] ?? "").trim();
  }

  #isEventGet = (index: number): boolean =>
    this.#scan.wordAt(index) === "event" &&
    !this.#scan.isPunct(index - 1, ".") &&
    this.#scan.isPunct(index + 1, ".") &&
    this.#scan.wordAt(index + 2) === "get";

  #isFreeEvent = (index: number): boolean =>
    this.#scan.wordAt(index) === "event" && !this.#scan.isPunct(index - 1, ".") && !this.#scan.isPunct(index + 1, ":");

  /** Whether the code has its own `name`: a variable, a parameter or a caught error. */
  #declares = (name: string): boolean =>
    this.#indices.some(
      (index) =>
        this.#scan.wordAt(index) === name &&
        !this.#scan.isPunct(index - 1, ".") &&
        (isDeclaration(this.#scan.wordAt(index - 1)) || this.#scan.isArrow(index + 1) || this.#isParameter(index)),
    );

  /** `input.name`, `input?.name`, `input["name"]` or `input?.["name"]`. */
  #inputUse(index: number): Extraction["inputUses"] {
    const scanned = this.#scan;
    if (scanned.wordAt(index) !== "input" || scanned.isMemberDot(index - 1)) return [];
    const isOptional = scanned.isPunct(index + 1, "?") && scanned.isPunct(index + 2, ".");
    const isDotted = isOptional || scanned.isPunct(index + 1, ".");
    const access = index + (isOptional ? 3 : isDotted ? 2 : 1);
    const isBracket = scanned.isPunct(access, "[") && scanned.isPunct(access + 2, "]");
    const name = isBracket ? scanned.valueAt(access + 1) : isDotted ? scanned.wordAt(access) : undefined;
    if (name === undefined || OBJECT_PROTOTYPE.includes(name)) return [];
    if (!isBracket && /^\p{Nd}/u.test(name)) return [];
    return [{ line: scanned.line(index), name }];
  }

  #isParameter(index: number): boolean {
    if (!this.#isListed(index - 1, "(") || !this.#isListed(index + 1, ")")) return false;
    for (let open = index - 1; open >= 0; open--) {
      const isAround = this.#scan.isPunct(open, "(") && (this.#scan.closingParens[open] ?? -1) > index;
      if (isAround) return this.#isParameterList(open);
    }
    return false;
  }

  #isParameterList(open: number): boolean {
    const close = this.#scan.closingParens[open] ?? -1;
    if (close >= 0 && this.#scan.isArrow(close + 1)) return true;
    const before = this.#scan.wordAt(open - 1);
    return before === "function" || before === "catch" || this.#scan.wordAt(open - 2) === "function";
  }

  #isListed = (index: number, bracket: string): boolean =>
    this.#scan.isPunct(index, bracket) || this.#scan.isPunct(index, ",");

  #literalKeys(open: number): Set<string> | undefined {
    const scanned = this.#scan;
    const close = scanned.closingParens[open] ?? -1;
    if (close === open + 1) return new Set();
    const isObject = close >= 0 && scanned.isPunct(open + 1, "{") && scanned.closingBraces[open + 1] === close - 1;
    if (!isObject) return undefined;
    const keys = new Set<string>();
    let depth = 0;
    let isKeyNext = true;
    for (let index = open + 2; index < close - 1; index++) {
      if (depth === 0 && isKeyNext) {
        const key = this.#keyAt(index, close - 1);
        if (key === undefined) return undefined;
        keys.add(key);
        isKeyNext = false;
        continue;
      }
      const { kind, text } = this.#tokens[index] ?? { kind: "word", text: "" };
      if (kind === "punct" && OPENING.includes(text)) depth++;
      if (kind === "punct" && CLOSING.includes(text)) depth--;
      if (depth === 0 && scanned.isPunct(index, ",")) isKeyNext = true;
    }
    return keys;
  }

  #keyAt(index: number, end: number): string | undefined {
    const scanned = this.#scan;
    if (scanned.isPunct(index + 1, ":")) return scanned.nameAt(index);
    return scanned.isPunct(index + 1, ",") || index + 1 === end ? scanned.wordAt(index) : undefined;
  }
}
