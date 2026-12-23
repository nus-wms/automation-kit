/** One token of JavaScript code; comments and spaces are none. */
export interface Token {
  /** The text of a word or of a mark; empty for a string, a number, a regular expression and a piece of a template. */
  text: string;
  at: number;
  end: number;
  /** Whether a value may come after it, so that a slash there opens a regular expression and does not divide. */
  opensValue: boolean;
}

const SKIPPED = /(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/y;
const VALUE = /"(?:[^"\\\n]|\\(?:\r\n|[\s\S]))*"|'(?:[^'\\\n]|\\(?:\r\n|[\s\S]))*'|\.?\d[\w.]*/y;
const REGEXP = /\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*/y;
const WORD = /[#\p{L}\p{Nl}_$][\p{L}\p{Nl}\p{M}\p{Nd}\p{Pc}$\u200c\u200d]*/uy;
const MARK = /\.{3}|\?\.|\+\+|--|[\s\S]/y;
/** The text of a template up to its end or its next `${`. */
const TEMPLATE = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*(?:`|\$\{|$)/y;

/** Words whose brackets a statement follows. */
const HEADS = new Set(["if", "while", "for", "with"]);

/** Words after which a slash opens a regular expression, as after most marks. */
const OPERATORS = new Set(
  ["return", "typeof", "case", "in", "of", "do", "else", "void", "delete", "throw", "new", "await", "yield"].concat(
    "instanceof",
  ),
);

export function tokensOf(code: string): Token[] {
  const tokens: Token[] = [];
  /** The open braces; true for one of a template, whose text goes on after it. */
  const braces: boolean[] = [];
  /** The open round brackets; true for one a statement follows. */
  const brackets: boolean[] = [];
  let at = 0;
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(code)?.[0];
    if (found !== undefined) at += found.length;
    return found;
  };
  /** Takes the text of a template; whether a value of the template follows it. */
  const template = (): boolean => {
    const opens = take(TEMPLATE)?.endsWith("${") === true;
    if (opens) braces.push(true);
    return opens;
  };
  while (true) {
    take(SKIPPED);
    if (at >= code.length) return tokens;
    const start = at;
    const before = tokens.at(-1);
    const value = take(VALUE) ?? (!before || before.opensValue ? take(REGEXP) : undefined);
    const text = value === undefined ? (take(WORD) ?? take(MARK) ?? "") : "";
    const push = (text: string, opensValue: boolean) => tokens.push({ text, at: start, end: at, opensValue });
    if (value !== undefined) push("", false);
    else if (text === "`" || (text === "}" && braces.pop() === true)) push("", template());
    else if (text === ")") push(text, brackets.pop() === true);
    else if (["]", "}", "++", "--"].includes(text)) push(text, false);
    else {
      if (text === "{") braces.push(false);
      if (text === "(") brackets.push(isHead(tokens));
      push(text, !/^[#\p{L}\p{Nl}_$]/u.test(text) || (OPERATORS.has(text) && !isProperty(tokens, tokens.length)));
    }
  }
}

/** Whether the tokens end with the word of a statement whose brackets come next, `for await` among them. */
function isHead(tokens: Token[]): boolean {
  const last = tokens.length - 1;
  const index = tokens[last]?.text === "await" ? last - 1 : last;
  return HEADS.has(tokens[index]?.text ?? "") && !isProperty(tokens, index);
}

/** Whether the token at `index` names a property, which any word may. */
export function isProperty(tokens: Token[], index: number): boolean {
  return [".", "?."].includes(tokens[index - 1]?.text ?? "");
}
