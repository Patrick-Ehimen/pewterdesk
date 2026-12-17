// The venue adapters (crates/wasm), in a worker of their own: reading several
// hundred markets never holds up the page, and a background tab's timers
// aren't slowed down here as they are in the page.
import init, { Desk } from "./pkg/engine";
import type { FromWorker, ToWorker } from "./protocol";

const post = (message: FromWorker) => postMessage(message);

/** A rejection as the `VenueError` it carries, or as a failure of our own. */
function venueError(raw: unknown): unknown {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      // Not ours; said below.
    }
  }
  return { kind: "network", detail: "the venue engine failed" };
}

const desk = init().then(() => new Desk());

/** The page's stream ids to the engine's; undefined while one is opening. */
const streams = new Map<number, number | undefined>();

async function handle(message: ToWorker) {
  const { id } = message;
  try {
    const engine = await desk;
    switch (message.type) {
      case "call": {
        const answer = await engine.call(message.command, JSON.stringify(message.args));
        post({ type: "answer", id, value: JSON.parse(answer) });
        return;
      }
      case "subscribe": {
        streams.set(id, undefined);
        const stream: number = await engine.subscribe(
          message.command,
          JSON.stringify(message.args),
          (event: string) => post({ type: "event", id, event: JSON.parse(event) }),
        );
        // Ended by the page while it was opening.
        if (!streams.has(id)) engine.unsubscribe(stream);
        else streams.set(id, stream);
        post({ type: "answer", id, value: id });
        return;
      }
      case "unsubscribe": {
        const stream = streams.get(id);
        streams.delete(id);
        if (stream !== undefined) engine.unsubscribe(stream);
      }
    }
  } catch (error) {
    streams.delete(id);
    post({ type: "refused", id, error: venueError(error) });
  }
}

addEventListener("message", (e: MessageEvent<ToWorker>) => void handle(e.data));
