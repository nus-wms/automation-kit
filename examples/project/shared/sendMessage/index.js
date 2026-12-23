export default function () {
  wms.connections.chat.post("/messages", { channel: wms.variables.CHAT_CHANNEL, text: input.text });
}
