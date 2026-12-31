export default function () {
  input.get("article");
  input.get("name[de]");
  input.get("parentId.parentId.name");
  input.label("parentId.article");
  input.get("attributes.color.name[en]");
  for (const row of input.rows("places")) row.field("code") + row.label("documentId[RECEIPT].number");
  const rows = input.rows("places").map((row) => ({ code: row.field("size.height") }));
  input.rows("notes")[0].field("any.thing");
  input.get("articel"); // error
  input.get("article.length"); // error
  input.get("name[fr]"); // error
  input.label("parentId.nam"); // error
  input.get("code"); // error
  input.rows("place"); // error
  for (const row of input.rows("places")) row.field("article"); // error
  input.rows("places")[0].field("documentId.number"); // error
  input.rows("places")[0].label("size"); // error
  input.rows("places")[0].cell("code"); // error
  const { pages, copies, user, form, language } = input;
  const path = `parentId.${form.name}`;
  input.get(path); // error

  wms.log(pages[0].width.trim(), copies.toFixed(), user.name.trim(), form.id.trim(), language.trim());
  input.fields; // error
  input.copies = 2; // error
  event.get("data.barcode"); // error
  wms.connections["print-server"].post("/labels", { rows });
  wms.connections.fax.get("/"); // error
  return wms.snippets.printLabel({ code: input.get("article") });
}
