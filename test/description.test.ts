import assert from "node:assert/strict";
import { test } from "node:test";
import { type Company, type CompanyFile, readCompany } from "../src/company/description.js";

const EMPTY = { format: 1, dataLanguages: [], events: [], objects: {}, connections: [], variables: [], snippets: [] };

const read = (value: unknown): CompanyFile =>
  readCompany(Buffer.from(typeof value === "string" ? value : JSON.stringify(value)));

function company(value: object): Company {
  const file = read({ ...EMPTY, ...value });
  assert.ok("company" in file, JSON.stringify(file));
  return file.company;
}

function problem(value: unknown): { code: string; key?: string | undefined; message: string; file: string } {
  const file = read(value);
  assert.ok("problem" in file, JSON.stringify(file));
  return file.problem;
}

test("a project without the description has none", () => {
  assert.deepEqual(readCompany(undefined), { absent: true });
});

test("the description gives the names of the company and the fields of its objects", () => {
  const { languages, events, objects, connections, variables } = company({
    dataLanguages: [" UK ", "en", "uk"],
    events: [{ key: "catalog.barcode.created", title: "Barcode created", schemaVersion: 1, object: "event-barcode" }],
    objects: {
      "event-barcode": {
        title: "Barcode created",
        fields: [
          { code: "data", title: "Data", type: "OBJECT", nullable: false, target: "barcode" },
          {
            code: "ownerId",
            title: "Owner",
            type: "REFERENCE",
            nullable: true,
            targets: [{ when: "PRODUCT", object: "product" }],
          },
          { code: "attributes.color", title: "Color", type: "ENUM", nullable: true, attribute: true, label: "name" },
          { code: "name", title: "Name", type: "TEXT", nullable: true, localized: true },
        ],
      },
    },
    connections: ["chat"],
    variables: ["PRINTER"],
  });
  assert.deepEqual(languages, ["en", "uk"]);
  assert.deepEqual([...events], [["catalog.barcode.created", "event-barcode"]]);
  assert.deepEqual([...connections, ...variables], ["chat", "PRINTER"]);
  assert.deepEqual(objects.get("event-barcode"), [
    { code: "data", type: "OBJECT", target: "barcode", localized: false, attribute: false },
    {
      code: "ownerId",
      type: "REFERENCE",
      targets: [{ when: "PRODUCT", object: "product" }],
      localized: false,
      attribute: false,
    },
    { code: "attributes.color", type: "ENUM", label: "name", localized: false, attribute: true },
    { code: "name", type: "TEXT", localized: true, attribute: false },
  ]);
});

test("a key and a field type the kit does not know are no problem", () => {
  const { objects } = company({
    newer: true,
    objects: { place: { icon: "x", fields: [{ code: "shape", type: "POLYGON", unit: "m" }] } },
  });
  assert.equal(objects.get("place")?.[0]?.type, "POLYGON");
});

test("a name that JavaScript gives every object is only a name", () => {
  const { objects } = company(
    JSON.parse('{ "objects": { "__proto__": { "fields": [] }, "constructor": { "fields": [] } } }') as object,
  );
  assert.deepEqual([...objects.keys()].sort(), ["__proto__", "constructor"]);
  assert.equal(objects.get("toString"), undefined);
});

test("another format asks to update the kit", () => {
  const found = problem({ ...EMPTY, format: 2 });
  assert.equal(found.code, "UnsupportedFormat");
  assert.equal(found.file, ".wms/company.json");
  assert.match(found.message, /update @nus-wms\/automation-kit/);
});

test("a file that is no JSON object is a problem", () => {
  for (const text of ["", "{", "[]", "null", "\u0000"]) assert.equal(problem(text).code, "InvalidJson", text);
  assert.equal("company" in read(`\uFEFF${JSON.stringify(EMPTY)}`), true);
});

test("a part of another shape is named by its key", () => {
  const field = { code: "a", type: "TEXT" };
  const objects = (...fields: unknown[]): object => ({ ...EMPTY, objects: { place: { fields } } });
  const { objects: _, ...withoutObjects } = EMPTY;
  const cases: [unknown, string][] = [
    [{ ...EMPTY, format: undefined }, "format"],
    [withoutObjects, "objects"],
    [{ ...EMPTY, dataLanguages: [1] }, "dataLanguages[0]"],
    [{ ...EMPTY, connections: "chat" }, "connections"],
    [{ ...EMPTY, events: [{ key: "a.b.c" }] }, "events[0].object"],
    [{ ...EMPTY, objects: { place: {} } }, "objects.place.fields"],
    [{ ...EMPTY, printTables: {} }, "printTables"],
    [{ ...EMPTY, printTables: [{ table: "a", object: "b" }] }, "printTables[0].lists"],
    [
      { ...EMPTY, printTables: [{ table: "a", object: "b", lists: [{ code: "c", object: "d" }] }] },
      "printTables[0].lists[0].depth",
    ],
    [objects(field, { type: "TEXT" }), "objects.place.fields[1].code"],
    [objects({ ...field, target: 1 }), "objects.place.fields[0].target"],
    [objects({ ...field, targets: [{ when: "A" }] }), "objects.place.fields[0].targets[0].object"],
    [objects({ ...field, localized: "yes" }), "objects.place.fields[0].localized"],
  ];
  for (const [value, key] of cases) {
    const found = problem(value);
    assert.deepEqual([found.code, found.key], ["InvalidDescription", key]);
  }
});

test("the tables of print forms are read when the description has them", () => {
  assert.equal(company({}).printTables, undefined);
  const lists = [{ code: "loans", title: "Loans", object: "library.loan", depth: 3 }];
  const { printTables } = company({ printTables: [{ table: "library.books", object: "library.book", lists }] });
  assert.deepEqual(printTables?.get("library.books"), {
    object: "library.book",
    lists: new Map([["loans", { object: "library.loan", depth: 3 }]]),
  });
});
