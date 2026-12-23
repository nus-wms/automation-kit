import Decimal from "decimal.js";

export default function () {
  const difference = new Decimal(event.get("data.executed")).minus(event.get("data.planned"));
  if (!difference.isZero()) wms.snippets.sendMessage({ text: `Discrepancy: ${difference}` });
}
