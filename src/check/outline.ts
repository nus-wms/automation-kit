/** Where the parts of a descriptor stand, which `JSON.parse` does not tell. */
export interface Outline {
  /** The line of each key and list element by its path, such as `params[1].type`; the whole object is at "". */
  lines: Map<string, number>;
  /** The paths of the keys written twice in one object; the parser keeps the last value of one. */
  repeated: Set<string>;
  /** The value of each key of the whole object as it is written, when it is a number or a word. */
  literals: Map<string, string>;
  /** The line where the text stops being JSON. */
  brokenAt?: number;
}

const SPACE = /[ \t\r\n]*/y;
const PUNCTUATION = /[{}[\],:]/y;
const TEXT = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
const LITERAL = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
const PARAMS = "params";

type Expected = "value" | "value or ]" | "key" | "key or }" | ":" | ", or end" | "nothing";

/** An open object or list. A level without a prefix is one no descriptor has: its keys are not looked at. */
interface Level {
  isObject: boolean;
  prefix?: string;
  keys: Set<string>;
  key: string;
  index: number;
}

/** Of a descriptor with parameters, `withParams`, the keys of each parameter are told too. */
export function outline(text: string, withParams = false): Outline {
  const lines = new Map<string, number>();
  const repeated = new Set<string>();
  const literals = new Map<string, string>();
  const levels: Level[] = [];
  let expected = "value" as Expected;
  let line = 1;
  let at = 0;

  const take = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(text)?.[0];
    if (found !== undefined) at += found.length;
    return found;
  };
  /** Marks the place of a value and says whether the next token of the text may be one. */
  const value = (): boolean => {
    if (expected !== "value" && expected !== "value or ]") return false;
    const level = levels.at(-1);
    if (!level) lines.set("", line);
    else if (!level.isObject && level.prefix !== undefined) lines.set(`${level.prefix}[${level.index}]`, line);
    expected = level ? ", or end" : "nothing";
    return true;
  };
  const open = (isObject: boolean): boolean => {
    const prefix = prefixOf(levels, isObject, withParams);
    if (!value()) return false;
    levels.push({ isObject, ...(prefix !== undefined && { prefix }), keys: new Set(), key: "", index: 0 });
    expected = isObject ? "key or }" : "value or ]";
    return true;
  };
  const close = (isObject: boolean): boolean => {
    if (levels.at(-1)?.isObject !== isObject) return false;
    if (expected !== ", or end" && expected !== (isObject ? "key or }" : "value or ]")) return false;
    levels.pop();
    expected = levels.length === 0 ? "nothing" : ", or end";
    return true;
  };
  const punctuation = (token: string): boolean => {
    if (token === "{" || token === "[") return open(token === "{");
    if (token === "}" || token === "]") return close(token === "}");
    if (token === ":") {
      if (expected !== ":") return false;
      expected = "value";
      return true;
    }
    const level = levels.at(-1);
    if (expected !== ", or end" || !level) return false;
    level.index++;
    expected = level.isObject ? "key" : "value";
    return true;
  };
  const string = (token: string): boolean => {
    const level = levels.at(-1);
    if (!level || (expected !== "key" && expected !== "key or }")) return value();
    expected = ":";
    level.key = JSON.parse(token) as string;
    if (level.prefix === undefined) return true;
    const path = level.prefix + level.key;
    if (level.keys.has(level.key)) repeated.add(path);
    level.keys.add(level.key);
    lines.set(path, line);
    return true;
  };
  const literal = (token: string): boolean => {
    const level = levels.length === 1 ? levels[0] : undefined;
    if (level?.isObject) literals.set(level.key, token);
    return value();
  };

  for (;;) {
    line += (take(SPACE) ?? "").split("\n").length - 1;
    if (at === text.length) break;
    const mark = take(PUNCTUATION);
    const quoted = mark === undefined ? take(TEXT) : undefined;
    const word = mark === undefined && quoted === undefined ? take(LITERAL) : undefined;
    const fits =
      mark !== undefined
        ? punctuation(mark)
        : quoted !== undefined
          ? string(quoted)
          : word !== undefined && literal(word);
    if (!fits) return { lines, repeated, literals, brokenAt: line };
  }
  return { lines, repeated, literals, ...(expected !== "nothing" && { brokenAt: line }) };
}

/** What the paths inside a new level start with. A descriptor has its own keys and those of its parameters. */
function prefixOf(levels: Level[], isObject: boolean, withParams: boolean): string | undefined {
  const parent = levels.at(-1);
  if (!parent) return isObject ? "" : undefined;
  if (!withParams) return undefined;
  if (levels.length === 1 && !isObject && parent.prefix === "" && parent.key === PARAMS) return PARAMS;
  if (levels.length === 2 && isObject && parent.prefix === PARAMS) return `${PARAMS}[${parent.index}].`;
  return undefined;
}
