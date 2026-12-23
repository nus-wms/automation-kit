try {
  JSON.parse("{");
} catch (e) {
  wms.log(e.name);
}
