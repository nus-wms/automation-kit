import Decimal from "decimal.js";

const HALF = new Decimal("0.5");

export default async function () {
  const days = await input.rows("loans").map((row) => row.field("days"));
  wms.log(HALF.times(days[0]).toFixed(1));
}
