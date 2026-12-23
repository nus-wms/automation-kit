const { printer } = wms.connections;
for (const method of ["GE T", "", "connect"]) {
  try {
    printer.request(method, "/a");
  } catch (e) {
    wms.log(e.message);
  }
}
printer.request("purge", "/a");
