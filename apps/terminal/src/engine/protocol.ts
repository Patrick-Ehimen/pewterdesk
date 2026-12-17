// What the page and the worker say to each other. Arguments, answers and
// events are the desktop shell's own JSON.

export type ToWorker =
  | { type: "call"; id: number; command: string; args: Record<string, unknown> }
  /** Opens a stream; its events come back under this same `id`. */
  | { type: "subscribe"; id: number; command: string; args: Record<string, unknown> }
  | { type: "unsubscribe"; id: number };

export type FromWorker =
  | { type: "answer"; id: number; value: unknown }
  /** `error` is a `VenueError`. */
  | { type: "refused"; id: number; error: unknown }
  | { type: "event"; id: number; event: unknown };
