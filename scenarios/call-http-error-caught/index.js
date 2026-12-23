try {
  wms.connections.printer.post("/a", {});
} catch (e) {
  wms.log(e.name, e.message, e.connection, e.status, e.statusText, e.response.json(), e instanceof Error);
}
