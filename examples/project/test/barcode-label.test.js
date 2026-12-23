import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProject, unreachable } from "@nus-wms/automation-kit";

const subscription = loadProject().subscription("barcode-label");

/** A run for one barcode; a test changes what matters to it. */
const run = (changes) =>
  subscription.run({
    event: { data: { barcode: "4820001234567", productId: "p1" } },
    fields: { "data.productId.article": "MP-60" },
    variables: { PRINTER: "P-7", CHAT_CHANNEL: "shift" },
    connections: { "print-server": { json: { jobId: "J-1" } }, chat: {} },
    ...changes,
  });

test("a new barcode gets a label", () => {
  const { requests, logs } = run();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/labels");
  assert.deepEqual(requests[0].json, { printer: "P-7", article: "MP-60", barcode: "4820001234567", copies: 1 });
  assert.equal(logs[0].text, "Sent to the printer J-1");
});

test("a product without an article gets none", () => {
  assert.deepEqual(run({ fields: { "data.productId.article": null } }).requests, []);
});

test("the shift hears of a printer that refused", () => {
  const { requests } = run({ connections: { "print-server": { status: 503 }, chat: {} } });
  assert.deepEqual(
    requests.map(({ connection }) => connection),
    ["print-server", "chat"],
  );
  assert.match(requests[1].json.text, /MP-60/);
});

test("a printer that does not answer fails the run", () => {
  assert.throws(() => run({ connections: { "print-server": unreachable("TIMEOUT"), chat: {} } }), {
    kind: "SCRIPT_ERROR",
    connection: "print-server",
  });
});
