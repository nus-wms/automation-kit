import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProject } from "@nus-wms/automation-kit";

const tag = loadProject().printForm("shelf-tag");
const shelfMark = (shelf) => tag.run({ fields: { shelf, "authorId.name": "Herbert" } }).result.fields.shelfMark;

test("the mark has the shelf and the author", () => assert.equal(shelfMark("B4"), "B4-HER"));

test("a book without a shelf is marked as such", () => assert.equal(shelfMark(null), "?-HER"));
