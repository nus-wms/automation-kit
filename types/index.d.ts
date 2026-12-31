/// <reference path="./base.d.ts" />

/**
 * What the code of an automation finds around it in WMS. Name it in the `types` of a `jsconfig.json`:
 *
 *     { "compilerOptions": { "types": ["@nus-wms/automation-kit/types"] } }
 *
 * The names of a company's own connections, variables, snippets and fields are not known here, so any name is taken:
 * `wms-automation types` writes types that know them. The interfaces are global: a declaration of the same interface adds
 * names to it.
 */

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

/** What happened in WMS. Only the code of a subscription has it. */
interface WmsEvent extends WmsOpenEvent {}

/** The parameters of a call by their names in the code of a shared snippet, the print data in that of a print form. */
interface WmsInput {
  readonly [parameter: string]: any;
}

declare var event: WmsEvent;
declare var input: WmsInput;
