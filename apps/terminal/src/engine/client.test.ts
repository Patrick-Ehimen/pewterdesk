import { describe, expect, it, vi } from "vitest";
import { type Port, webBackend } from "./client";
import { marketIcon } from "./logos";
import type { FromWorker, ToWorker } from "./protocol";

function fakeWorker() {
  const sent: ToWorker[] = [];
  let hear: (e: { data: FromWorker }) => void = () => {};
  const port = {
    postMessage: (m: ToWorker) => sent.push(m),
    addEventListener: (_: string, handler: typeof hear) => {
      hear = handler;
    },
  } as unknown as Port;
  return { port, sent, say: (data: FromWorker) => hear({ data }) };
}

describe("webBackend", () => {
  it("answers each call with its own answer, whatever the order", async () => {
    const worker = fakeWorker();
    const backend = webBackend(worker.port);
    const first = backend.invoke("markets", { venue: "bybit" });
    const second = backend.invoke("markets", { venue: "aster" });
    worker.say({ type: "answer", id: 2, value: "aster's" });
    worker.say({ type: "answer", id: 1, value: "bybit's" });
    expect(await first).toBe("bybit's");
    expect(await second).toBe("aster's");
  });

  it("rejects with the venue's error", async () => {
    const worker = fakeWorker();
    const call = webBackend(worker.port).invoke("markets", { venue: "bybit" });
    const error = { kind: "network", detail: "timed out" };
    worker.say({ type: "refused", id: 1, error });
    await expect(call).rejects.toEqual(error);
  });

  it("passes a stream's events to its channel until it's unsubscribed", async () => {
    const worker = fakeWorker();
    const backend = webBackend(worker.port);
    const onEvent = { onmessage: vi.fn() };
    const opened = backend.invoke<number>("subscribe_trades", {
      venue: "bybit",
      market: "BTCUSDT",
      onEvent,
    });
    // The channel stays here: a function can't cross to a worker.
    expect(worker.sent[0]).toEqual({
      type: "subscribe",
      id: 1,
      command: "subscribe_trades",
      args: { venue: "bybit", market: "BTCUSDT" },
    });
    worker.say({ type: "answer", id: 1, value: 1 });
    const id = await opened;
    worker.say({ type: "event", id: 1, event: "a" });
    await backend.invoke("unsubscribe", { id });
    worker.say({ type: "event", id: 1, event: "b" });
    expect(onEvent.onmessage.mock.calls).toEqual([["a"]]);
    expect(worker.sent[1]).toEqual({ type: "unsubscribe", id: 1 });
  });

  it("never sends the worker a trading, account or key command", async () => {
    const worker = fakeWorker();
    const backend = webBackend(worker.port);
    for (const command of ["place_order", "cancel_order", "connect_bybit_key", "store_secret"]) {
      await expect(backend.invoke(command, {})).rejects.toMatchObject({ kind: "unsupported" });
    }
    expect(worker.sent).toEqual([]);
  });
});

describe("marketIcon", () => {
  const answer = (body: string, type: string, status = 200) =>
    vi.fn(async () => new Response(body, { status, headers: { "content-type": type } }));

  it("reads Hyperliquid's logos through this site, and asks for no other venue's", async () => {
    const fetched = answer("<svg/>", "image/svg+xml");
    vi.stubGlobal("fetch", fetched);
    expect(await marketIcon("hyperliquid", "BTC")).toBe("<svg/>");
    expect(fetched).toHaveBeenCalledWith("/logos/hyperliquid/BTC.svg");
    expect(await marketIcon("bybit", "BTCUSDT")).toBeNull();
    expect(await marketIcon("hyperliquid", "../info")).toBeNull();
    expect(fetched).toHaveBeenCalledTimes(1);
    await marketIcon("hyperliquid", "kPEPE");
    expect(fetched).toHaveBeenLastCalledWith("/logos/hyperliquid/PEPE.svg");
    vi.unstubAllGlobals();
  });

  it("takes a page sent in a logo's place as no logo", async () => {
    vi.stubGlobal("fetch", answer("<!doctype html>", "text/html"));
    expect(await marketIcon("hyperliquid", "NOPE")).toBeNull();
    vi.unstubAllGlobals();
  });
});
