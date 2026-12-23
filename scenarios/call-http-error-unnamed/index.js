try {
  wms.connections.printer.get("/a");
} catch (e) {
  wms.log(e.message, e.statusText === "");
}
wms.connections.printer.get("/a");
