wms.log(Object.groupBy([1, 2, 3], (n) => (n % 2 ? "odd" : "even")), [3, 1, 2].toSorted(), [1, 2].at(-1));
wms.log(new Set([1, 2]).union(new Set([3])).size, [1, 2].values().map((n) => n * 2).toArray());
wms.log(new Uint8Array([1, 2]).toBase64(), RegExp.escape(".") === ".", await Array.fromAsync([Promise.resolve(1)]));
wms.log("2026-12-17".replace(/(?<y>\d+)-(?<m>\d+)-(?<d>\d+)/v, "$<d>.$<m>.$<y>"), 1_000n * 2n);
