const LIMIT = 2;

export default function check() {
  report(event.data.quantity > LIMIT ? "many" : few);
}

(function () {})();
const few = "few";
function report(text) {
  wms.log(text);
}
