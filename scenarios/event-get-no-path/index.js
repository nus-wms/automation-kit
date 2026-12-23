for (const path of ["", undefined, 5, {}]) {
  try {
    event.get(path);
  } catch (e) {
    wms.log(e.name, e.message);
  }
}
event.get();
