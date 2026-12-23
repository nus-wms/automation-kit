try {
  wms.snippets.label({});
} catch (e) {
  wms.log(e.name, e.message);
}
throw new Error("own");
