import Decimal from "decimal.js";
import { Decimal as Named, default as Again } from 'decimal.js';
import * as all from "decimal.js";
import "decimal.js";
wms.log(new Decimal("0.1").plus("0.2").toString(), 0.1 + 0.2);
wms.log(Named === Decimal, Again === Decimal, all.default === Decimal, all.Decimal === Decimal, Object.keys(all));
