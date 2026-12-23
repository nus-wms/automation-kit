import Decimal from "decimal.js"; export default function () {
  wms.log(new Decimal("0.1").plus("0.2").toString());
}
