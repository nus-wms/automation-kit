class LabelError extends Error {
  name = "LabelError";
}
try {
  throw new LabelError("A");
} catch (e) {
  wms.log(e.name, e.message, e instanceof LabelError, e instanceof Error);
}
const e = new Error("lost");
e.name = "PrinterError";
throw e;
