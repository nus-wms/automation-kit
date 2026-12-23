// Reads code as WMS does when it checks a save, to the letter: a regular expression is not known to it, for one, so a
// quote inside one opens a string. `run/tokens.ts` reads as the engine does and is for the run; to join the two would
// make the check accept what WMS refuses, or refuse what it accepts.

/** `word` is a name, a keyword or a number; `template` is a template with an interpolation in it. */
export interface Token {
  kind: "word" | "punct" | "text" | "template";
  /** The word, the character or the value of the text; empty for a `template`. */
  text: string;
  line: number;
  start: number;
  end: number;
}

type Mode =
  { template: true; token: number; value: string; interpolated: boolean } | { template: false; depth: number };

const SPACE = /[\t-\r\u001c-\u001f\p{Z}\uFEFF]/u;
const WORD = /[\p{L}\p{Nd}_$]/u;
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", "\n": "" };
const GLOBAL_OWNERS = ["globalThis", "this"];
const ARGUMENT_LENGTH = 40;

export const isSpace = (char: string): boolean => SPACE.test(char);

/** The text as WMS keeps it: with line feeds alone. */
export const normalized = (code: string): string => code.replace(/\r\n?/g, "\n");

export function scan(code: string): Scan {
  return new Scan(code, new Scanner(code).tokens());
}

/** The tokens of the code with the questions the readers ask; an index outside them answers as no token. */
export class Scan {
  readonly closingParens: number[];
  readonly closingBraces: number[];

  constructor(
    readonly code: string,
    readonly tokens: Token[],
  ) {
    this.closingParens = this.closingOf("(", ")");
    this.closingBraces = this.closingOf("{", "}");
  }

  /** The line of a token that is there. */
  line = (index: number): number => this.tokens[index]?.line ?? 0;

  isPunct(index: number, char: string): boolean {
    const token = this.tokens[index];
    return token?.kind === "punct" && token.text === char;
  }

  wordAt = (index: number): string | undefined => this.textAt(index, "word");

  /** The value of a text in quotes, or of a template without an interpolation. */
  valueAt = (index: number): string | undefined => this.textAt(index, "text");

  nameAt = (index: number): string | undefined => this.wordAt(index) ?? this.valueAt(index);

  isMemberDot = (index: number): boolean => this.isPunct(index, ".") && !this.isPunct(index - 1, ".");

  isWmsAt(index: number): boolean {
    if (this.wordAt(index) !== "wms") return false;
    if (!this.isMemberDot(index - 1)) return true;
    return this.isGlobalOwner(index - 2) && !this.isMemberDot(index - 3);
  }

  isGlobalOwner = (index: number): boolean => GLOBAL_OWNERS.includes(this.wordAt(index) ?? "");

  isObjectKey = (index: number): boolean =>
    this.isPunct(index + 1, ":") && (this.isPunct(index - 1, "{") || this.isPunct(index - 1, ","));

  isAssignmentAfter = (close: number): boolean =>
    close >= 0 && this.isPunct(close + 1, "=") && !this.isPunct(close + 2, "=") && !this.isPunct(close + 2, ">");

  isArrow = (index: number): boolean => this.isPunct(index, "=") && this.isPunct(index + 1, ">");

  /** The start of what stands between the parenthesis at `open` and its pair. */
  argumentOf(open: number): string {
    const close = this.closing(this.closingParens, open);
    const to = close < 0 ? this.code.length : (this.tokens[close]?.start ?? this.code.length);
    let start = this.tokens[open]?.end ?? to;
    while (start < to && isSpace(this.code.charAt(start))) start++;
    return this.code.slice(start, Math.min(to, start + ARGUMENT_LENGTH)).trimEnd();
  }

  /** The pair of the bracket at `open`; -1 when it has none. */
  closing = (pairs: number[], open: number): number => pairs[open] ?? -1;

  private textAt(index: number, kind: Token["kind"]): string | undefined {
    const token = this.tokens[index];
    return token?.kind === kind ? token.text : undefined;
  }

  private closingOf(opening: string, closing: string): number[] {
    const pairs = this.tokens.map(() => -1);
    const open: number[] = [];
    this.tokens.forEach((_, index) => {
      if (this.isPunct(index, opening)) open.push(index);
      const opener = this.isPunct(index, closing) ? open.pop() : undefined;
      if (opener !== undefined) pairs[opener] = index;
    });
    return pairs;
  }
}

class Scanner {
  readonly #code: string;
  readonly #tokens: Token[] = [];
  readonly #modes: Mode[] = [];
  #pos = 0;
  #line = 1;

  constructor(code: string) {
    this.#code = code;
  }

  tokens(): Token[] {
    while (this.#pos < this.#code.length) {
      const mode = this.#modes.at(-1);
      if (mode?.template) this.#template(mode);
      else this.#any(mode);
    }
    return this.#tokens;
  }

  #any(interpolation: { depth: number } | undefined): void {
    const char = this.#code.charAt(this.#pos);
    if (char === "\n") this.#newLine();
    else if (isSpace(char)) this.#pos++;
    else if (this.#at("//")) this.#lineComment();
    else if (this.#at("/*")) this.#blockComment();
    else if (char === "'" || char === '"') this.#quoted(char);
    else if (char === "`") this.#openTemplate();
    else if (WORD.test(char)) this.#word();
    else if (char === "}" && interpolation?.depth === 0) {
      this.#pos++;
      this.#modes.pop();
    } else {
      if (interpolation && char === "{") interpolation.depth++;
      if (interpolation && char === "}") interpolation.depth--;
      this.#add("punct", char, this.#pos, this.#line, ++this.#pos);
    }
  }

  #at = (text: string): boolean => this.#code.startsWith(text, this.#pos);

  #newLine(): void {
    this.#line++;
    this.#pos++;
  }

  #lineComment(): void {
    while (this.#pos < this.#code.length && !this.#at("\n")) this.#pos++;
  }

  #blockComment(): void {
    this.#pos += 2;
    while (this.#pos < this.#code.length && !this.#at("*/")) {
      if (this.#at("\n")) this.#line++;
      this.#pos++;
    }
    this.#pos = Math.min(this.#pos + 2, this.#code.length);
  }

  #quoted(quote: string): void {
    const start = this.#pos;
    const line = this.#line;
    let value = "";
    this.#pos++;
    while (this.#pos < this.#code.length && !this.#at(quote) && !this.#at("\n")) {
      value += this.#at("\\") ? this.#escape() : this.#code.charAt(this.#pos++);
    }
    if (this.#at(quote)) this.#pos++;
    this.#add("text", value, start, line, this.#pos);
  }

  #escape(): string {
    this.#pos++;
    if (this.#pos >= this.#code.length) return "";
    const escaped = this.#code.charAt(this.#pos++);
    if (escaped === "\n") this.#line++;
    return ESCAPES[escaped] ?? escaped;
  }

  #openTemplate(): void {
    this.#modes.push({ template: true, token: this.#tokens.length, value: "", interpolated: false });
    this.#add("text", "", this.#pos, this.#line, this.#pos);
    this.#pos++;
  }

  #template(mode: Mode & { template: true }): void {
    const token = this.#tokens[mode.token];
    if (this.#at("`")) {
      this.#pos++;
      this.#modes.pop();
      if (token && !mode.interpolated) Object.assign(token, { text: mode.value, end: this.#pos });
    } else if (this.#at("\\")) {
      mode.value += this.#escape();
    } else if (this.#at("${")) {
      if (token) token.kind = "template";
      mode.interpolated = true;
      this.#pos += 2;
      this.#modes.push({ template: false, depth: 0 });
    } else {
      if (this.#at("\n")) this.#line++;
      mode.value += this.#code.charAt(this.#pos++);
    }
  }

  #word(): void {
    const start = this.#pos;
    while (WORD.test(this.#code.charAt(this.#pos))) this.#pos++;
    this.#add("word", this.#code.slice(start, this.#pos), start, this.#line, this.#pos);
  }

  #add(kind: Token["kind"], text: string, start: number, line: number, end: number): void {
    this.#tokens.push({ kind, text, line, start, end });
  }
}
