import type { VenueId } from "@pewterdesk/core";
import type { MessageChannel, WebBackend } from "../../../desktop/src/api/shell";
import { marketIcon } from "./logos";
import type { FromWorker, ToWorker } from "./protocol";

/** The commands crates/wasm answers; anything else is the desktop's only. */
const CALLS: ReadonlySet<string> = new Set([
  "markets",
  "order_book",
  "announcements",
  "event_odds",
  "candles",
  "trades_between",
  "open_interest_history",
  "long_short_ratio",
  "funding_history",
]);

const unsupported = { kind: "unsupported", detail: "the web terminal" };

/** What the page needs of a worker; the tests have one of their own. */
export type Port = Pick<Worker, "postMessage" | "addEventListener">;

/** The app's commands, answered by the venue adapters in `port`'s worker. */
export function webBackend(port: Port): WebBackend {
  let nextId = 1;
  const waiting = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (e: unknown) => void }
  >();
  const streams = new Map<number, MessageChannel<unknown>>();
  const send = (message: ToWorker) => port.postMessage(message);

  port.addEventListener("message", (e) => {
    const message = (e as MessageEvent<FromWorker>).data;
    if (message.type === "event") {
      streams.get(message.id)?.onmessage(message.event);
      return;
    }
    const call = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.type === "answer") {
      call?.resolve(message.value);
    } else {
      streams.delete(message.id);
      call?.reject(message.error);
    }
  });

  return {
    invoke: <T>(command: string, args: Record<string, unknown>): Promise<T> => {
      if (command === "unsubscribe") {
        const id = args.id as number;
        streams.delete(id);
        send({ type: "unsubscribe", id });
        return Promise.resolve(undefined as T);
      }
      if (command === "market_icon") {
        return marketIcon(args.venue as VenueId, args.market as string) as Promise<T>;
      }
      if (command === "coin_logo") return Promise.resolve(null as T);
      const stream = command.startsWith("subscribe_");
      if (!stream && !CALLS.has(command)) return Promise.reject(unsupported);
      const id = nextId++;
      return new Promise<T>((resolve, reject) => {
        waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
        if (stream) {
          const { onEvent, ...rest } = args;
          streams.set(id, onEvent as MessageChannel<unknown>);
          send({ type: "subscribe", id, command, args: rest });
        } else {
          send({ type: "call", id, command, args });
        }
      });
    },
  };
}

export const startEngine = () =>
  webBackend(new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
