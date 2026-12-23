JSON.stringify = () => "broken";
JSON.parse = () => ({});
Object.keys = () => [];
Array.isArray = () => false;
Array.prototype.push = () => 0;
String = () => "broken";
const answer = wms.connections.printer.post("/a", { list: [1] }, { query: { b: [1, 2] } });
wms.log(answer.status, wms.snippets.add({ a: 1 }), event.get("data.barcode"));
