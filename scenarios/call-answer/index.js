const answer = wms.connections.printer.get("/a");
wms.log(answer.status, answer.statusText, answer.headers, answer.body, answer.json());
answer.status = 500;
wms.log(answer.status);
