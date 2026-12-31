import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { extract } from "../src/check/source/extract.js";
import { type Code, judge } from "../src/check/source/judge.js";
import type { PrintScope } from "../src/check/source/print.js";
import type { Param } from "../src/run/model.js";

const CASES = new URL("../../source-cases/", import.meta.url);

interface Case {
  about: string;
  code?: string;
  snippet?: string;
  form?: string;
  calculation?: string;
  lists?: string[];
  computed?: { header: string[]; pages: string[]; rows: Record<string, string[]> };
  connections: string[];
  variables: string[];
  snippets: Record<string, { params: Param[]; code: string }>;
  problems: { code: string; line?: number }[];
}

const files = readdirSync(CASES).filter((name) => name.endsWith(".json"));

test("there are source cases", () => assert.notEqual(files.length, 0));

const right = () => ({ ok: true }) as const;

/** The code of the case as what it is; a key that does not go with it fails the case. */
function codeOf(
  file: string,
  judged: Omit<Case, "about" | "connections" | "variables" | "snippets" | "problems">,
  snippets: Case["snippets"],
): Code {
  const { code, snippet, form, calculation, lists, computed, ...unknown } = judged;
  assert.deepEqual(unknown, {});
  const kinds = { code, snippet, form, calculation };
  assert.equal(
    Object.values(kinds).filter((kind) => kind !== undefined).length,
    1,
    "one of code, snippet, form, calculation",
  );
  assert.equal(lists !== undefined, form !== undefined || calculation !== undefined, "lists go with print data");
  assert.equal(computed !== undefined, calculation !== undefined, "computed goes with a calculation");
  if (code !== undefined) return { kind: "subscription", code, file, path: right };
  const scope: PrintScope = { path: right, lists: new Set(lists), row: right };
  if (form !== undefined) return { kind: "form", code: form, file, scope };
  if (calculation === undefined || !computed) {
    const source = snippets[snippet ?? ""]?.code;
    assert.ok(snippet !== undefined && source !== undefined);
    return { kind: "snippet", snippet, code: source, file };
  }
  const { header, pages, rows } = computed;
  const names = {
    header: new Set(header),
    pages: new Set(pages),
    rows: new Map(Object.entries(rows).map(([list, fields]) => [list, new Set(fields)])),
  };
  return { kind: "calculation", code: calculation, file, scope, computed: names };
}

for (const name of files) {
  test(`source case ${name}`, () => {
    const read = JSON.parse(readFileSync(new URL(name, CASES), "utf8")) as Case;
    const { about, connections, variables, snippets, problems, ...judged } = read;
    const found = judge(codeOf(name, judged, snippets), {
      connections: new Set(connections),
      variables: new Set(variables),
      snippets: new Map(
        Object.entries(snippets).map(([key, { params, code }]) => [key, { params, extraction: extract(code) }]),
      ),
    });
    assert.deepEqual(
      found.problems.map(({ code, line }) => ({ code, ...(line !== undefined && { line }) })),
      problems,
      about,
    );
    for (const { message } of found.problems) assert.match(message, /^\S.+/);
  });
}
