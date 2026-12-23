import assert from "node:assert/strict";
import { test } from "node:test";
import { ownValue } from "../src/run/event-fields.js";

const event = { data: { barcode: "1", productId: "p", none: null, tags: ["a"] }, context: { offline: false } };

test("a field of the event is answered from the event", () => {
  assert.deepEqual(ownValue(event, "data.barcode"), { value: "1" });
  assert.deepEqual(ownValue(event, "context.offline"), { value: false });
  assert.deepEqual(ownValue(event, "data.tags"), { value: ["a"] });
});

test("an absent or null field, and everything below it, is null", () => {
  for (const path of [
    "data.lotId",
    "data.lotId.name",
    "data.lotId.name[en]",
    "data.none.name",
    "data.documentId[RECEIPT].number",
  ]) {
    assert.deepEqual(ownValue(event, path), { value: null }, path);
  }
});

test("a path that goes on below a reference, or names its target or language, is WMS's to answer", () => {
  for (const path of ["data.productId.article", "data.productId.name[en]", "data.productId[PRODUCT]"]) {
    assert.equal(ownValue(event, path), "ask", path);
  }
});

test("a name every object inherits is not a field of the event", () => {
  assert.deepEqual(ownValue(event, "data.constructor.name"), { value: null });
});
