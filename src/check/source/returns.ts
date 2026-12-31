import type { Exported } from "./exported.js";
import type { Scan } from "./scan.js";

/** What a value written in the code holds, as far as its text tells for certain; nothing when it does not tell. */
export type Shape = ObjectShape | { elements: Shape[] } | undefined;

/** The keys of an object that can be read, with the line of each. */
export interface ObjectShape {
  entries: { line: number; key: string; value: Shape }[];
}

const OPENING = ["(", "[", "{"];
const CLOSING = [")", "]", "}"];
/** The words whose `( … ) {` opens a block of the same function; any other `) {` opens the body of a function. */
const BLOCK_OWNERS = ["if", "for", "while", "switch", "with"];
/** The words after which a `/` opens a regular expression instead of dividing. */
const EXPRESSION_WORDS = [
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
].concat("do", "else", "yield", "await");

/**
 * The objects the code returns: from its exported function, or from the code itself when it exports none. A key that is
 * missed fails the run in WMS, and one misread would refuse right code, so only what is certain is read.
 */
export function readReturns(scan: Scan, exported: Exported | undefined): ObjectShape[] {
  const reader = new ReturnReader(scan, exported);
  return reader.read();
}

class ReturnReader {
  readonly #scan: Scan;
  readonly #exported: Exported | undefined;
  /** For each bracket its pair, and for each token the bracket it stands in; -1 for none. */
  readonly #pairs: number[];
  readonly #parents: number[];
  readonly #isBalanced: boolean;

  constructor(scan: Scan, exported: Exported | undefined) {
    this.#scan = scan;
    this.#exported = exported;
    this.#pairs = scan.tokens.map(() => -1);
    this.#parents = scan.tokens.map(() => -1);
    this.#isBalanced = this.#pair();
  }

  read(): ObjectShape[] {
    const { tokens } = this.#scan;
    // The scan knows no regular expression: one may hold a bracket that shifts all that follows.
    if (!this.#isBalanced || tokens.some((_, index) => this.#mayOpenRegexp(index))) return [];
    const value = this.#exported?.value;
    if (value !== undefined) return [this.#objectAt(value)];
    return tokens.flatMap((_, index) => (this.#isOwnReturn(index) ? this.#returnedAt(index) : []));
  }

  #pair(): boolean {
    const open: number[] = [];
    let isMatched = true;
    this.#scan.tokens.forEach(({ kind, text }, index) => {
      this.#parents[index] = open.at(-1) ?? -1;
      if (kind !== "punct") return;
      if (OPENING.includes(text)) open.push(index);
      const opener = OPENING[CLOSING.indexOf(text)];
      if (opener === undefined) return;
      const top = open.pop() ?? -1;
      if (!this.#scan.isPunct(top, opener)) isMatched = false;
      else {
        this.#pairs[top] = index;
        this.#pairs[index] = top;
      }
    });
    return isMatched && open.length === 0;
  }

  #pairOf = (index: number): number => this.#pairs[index] ?? -1;

  #mayOpenRegexp(index: number): boolean {
    const scan = this.#scan;
    if (scan.isPunct(index, "\\")) return true;
    if (!scan.isPunct(index, "/")) return false;
    const before = scan.tokens[index - 1];
    if (!before) return true;
    if (before.kind === "word") return EXPRESSION_WORDS.includes(before.text);
    return before.kind === "punct" && before.text !== ")" && before.text !== "]";
  }

  #isOwnReturn(index: number): boolean {
    const scan = this.#scan;
    if (scan.wordAt(index) !== "return" || scan.isMemberDot(index - 1) || scan.isPunct(index + 1, ":")) return false;
    const around = this.#functionAround(index);
    return this.#exported ? around !== undefined && around === this.#exported.body : around === undefined;
  }

  /** The brace of the innermost function around the token. */
  #functionAround(index: number): number | undefined {
    for (let group = this.#parents[index] ?? -1; group >= 0; group = this.#parents[group] ?? -1) {
      if (this.#scan.isPunct(group, "{") && this.#isFunctionBody(group)) return group;
    }
    return undefined;
  }

  #isFunctionBody(open: number): boolean {
    const scan = this.#scan;
    if (scan.isArrow(open - 2)) return true;
    if (!scan.isPunct(open - 1, ")")) return false;
    const owner = this.#pairOf(open - 1) - 1;
    const word = scan.wordAt(owner) ?? "";
    const isForAwait = word === "await" && scan.wordAt(owner - 1) === "for";
    // A method may be named catch as well.
    const isCatch =
      word === "catch" && scan.isPunct(owner - 1, "}") && scan.wordAt(this.#pairOf(owner - 1) - 1) === "try";
    return !BLOCK_OWNERS.includes(word) && !isForAwait && !isCatch;
  }

  /** The object has to start on the line of the return, as a line break ends the statement, and to end it. */
  #returnedAt(index: number): ObjectShape[] {
    const scan = this.#scan;
    const open = index + 1;
    if (!scan.isPunct(open, "{") || scan.line(open) !== scan.line(index)) return [];
    const close = this.#pairOf(open);
    const after = scan.tokens[close + 1];
    const isEnd =
      !after ||
      scan.isPunct(close + 1, ";") ||
      scan.isPunct(close + 1, "}") ||
      (after.kind === "word" && after.line > scan.line(close));
    return isEnd ? [this.#objectAt(open)] : [];
  }

  #objectAt(open: number): ObjectShape {
    const entries = this.#segments(open).flatMap(([from, to]) => {
      const key = this.#scan.nameAt(from);
      const line = this.#scan.line(from);
      if (key === undefined) return [];
      if (this.#scan.isPunct(from + 1, ":")) return [{ line, key, value: this.#shapeAt(from + 2, to) }];
      const isShorthand = to === from + 1 && this.#scan.wordAt(from) !== undefined;
      return isShorthand ? [{ line, key, value: undefined }] : [];
    });
    return { entries };
  }

  /** What stands from `from` up to `to`, which is not of it. */
  #shapeAt(from: number, to: number): Shape {
    if (from >= to) return undefined;
    const isWhole = this.#pairOf(from) === to - 1;
    if (isWhole && this.#scan.isPunct(from, "{")) return this.#objectAt(from);
    if (isWhole && this.#scan.isPunct(from, "[")) {
      return { elements: this.#segments(from).map(([start, end]) => this.#elementAt(start, end)) };
    }
    return this.#mappedAt(from, to);
  }

  #elementAt(from: number, to: number): Shape {
    return this.#scan.isPunct(from, "{") && this.#pairOf(from) === to - 1 ? this.#objectAt(from) : undefined;
  }

  /** `rows.map((row) => ({ … }))`: a list whose every element is such an object. */
  #mappedAt(from: number, to: number): Shape {
    const scan = this.#scan;
    const last = to - 1;
    if (!scan.isPunct(last, ")")) return undefined;
    const call = this.#pairOf(last);
    if (call <= from + 1 || scan.wordAt(call - 1) !== "map" || !scan.isMemberDot(call - 2)) return undefined;
    const first = call + 1;
    const isList = scan.isPunct(first, "(");
    if (!isList && scan.wordAt(first) === undefined) return undefined;
    const arrow = (isList ? this.#pairOf(first) : first) + 1;
    if (arrow >= last || !scan.isArrow(arrow)) return undefined;
    const body = arrow + 2;
    const end = this.#pairOf(body);
    const isObject =
      scan.isPunct(body, "(") && end === last - 1 && scan.isPunct(body + 1, "{") && this.#pairOf(body + 1) === end - 1;
    return isObject ? { elements: [this.#objectAt(body + 1)] } : undefined;
  }

  /** What the commas of the bracket at `open` part, each from its first token up to the one after its last. */
  #segments(open: number): [number, number][] {
    const end = this.#pairOf(open);
    const found: [number, number][] = [];
    let start = open + 1;
    for (let index = start; index < end; index++) {
      if (this.#scan.isPunct(index, ",")) {
        found.push([start, index]);
        start = index + 1;
      } else index = Math.max(index, this.#pairOf(index));
    }
    found.push([start, end]);
    return found.filter(([from, to]) => from < to);
  }
}
