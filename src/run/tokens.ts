/** One token of JavaScript code; comments and spaces are none. */
export interface Token {
  /** The text of a word or of a mark; empty for a string, a number, a regular expression and a piece of a template. */
  text: string;
  at: number;
}

const SKIPPED = /(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/y;
const VALUE = /"(?:[^"\\\n]|\\(?:\r\n|[\s\S]))*"|'(?:[^'\\\n]|\\(?:\r\n|[\s\S]))*'|\.?\d[\w.]*/y;
const REGEXP = /\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/\w*/y;
const WORD = /[#\p{L}_$][\p{L}\p{Nd}_$]*/uy;
const MARK = /\.{3}|\?\.|\+\+|--|[\s\S]/y;
/** The text of a template up to its end or its next `${`. */
const TEMPLATE = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*(?:`|\$\{|$)/y;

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
  let at = 0;
  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(code)?.[0];
    if (found !== undefined) at += found.length;
    return found;
  };
  const template = () => {
    if (take(TEMPLATE)?.endsWith("${")) braces.push(true);
  };
  while (true) {
    take(SKIPPED);
    if (at >= code.length) return tokens;
    const start = at;
    const value = take(VALUE) ?? (opensValue(tokens.at(-1)) ? take(REGEXP) : undefined);
    const text = value === undefined ? (take(WORD) ?? take(MARK) ?? "") : "";
    const inTemplate = text === "`" || (text === "}" && braces.pop() === true);
    tokens.push({ text: inTemplate ? "" : text, at: start });
    if (inTemplate) template();
    else if (text === "{") braces.push(false);
  }
}

/** Whether a value may come after the token, so that a slash there opens a regular expression and does not divide. */
function opensValue(token: Token | undefined): boolean {
  if (!token) return true;
  if (/^[#\p{L}_$]/u.test(token.text)) return OPERATORS.has(token.text);
  return !["", ")", "]", "}", "++", "--"].includes(token.text);
}
