/** The global function a call of `import()` becomes: Node answers such a call only after the run. */
export const RUN_TIME_IMPORT = "__wmsImport";

interface Token {
  /** The text of a word or of a mark; empty for a string, a number, a regular expression and a piece of a template. */
  text: string;
  at: number;
}

const SKIPPED = /(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)+/y;
const VALUE = /"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*'|\.?\d[\w.]*/y;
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

/** The code with its calls of `import()` turned into calls of a global function, in the same places. */
export function withoutRunTimeImports(code: string): string {
  if (!code.includes("import")) return code;
  const tokens = tokensOf(code);
  let changed = "";
  let from = 0;
  tokens.forEach(({ text, at }, index) => {
    if (text !== "import" || !isCall(tokens, index)) return;
    changed += code.slice(from, at) + RUN_TIME_IMPORT;
    from = at + text.length;
  });
  return changed + code.slice(from);
}

/** Whether the word at `index` calls import(): it is no property, takes something, and no body follows as in a method. */
function isCall(tokens: Token[], index: number): boolean {
  const before = tokens[index - 1]?.text;
  if (before === "." || before === "?." || tokens[index + 1]?.text !== "(") return false;
  if (tokens[index + 2]?.text === ")") return false;
  let depth = 0;
  for (let at = index + 1; at < tokens.length; at++) {
    const text = tokens[at]?.text;
    if (text === "(") depth++;
    if (text === ")" && --depth === 0) return tokens[at + 1]?.text !== "{";
  }
  return true;
}

function tokensOf(code: string): Token[] {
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
    tokens.push({ text: text === "`" ? "" : text, at: start });
    if (text === "`") template();
    else if (text === "{") braces.push(false);
    else if (text === "}" && braces.pop()) template();
  }
}

/** Whether a value may come after the token, so that a slash there opens a regular expression and does not divide. */
function opensValue(token: Token | undefined): boolean {
  if (!token) return true;
  if (/^[#\p{L}_$]/u.test(token.text)) return OPERATORS.has(token.text);
  return !["", ")", "]", "}", "++", "--"].includes(token.text);
}
