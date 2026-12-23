import Decimal from "decimal.js";
import { connections as servers, snippets } from "wms";

export default function () {
  event.get("data.barcode");
  event.get("data.productId");
  event.get("data.productId.article");
  event.get("data.productId.name[de]");
  event.get("data.productId.parentId.parentId.article");
  event.get("data.productId.attributes.color");
  event.get("data.productId.attributes.color.name");
  event.get("data.productId.attributes.color.name[en]");
  event.get("data.productId.attributes.grade.name");
  event.get("data.containerId.documentId");
  event.get("data.containerId.documentId[RECEIPT].number");
  event.get("data.containerId.documentId[ORDER].any.thing");
  event.get("data.containerId.size.height");
  event.get("context.userId.name");
  new Decimal(event.get("data.barcode")).plus(1);
  event.get("data.barcod"); // error
  event.get("barcode"); // error
  event.get("data"); // error
  event.get("data.size"); // error
  event.get("data.size.height"); // error
  event.get("data.barcode.length"); // error
  event.get("data.productId."); // error
  event.get("data.productId.articel"); // error
  event.get("data.productId.name[fr]"); // error
  event.get("data.productId.article[en]"); // error
  event.get("data.productId.attributes.mass.name"); // error
  event.get("data.productId.attributes.grade.name[en]"); // error
  event.get("data.containerId.documentId.number"); // error
  event.get("data.containerId.documentId[ORDERS].number"); // error
  event.get("data.containerId.documentId[RECEIPT]"); // error
  event.get("data.containerId.size"); // error
  const path = `data.${event.type}`;
  event.get(path); // error

  const { barcode, size } = event.data;
  wms.log(barcode, size.height, event.data.productId, event.context.offline, event.context.dataLanguage, event.eventId);
  event.data.barcod; // error
  event.context.user; // error
  event.language("en");
  event.language(event.context.dataLanguage);

  wms.connections["print-server"].post("/labels", { barcode }).json();
  servers.chat.get("/");
  wms.connections["print-srv"].post("/labels"); // error
  wms.connections.chta.post("/"); // error
  servers["chta"].get("/"); // error
  wms.variables.PRINTER.trim();
  wms.variables.PRINTR; // error

  wms.snippets.printLabel({ code: barcode, copies: 2, order: { number: 1 } });
  snippets.report();
  wms.snippets.printLabel({ copies: 2 }); // error
  wms.snippets.printLabel(); // error
  wms.snippets.printLabel({ code: "A", kopies: 2 }); // error
  wms.snippets.printLabel({ code: 5 }); // error
  snippets.report({ day: 1 }); // error
  wms.snippets.printLable({ code: "A" }); // error
  input; // error
  if (!barcode) return;
  return { barcode };
}
