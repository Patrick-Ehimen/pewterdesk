import { describe, expect, it } from "vitest";
import type { FromEngine, ToEngine } from "./protocol";
import { type Client, Relay } from "./relay";

function setup() {
  const toEngine: ToEngine[] = [];
  const relay = new Relay({ send: (m) => toEngine.push(m) });
  const client = () => {
    const got: FromEngine[] = [];
    const c: Client & { got: FromEngine[] } = { send: (m) => got.push(m), got };
    return c;
  };
  return { relay, toEngine, client };
}

describe("Relay", () => {
  it("gives each client's calls ids of their own and answers the right one", () => {
    const { relay, toEngine, client } = setup();
    const a = client();
    const b = client();
    relay.fromClient(a, { type: "call", id: 1, command: "markets", args: { venue: "bybit" } });
    relay.fromClient(b, { type: "call", id: 1, command: "markets", args: { venue: "aster" } });
    expect(toEngine.map((m) => m.id)).toEqual([1, 2]);

    relay.fromEngine({ type: "answer", id: 2, value: ["aster"] });
    expect(a.got).toEqual([]);
    expect(b.got).toEqual([{ type: "answer", id: 1, value: ["aster"] }]);
  });

  it("refuses anything that isn't read-only market data before the worker", () => {
    const { relay, toEngine, client } = setup();
    const a = client();
    for (const command of ["place_order", "cancel_order", "account", "store_secret"]) {
      relay.fromClient(a, { type: "call", id: 7, command, args: {} });
    }
    relay.fromClient(a, { type: "subscribe", id: 8, command: "subscribe_account", args: {} });
    expect(toEngine).toEqual([]);
    expect(a.got.every((m) => m.type === "refused")).toBe(true);
    expect(a.got).toHaveLength(5);
  });

  it("passes stream events through until the client unsubscribes", () => {
    const { relay, toEngine, client } = setup();
    const a = client();
    relay.fromClient(a, {
      type: "subscribe",
      id: 3,
      command: "subscribe_market_summaries",
      args: { venue: "hyperliquid" },
    });
    relay.fromEngine({ type: "answer", id: 1, value: 1 });
    relay.fromEngine({ type: "event", id: 1, event: { event: "update", data: [] } });
    expect(a.got.map((m) => [m.type, m.id])).toEqual([
      ["answer", 3],
      ["event", 3],
    ]);
    relay.fromClient(a, { type: "unsubscribe", id: 3 });
    expect(toEngine.at(-1)).toEqual({ type: "unsubscribe", id: 1 });
    relay.fromEngine({ type: "event", id: 1, event: { event: "update", data: [] } });
    expect(a.got).toHaveLength(2);
  });

  it("ends a client's streams when it goes away", () => {
    const { relay, toEngine, client } = setup();
    const a = client();
    relay.fromClient(a, {
      type: "subscribe",
      id: 1,
      command: "subscribe_trades",
      args: { venue: "bybit", market: "BTCUSDT" },
    });
    relay.fromClient(a, { type: "call", id: 2, command: "markets", args: { venue: "bybit" } });
    expect(relay.clients).toBe(1);
    relay.detach(a);
    expect(relay.clients).toBe(0);
    expect(toEngine.filter((m) => m.type === "unsubscribe")).toEqual([
      { type: "unsubscribe", id: 1 },
    ]);
  });
});
