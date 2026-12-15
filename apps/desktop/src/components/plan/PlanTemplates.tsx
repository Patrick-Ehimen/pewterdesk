import { t } from "@pewterdesk/ui";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  LuActivity,
  LuArrowLeftRight,
  LuClock,
  LuFlag,
  LuLayers,
  LuList,
  LuNewspaper,
  LuNotebookPen,
  LuPlus,
  LuSearch,
  LuShield,
  LuSprout,
  LuUser,
  LuZap,
} from "react-icons/lu";
import { cloudClient } from "../../api/cloudClient";
import { newPlan, normalizePlan, type Plan } from "../../lib/journal";
import {
  mergeTemplate,
  PLAN_TEMPLATES,
  type PlanTemplate,
  planFromTemplate,
  type TemplateGroup,
  templateDesc,
  templateName,
} from "../../lib/planTemplates";
import { DayStrip } from "./builderParts";
import type { PlanContext } from "./PlanPage";
import { Segment } from "./parts";

const TEMPLATE_ICONS: Record<string, ReactNode> = {
  day: <LuClock size={14} aria-hidden />,
  prop: <LuFlag size={14} aria-hidden />,
  funded: <LuShield size={14} aria-hidden />,
  scalper: <LuZap size={14} aria-hidden />,
  swing: <LuActivity size={14} aria-hidden />,
  position: <LuLayers size={14} aria-hidden />,
  news: <LuNewspaper size={14} aria-hidden />,
  meanrev: <LuArrowLeftRight size={14} aria-hidden />,
  small: <LuSprout size={14} aria-hidden />,
  journal: <LuNotebookPen size={14} aria-hidden />,
  copy: <LuUser size={14} aria-hidden />,
};

type Filter = "all" | TemplateGroup;
const BLANK = "blank";

interface OtherPlan {
  accountKey: string;
  plan: Plan;
}

/** "bybit:demo:123" as "Bybit · demo:123", for the list of plans. */
function accountName(key: string): { venue: string; who: string } {
  const [venue = "", ...rest] = key.split(":");
  const who = rest.join(":");
  return {
    venue: venue.charAt(0).toUpperCase() + venue.slice(1),
    who: who.length > 14 ? `${who.slice(0, 6)}…${who.slice(-4)}` : who,
  };
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "·";

/**
 * Where a plan starts (mockup 115): the trader's plans on every account, one
 * of which can be copied to this one, and the templates, each a style of
 * trading's numbers, sessions and a few lines. Picking one opens the builder;
 * nothing is saved until it's published there.
 */
export function PlanTemplates({
  ctx,
  current,
  onUse,
  onBack,
}: {
  ctx: PlanContext;
  /** The draft or plan the trader has now, whose own words a template keeps. */
  current?: Plan;
  onUse: (plan: Plan) => void;
  onBack?: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<string>(current?.template || "day");
  const [others, setOthers] = useState<OtherPlan[] | "loading" | "error">("loading");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let live = true;
    cloudClient
      .list<unknown>("plans")
      .then((rows) => {
        if (!live) return;
        setOthers(
          rows
            .filter((r) => r.accountKey)
            .map((r) => ({ accountKey: r.accountKey as string, plan: normalizePlan(r.data) })),
        );
      })
      .catch(() => live && setOthers("error"));
    return () => {
      live = false;
    };
  }, []);

  const shown = PLAN_TEMPLATES.filter((x) => filter === "all" || x.group === filter);
  const template = PLAN_TEMPLATES.find((x) => x.id === picked);
  const balance = current?.startBalance || Math.round((ctx.equity ?? 0) * 100) / 100;

  const use = () => {
    if (picked === BLANK) {
      onUse(current ? { ...current } : { ...newPlan(), startBalance: balance });
      return;
    }
    if (!template) return;
    onUse(current ? mergeTemplate(current, template) : planFromTemplate(template, balance));
  };

  const copy = (from: Plan) =>
    onUse({
      ...from,
      startBalance: balance,
      // This account's own history stays its own.
      version: current?.version ?? 1,
      changes: current?.changes ?? [],
    });

  const list = useMemo(() => {
    if (!Array.isArray(others)) return [];
    const q = search.trim().toLowerCase();
    return others.filter(
      (o) => !q || o.plan.name.toLowerCase().includes(q) || o.accountKey.toLowerCase().includes(q),
    );
  }, [others, search]);

  const useLabel =
    picked === BLANK ? t("plan.tpl.useBlank") : t("plan.tpl.use", { name: templateName(picked) });

  return (
    <div className="jr-view jb">
      <header className="jb-top">
        <div className="jb-top-title">
          <span className="jr-eyebrow">{t("plan.tab.plan")}</span>
          <h2 className="jr-title">{t("plan.tpl.title")}</h2>
        </div>
        <div className="jr-head-actions">
          {onBack && (
            <button type="button" className="jr-button" onClick={onBack}>
              {t("plan.cancel")}
            </button>
          )}
          <button type="button" className="jr-button jr-primary" onClick={use}>
            {useLabel}
          </button>
        </div>
      </header>

      <div className="jb-tlayout">
        <aside className="jx-panel jb-plans">
          <header className="jx-head">
            <span className="jx-icon">
              <LuList size={15} aria-hidden />
            </span>
            <div className="jx-titles">
              <h3>{t("plan.tpl.yours")}</h3>
              <p>
                {Array.isArray(others)
                  ? t("plan.tpl.yoursSub", { n: others.length })
                  : others === "error"
                    ? t("plan.tpl.yoursError")
                    : t("plan.loading")}
              </p>
            </div>
          </header>
          <label className="jb-search">
            <LuSearch size={13} aria-hidden />
            <input
              value={search}
              placeholder={t("plan.tpl.search")}
              aria-label={t("plan.tpl.search")}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <ul className="jb-plans-list">
            {list.map((o) => {
              const here = o.accountKey === ctx.accountKey;
              const { venue, who } = accountName(o.accountKey);
              return (
                <li key={o.accountKey} data-here={here || undefined}>
                  <span className="jb-plans-badge">{initials(o.plan.name || venue)}</span>
                  <span className="jb-plans-text">
                    <strong>{o.plan.name || t("plan.plan.untitled")}</strong>
                    <span className="jb-muted">
                      {[venue, who, `v${o.plan.version}`].filter(Boolean).join(" · ")}
                    </span>
                    {o.plan.styles.length > 0 && (
                      <span className="jb-muted">
                        {o.plan.styles.map((s) => t(`plan.b.style.${s}` as const)).join(" · ")}
                      </span>
                    )}
                  </span>
                  {here ? (
                    <span className="jr-pill" data-tone="strong">
                      {t("plan.tpl.here")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="jr-button jr-quiet"
                      onClick={() => copy(o.plan)}
                    >
                      {t("plan.tpl.copyHere")}
                    </button>
                  )}
                </li>
              );
            })}
            {Array.isArray(others) && list.length === 0 && (
              <li className="jb-hint">{t("plan.tpl.noneYet")}</li>
            )}
          </ul>
        </aside>

        <section className="jx-panel jb-gallery">
          <div className="jb-gallery-head">
            <div>
              <span className="jb-eyebrow">
                {current ? t("plan.tpl.restart") : t("plan.tpl.newPlan")}
              </span>
              <h3>{t("plan.tpl.start")}</h3>
              <p>{current ? t("plan.tpl.keepsWords") : t("plan.tpl.startSub")}</p>
            </div>
            <Segment
              label={t("plan.tpl.title")}
              value={filter}
              size="sm"
              options={(["all", "intraday", "longer", "accounts"] as const).map((f) => ({
                value: f,
                label:
                  f === "all"
                    ? t("plan.tpl.all", { n: PLAN_TEMPLATES.length + 1 })
                    : t(`plan.tpl.group.${f}` as const),
              }))}
              onChange={setFilter}
            />
          </div>
          <div className="jb-cards">
            {shown.map((x) => (
              <TemplateCard
                key={x.id}
                template={x}
                on={picked === x.id}
                onPick={() => setPicked(x.id)}
              />
            ))}
            <button
              type="button"
              className="jb-card jb-card-blank"
              aria-pressed={picked === BLANK}
              onClick={() => setPicked(BLANK)}
            >
              <span className="jx-icon">
                <LuPlus size={15} aria-hidden />
              </span>
              <strong>{t("plan.tpl.blank")}</strong>
              <span className="jb-muted">{t("plan.tpl.blankSub")}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function TemplateCard({
  template: x,
  on,
  onPick,
}: {
  template: PlanTemplate;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className="jb-card" aria-pressed={on} onClick={onPick}>
      <span className="jb-card-art">
        <DayStrip start={x.start} end={x.end} />
        <span className="jb-card-days" aria-hidden>
          {Array.from({ length: 7 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the week's days are fixed
            <i key={i} data-on={i < 5 || x.weekend || undefined} />
          ))}
        </span>
        {on && <span className="jb-card-picked">{t("plan.tpl.selected")}</span>}
        <span className="jb-card-icon">{TEMPLATE_ICONS[x.id]}</span>
      </span>
      <span className="jb-card-body">
        <strong>{templateName(x.id)}</strong>
        <span className="jb-muted">{templateDesc(x.id)}</span>
      </span>
      <span className="jb-card-figs">
        <span>
          <span className="jb-label">{t("plan.tpl.frames")}</span>
          <span className="pd-num">{x.timeframes.replace(", ", " · ")}</span>
        </span>
        <span>
          <span className="jb-label">{t("plan.tpl.risk")}</span>
          <span className="pd-num">{x.riskPct}%</span>
        </span>
        <span>
          <span className="jb-label">{t("plan.tpl.trades")}</span>
          <span className="pd-num">
            {x.maxTradesPerDay ? t("plan.tpl.aDay", { n: x.maxTradesPerDay }) : t("plan.tpl.any")}
          </span>
        </span>
      </span>
    </button>
  );
}
