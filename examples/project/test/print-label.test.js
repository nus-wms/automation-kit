import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProject } from "@nus-wms/automation-kit";

const printLabel = loadProject().snippet("printLabel");
const connections = { "print-server": { json: { jobId: "J-1" } } };

test("the number of the job is returned", () => {
  const input = { printer: "P-7", article: "MP-60", barcode: "4820001234567", copies: 3 };
  const { requests, result } = printLabel.run({ input, connections });
  assert.equal(result, "J-1");
  assert.equal(requests[0].json.copies, 3);
});

test("a call without the printer is refused", () => {
  assert.throws(() => printLabel.run({ input: { article: "MP-60", barcode: "1" }, connections }), {
    kind: "PARAMETER",
    parameter: { code: "MISSING", snippet: "printLabel", parameter: "printer" },
  });
});
