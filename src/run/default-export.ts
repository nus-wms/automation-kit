import { isProperty, type Token, tokensOf } from "./tokens.js";

/** The variable of the wrapper that receives what the code exports. */
export const EXPORTED = "__wmsMain";
/** The name a function declared without one gets; as long as the word `function`. */
const UNNAMED = "__wmsRun";

const LINE_BREAK = /[\n\r\u2028\u2029]/;

/** Code whose `export default` is turned into code a function may hold, every line and column kept. */
export interface DefaultExport {
  code: string;
  /** What gives the wrapper the exported function once the code has run; empty when the code does it itself. */
  assign: string;
}

/** The code's `export default` at its top level; undefined for code that has none, which returns outside a function. */
export function readDefaultExport(code: string): DefaultExport | undefined {
  if (!code.includes("export")) return undefined;
  const tokens = tokensOf(code);
  const index = exportIn(code, tokens);
  const start = tokens[index]?.at;
  const word = tokens[index + 1];
  if (start === undefined || !word) return undefined;
  const end = word.at + word.text.length;
  // A line break or a comment between the two words stays as it is, and the engine refuses it.
  if (!/^export[^\S\n\r\u2028\u2029]+default$/.test(code.slice(start, end))) return undefined;
  const width = end - start;
  const replaced = (...edits: [at: number, text: string][]) => {
    let changed = "";
    let from = 0;
    for (const [at, text] of edits) {
      changed += code.slice(from, at) + text;
      from = at + text.length;
    }
    return changed + code.slice(from);
  };

  const isAsync = isAsyncFunction(code, tokens, index + 2);
  const keyword = tokens[index + (isAsync ? 3 : 2)];
  if (keyword?.text !== "function") return { code: replaced([start, `${EXPORTED} =`.padStart(width)]), assign: "" };
  const name = tokens[index + (isAsync ? 4 : 3)]?.text ?? "";
  if (name === "*") return undefined;
  if (name !== "(") return { code: replaced([start, " ".repeat(width)]), assign: `${EXPORTED} = ${name};` };
  const opening: [number, string] = [start, (isAsync ? "async function" : "function").padEnd(width)];
  const words: [number, string][] = isAsync ? [[tokens[index + 2]?.at ?? 0, " ".repeat("async".length)]] : [];
  return { code: replaced(opening, ...words, [keyword.at, UNNAMED]), assign: `${EXPORTED} = ${UNNAMED};` };
}

/** Where a statement `export default` stands outside any brackets, or -1. */
function exportIn(code: string, tokens: Token[]): number {
  let depth = 0;
  return tokens.findIndex(({ text }, index) => {
    if (["(", "[", "{"].includes(text)) depth++;
    if ([")", "]", "}"].includes(text)) depth--;
    const isExport = text === "export" && tokens[index + 1]?.text === "default";
    return depth === 0 && isExport && opensStatement(code, tokens, index);
  });
}

/** A property may be named `export` too, and a regular expression taken for a division may hold the words. */
function opensStatement(code: string, tokens: Token[], index: number): boolean {
  const [before, token] = [tokens[index - 1], tokens[index]];
  if (!before || !token) return true;
  if (isProperty(tokens, index)) return false;
  return [";", "}"].includes(before.text) || LINE_BREAK.test(code.slice(before.end, token.at));
}

function isAsyncFunction(code: string, tokens: Token[], index: number): boolean {
  const [word, next] = [tokens[index], tokens[index + 1]];
  return word?.text === "async" && next?.text === "function" && !LINE_BREAK.test(code.slice(word.at, next.at));
}
