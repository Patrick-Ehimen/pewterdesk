import { ENGINE_PORT, type FromEngine, type StreamEvent, type ToEngine } from "./protocol";

// The engine as the popup, the side panel and the service worker use it: calls
// that answer once and streams that send until ended, over one port to the
// offscreen document (src/offscreen). Read-only market data only; the
// offscreen document refuses anything else.

/** What the client needs of a port; `chrome.runtime.Port` in the extension. */
export interface PortLike {
  postMessage(message: ToEngine): void;
  onMessage: { addListener(fn: (message: FromEngine) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
  disconnect(): void;
}

/** A `VenueError` as the engine refuses with it. */
export interface EngineError {
  kind: string;
  detail?: string;
}

export interface Engine {
  call<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  /** Streams `command`'s updates to `onUpdate`; the returned function ends it. */
  subscribe<T>(
    command: string,
    args: Record<string, unknown>,
    onUpdate: (data: T) => void,
    onEnd?: (error?: EngineError) => void,
  ): () => void;
  close(): void;
}

const disconnected: EngineError = { kind: "network", detail: "the engine went away" };

export function engineOver(port: PortLike): Engine {
  let next = 1;
  const calls = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
  const streams = new Map<
    number,
    { onUpdate: (d: unknown) => void; onEnd?: (e?: EngineError) => void }
  >();
  let gone = false;
  const send = (m: ToEngine) => {
    if (!gone) port.postMessage(m);
  };

  port.onMessage.addListener((m) => {
    if (m.type === "event") {
      const stream = streams.get(m.id);
      const event = m.event as StreamEvent<unknown>;
      if (!stream) return;
      if (event.event === "update") stream.onUpdate(event.data);
      else {
        streams.delete(m.id);
        stream.onEnd?.();
      }
      return;
    }
    const call = calls.get(m.id);
    if (call) {
      calls.delete(m.id);
      if (m.type === "answer") call.resolve(m.value);
      else call.reject(m.error);
      return;
    }
    if (m.type === "refused") {
      const stream = streams.get(m.id);
      streams.delete(m.id);
      stream?.onEnd?.(m.error as EngineError);
    }
  });

  port.onDisconnect.addListener(() => {
    gone = true;
    for (const call of calls.values()) call.reject(disconnected);
    for (const stream of streams.values()) stream.onEnd?.(disconnected);
    calls.clear();
    streams.clear();
  });

  return {
    call<T>(command: string, args: Record<string, unknown> = {}) {
      if (gone) return Promise.reject(disconnected);
      const id = next++;
      return new Promise<T>((resolve, reject) => {
        calls.set(id, { resolve: resolve as (v: unknown) => void, reject });
        send({ type: "call", id, command, args });
      });
    },
    subscribe<T>(
      command: string,
      args: Record<string, unknown>,
      onUpdate: (data: T) => void,
      onEnd?: (error?: EngineError) => void,
    ) {
      const id = next++;
      if (gone) {
        onEnd?.(disconnected);
        return () => {};
      }
      streams.set(id, { onUpdate: onUpdate as (d: unknown) => void, onEnd });
      send({ type: "subscribe", id, command, args });
      return () => {
        if (streams.delete(id)) send({ type: "unsubscribe", id });
      };
    },
    close() {
      gone = true;
      port.disconnect();
    },
  };
}

/** The first update of a stream, then the stream is ended: a snapshot. */
export function snapshot<T>(
  engine: Engine,
  command: string,
  args: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let stop = () => {};
    const timer = setTimeout(() => {
      stop();
      reject({ kind: "network", detail: "no answer in time" } satisfies EngineError);
    }, timeoutMs);
    stop = engine.subscribe<T>(
      command,
      args,
      (data) => {
        clearTimeout(timer);
        stop();
        resolve(data);
      },
      (error) => {
        clearTimeout(timer);
        reject(error ?? { kind: "network", detail: "the stream ended" });
      },
    );
  });
}

/**
 * Connects to the offscreen engine, asking the service worker to start it
 * first. For extension pages and the service worker, never content scripts:
 * those ask the service worker instead (`quote`).
 */
export async function connectEngine(): Promise<Engine> {
  await chrome.runtime.sendMessage({ type: "engine:ensure" });
  return engineOver(chrome.runtime.connect({ name: ENGINE_PORT }) as unknown as PortLike);
}
