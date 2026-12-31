const row = input.rows("loans")[0];
for (const read of [
  () => input.get("shelfId.code"),
  () => input.label("title"),
  () => input.rows("holds"),
  () => row.field("title"),
  () => row.label("readerId.name"),
  () => input.get(),
]) {
  try {
    read();
  } catch (error) {
    wms.log(error.name + ": " + error.message);
  }
}
