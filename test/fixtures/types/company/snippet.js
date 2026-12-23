export default function () {
  const { code, copies = 1 } = input;
  console.log(code.trim(), copies.toFixed(), input.order.number.anything, input["code"]);
  input.kode; // error
  input.copies.trim(); // error
  event.get("data.barcode"); // error
  wms.connections.fax.get("/"); // error
  return wms.connections.chat.get("/").json();
}
