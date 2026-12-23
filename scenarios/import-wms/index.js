import api, { connections as con, variables, snippets, log } from "wms";
log(api === wms, con === wms.connections, variables === wms.variables, snippets === wms.snippets, log === wms.log);
con.nope;
