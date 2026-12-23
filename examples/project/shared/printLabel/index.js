export default function () {
  const { printer, article, barcode, copies = 1 } = input;
  const answer = wms.connections["print-server"].post("/labels", { printer, article, barcode, copies });
  return answer.json().jobId;
}
