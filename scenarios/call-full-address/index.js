const { printer } = wms.connections;
try {
  printer.get("https://example.com/a?key=1");
} catch (e) {
  wms.log(e.name, e.connection);
}
try {
  printer.get("/b");
} catch (e) {
  wms.log(e.name);
}
