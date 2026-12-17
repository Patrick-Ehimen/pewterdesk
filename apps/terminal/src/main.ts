// The web terminal: the desktop app's frontend, with the venue adapters
// running in this tab as WebAssembly where the desktop has its Rust shell.
// Read-only market data and paper trading: no key is taken or kept here.
import { installWebBackend } from "../../desktop/src/api/shell";
import { loadOnboarding, saveOnboarding } from "../../desktop/src/lib/onboarding";
import { PAPER_VENUES } from "../../desktop/src/lib/paper";
import { setPaperMode } from "../../desktop/src/lib/paperStore";
import { queueTour } from "../../desktop/src/lib/tour";
import { startEngine } from "./engine/client";
import { waitForBigScreen } from "./screen";

async function start() {
  const root = document.getElementById("root");
  if (!root) throw new Error("#root element missing from index.html");
  await waitForBigScreen(root);

  installWebBackend(startEngine());
  // The desktop's first-run setup is about keys and the keychain; here the
  // terminal opens straight away, on every venue, with the walkthrough.
  const setup = loadOnboarding();
  if (!setup.done) {
    saveOnboarding({ ...setup, done: true });
    queueTour();
  }

  // No account can connect here, so orders go to the paper one.
  for (const venue of PAPER_VENUES) setPaperMode(venue, true);

  // Only now: it starts the app as it loads.
  await import("../../desktop/src/main");
}

void start();
