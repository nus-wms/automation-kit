try {
  wms.connections["print-server"].get("/");
} catch (error) {
  return { fields: { refused: error.message } };
}
