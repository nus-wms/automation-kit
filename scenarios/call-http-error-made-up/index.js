const e = new Error("made up");
throw Object.assign(e, { name: "HttpError", connection: "printer", status: 500, statusText: "x" });
