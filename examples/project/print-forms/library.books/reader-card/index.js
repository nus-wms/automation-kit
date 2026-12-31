export default function () {
  const readers = input.rows("loans").map((loan) => `${loan.field("readerId.name")}, ${loan.label("takenOn")}`);
  wms.connections["print-server"].post("/cards", {
    printer: wms.variables.PRINTER,
    title: input.get("title"),
    readers,
    copies: input.copies,
  });
}
