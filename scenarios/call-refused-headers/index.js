const { printer } = wms.connections;
const wrong = { Host: "a", "Content-Length": 1, "proxy-x": "a", TE: "a", "a b": "c", "": "c", "X-A": "a\nb", "X-B": "ї" };
for (const [name, value] of Object.entries(wrong)) {
  try {
    printer.get("/a", { headers: { [name]: value } });
  } catch (e) {
    wms.log(e.name, e.message);
  }
}
printer.get("/a", { headers: { "X-Ok": "\ta~ é" } });
printer.get("/a", { headers: { Cookie: "a=1", host: "b" } });
