/// <reference path="./base.d.ts" />

/**
 * What the code of an automation finds in WMS in one company. `wms-automation types` writes what the company has into
 * three interfaces: `WmsCompany` with its names, `WmsObjects` with the fields a path can read and `WmsSharedSnippets`.
 * It also declares `event` for the code of a subscription and `input` for that of a shared snippet.
 */

/** The connections of the company by their names. */
type WmsConnections = { readonly [N in WmsCompany["connection"]]: WmsConnection } & {
  readonly [name: string]: WmsUnknownConnection;
};

/**
 * The company has no connection of this name, or it was added after the export. The compiler does not report an unknown
 * name in brackets, so such a connection is one without methods.
 */
interface WmsUnknownConnection {}

/** The variables of the company by their names. */
type WmsVariables = { readonly [N in WmsCompany["variable"]]: string };

/** The shared snippets of the project by their codes. */
type WmsSnippets = Readonly<WmsSharedSnippets>;

/** What a shared snippet without parameters takes: an empty object. */
type WmsNoParameters = { readonly [parameter: string]: never };

/** What happened in WMS, with the fields of the event that starts at the object `K`. */
interface WmsEventOf<K extends keyof WmsObjects> {
  readonly eventId: string;
  /** The key of the event, such as `catalog.barcode.created`. */
  readonly type: string;
  readonly schemaVersion: number;
  /** The moment as text, such as `2026-01-01T00:00:00Z`. */
  readonly occurredAt: string;
  readonly context: WmsEventContext & WmsFieldsOf<WmsObjects[K], "context">;
  readonly data: WmsFieldsOf<WmsObjects[K], "data">;
  /** The value of a field by its path, such as `data.productId.article`; `null` when it is empty. */
  readonly get: <P extends string>(
    path: P extends WmsPaths<K, P> ? (P extends `${string}.` ? WmsPaths<K, P> : P) : WmsPaths<K, P>,
  ) => any;
  /** Chooses the data language of the fields read after it, such as `uk`. */
  readonly language: (code: WmsCompany["language"] | (string & {})) => void;
}

// The kinds of a field: what a path may write after it, and whether it may end there. An `unknown` object is one the
// description does not show, and any path into it is taken.

/** Ends the path. */
type WmsValue = { kind: "value" };
/** Ends the path, also with a data language: `name[en]`. */
type WmsLocalized = { kind: "localized" };
/** Ends the path, also with the name of its value: `color.name`. */
type WmsNamed = { kind: "named" };
/** The same with a data language after the name: `color.name[en]`. */
type WmsNamedLocalized = { kind: "named localized" };
/** Ends the path or leads to the object. */
type WmsRef<K> = { kind: "reference"; to: K };
/** Ends the path or leads to one of the objects, named in brackets: `documentId[RECEIPT].number`. */
type WmsMany<T> = { kind: "references"; to: T };
/** Leads to the object inside and does not end the path. */
type WmsPart<K> = { kind: "part"; to: K };
/** A group of values that no path reads. */
type WmsGroup = { kind: "group" };

/** The fields of the part `P` of an event, by their names. */
type WmsFieldsOf<O, P extends string> = O extends { [N in P]: WmsPart<infer K> }
  ? K extends keyof WmsObjects
    ? { readonly [C in keyof WmsObjects[K]]: any }
    : { readonly [field: string]: any }
  : { readonly [field: string]: any };

type WmsInLanguage<C extends string> = `${C}[${WmsCompany["language"]}]`;

/** The ways to end a path with the field `F` of the code `C`. */
type WmsEnds<C extends string, F> = F extends WmsLocalized
  ? C | WmsInLanguage<C>
  : F extends WmsNamed
    ? C | `${C}.name`
    : F extends WmsNamedLocalized
      ? C | `${C}.name` | WmsInLanguage<`${C}.name`>
      : F extends WmsPart<any> | WmsGroup
        ? never
        : C;

/** The ways to go on through it. */
type WmsSteps<C extends string, F> = F extends WmsPart<any> | WmsRef<any>
  ? `${C}.`
  : F extends WmsMany<infer T>
    ? `${C}[${keyof T & string}].`
    : never;

/** What a path may hold next in the object `K`: an end, or a step with its dot. */
type WmsLevel<K extends keyof WmsObjects> = {
  [C in keyof WmsObjects[K] & string]: WmsEnds<C, WmsObjects[K][C]> | WmsSteps<C, WmsObjects[K][C]>;
}[keyof WmsObjects[K] & string];

/** The object the step `S` leads to from the object `K`; `never` when there is no such step. */
type WmsTarget<K extends keyof WmsObjects, S extends string> = S extends `${infer C}[${infer W}]`
  ? C extends keyof WmsObjects[K]
    ? WmsObjects[K][C] extends WmsMany<infer T>
      ? W extends keyof T
        ? T[W]
        : never
      : never
    : never
  : S extends keyof WmsObjects[K]
    ? WmsObjects[K][S] extends WmsPart<infer N> | WmsRef<infer N>
      ? N
      : never
    : never;

/** The paths that go on from what is written of `P`: the editor offers them, and `P` is right when it is one of them. */
type WmsPaths<
  K extends keyof WmsObjects,
  P extends string,
  Before extends string = "",
> = P extends `${infer S}.${infer Rest}`
  ? [WmsTarget<K, S>] extends [never]
    ? `${Before}${WmsLevel<K>}`
    : WmsTarget<K, S> extends keyof WmsObjects
      ? WmsPaths<WmsTarget<K, S>, Rest, `${Before}${S}.`>
      : `${Before}${S}.${string}`
  : `${Before}${WmsLevel<K>}`;
