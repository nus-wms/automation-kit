import assert from "node:assert/strict";
import { test } from "node:test";
import { type Company, type CompanyField, readCompany } from "../src/company/description.js";
import { eventPath } from "../src/company/paths.js";

const field = (code: string, type = "TEXT", more: Partial<CompanyField> = {}): object => ({ code, type, ...more });

function company(): Company {
  const objects = {
    event: {
      fields: [field("data", "OBJECT", { target: "payload" }), field("context", "OBJECT", { target: "context" })],
    },
    context: { fields: [field("userId", "REFERENCE", { target: "user" })] },
    payload: {
      fields: [
        field("barcode"),
        field("name", "TEXT", { localized: true }),
        field("productId", "REFERENCE", { target: "product" }),
        field("documentId", "REFERENCE", { targets: [{ when: "RECEIPT", object: "receipt" }] }),
        field("size", "OBJECT", { target: "size" }),
        field("hidden", "OBJECT", { target: "nowhere" }),
      ],
    },
    product: {
      fields: [
        field("article"),
        field("documentId", "REFERENCE", { targets: [{ when: "RECEIPT", object: "receipt" }] }),
      ],
    },
    receipt: { fields: [field("number")] },
    size: { fields: [field("height")] },
  };
  const events = [
    { key: "catalog.barcode.created", object: "event" },
    { key: "catalog.lot.created", object: "nowhere" },
  ];
  const value = { format: 1, dataLanguages: ["en"], events, objects, connections: [], variables: [] };
  const file = readCompany(Buffer.from(JSON.stringify(value)));
  assert.ok("company" in file);
  return file.company;
}

function verdict(path: string, event = "catalog.barcode.created"): string {
  const found = eventPath(company(), event, path);
  return "code" in found ? `${found.code}: ${found.message}` : "unchecked" in found ? found.unchecked : "ok";
}

test("a path of an event reads its fields and follows its references", () => {
  for (const path of ["data.barcode", "data.name", "data.productId", "data.productId.article", "data.documentId"]) {
    assert.equal(verdict(path), "ok", path);
  }
  assert.equal(verdict("data.productId.documentId[RECEIPT].number"), "ok");
});

test("an event's own field is followed only when it leads to one kind of object", () => {
  assert.match(verdict("data.size.height"), /^PastScalar: .*data\.size/);
  assert.match(verdict("data.hidden.height"), /^PastScalar: .*data\.hidden/);
  assert.match(verdict("data.documentId[RECEIPT].number"), /^UnknownField: .*documentId\[RECEIPT\]/);
  assert.match(verdict("data.name[en]"), /^UnknownField: .*name\[en\]/);
});

test("a field that is not there names the place it was looked for in and tells to export again", () => {
  assert.match(verdict("data.barcod"), /^UnknownField: "data" has no field "barcod"\. .*export the project again/);
  assert.match(verdict("data.productId.articel"), /^UnknownField: "data\.productId" has no field "articel"/);
});

test("what the description does not hold cannot be told", () => {
  assert.match(verdict("context.userId.name"), /context\.userId/);
  assert.equal(verdict("context.userId"), "ok");
  assert.match(verdict("data.barcode", "catalog.lot.created"), /catalog\.lot\.created/);
  assert.match(verdict("data.barcode", "catalog.lot.deleted"), /catalog\.lot\.deleted/);
});
