import { type Token, tokensOf } from "./tokens.js";

/** The global function a call of `import()` becomes: Node answers such a call only after the run. */
export const RUN_TIME_IMPORT = "__wmsImport";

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
