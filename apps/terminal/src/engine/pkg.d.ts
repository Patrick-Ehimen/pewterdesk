// The engine as the worker uses it, for a checkout that hasn't built it: CI
// typechecks without Rust. Once built, wasm-bindgen's own types are used.
declare module "*/pkg/engine" {
  export default function init(): Promise<unknown>;
  export class Desk {
    call(command: string, args: string): Promise<string>;
    subscribe(command: string, args: string, onEvent: (event: string) => void): Promise<number>;
    unsubscribe(id: number): void;
  }
}
