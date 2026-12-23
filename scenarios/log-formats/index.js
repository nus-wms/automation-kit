const circular = {};
circular.self = circular;
wms.log("a", 1, -0, 1.5, 1e21, true, null, undefined, NaN, Infinity);
wms.log({ a: [1, "b", null], c: undefined, d: { e: 1 } }, [undefined], []);
wms.log(10n, circular, Symbol("s"), new Map([[1, 2]]), new Date(0));
wms.log(new Error("lost"), Object.create(null));
wms.log("two\nlines", "Їжак", "😀");
