const { printer } = wms.connections;
for (const size of [524289, 1048576]) {
  try {
    printer.post("/a", "ї".repeat(size));
  } catch (e) {
    wms.log(e.message);
  }
}
printer.post("/a", "x".repeat(8 * 1048576));
