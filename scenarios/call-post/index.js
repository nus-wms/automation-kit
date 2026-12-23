const answer = wms.connections.printer.post("/labels", { code: event.data.barcode, copies: [1, null] });
wms.log(answer.status, answer.json().job);
