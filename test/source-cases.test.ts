import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { extract } from "../src/check/source/extract.js";
import { judge } from "../src/check/source/judge.js";
import type { Param } from "../src/run/model.js";

const CASES = new URL("../../source-cases/", import.meta.url);

interface Case {
  about: string;
  code?: string;
  snippet?: string;
  connections: string[];
  variables: string[];
  snippets: Record<string, { params: Param[]; code: string }>;
  problems: { code: string; line?: number }[];
}

const files = readdirSync(CASES).filter((name) => name.endsWith(".json"));

test("there are source cases", () => assert.notEqual(files.length, 0));

for (const name of files) {
  test(`source case ${name}`, () => {
    const { about, code, snippet, connections, variables, snippets, problems, ...rest } = JSON.parse(
      readFileSync(new URL(name, CASES), "utf8"),
    ) as Case;
    assert.deepEqual(rest, {});
    assert.notEqual(code === undefined, snippet === undefined, "either code or snippet");
    const source = code ?? snippets[snippet ?? ""]?.code;
    assert.ok(source !== undefined);
    const found = judge(
      { code: source, file: name, ...(snippet !== undefined && { snippet }) },
      {
        connections: new Set(connections),
        variables: new Set(variables),
        snippets: new Map(
          Object.entries(snippets).map(([key, { params, code }]) => [key, { params, extraction: extract(code) }]),
        ),
        path: () => ({ ok: true }),
      },
    );
    assert.deepEqual(
      found.problems.map(({ code, line }) => ({ code, ...(line !== undefined && { line }) })),
      problems,
      about,
    );
    for (const { message } of found.problems) assert.match(message, /^\S.+/);
  });
}
