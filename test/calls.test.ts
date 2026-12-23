import assert from "node:assert/strict";
import { test } from "node:test";
import { KitError } from "../src/errors.js";
import { unreachable } from "../src/run/calls.js";
import type { Answer, SentRequest, Stub } from "../src/run/execute.js";
import { run, shared, texts } from "./support.js";

const with_ = (server: Stub) => ({ connections: { server } });
const call = (code: string, server: Stub = {}) => run(code.replaceAll("$", "wms.connections.server"), with_(server));
const message = (code: string, server: Stub = {}) =>
  texts(call(`try { ${code} } catch (e) { wms.log(e.name + ": " + e.message) }`, server))[0];

function mistake(action: () => unknown, words: RegExp): KitError {
  let caught: unknown;
  assert.throws(action, (error) => ((caught = error), true));
  assert.ok(caught instanceof KitError, String(caught));
  assert.match(caught.message, words);
  return caught;
}

test("a body that is an object goes as JSON", () => {
  assert.deepEqual(
    call(`$.post("/labels", { a: 1 }, { headers: { "X-Printer": "P-7" }, query: { copies: 2 } })`).requests,
    [
      {
        connection: "server",
        method: "POST",
        path: "/labels?copies=2",
        headers: { "x-printer": "P-7", "content-type": "application/json", "user-agent": "wms-automation" },
        body: '{"a":1}',
        json: { a: 1 },
      },
    ],
  );
});

test("a body that is text goes as text, and is a value too when it is JSON", () => {
  const { requests } = call(
    `$.put("/a", "zpl"); $.patch("/b", "[1]", { headers: { "Content-Type": "application/json" } })`,
  );
  assert.equal(requests[0]?.headers["content-type"], "text/plain; charset=utf-8");
  assert.equal(requests[0]?.body, "zpl");
  assert.equal("json" in requests[0]!, false);
  assert.equal(requests[1]?.headers["content-type"], "application/json");
  assert.deepEqual(requests[1]?.json, [1]);
});

test("every method is recorded, without a body when there is none", () => {
  const { requests } = call(`$.get("/a"); $.delete("/b"); $.head("/c"); $.request("PROPFIND", "/d")`);
  assert.deepEqual(
    requests.map(({ method, path }) => `${method} ${path}`),
    ["GET /a", "DELETE /b", "HEAD /c", "PROPFIND /d"],
  );
  assert.deepEqual(requests[0]?.headers, { "user-agent": "wms-automation" });
  assert.equal("body" in requests[0]!, false);
});

test("several values of one header are joined as a server reads them", () => {
  assert.equal(call(`$.get("/a", { headers: { "X-A": ["1", "2"] } })`).requests[0]?.headers["x-a"], "1, 2");
});

test("without an answer a call gets 200 and an empty object", () => {
  const code = `const r = $.get("/x"); wms.log(r.status, r.statusText, r.headers, r.body, r.json())`;
  assert.deepEqual(texts(call(code)), [`200 OK {"content-type":"application/json"} {} {}`]);
});

test("an answer gives its status, headers and body", () => {
  const code = `const r = $.get("/x"); wms.log(r.status, r.statusText, r.headers, r.body, String(r.json()))`;
  assert.deepEqual(texts(call(code, { status: 201, headers: { ETag: "7" }, json: [1] })), [
    `201 Created {"content-type":"application/json","etag":"7"} [1] 1`,
  ]);
  assert.deepEqual(texts(call(code, { body: "" })), [`200 OK {}  null`]);
});

test("a status outside 2xx fails the run with the connection and the status", () => {
  const { error } = call(`\n$.post("/labels", {})`, { status: 503 });
  assert.deepEqual(error, {
    kind: "SCRIPT_ERROR",
    message: "Service Unavailable",
    line: 2,
    frames: [{ line: 2 }],
    file: "/work/index.js",
    connection: "server",
    httpStatus: 503,
  });
});

test("a caught status carries the response", () => {
  const code = `try { $.get("/") } catch (e) { wms.log(e.name, e.status, e.connection, e.response.body) }`;
  assert.deepEqual(texts(call(code, { status: 409, body: "already printed" })), [
    "HttpError 409 server already printed",
  ]);
});

test("an HttpError the code made up is its own error", () => {
  const code = `const e = new Error("Gone"); e.name = "HttpError"; e.connection = "server"; e.status = 410; e.statusText = "Gone"; throw e`;
  const { error } = call(code);
  assert.equal(error?.message, "HttpError: Gone");
  assert.equal(error?.httpStatus, undefined);
});

test("an unreachable server is a ConnectionError with its cause", () => {
  const code = `try { $.get("/") } catch (e) { wms.log(e.name, e.cause, e.connection) }`;
  for (const cause of ["DNS", "REFUSED", "TIMEOUT", "TLS"] as const) {
    assert.deepEqual(texts(call(code, unreachable(cause))), [`ConnectionError ${cause} server`]);
  }
  const { error, requests } = call(`$.get("/")`, unreachable("TIMEOUT"));
  assert.equal(error?.connection, "server");
  assert.match(error?.message ?? "", /^ConnectionError: server: /);
  assert.equal(requests.length, 1);
});

test("a call that leaves the address decides the run even when caught, and no later call goes out", () => {
  const { error, logs, requests } = call(`
    try { $.get("https://x.example/a?token=1") } catch (e) { wms.log(e.name) }
    try { $.get("/b") } catch (e) { wms.log(e.name) }`);
  assert.deepEqual(error, {
    kind: "POLICY_VIOLATION",
    message: "A connection call was refused",
    frames: [],
    connection: "server",
    refusal: "FULL_URL",
    target: "https://x.example/a",
  });
  assert.deepEqual(
    logs.map((line) => line.text),
    ["PolicyError", "PolicyError"],
  );
  assert.deepEqual(requests, []);
});

test("an uncaught way out has its places, a caught one the snippets that ran", () => {
  const leaves = shared("leaves", `\nwms.connections.server.get("/../b")`);
  const caught = shared("caught", `try { wms.connections.server.get("/../b") } catch {}`);
  const job = { ...with_({}), snippets: [leaves, caught] };
  const uncaught = run(`wms.snippets.leaves()`, job).error;
  assert.equal(uncaught?.refusal, "OUTSIDE_ADDRESS");
  assert.deepEqual(uncaught?.frames, [{ snippet: "leaves", line: 2 }, { line: 1 }]);
  assert.deepEqual(run(`wms.snippets.caught()`, job).error?.frames, [{ snippet: "caught" }, {}]);
});

test("the 21st call is refused", () => {
  const { logs, requests } = call(
    `for (let i = 0; i < 20; i++) $.get("/x"); try { $.get("/x") } catch (e) { wms.log(e.message) }`,
  );
  assert.deepEqual(
    logs.map((line) => line.text),
    ["More than 20 connection calls in one run"],
  );
  assert.equal(requests.length, 20);
  const { error } = call(`for (let i = 0; i < 21; i++) $.get("/x")`);
  assert.equal(error?.message, "Error: More than 20 connection calls in one run");
  assert.equal(error?.connection, "server");
});

test("a method, a header or a body the sandbox refuses is refused with its words", () => {
  assert.equal(message(`$.request("BAD METHOD", "/")`), `Error: "BAD METHOD" is not an HTTP method`);
  assert.equal(message(`$.request("connect", "/")`), "Error: The CONNECT method is not available for connection calls");
  assert.equal(message(`$.get("/", { headers: { Host: "x" } })`), `Error: Header "Host" is set by the HTTP client`);
  assert.equal(
    message(`$.get("/", { headers: { "Proxy-A": "x" } })`),
    `Error: Header "Proxy-A" is set by the HTTP client`,
  );
  assert.equal(message(`$.get("/", { headers: { "a b": "x" } })`), `Error: "a b" is not a valid header name`);
  assert.equal(
    message(`$.get("/", { headers: { "X-A": "Лот" } })`),
    `Error: Header "X-A" holds a character an HTTP header cannot carry`,
  );
  assert.equal(message(`$.post("/", 5)`), "TypeError: Body must be an object, an array or a string");
});

test("a request or an answer over 1 MiB is refused", () => {
  assert.equal(message(`$.post("/", "x".repeat(1048576))`), undefined);
  assert.equal(
    message(`$.post("/", "x".repeat(1048577))`),
    `Error: Request body for "server" is 1,048,577 bytes; the limit is 1,048,576 bytes (1 MB)`,
  );
  assert.equal(
    message(`$.post("/", "ї".repeat(1048576))`),
    `Error: Request body for "server" is 2 MB; the limit is 1 MB`,
  );
  assert.equal(
    message(`$.get("/")`, { body: "x".repeat(1048577) }),
    `Error: Response from "server" is larger than 1 MB`,
  );
});

test("a connection the test does not name is unknown, as one missing from WMS", () => {
  assert.equal(run(`wms.connections.x.get("/")`).error?.message, 'Error: Unknown connection "x"');
});

test("a list answers the calls in order, and one too few is the test's mistake", () => {
  const code = `wms.log($.get("/").status); wms.log($.get("/").status)`;
  assert.deepEqual(texts(call(code, [{ status: 201 }, { status: 202 }])), ["201", "202"]);
  mistake(
    () => call(`$.get("/"); try { $.get("/second") } catch {}`, [{ status: 201 }]),
    /"server".*GET \/second.*1 answer/s,
  );
});

test("a function answers by the request", () => {
  const seen: SentRequest[] = [];
  const server = (request: SentRequest): Answer => (seen.push(request), { json: { path: request.path } });
  assert.deepEqual(texts(call(`wms.log($.get("/a").json().path)`, server)), ["/a"]);
  assert.equal(seen[0]?.method, "GET");
});

test("what a stub does to its request changes nothing in the record", () => {
  const server = (request: SentRequest): Answer => ((request.headers = {}), (request.path = "x"), {});
  assert.equal(call(`$.get("/a")`, server).requests[0]?.path, "/a");
});

test("an assertion inside a stub fails the test even when the code catches it", () => {
  const cause = new assert.AssertionError({ message: "no label" });
  const error = mistake(
    () =>
      call(`try { $.get("/") } catch {}`, () => {
        throw cause;
      }),
    /no label/,
  );
  assert.equal(error.cause, cause);
});

test("a stub that is no answer is the test's mistake", () => {
  mistake(() => call(`$.get("/")`, { statusCode: 200 } as never), /statusCode/);
  mistake(() => call(`$.get("/")`, { status: 99 }), /status/);
  mistake(() => call(`$.get("/")`, { json: 1, body: "1" }), /json.*body/);
  mistake(() => call(`$.get("/")`, (async () => ({})) as never), /promise/i);
  mistake(() => call(`$.get("/")`, (() => undefined) as never), /answer/);
  mistake(() => call(`$.get("/")`, { unreachable: "OFFLINE" } as never), /OFFLINE/);
});
