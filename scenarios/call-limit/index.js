const { printer } = wms.connections;
for (let i = 0; i < 20; i++) printer.get("/" + i);
try {
  printer.get("/20");
} catch (e) {
  wms.log(e.name, e.message);
}
printer.get("/21");
