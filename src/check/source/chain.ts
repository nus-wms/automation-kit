import type { Extraction, ReferenceKind } from "./extract.js";
import type { SourceProblem } from "./judge.js";

const MAX_SNIPPETS = 20;
const MAX_DEPTH = 5;
const MAX_CONNECTIONS = 20;
const MAX_VARIABLES = 50;

/** One source by the names it uses; a snippet it calls more than once is there at its first call. */
interface Node {
  calls: { snippet: string; line: number }[];
  connections: Set<string>;
  variables: Set<string>;
}

const nodes = new WeakMap<Extraction, Node>();

function nodeOf(extraction: Extraction): Node {
  const known = nodes.get(extraction);
  if (known) return known;
  const of = (wanted: ReferenceKind) => extraction.references.filter(({ kind }) => kind === wanted);
  const calls = new Map<string, number>();
  for (const { name, line } of of("snippet")) if (!calls.has(name)) calls.set(name, line);
  const node: Node = {
    calls: [...calls].map(([snippet, line]) => ({ snippet, line })),
    connections: new Set(of("connection").map(({ name }) => name)),
    variables: new Set(of("variable").map(({ name }) => name)),
  };
  nodes.set(extraction, node);
  return node;
}

/** What is wrong with the shared snippets `source` reaches; `own` is its code when it is one of the `snippets`. */
export function chainProblems(
  source: Extraction,
  own: string | undefined,
  snippets: Map<string, { extraction: Extraction }>,
): SourceProblem[] {
  const root = nodeOf(source);
  const find = (snippet: string): Node | undefined => {
    const found = snippets.get(snippet);
    return found && nodeOf(found.extraction);
  };
  const { throughRoot, isFound } = cycles(root, own, find);
  // Along a circle a chain has no depth.
  const deep = isFound ? undefined : tooDeep(root, own, find);
  const reached = reachedFrom(root, own, find);
  const count = reached.length + (own === undefined ? 0 : 1);
  const connections = [root, ...reached].reduce((all, node) => all.union(node.connections), new Set<string>()).size;
  const variables = [root, ...reached].reduce((all, node) => all.union(node.variables), new Set<string>()).size;
  const problems: SourceProblem[] = [];
  if (throughRoot) {
    const message = `The calls go round in a circle: ${throughRoot.path.join(" → ")}. Shared snippets call each other one way only`;
    problems.push({ code: "Cycle", line: throughRoot.line, message });
  }
  if (deep) {
    const message = `The chain of calls is ${deep.path.length} deep, and a run goes up to ${MAX_DEPTH}: ${deep.path.join(" → ")}`;
    problems.push({ code: "TooDeepChain", line: deep.line, message });
  }
  const limit = (code: string, what: string, found: number, max: number): void => {
    const message = `With its shared snippets the code reaches ${found} ${what}, and a run takes at most ${max}`;
    if (found > max) problems.push({ code, message });
  };
  limit("TooManySnippets", "snippets", count, MAX_SNIPPETS);
  limit("TooManyConnections", "connections", connections, MAX_CONNECTIONS);
  limit("TooManyVariables", "variables", variables, MAX_VARIABLES);
  return problems;
}

/** The snippets a calculation calls whose chain reaches a connection, with the first such chain: it runs without any. */
export function connectionReaches(
  source: Extraction,
  snippets: Map<string, { extraction: Extraction }>,
): SourceProblem[] {
  const find = (snippet: string): Node | undefined => {
    const found = snippets.get(snippet);
    return found && nodeOf(found.extraction);
  };
  const reach = (snippet: string, seen: Set<string>): { path: string[]; connection: string } | undefined => {
    const node = seen.has(snippet) ? undefined : find(snippet);
    if (!node) return undefined;
    seen.add(snippet);
    const [connection] = [...node.connections].sort();
    if (connection !== undefined) return { path: [snippet], connection };
    const further = first(node.calls, (call) => reach(call.snippet, seen));
    return further && { ...further, path: [snippet, ...further.path] };
  };
  return nodeOf(source).calls.flatMap(({ snippet, line }) => {
    const found = reach(snippet, new Set());
    if (!found) return [];
    const message = `The calculation of a layout reaches no connection, and ${found.path.join(" → ")} calls "${found.connection}"`;
    return [{ code: "SnippetReachesConnection", line, message }];
  });
}

type Find = (snippet: string) => Node | undefined;

/** The snippets of the chains, no further than one level past the deepest a run goes. */
function reachedFrom(root: Node, own: string | undefined, find: Find): Node[] {
  const seen = new Set(own === undefined ? [] : [own]);
  const reached: Node[] = [];
  let level = [root];
  for (let depth = own === undefined ? 1 : 2; level.length > 0 && depth <= MAX_DEPTH + 1; depth++) {
    const next: Node[] = [];
    for (const { snippet } of level.flatMap(({ calls }) => calls)) {
      const node = seen.has(snippet) ? undefined : find(snippet);
      seen.add(snippet);
      if (node) next.push(node);
    }
    reached.push(...next);
    level = next;
  }
  return reached;
}

interface Way {
  line: number;
  path: string[];
}

/** Depth first, each snippet once: a call to one that is still open closes a circle. */
function cycles(root: Node, own: string | undefined, find: Find): { throughRoot?: Way; isFound: boolean } {
  const open = new Set(own === undefined ? [] : [own]);
  const closed = new Set<string>();
  const path: string[] = [];
  let throughRoot: Way | undefined;
  let isFound = false;
  const visit = (snippet: string, line: number): void => {
    if (throughRoot || closed.has(snippet)) return;
    if (open.has(snippet)) {
      isFound = true;
      if (snippet === own) throughRoot = { line, path: [own, ...path, own] };
      return;
    }
    const node = find(snippet);
    if (!node) return;
    open.add(snippet);
    path.push(snippet);
    for (const call of node.calls) visit(call.snippet, line);
    path.pop();
    open.delete(snippet);
    closed.add(snippet);
  };
  for (const { snippet, line } of root.calls) visit(snippet, line);
  return { ...(throughRoot && { throughRoot }), isFound };
}

/** The first chain past the deepest one, each snippet once a level: a second way to a level leads no deeper. */
function tooDeep(root: Node, own: string | undefined, find: Find): Way | undefined {
  const seen = new Set<string>();
  const visit = (snippet: string, line: number, before: string[]): Way | undefined => {
    const node = find(snippet);
    const path = [...before, snippet];
    const place = `${path.length} ${snippet}`;
    if (!node || seen.has(place)) return undefined;
    if (path.length > MAX_DEPTH) return { line, path };
    seen.add(place);
    return first(node.calls, (call) => visit(call.snippet, line, path));
  };
  return first(root.calls, ({ snippet, line }) => visit(snippet, line, own === undefined ? [] : [own]));
}

function first<T, R>(items: T[], find: (item: T) => R | undefined): R | undefined {
  for (const item of items) {
    const found = find(item);
    if (found !== undefined) return found;
  }
  return undefined;
}
