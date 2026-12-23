export default function () {
  if (!event.data.barcode) return;
  return wms.snippets.printLabel({ barcode: event.data.barcode });
}
