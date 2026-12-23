import type { Scan } from "./scan.js";

/** The line of the parameters of the function the code exports by default; nothing when it has none. */
export function parametersLine(scan: Scan): number | undefined {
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

function ofFunction(scan: Scan, keyword: number): number | undefined {
  const open = scan.wordAt(keyword + 1) === undefined ? keyword + 1 : keyword + 2;
  return scan.isPunct(open, "(") && !scan.isPunct(open + 1, ")") ? scan.line(open) : undefined;
}

function ofArrow(scan: Scan, first: number): number | undefined {
  const isList = scan.isPunct(first, "(");
  if (!isList && scan.wordAt(first) === undefined) return undefined;
  const arrow = isList ? scan.closing(scan.closingParens, first) + 1 : first + 1;
  if (arrow === 0 || !scan.isArrow(arrow)) return undefined;
  return isList && scan.isPunct(first + 1, ")") ? undefined : scan.line(first);
}
