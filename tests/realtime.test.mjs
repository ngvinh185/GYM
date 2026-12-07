import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { watchTables } from "../js/realtime.mjs";

// Stand-in for supabase-js: records channel().on() bindings and lets the test fire change events.
function fakeClient() {
  const handlers = [];
  const state = { subscribed: false, removed: null, filters: [] };
  const channel = {
    on(type, filter, cb) {
      assert.equal(type, "postgres_changes");
      state.filters.push(filter);
      handlers.push(cb);
      return channel;
    },
    subscribe() {
      state.subscribed = true;
      return channel;
    },
  };
  return {
    state,
    channel: () => channel,
    removeChannel: (ch) => (state.removed = ch),
    fire: (i) => handlers[i]({ eventType: "UPDATE" }),
    channelObj: channel,
  };
}

test("subscribes one channel to every listed table", () => {
  const client = fakeClient();
  watchTables(client, ["courses", "schedules"], () => {});
  assert.deepEqual(client.state.filters, [
    { event: "*", schema: "public", table: "courses" },
    { event: "*", schema: "public", table: "schedules" },
  ]);
  assert.equal(client.state.subscribed, true);
});

test("a burst of changes across tables triggers one reload after the wait", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const client = fakeClient();
    let reloads = 0;
    watchTables(client, ["courses", "schedules"], () => reloads++, 300);
    client.fire(0);
    mock.timers.tick(200);
    client.fire(1);
    client.fire(0);
    mock.timers.tick(299);
    assert.equal(reloads, 0);
    mock.timers.tick(1);
    assert.equal(reloads, 1);
  } finally {
    mock.timers.reset();
  }
});

test("unsubscribe removes the channel and drops a pending reload", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const client = fakeClient();
    let reloads = 0;
    const stop = watchTables(client, ["courses"], () => reloads++);
    client.fire(0);
    stop();
    mock.timers.tick(1000);
    assert.equal(reloads, 0);
    assert.equal(client.state.removed, client.channelObj);
  } finally {
    mock.timers.reset();
  }
});
