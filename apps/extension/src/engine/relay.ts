import { ALLOWED, type FromEngine, type ToEngine, UNSUPPORTED } from "./protocol";

// Several clients (the popup, the side panel, the service worker) share one
// worker. Each client numbers its own calls; the relay gives each a number of
// its own for the worker, sends the answers back to whoever asked, and ends a
// client's streams when it goes away. It also refuses any command that isn't
// read-only market data before the worker sees it.

/** A client, as the relay needs it: `chrome.runtime.Port` in the extension. */
export interface Client {
  send(message: FromEngine): void;
}

/** The worker, as the relay needs it. */
export interface Engine {
  send(message: ToEngine): void;
}

interface Route {
  client: Client;
  /** The client's own id for it. */
  id: number;
  stream: boolean;
}

export class Relay {
  private next = 1;
  /** Worker ids to who asked. */
  private routes = new Map<number, Route>();
  /** Each client's ids to the worker's. */
  private ids = new Map<Client, Map<number, number>>();

  constructor(private readonly engine: Engine) {}

  /** Clients connected now. */
  get clients(): number {
    return this.ids.size;
  }

  attach(client: Client) {
    if (!this.ids.has(client)) this.ids.set(client, new Map());
  }

  /** A client went away: its streams end, its pending calls are dropped. */
  detach(client: Client) {
    const mine = this.ids.get(client);
    this.ids.delete(client);
    if (!mine) return;
    for (const workerId of mine.values()) {
      const route = this.routes.get(workerId);
      this.routes.delete(workerId);
      if (route?.stream) this.engine.send({ type: "unsubscribe", id: workerId });
    }
  }

  fromClient(client: Client, message: ToEngine) {
    this.attach(client);
    const mine = this.ids.get(client) as Map<number, number>;
    if (message.type === "unsubscribe") {
      const workerId = mine.get(message.id);
      mine.delete(message.id);
      if (workerId === undefined) return;
      this.routes.delete(workerId);
      this.engine.send({ type: "unsubscribe", id: workerId });
      return;
    }
    if (!ALLOWED.has(message.command)) {
      client.send({ type: "refused", id: message.id, error: UNSUPPORTED });
      return;
    }
    const workerId = this.next++;
    mine.set(message.id, workerId);
    this.routes.set(workerId, {
      client,
      id: message.id,
      stream: message.type === "subscribe",
    });
    this.engine.send({ ...message, id: workerId });
  }

  fromEngine(message: FromEngine) {
    const route = this.routes.get(message.id);
    if (!route) return;
    route.client.send({ ...message, id: route.id });
    // A call is done once answered; a stream lives until it's refused or ended.
    const done = message.type === "refused" || (message.type === "answer" && !route.stream);
    if (done) {
      this.routes.delete(message.id);
      this.ids.get(route.client)?.delete(route.id);
    }
  }
}
