const values = await Promise.all([1, Promise.resolve(2), (async () => 3)()]);
wms.log(values);
queue();
async function queue() {
  await null;
  wms.log("after");
}
