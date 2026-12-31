import type { Scan } from "./scan.js";

/** What the code exports by default. */
export interface Exported {
  /** The line of the function's parameters; absent when it has none. */
  parametersLine?: number;
  /** The brace that opens the body of the function. */
  body?: number;
  /** The brace of the object an arrow function gives without a body. */
  value?: number;
}

/** The `export default` of the code; nothing when it has none and returns outside a function. */
export function readExported(scan: Scan): Exported | undefined {
  const start = exportIndex(scan);
  if (start < 0) return undefined;
  const next = start + 2;
  const isAsync =
    scan.wordAt(next) === "async" &&
    (scan.wordAt(next + 1) !== undefined || scan.isPunct(next + 1, "(")) &&
    scan.line(next + 1) === scan.line(next);
  const first = isAsync ? next + 1 : next;
  return scan.wordAt(first) === "function" ? ofFunction(scan, first) : ofArrow(scan, first);
}

/** It has to open its statement: a regular expression, unknown to the scan, may hold the same words. */
function exportIndex(scan: Scan): number {
  return scan.tokens.findIndex((token, index) => {
    if (scan.wordAt(index) !== "export" || scan.wordAt(index + 1) !== "default") return false;
    const before = scan.tokens[index - 1];
    if (!before) return true;
    if (scan.isMemberDot(index - 1)) return false;
    return before.line < token.line || scan.isPunct(index - 1, ";") || scan.isPunct(index - 1, "}");
  });
}

function ofFunction(scan: Scan, keyword: number): Exported {
  const open = scan.wordAt(keyword + 1) === undefined ? keyword + 1 : keyword + 2;
  if (!scan.isPunct(open, "(")) return {};
  const body = scan.closing(scan.closingParens, open) + 1;
  return {
    ...(!scan.isPunct(open + 1, ")") && { parametersLine: scan.line(open) }),
    ...(body > 0 && scan.isPunct(body, "{") && { body }),
  };
}

function ofArrow(scan: Scan, first: number): Exported {
  const isList = scan.isPunct(first, "(");
  if (!isList && scan.wordAt(first) === undefined) return {};
  const arrow = isList ? scan.closing(scan.closingParens, first) + 1 : first + 1;
  if (arrow === 0 || !scan.isArrow(arrow)) return {};
  const given = arrow + 2;
  return {
    ...(!(isList && scan.isPunct(first + 1, ")")) && { parametersLine: scan.line(first) }),
    ...(scan.isPunct(given, "{") && { body: given }),
    ...(isWholeObject(scan, given) && { value: given + 1 }),
  };
}

/** Whether `open` opens `({ … })` that ends its statement. */
function isWholeObject(scan: Scan, open: number): boolean {
  if (!scan.isPunct(open, "(") || !scan.isPunct(open + 1, "{")) return false;
  const close = scan.closing(scan.closingParens, open);
  if (close < 0 || scan.closing(scan.closingBraces, open + 1) !== close - 1) return false;
  const after = scan.tokens[close + 1];
  return !after || scan.isPunct(close + 1, ";") || (after.kind === "word" && after.line > scan.line(close));
}
