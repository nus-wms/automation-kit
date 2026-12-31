wms.log(input.get("title"), input.get("title[uk]"), input.get("state"), input.label("state"));
wms.log(input.get("shelfId.code"), input.label("shelfId.code"));
wms.log(input.rows("loans").map((row) => [row.field("readerId.name"), row.field("days"), row.label("days")]));
wms.log(input.rows("holds").length, input.pages, input.copies);
wms.log(input.user, input.form, input.language);
