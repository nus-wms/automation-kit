try {
  wms.snippets.fail();
} catch (e) {
  wms.log(e.message);
}
throw new Error("own");
