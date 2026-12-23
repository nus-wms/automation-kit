import Decimal from "decimal.js";

export default function () {
  const difference = new Decimal(event.get("data.actualQuantity")).minus(event.get("data.expectedQuantity"));
  if (!difference.isZero()) wms.snippets.sendMessage({ text: `Discrepancy: ${difference}` });
}
