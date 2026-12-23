import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProject } from "@nus-wms/automation-kit";

const subscription = loadProject().subscription("discrepancy-alarm");

const messages = (planned, executed) =>
  subscription
    .run({
      event: { data: { planned, executed } },
      variables: { CHAT_CHANNEL: "shift" },
      connections: { chat: {} },
    })
    .requests.map(({ json }) => json.text);

test("a difference is told exactly", () => assert.deepEqual(messages("0.1", "0.3"), ["Discrepancy: 0.2"]));

test("equal quantities are not told", () => assert.deepEqual(messages("5", "5.0"), []));

test("a discrepancy without quantities is not told", () => assert.deepEqual(messages(null, "3"), []));
