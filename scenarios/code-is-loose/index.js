undeclared = 1;
with ({ a: 2 }) wms.log(a, undeclared, (function () { return this; })() === globalThis);
