import { t } from "@pewterdesk/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { LuCheck, LuCopy, LuLink, LuSend, LuX } from "react-icons/lu";
import { appClient } from "../../api/appClient";
import { CloudError, cloudClient, type SharedChart } from "../../api/cloudClient";

/** The chart being shared: its picture and what it shows. */
export interface ChartToShare {
  shot: HTMLCanvasElement | undefined;
  venue: string;
  market: string;
  symbol: string;
  interval: string;
}

type Cloud = "checking" | "signedIn" | "signedOut" | "none";

const pngBytes = (canvas: HTMLCanvasElement) =>
  new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject()),
      "image/png",
    ),
  );

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** One link, with a way to copy it and to send it on Telegram or X. */
function LinkRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <div className="share-link">
      <input readOnly value={url} aria-label={t("share.link")} onFocus={(e) => e.target.select()} />
      <button
        type="button"
        className="settings-button"
        onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
      >
        {copied ? <LuCheck size={13} aria-hidden /> : <LuCopy size={13} aria-hidden />}
        {copied ? t("share.copied") : t("share.copy")}
      </button>
      <button
        type="button"
        className="settings-button"
        onClick={() => void appClient.openShare("telegram", url)}
      >
        <LuSend size={13} aria-hidden />
        {t("share.telegram")}
      </button>
      <button
        type="button"
        className="settings-button"
        onClick={() => void appClient.openShare("x", url)}
      >
        {t("share.x")}
      </button>
    </div>
  );
}

/**
 * Shares a chart's picture by link, as TradingView's chart images are: the
 * picture is shown first, with what sharing means (anyone with the link
 * sees it; the account's lines are off it), and goes up only on "Create
 * link". Below, the trader's shared charts, each of which can be taken down.
 */
export function ShareChartDialog({ chart, onClose }: { chart: ChartToShare; onClose: () => void }) {
  const preview = useMemo(() => {
    try {
      return chart.shot?.toDataURL("image/png");
    } catch {
      return undefined;
    }
  }, [chart.shot]);
  const [cloud, setCloud] = useState<Cloud>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [made, setMade] = useState<SharedChart>();
  const [shares, setShares] = useState<SharedChart[]>();
  const [sure, setSure] = useState<string>();
  const [note, setNote] = useState<string>();

  const loadShares = useCallback(() => {
    cloudClient
      .shares()
      .then(setShares, (e: Error) => setNote(t("share.loadFailed", { error: e.message })));
  }, []);

  useEffect(() => {
    cloudClient.status().then(
      (s) => {
        const state: Cloud = !s.configured ? "none" : s.email ? "signedIn" : "signedOut";
        setCloud(state);
        if (state === "signedIn") loadShares();
      },
      () => setCloud("none"),
    );
  }, [loadShares]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const create = async () => {
    if (!chart.shot) return;
    setBusy(true);
    setError(undefined);
    try {
      const share = await cloudClient.shareChart(await pngBytes(chart.shot), chart);
      setMade(share);
      setShares((list) => [share, ...(list ?? [])]);
    } catch (e) {
      if (e instanceof CloudError && e.signedOut) setCloud("signedOut");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const unshare = async (id: string) => {
    if (sure !== id) return setSure(id);
    setSure(undefined);
    try {
      await cloudClient.deleteShare(id);
      setShares((list) => list?.filter((s) => s.id !== id));
      if (made?.id === id) setMade(undefined);
      setNote(t("share.unshared"));
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="share-scrim">
      <div className="share-dialog" role="dialog" aria-modal="true" aria-label={t("share.title")}>
        <header className="share-head">
          <LuLink size={16} aria-hidden className="share-icon" />
          <h2>{t("share.title")}</h2>
          <span className="share-what">
            {chart.symbol} · {chart.interval}
          </span>
          <button
            type="button"
            className="pd-icon-button"
            aria-label={t("share.close")}
            onClick={onClose}
          >
            <LuX size={16} aria-hidden />
          </button>
        </header>

        <div className="share-body">
          {preview ? (
            <img className="share-preview" src={preview} alt={t("share.preview")} />
          ) : (
            <p className="share-warn">{t("share.noPicture")}</p>
          )}
          <p className="share-public">{t("share.public")}</p>

          {made ? (
            <LinkRow url={made.url} />
          ) : cloud === "signedOut" ? (
            <p className="share-warn">{t("share.signIn")}</p>
          ) : cloud === "none" ? (
            <p className="share-warn">{t("share.noCloud")}</p>
          ) : (
            <button
              type="button"
              className="settings-button share-create"
              disabled={busy || !preview || cloud !== "signedIn"}
              onClick={() => void create()}
            >
              <LuLink size={13} aria-hidden />
              {busy ? t("share.creating") : t("share.create")}
            </button>
          )}
          {error && <p className="share-warn">{error}</p>}

          {cloud === "signedIn" && (
            <section className="share-list" aria-label={t("share.yours")}>
              <h3>{t("share.yours")}</h3>
              {shares?.length === 0 && <p className="share-muted">{t("share.none")}</p>}
              <ul>
                {shares?.map((s) => (
                  <li key={s.id}>
                    <span className="share-row-what">
                      <b>
                        {s.data.symbol} · {s.data.interval}
                      </b>
                      <small>{when(s.createdAt)}</small>
                    </span>
                    <button
                      type="button"
                      className="settings-button"
                      onClick={() => void navigator.clipboard.writeText(s.url)}
                      title={s.url}
                    >
                      <LuCopy size={13} aria-hidden />
                      {t("share.copy")}
                    </button>
                    <button
                      type="button"
                      className={`settings-button${sure === s.id ? " share-sure" : ""}`}
                      onBlur={() => setSure(undefined)}
                      onClick={() => void unshare(s.id)}
                    >
                      {sure === s.id ? t("share.unshareSure") : t("share.unshare")}
                    </button>
                  </li>
                ))}
              </ul>
              {note && (
                <p className="share-muted" role="status">
                  {note}
                </p>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
