const answer = wms.connections.printer.get("/a");
wms.log(answer.status, answer.json());
