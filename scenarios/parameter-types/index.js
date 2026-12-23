const values = ["a", "", 1, 0.5, NaN, Infinity, true, {}, [], new Date(0), 10n];
for (const type of ["text", "number", "flag", "object", "list"]) {
  const taken = values.filter((value) => {
    try {
      return wms.snippets[type]({ value }) === 1;
    } catch (e) {
      return false;
    }
  });
  wms.log(type, taken.map((value) => values.indexOf(value)));
}
