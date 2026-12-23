try {
  null.x;
} catch (e) {
  wms.log(e.name);
} finally {
  wms.log("on");
}
