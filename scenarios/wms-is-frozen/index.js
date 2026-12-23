wms.log = 1;
wms.variables = {};
wms.snippets.printLabel = 1;
console.log = 1;
wms = 1;
wms.log(typeof wms.log, wms.variables.A, typeof wms.snippets.printLabel, typeof console.log);
(() => {
  "use strict";
  wms.variables.A = "2";
})();
