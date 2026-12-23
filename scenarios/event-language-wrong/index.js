for (const code of ["", "x".repeat(36), 5, undefined]) {
  try {
    event.language(code);
  } catch (e) {
    wms.log(e.name);
  }
}
event.language("x".repeat(35));
wms.log(event.get("data.productId.name"));
event.language(null);
