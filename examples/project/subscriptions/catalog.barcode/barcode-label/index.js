export default function () {
  const article = event.get("data.productId.article");
  if (!article) return;

  try {
    const job = wms.snippets.printLabel({ printer: wms.variables.PRINTER, article, barcode: event.data.barcode });
    wms.log("Sent to the printer", job);
  } catch (error) {
    if (error.name !== "HttpError") throw error;
    wms.snippets.sendMessage({ text: `No label for ${article}: ${error.message}` });
  }
}
