import { t } from "@pewterdesk/ui";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { isWeb } from "./shell";

/**
 * PewterDesk Cloud (`src-tauri/src/cloud.rs`): the hosted store for the plan,
 * playbooks, journal and trade notes, PewterDesk AI's chats and the Backtest
 * page's last runs. Every request is built and sent by
 * Rust; the page names a collection and hands over a record's data. The
 * session's tokens never reach the page.
 */

export type Collection =
  | "plans"
  | "playbooks"
  | "journalDays"
  | "tradeNotes"
  | "ideas"
  | "notes"
  | "backtestHistory";

export interface CloudRecord<T = unknown> {
  id?: string;
  accountKey?: string;
  /** `YYYY-MM-DD`, UTC. */
  day?: string;
  tradeKey?: string;
  playbookId?: string;
  data: T;
  updatedAt?: string;
}

export interface CloudQuery {
  accountKey?: string;
  from?: string;
  to?: string;
  tradeKey?: string;
  playbookId?: string;
}

export interface CloudStatus {
  configured: boolean;
  email: string | null;
}

type RustCloudError =
  | { kind: "notConfigured" }
  | { kind: "signedOut" }
  | { kind: "invalid"; detail: string }
  | { kind: "rejected"; detail: string }
  | { kind: "network"; detail: string };

/** An error from the cloud, with whether it means "sign in again". */
export class CloudError extends Error {
  constructor(
    message: string,
    readonly signedOut = false,
  ) {
    super(message);
  }
}

function describe(raw: unknown): CloudError {
  const e = raw as RustCloudError | undefined;
  switch (e?.kind) {
    case "notConfigured":
      return new CloudError(t("cloud.err.notConfigured"));
    case "signedOut":
      return new CloudError(t("cloud.err.signedOut"), true);
    case "invalid":
      return new CloudError(t("cloud.err.invalid", { detail: e.detail }));
    case "rejected":
      return new CloudError(e.detail);
    case "network":
      return new CloudError(e.detail);
    default:
      return new CloudError(typeof raw === "string" ? raw : t("cloud.err.unknown"));
  }
}

async function call<T>(
  command: string,
  args?: Record<string, unknown> | Uint8Array,
  headers?: Record<string, string>,
): Promise<T> {
  if (!isTauri()) throw new CloudError(t(isWeb() ? "error.notOnWeb" : "error.noTauri"));
  try {
    return await invoke<T>(command, args, headers ? { headers } : undefined);
  } catch (e) {
    throw describe(e);
  }
}

/** What a shared chart's page says about it, as Rust checked and stored it. */
export interface ShareData {
  venue: string;
  market: string;
  symbol: string;
  interval: string;
  width: number;
  height: number;
}

/** A chart shared by link: anyone with `url` sees its picture. */
export interface SharedChart {
  id: string;
  url: string;
  data: ShareData;
  /** When it was shared, as the store wrote it (ISO 8601). */
  createdAt: string;
}

export const cloudClient = {
  /**
   * Shares a chart's picture (a PNG) by link, public to anyone who has it.
   * The labels go as headers; Rust checks each and picks the id.
   */
  shareChart: (
    png: Uint8Array,
    label: { venue: string; market: string; symbol: string; interval: string },
  ) =>
    call<SharedChart>("cloud_share_chart", png, {
      "x-pd-venue": label.venue,
      "x-pd-market": label.market,
      "x-pd-symbol": label.symbol,
      "x-pd-interval": label.interval,
    }),
  /** The signed-in trader's shared charts, newest first. */
  shares: () => call<SharedChart[]>("cloud_shares"),
  /** Takes a shared chart down: its link shows nothing after. */
  deleteShare: (id: string) => call<void>("cloud_delete_share", { id }),
  status: () => call<CloudStatus>("cloud_status"),
  sendCode: (email: string) => call<void>("cloud_send_code", { email }),
  verify: (email: string, code: string) => call<string>("cloud_verify", { email, code }),
  signOut: () => call<void>("cloud_sign_out"),
  list: <T>(collection: Collection, query?: CloudQuery) =>
    call<CloudRecord<T>[]>("cloud_list", { collection, query }),
  put: <T>(collection: Collection, record: CloudRecord<T>) =>
    call<CloudRecord<T>>("cloud_put", { collection, record }),
  remove: (collection: Collection, id: string) => call<void>("cloud_delete", { collection, id }),
  /** Stores a PNG or JPEG; returns its path for a record to name. */
  upload: (bytes: Uint8Array) => call<string>("cloud_upload", bytes),
  /** An attachment as a `data:` URL (the CSP's `img-src` allows those, not `blob:`). */
  attachment: async (path: string): Promise<string> => {
    const bytes = await call<ArrayBuffer>("cloud_attachment", { path });
    const type = path.endsWith(".png") ? "image/png" : "image/jpeg";
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new CloudError(t("cloud.err.unknown")));
      reader.readAsDataURL(new Blob([bytes], { type }));
    });
  },
  removeAttachment: (path: string) => call<void>("cloud_remove_attachment", { path }),
  /** PewterDesk AI's chats, newest first: what the list shows of each. */
  aiChats: () => call<AiChatSummary[]>("cloud_ai_chats"),
  /** One chat whole; null if it's gone. */
  aiChat: (key: string) => call<AiChatRecord | null>("cloud_ai_chat", { key }),
  /** Writes a chat: `meta` always, the messages and transcript only when given. */
  putAiChat: (key: string, parts: AiChatParts) => call<void>("cloud_put_ai_chat", { key, parts }),
  removeAiChat: (key: string) => call<void>("cloud_delete_ai_chat", { key }),
  /** A strategy's last backtest; null if none is kept. */
  backtestRun: (key: string) => call<BacktestRunRecord | null>("cloud_backtest_run", { key }),
  /** Keeps a strategy's run, replacing the one before. */
  putBacktestRun: (key: string, run: BacktestRunRecord) =>
    call<void>("cloud_put_backtest_run", { key, run }),
  removeBacktestRun: (key: string) => call<void>("cloud_delete_backtest_run", { key }),
  /** The notification centre's notifications, newest first. */
  notifications: () => call<NoteRecord[]>("cloud_notifications"),
  /** Writes notifications, new or changed (read), as one batch. */
  putNotifications: (notes: readonly NoteRecord[]) =>
    call<void>("cloud_put_notifications", { notes }),
  /** Deletes the notifications named, or every one with none named (Clear). */
  removeNotifications: (keys?: readonly string[]) =>
    call<void>("cloud_delete_notifications", { keys: keys ?? null }),
};

/** One notification as the cloud keeps it: its id, its time, and what the centre shows. */
export interface NoteRecord {
  key: string;
  at: number;
  note: unknown;
}

export interface AiChatSummary {
  key: string;
  meta: unknown;
  updatedAt: string;
}

export interface AiChatRecord {
  key: string;
  meta: unknown;
  messages: unknown;
  transcript: unknown;
}

export interface AiChatParts {
  meta: Record<string, unknown>;
  messages?: unknown[];
  transcript?: unknown;
}

/** A strategy's last backtest as the cloud keeps it. */
export interface BacktestRunRecord {
  /** When it ran, ms. */
  at: number;
  version: number;
  parts: unknown[];
}
