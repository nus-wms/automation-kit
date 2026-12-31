import { textOf } from "./descriptor.js";
import type { ComputedNames } from "./source/print.js";

/**
 * The names a calculation may return, by `computed` of its layout, which is JSON by now. Nothing when `computed` has a
 * shape the kit does not know: WMS judges the layout.
 */
export function computedOf(layout: Uint8Array): ComputedNames | undefined {
  const { computed } = JSON.parse((textOf(layout) ?? "").replace(/^\uFEFF/, "")) as { computed?: unknown };
  const names: ComputedNames = { header: new Set(), pages: new Set(), rows: new Map() };
  if (computed === undefined || computed === null) return names;
  if (!Array.isArray(computed)) return undefined;
  for (const one of computed as unknown[]) {
    if (typeof one !== "object" || one === null) return undefined;
    const { code, scope, list } = one as Record<string, unknown>;
    if (typeof code !== "string") return undefined;
    if (scope === "HEADER") names.header.add(code);
    else if (scope === "PAGE") names.pages.add(code);
    else if (scope === "LIST" && typeof list === "string") {
      names.rows.set(list, (names.rows.get(list) ?? new Set()).add(code));
    } else return undefined;
  }
  return names;
}
