export default function () {
  if (event.data.quantity > 5) return;
  wms.log(event.data.quantity, arguments.length);
}
