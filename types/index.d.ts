/**
 * What the code of an automation finds around it in WMS. Name it in the `types` of a `jsconfig.json`:
 *
 *     { "compilerOptions": { "types": ["@nus-wms/automation-kit/types"] } }
 *
 * The names of a company's own connections, variables, snippets and fields are not known here, so any name is taken. The
 * interfaces are global: a declaration of the same interface adds names to it.
 */

/** The API of WMS, also imported as `import { connections, log } from "wms"`. */
interface Wms {
  readonly connections: WmsConnections;
  readonly variables: WmsVariables;
  readonly snippets: WmsSnippets;
  /** Writes a line to the run's log. A value that is not a string is written as JSON. */
  readonly log: (...values: unknown[]) => void;
}

/** The connections of the company by their names. A name WMS does not have throws. */
interface WmsConnections {
  readonly [name: string]: WmsConnection;
}

/** The variables of the company by their names. A name WMS does not have throws. */
interface WmsVariables {
  readonly [name: string]: string;
}

/** The shared snippets by their codes. A call takes an object of parameters and answers a copy of what was returned. */
interface WmsSnippets {
  readonly [code: string]: (input?: object) => any;
}

/** A server the company named in WMS, which keeps its address and its sign-in. A call waits for the answer. */
interface WmsConnection {
  readonly code: string;
  readonly get: (path: string, options?: WmsRequestOptions) => WmsResponse;
  readonly delete: (path: string, options?: WmsRequestOptions) => WmsResponse;
  readonly head: (path: string, options?: WmsRequestOptions) => WmsResponse;
  readonly post: (path: string, body?: WmsBody, options?: WmsRequestOptions) => WmsResponse;
  readonly put: (path: string, body?: WmsBody, options?: WmsRequestOptions) => WmsResponse;
  readonly patch: (path: string, body?: WmsBody, options?: WmsRequestOptions) => WmsResponse;
  readonly request: (method: string, path: string, options?: WmsRequestOptions & { body?: WmsBody }) => WmsResponse;
}

/** An object or an array is sent as JSON, a string as it is. */
type WmsBody = object | string | null;

interface WmsRequestOptions {
  /** A list repeats the parameter. */
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
}

/** An answer with a status from 200 to 299; any other throws a `WmsHttpError`. */
interface WmsResponse {
  readonly status: number;
  readonly statusText: string;
  /** The names are in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** The body read as JSON; `null` for an empty one. */
  json(): any;
}

/** Thrown when the server answered with a status outside 200–299. */
interface WmsHttpError extends Error {
  readonly name: "HttpError";
  readonly connection: string;
  readonly status: number;
  readonly statusText: string;
  readonly response: WmsResponse;
}

/** Thrown when the server did not answer. */
interface WmsConnectionError extends Error {
  readonly name: "ConnectionError";
  readonly connection: string;
  readonly cause: "DNS" | "REFUSED" | "TIMEOUT" | "TLS";
}

/** What happened in WMS. Only the code of a subscription has it. */
interface WmsEvent {
  readonly eventId: string;
  /** The key of the event, such as `catalog.barcode.created`. */
  readonly type: string;
  readonly schemaVersion: number;
  /** The moment as text, such as `2026-01-01T00:00:00Z`. */
  readonly occurredAt: string;
  readonly context: WmsEventContext;
  readonly data: { readonly [field: string]: any };
  /** The value of a field by its path, such as `data.productId.article`; `null` when it is empty. */
  readonly get: (path: string) => any;
  /** Chooses the data language of the fields read after it, such as `uk`. */
  readonly language: (code: string) => void;
}

interface WmsEventContext {
  /** The user who acted; absent when no user did. */
  readonly userId?: string;
  /** The terminal the action came from; absent when it is not known. */
  readonly deviceId?: string;
  /** The warehouse the action named; absent when it named none. */
  readonly warehouseId?: string;
  /** A terminal recorded the action without a connection and sent it later. */
  readonly offline: boolean;
  /** The language of the names in the request that raised the event; absent when it named none. */
  readonly dataLanguage?: string;
}

/** The parameters of a call by their names. Only the code of a shared snippet has it. */
interface WmsInput {
  readonly [parameter: string]: any;
}

/** Writes to the run's log, each method with its level. */
interface Console {
  log(...values: any[]): void;
  info(...values: any[]): void;
  debug(...values: any[]): void;
  warn(...values: any[]): void;
  error(...values: any[]): void;
}

declare var wms: Wms;
declare var event: WmsEvent;
declare var input: WmsInput;
declare var console: Console;

declare module "wms" {
  export const connections: WmsConnections;
  export const variables: WmsVariables;
  export const snippets: WmsSnippets;
  export const log: Wms["log"];
  const wms: Wms;
  export default wms;
}
