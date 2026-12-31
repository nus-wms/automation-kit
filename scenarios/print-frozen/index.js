input = {};
const row = input.rows("loans")[0];
for (const change of [
  () => (input.pages[0].code = "X"),
  () => input.pages.push({}),
  () => (input.user.name = "X"),
  () => (input.get = () => "X"),
  () => (row.field = () => "X"),
  () => input.rows("loans").push(row),
]) {
  try {
    change();
  } catch {}
}
wms.log(input.pages, input.user.name, input.get("title"), row.field("days"), input.rows("loans").length);
wms.log(Object.isFrozen(input));
