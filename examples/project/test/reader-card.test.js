import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProject } from "@nus-wms/automation-kit";

const card = loadProject().printForm("reader-card");

const print = (changes) =>
  card.run({
    fields: { title: "Dune" },
    lists: { loans: [{ fields: { "readerId.name": "Ann" }, labels: { takenOn: "5 March" } }] },
    variables: { PRINTER: "P-7" },
    connections: { "print-server": {} },
    ...changes,
  });

test("the card lists who took the book", () => {
  const { requests } = print({ copies: 2 });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].json, { printer: "P-7", title: "Dune", readers: ["Ann, 5 March"], copies: 2 });
});

test("the card of a book nobody took has no readers", () => {
  assert.deepEqual(print({ lists: { loans: [] } }).requests[0].json.readers, []);
});

test("a printer that refused fails the print", () => {
  assert.throws(() => print({ connections: { "print-server": { status: 503 } } }), {
    kind: "SCRIPT_ERROR",
    httpStatus: 503,
  });
});
