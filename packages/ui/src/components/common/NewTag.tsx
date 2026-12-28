import { t } from "../../i18n";

/** Marks a feature built lately (`lib/newFeatures.ts`); a dot where there's no room for the word. */
export function NewTag({ dot }: { dot?: boolean }) {
  return dot ? (
    <span className="pd-new-dot">
      <span className="pd-visually-hidden">{t("feature.new")}</span>
    </span>
  ) : (
    <span className="pd-new-tag">{t("feature.new")}</span>
  );
}
