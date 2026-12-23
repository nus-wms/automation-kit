try {
  wms.connections.printer.get("/a");
} catch (e) {
  wms.log(e.name, e.connection, e.cause, e.message.startsWith("printer: "));
}
wms.connections.printer.get("/b");
