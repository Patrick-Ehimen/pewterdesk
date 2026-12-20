// The engine: the web terminal's worker (the venue adapters as WebAssembly,
// crates/wasm) in this offscreen document, shared by every page of the
// extension over ports. A service worker can't keep sockets open, and the
// popup closes whenever it loses focus, so the venues' sockets live here.
// Read-only market data only: the relay refuses anything else.
import type { FromEngine, ToBackground, ToEngine } from "../engine/protocol";
import { ENGINE_PORT } from "../engine/protocol";
import { type Client, Relay } from "../engine/relay";

/** How long with no client before the service worker is told it may close this. */
const IDLE_MS = 60_000;

const worker = new Worker(new URL("../../../terminal/src/engine/worker.ts", import.meta.url), {
  type: "module",
});
const relay = new Relay({ send: (m) => worker.postMessage(m) });
worker.addEventListener("message", (e: MessageEvent<FromEngine>) => relay.fromEngine(e.data));

let idle: ReturnType<typeof setTimeout> | undefined;
function watchIdle() {
  clearTimeout(idle);
  if (relay.clients > 0) return;
  idle = setTimeout(() => {
    void chrome.runtime.sendMessage({ type: "engine:idle" } satisfies ToBackground);
  }, IDLE_MS);
}

chrome.runtime.onConnect.addListener((port) => {
  // Only the extension's own pages and service worker, by the URL they run
  // at; a content script runs at the site's URL and never gets a port here
  // (it asks the service worker for quotes instead).
  const own = chrome.runtime.getURL("");
  if (port.name !== ENGINE_PORT) return;
  if (!port.sender?.url?.startsWith(own)) {
    port.disconnect();
    return;
  }
  const client: Client = { send: (m) => port.postMessage(m) };
  relay.attach(client);
  watchIdle();
  port.onMessage.addListener((m: ToEngine) => relay.fromClient(client, m));
  port.onDisconnect.addListener(() => {
    relay.detach(client);
    watchIdle();
  });
});

watchIdle();
