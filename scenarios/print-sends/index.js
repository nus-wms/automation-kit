const labels = input.pages.map((page) => ({ code: page.code, title: input.get("title") }));
const answer = wms.connections["print-server"].post("/labels", { copies: input.copies, labels });
wms.log(answer.json().jobId);
