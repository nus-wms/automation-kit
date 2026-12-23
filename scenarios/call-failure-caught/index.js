try {
  wms.connections.printer.get("/a");
} catch (e) {}
throw new Error("own");
