import api, { connections, log, snippets, variables } from "wms";

event.language("uk");
const { offline, dataLanguage, userId, deviceId, warehouseId } = event.context;
log(
  event.eventId,
  event.type,
  event.schemaVersion + 1,
  event.occurredAt.slice(0, 10),
  offline,
  dataLanguage,
  userId,
  deviceId,
  warehouseId,
);
log(event.data.lines[0].quantity, event.get("data.productId.article"), input.printer);

const printer = connections["print-server"];
const options = { query: { copies: 2, tag: ["a", "b"] }, headers: { "X-Trace": "1" } };
for (const answer of [
  printer.get("/jobs", options),
  printer.delete("/jobs/1"),
  printer.head("/jobs"),
  printer.post("/jobs", { article: "MP-60" }, options),
  printer.put("/jobs/1", "text"),
  printer.patch("/jobs/1", [1]),
  printer.request("OPTIONS", "/jobs", { ...options, body: null }),
]) {
  wms.log(answer.status + 1, answer.statusText.length, answer.headers["content-type"], answer.body.trim());
  wms.log(answer.json().jobId, printer.code);
}

const job = snippets.printLabel({ printer: variables.PRINTER.trim() });
api.log(job.id, wms.connections.erp.code, wms.variables.PRINTER, wms.snippets.total());
console.log(1);
console.info(1);
console.debug(1);
console.warn(1);
console.error(1);
