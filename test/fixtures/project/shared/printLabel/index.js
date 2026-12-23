const { connections } = wms;
const answer = connections["print-server"].post("/labels", { printer: input.printer, article: input.article });
return answer.json().jobId;
