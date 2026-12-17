// What answers the app's commands: the Tauri shell on the desktop, or in the
// web terminal (`apps/terminal`) the venue adapters as WebAssembly. Both take
// the same commands and send the same JSON, so the clients in this folder
// don't know which one they're talking to.
import { Channel, isTauri, invoke as tauriInvoke } from "@tauri-apps/api/core";

/** A stream's messages as they come; a command takes it as an argument. */
export interface MessageChannel<T> {
  onmessage: (message: T) => void;
}

export interface WebBackend {
  invoke<T>(command: string, args: Record<string, unknown>): Promise<T>;
}

let web: WebBackend | undefined;

/** The web terminal's: called once, before the app loads. */
export function installWebBackend(backend: WebBackend) {
  web = backend;
}

/** In the web terminal: no keychain, no native windows, read-only market data. */
export const isWeb = () => web !== undefined;

/** Whether anything answers commands: not in `make dev-ui`. */
export const hasBackend = () => web !== undefined || isTauri();

export const invoke = <T>(command: string, args: Record<string, unknown> = {}): Promise<T> =>
  web ? web.invoke<T>(command, args) : tauriInvoke<T>(command, args);

/** Tauri's own channel, or for the web backend a plain object it calls. */
export const openChannel = <T>(): MessageChannel<T> =>
  web ? { onmessage: () => {} } : new Channel<T>();
