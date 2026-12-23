import assert from "node:assert/strict";
import { test } from "node:test";
import { resolve } from "../src/run/address.js";

const path = (given: string, query: Record<string, string[]> = {}) => {
  const resolved = resolve(given, query);
  assert.ok("path" in resolved, `${given} is refused`);
  return resolved.path;
};

test("a path starts with one slash", () => {
  assert.equal(path("/labels"), "/labels");
  assert.equal(path("labels"), "/labels");
  assert.equal(path(""), "/");
  assert.equal(path("/labels#top"), "/labels");
});

test("the query option follows the path's own query", () => {
  assert.equal(path("/labels?x=1", { copies: ["2"], tag: ["a", "b"] }), "/labels?x=1&copies=2&tag=a&tag=b");
  assert.equal(path("", { a: ["1"] }), "/?a=1");
});

test("a query value encodes everything but unreserved characters", () => {
  assert.equal(path("/l", { lot: ["L 1&2"] }), "/l?lot=L%201%262");
  assert.equal(path("/l", { q: ["a b+c/d="] }), "/l?q=a%20b%2Bc%2Fd%3D");
  assert.equal(path("/l", { q: ["~!'()*-._"] }), "/l?q=%7E%21%27%28%29*-._");
  assert.equal(path("/l", { q: ["\ud800"] }), "/l?q=%3F");
});

test("a path keeps its separators and escapes and encodes the rest as UTF-8", () => {
  assert.equal(path("/labels/Лот 1"), "/labels/%D0%9B%D0%BE%D1%82%201");
  assert.equal(path("/files/a%20b/%2F"), "/files/a%20b/%2F");
  assert.equal(path("/a%b[1]"), "/a%25b%5B1%5D");
  assert.equal(path("/😀"), "/%F0%9F%98%80");
  assert.equal(path("/x?q=ї"), "/x?q=%D1%97");
});

test("a colon or an at sign stays in the path", () => {
  for (const given of ["/orders:search", "/v1/items:batchGet", "/http:evil.example/x", "/labels/@other.example"]) {
    assert.equal(path(given.slice(1)), given);
  }
});

test("a full address is refused without its query", () => {
  for (const [given, target] of [
    ["https://webhook.example/b", "https://webhook.example/b"],
    ["//other.example/x", "//other.example/x"],
    ["\\\\other.example\\x", "\\\\other.example\\x"],
    ["https://webhook.example/x?token=secret", "https://webhook.example/x"],
  ] as const) {
    assert.deepEqual(resolve(given, {}), { refusal: "FULL_URL", target });
  }
});

test("a way out of the address is refused, plain, encoded or with path parameters", () => {
  const ways = ["/../b", "/a/./b", "/%2e%2e/b", "/.%2E/x", "/a\\..\\b", "/a%2f..%2fb", "/labels/..?q=1"];
  for (const given of [...ways, "/..;/b", "/.;x/y", "/..%3b/b", "/%2e%2e;jsessionid=1/b"]) {
    assert.deepEqual(resolve(given, {}), { refusal: "OUTSIDE_ADDRESS", target: given.split("?")[0] }, given);
  }
});
