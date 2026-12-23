import {
  execute,
  type FieldValues,
  type Job,
  type Outcome,
  type Param,
  type SharedSource,
} from "../src/run/execute.js";

export const EVENT = { data: { barcode: "4820001234567", productId: "p1" }, context: { offline: false } };

export type Setup = Partial<Omit<Job, "entry">> & { event?: object; fields?: FieldValues; folder?: string };

/** Runs code as a subscription's. */
export function run(code: string, { event = EVENT, fields = {}, folder = "/work", ...job }: Setup = {}): Outcome {
  const source = { file: `${folder}/index.js`, code };
  return execute({ ...empty, entry: { kind: "subscription", source, event, fields }, ...job });
}

/** Runs a shared snippet as WMS's check does. */
export function call(snippet: string, input: object, job: Partial<Omit<Job, "entry">>): Outcome {
  return execute({ ...empty, entry: { kind: "snippet", snippet, input }, ...job });
}

const empty = { snippets: [], variables: {}, connections: {}, limitMs: 5000 };

export function shared(snippet: string, code: string, ...params: Param[]): SharedSource {
  return { snippet, code, params, file: `/work/shared/${snippet}/index.js` };
}

export function param(name: string, type: Param["type"] = "STRING", required = true): Param {
  return { name, type, required };
}

export const texts = (outcome: Outcome): string[] => outcome.logs.map((line) => line.text);
