import { KitError } from "../errors.js";
import { resolve } from "./address.js";
import type { Answer, Failure, Reply, SentRequest, Stub, Unreachable } from "./model.js";
import { reasonPhrase } from "./phrases.js";

const MAX_CALLS = 20;
const MAX_BODY_BYTES = 1_048_576;
/** What a call may take as JSON: a body whose every byte is escaped as six, and the rest of the call. */
const MAX_PAYLOAD = MAX_BODY_BYTES * 6 + 65_536;
const CALL_TIMEOUT_SECONDS = 10;
const HOST = "connection.invalid";
const USER_AGENT = "wms-automation";
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;
const CLIENT_HEADERS = new Set(
  ["host", "content-length", "transfer-encoding", "connection", "upgrade"].concat(
    "expect",
    "keep-alive",
    "te",
    "trailer",
  ),
);
const ANSWER_KEYS = new Set(["status", "headers", "json", "body"]);

const UNREACHABLE: Record<Unreachable["unreachable"], string> = {
  DNS: `${HOST} was not found in DNS`,
  REFUSED: `${HOST}:443 refused the connection`,
  TIMEOUT: `${HOST} did not answer within ${CALL_TIMEOUT_SECONDS} s`,
  TLS: `TLS handshake with ${HOST} failed: handshake_failure`,
};

/** A call as the prelude hands it over. */
interface Call {
  connection: string;
  method: string;
  path: string;
  query: Record<string, string[]>;
  headers: [string, string][];
  body: string | null;
  json: boolean;
  snippets: string[];
}

/** What the prelude reads back. */
type Answered = { answered: { status: number; statusText: string; headers: Record<string, string>; body: string } };
type Ended =
  Answered | { unreachable: { cause: string; message: string } } | { refused: object } | { rejected: string };

/** A reply that says the server gave none. */
export function unreachable(cause: Unreachable["unreachable"]): Unreachable {
  return { unreachable: cause };
}

/** The connections of one run: judges each call as the sandbox does, records it and answers from the test's stubs. */
export class Calls {
  readonly requests: SentRequest[] = [];
  /** The first call that left its connection's address; it decides the run even when the code caught it. */
  violation: Failure | undefined;
  /** The last call that got no answer. */
  failed: { connection: string; message: string } | undefined;
  readonly #stubs: Record<string, Stub>;
  readonly #closed: boolean;
  readonly #taken = new Map<string, number>();
  readonly #refusedStatuses = new Set<string>();
  #calls = 0;

  /** With `closed` every call is refused: WMS gives a calculation no way out. */
  constructor(stubs: Record<string, Stub>, { closed = false }: { closed?: boolean } = {}) {
    this.#stubs = stubs;
    this.#closed = closed;
  }

  /** Whether a call of this run really got `status` from `connection`: the code can throw an HttpError of its own. */
  answered(connection: string, status: number): boolean {
    return this.#refusedStatuses.has(`${status} ${connection}`);
  }

  /** Answers one call the prelude hands over as JSON. */
  call(payload: string): Ended {
    if (payload.length > MAX_PAYLOAD) {
      this.failed = undefined;
      return { rejected: `A connection call is larger than ${size(MAX_BODY_BYTES)}` };
    }
    const call = JSON.parse(payload) as Call;
    const { connection } = call;
    if (this.#closed) return this.#rejected(connection, "A print form's calculation cannot call connections");
    if (this.violation) return { refused: {} };
    this.#calls++;
    if (this.#calls > MAX_CALLS)
      return this.#rejected(connection, `More than ${MAX_CALLS} connection calls in one run`);
    if (!TOKEN.test(call.method)) return this.#rejected(connection, `"${call.method}" is not an HTTP method`);
    if (call.method.toUpperCase() === "CONNECT") {
      return this.#rejected(connection, "The CONNECT method is not available for connection calls");
    }
    const resolved = resolve(call.path, call.query);
    if ("refusal" in resolved) {
      const places = call.snippets.map((snippet) => ({ snippet })).reverse();
      this.violation = {
        kind: "POLICY_VIOLATION",
        message: "A connection call was refused",
        connection,
        ...resolved,
        frames: places.length === 0 ? [] : [...places, {}],
      };
      return { refused: {} };
    }
    const problem = headerProblem(call.headers) ?? bodyProblem(connection, call.body);
    if (problem !== undefined) return this.#rejected(connection, problem);
    const request = requestOf(call, resolved.path);
    this.requests.push(request);
    return this.#answer(connection, this.#reply(request));
  }

  #answer(connection: string, reply: Reply): Ended {
    if (typeof reply !== "object" || reply === null) {
      throw new KitError(`The stub of connection "${connection}" gave ${String(reply)}, not an answer`);
    }
    if ("unreachable" in reply) {
      const cause = reply.unreachable;
      if (!Object.hasOwn(UNREACHABLE, cause)) {
        throw new KitError(`"${String(cause)}" is no way a connection fails: ${Object.keys(UNREACHABLE).join(", ")}`);
      }
      const message = `${connection}: ${UNREACHABLE[cause]}`;
      this.failed = { connection, message };
      return { unreachable: { cause, message } };
    }
    const { status, headers, body } = answerOf(connection, reply);
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      return this.#rejected(connection, `Response from "${connection}" is larger than ${size(MAX_BODY_BYTES)}`);
    }
    if (status < 200 || status > 299) this.#refusedStatuses.add(`${status} ${connection}`);
    return { answered: { status, statusText: reasonPhrase(status), headers, body } };
  }

  #reply(request: SentRequest): Reply {
    const { connection } = request;
    const stub = this.#stubs[connection] as Stub;
    if (Array.isArray(stub)) {
      const taken = this.#taken.get(connection) ?? 0;
      this.#taken.set(connection, taken + 1);
      const reply = stub[taken];
      if (reply === undefined) {
        const given = `${stub.length} answer${stub.length === 1 ? "" : "s"}`;
        throw new KitError(`Connection "${connection}" has no answer for ${asked(request)}: the test gives ${given}`);
      }
      return reply;
    }
    if (typeof stub !== "function") return stub;
    let reply: unknown;
    try {
      reply = stub(structuredClone(request));
    } catch (cause) {
      const words = cause instanceof Error ? cause.message : String(cause);
      throw new KitError(`The stub of connection "${connection}" threw on ${asked(request)}: ${words}`, { cause });
    }
    if (typeof reply === "object" && reply !== null && "then" in reply) {
      throw new KitError(`The stub of connection "${connection}" answered with a promise; a run is synchronous`);
    }
    return reply as Reply;
  }

  #rejected(connection: string, message: string): Ended {
    this.failed = { connection, message };
    return { rejected: message };
  }
}

function headerProblem(headers: [string, string][]): string | undefined {
  for (const [name, value] of headers) {
    const lower = name.toLowerCase();
    if (!TOKEN.test(name)) return `"${name}" is not a valid header name`;
    if (CLIENT_HEADERS.has(lower) || lower.startsWith("proxy-")) return `Header "${name}" is set by the HTTP client`;
    if (!HEADER_VALUE.test(value)) return `Header "${name}" holds a character an HTTP header cannot carry`;
  }
  return undefined;
}

function bodyProblem(connection: string, body: string | null): string | undefined {
  const bytes = body === null ? 0 : Buffer.byteLength(body);
  if (bytes <= MAX_BODY_BYTES) return undefined;
  const limit = size(MAX_BODY_BYTES);
  // Rounding would show both as one figure just over the limit.
  const [sent, most] =
    size(bytes) === limit ? [exact(bytes), `${exact(MAX_BODY_BYTES)} (${limit})`] : [size(bytes), limit];
  return `Request body for "${connection}" is ${sent}; the limit is ${most}`;
}

function requestOf({ connection, method, headers, body, json }: Call, path: string): SentRequest {
  const sent = lowerCased(headers);
  if (body !== null) sent["content-type"] ??= json ? "application/json" : "text/plain; charset=utf-8";
  sent["user-agent"] ??= USER_AGENT;
  const value = body === null ? undefined : parsed(body);
  return {
    connection,
    method,
    path,
    headers: sent,
    ...(body !== null && { body }),
    ...(value && { json: value.json }),
  };
}

function answerOf(
  connection: string,
  reply: Answer,
): { status: number; headers: Record<string, string>; body: string } {
  const wrong = (why: string) => new KitError(`The answer of connection "${connection}" ${why}`);
  const unknown = Object.keys(reply).find((key) => !ANSWER_KEYS.has(key));
  if (unknown !== undefined) throw wrong(`has an unknown key "${unknown}": it takes ${[...ANSWER_KEYS].join(", ")}`);
  const { status = 200, json, body } = reply;
  if (!Number.isInteger(status) || status < 100 || status > 599) throw wrong(`has status ${String(status)}`);
  if (json !== undefined && body !== undefined) throw wrong("has both json and body");
  if (body !== undefined && typeof body !== "string")
    throw wrong("has a body that is not a string; use json for a value");
  const headers = lowerCased(Object.entries(reply.headers ?? {}));
  if (body !== undefined) return { status, headers, body };
  return {
    status,
    headers: { "content-type": "application/json", ...headers },
    body: json === undefined ? "{}" : JSON.stringify(json),
  };
}

function lowerCased(headers: [string, string][]): Record<string, string> {
  const joined: Record<string, string> = {};
  for (const [name, value] of headers) {
    const lower = name.toLowerCase();
    joined[lower] = Object.hasOwn(joined, lower) ? `${joined[lower]}, ${value}` : String(value);
  }
  return joined;
}

function parsed(body: string): { json: unknown } | undefined {
  try {
    return { json: JSON.parse(body) as unknown };
  } catch {
    return undefined;
  }
}

function asked({ method, path }: SentRequest): string {
  return `${method} ${path}`;
}

function size(bytes: number): string {
  const scaled = (unit: number) => (bytes / unit).toFixed(1).replace(/\.0$/, "");
  return bytes >= 1_048_576 ? `${scaled(1_048_576)} MB` : `${scaled(1024)} KB`;
}

function exact(bytes: number): string {
  return `${bytes.toLocaleString("en-US")} bytes`;
}
