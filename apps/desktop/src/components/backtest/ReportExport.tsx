import { logo } from "@pewterdesk/assets";
import type { RunResult } from "@pewterdesk/core";
import { loadImage, sharePalette, t, toast, toastError } from "@pewterdesk/ui";
import { LuClipboardCopy, LuDownload, LuImage } from "react-icons/lu";
import { appClient } from "../../api/appClient";
import { drawReportCard, figuresOf, reportText } from "../../lib/backtestExport";
import type { LabStrategy } from "../../lib/backtestLab";

/** The card is drawn at twice its size, for a sharp image. */
const SCALE = 2;

/**
 * The report, taken elsewhere: copied as text, or as an image card - copied,
 * or saved to Downloads (Rust picks the folder and the name).
 */
export function ReportExport({
  strategy,
  run,
  market,
}: {
  strategy: LabStrategy;
  run: RunResult;
  /** The market, or markets, the run is of. */
  market: string;
}) {
  const figures = () => figuresOf(strategy, run, market);
  const png = async () => {
    const brand = (await loadImage(logo.horizontal.darkBg)) ?? undefined;
    const canvas = document.createElement("canvas");
    drawReportCard(canvas, figures(), sharePalette(), brand, SCALE);
    return new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
    );
  };
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(reportText(figures()));
      toast({ title: t("bt.export.title"), body: t("bt.export.textCopied") });
    } catch (err) {
      toastError(t("bt.export.title"), err, t("share.failed"));
    }
  };
  const copyImage = async () => {
    try {
      // The promise goes straight in, inside the click, as WebKit requires.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
      toast({ title: t("bt.export.title"), body: t("share.copied") });
    } catch (err) {
      toastError(t("bt.export.title"), err, t("share.failed"));
    }
  };
  const save = async () => {
    try {
      const path = await appClient.saveReportImage(await png());
      toast({ title: t("bt.export.title"), body: t("share.saved", { path }) });
    } catch (err) {
      toastError(t("bt.export.title"), err, t("share.failed"));
    }
  };
  return (
    <div className="lab-rep-export">
      <span className="lab-dim">{t("bt.export.lead")}</span>
      <button type="button" className="lab-btn small" onClick={() => void copyText()}>
        <LuClipboardCopy size={12} aria-hidden />
        {t("bt.export.copyText")}
      </button>
      <button type="button" className="lab-btn small" onClick={() => void copyImage()}>
        <LuImage size={12} aria-hidden />
        {t("bt.export.copyImage")}
      </button>
      <button type="button" className="lab-btn small" onClick={() => void save()}>
        <LuDownload size={12} aria-hidden />
        {t("bt.export.save")}
      </button>
    </div>
  );
}
