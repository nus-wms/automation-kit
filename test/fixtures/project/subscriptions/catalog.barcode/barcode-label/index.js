const article = event.get("data.productId.article");
const job = wms.snippets.printLabel({ printer: wms.variables.PRINTER, article });
wms.log("sent", job);
