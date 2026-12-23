import Decimal from "decimal.js";

export default function () {
  const planned = event.get("data.planned");
  const executed = event.get("data.executed");
  if (planned === null || executed === null) return;

  const difference = new Decimal(executed).minus(planned);
  if (!difference.isZero()) wms.snippets.sendMessage({ text: `Discrepancy: ${difference}` });
}
