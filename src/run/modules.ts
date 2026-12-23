import { readFileSync } from "node:fs";
import vm from "node:vm";
import { type Binding, type Header, NAMESPACE } from "./imports.js";
import type { SyntaxProblem } from "./source.js";

const EXPORT = /^export (?:(?:const|var) (\w+)|default (\w+)(?=;))/gm;

interface Module {
  exports: string[];
  script: vm.Script;
}

/** The modules the sandbox serves, by the names code imports them with. */
const MODULES = new Map([
  ["decimal.js", moduleOf("decimal.mjs")],
  ["wms", moduleOf("wms.mjs")],
]);

/** A module as a script whose value is the module's namespace: Node runs modules in a realm only behind a flag. */
function moduleOf(file: string): Module {
  const text = readFileSync(new URL(`../../../runtime/${file}`, import.meta.url), "utf8");
  const exported = new Map<string, string>();
  const body = text.replace(EXPORT, (found, named?: string, byDefault?: string) => {
    if (byDefault !== undefined) exported.set("default", byDefault);
    if (named !== undefined) exported.set(named, named);
    return byDefault !== undefined ? "" : found.slice("export ".length);
  });
  if (/^\s*(?:export|import)\b/m.test(body)) throw new Error(`${file} has an export or an import of an unknown form`);
  const names = [...exported.keys()].sort();
  const values = names.map((name) => `${name}: ${exported.get(name)}`).join(", ");
  const script = `(() => { 'use strict'; ${body}\nreturn Object.freeze({ __proto__: null, ${values} }); })()`;
  return { exports: names, script: new vm.Script(script, { filename: file }) };
}

/** Why the sandbox would not link these imports. */
export function linkProblem({
  modules,
  bindings,
}: Header): { missing: SyntaxProblem } | { unlinked: SyntaxProblem } | undefined {
  const missing = modules.find(({ name }) => !MODULES.has(name));
  if (missing) return { missing: { message: `Cannot find module '${missing.name}'`, line: missing.line } };
  const wrong = bindings.find((binding) => {
    return binding.export !== NAMESPACE && !MODULES.get(binding.module)?.exports.includes(binding.export);
  });
  if (!wrong) return undefined;
  const message = `The requested module '${wrong.module}' does not provide an export named '${wrong.export}'`;
  return { unlinked: { message: `SyntaxError: ${message}`, line: wrong.line } };
}

/** The modules of one run: each is evaluated once, when it is first imported. */
export class Modules {
  readonly #context: vm.Context;
  readonly #loaded = new Map<string, Record<string, unknown>>();

  constructor(context: vm.Context) {
    this.#context = context;
  }

  valueOf({ module, export: name }: Binding): unknown {
    let namespace = this.#loaded.get(module);
    if (!namespace) {
      namespace = MODULES.get(module)?.script.runInContext(this.#context) as Record<string, unknown>;
      this.#loaded.set(module, namespace);
    }
    return name === NAMESPACE ? namespace : namespace[name];
  }
}
