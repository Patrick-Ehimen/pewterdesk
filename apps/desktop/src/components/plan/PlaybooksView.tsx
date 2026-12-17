import { t } from "@pewterdesk/ui";
import { type ReactNode, useMemo, useState } from "react";
import {
  LuActivity,
  LuBook,
  LuBookOpen,
  LuFilter,
  LuLayoutGrid,
  LuPanelLeftClose,
  LuPencil,
  LuPlus,
  LuSearch,
  LuTrophy,
} from "react-icons/lu";
import {
  newId,
  newPlaybook,
  PLAYBOOK_STATUSES,
  PLAYBOOK_STYLES,
  type Playbook,
  type PlaybookStatus,
  REGIMES,
  type Regime,
  type TradeNote,
} from "../../lib/journal";
import { avgR, cumulativeR, curveWithBook, groupOf, winRate } from "../../lib/journalStats";
import {
  byMarket,
  type PlaybookRecord,
  playbookRecord,
  RECENT,
  rBuckets,
} from "../../lib/planBuilder";
import {
  PLAYBOOK_TEMPLATES,
  playbookFromTemplate,
  playbookTemplateDesc,
  playbookTemplateName,
} from "../../lib/planTemplates";
import { Dropdown } from "./Dropdown";
import { BookCurve, Diverge, Track } from "./insightParts";
import type { PlanContext } from "./PlanPage";
import { duplicateOf, PlaybookBuilder } from "./PlaybookBuilder";
import {
  Blank,
  Card,
  DIRECTION_HUES,
  formatR,
  hueOf,
  PageHead,
  pct,
  RText,
  Segment,
  Sparkline,
  STATUS_HUES,
  STYLE_HUES,
  StatusPill,
  useKept,
} from "./parts";

type GroupBy = "style" | "regime" | "status" | "none";
type SortBy = "expect" | "trades" | "win" | "name" | "used";

interface Filters {
  status: PlaybookStatus[];
  style: string[];
  regime: Regime[];
}
const NO_FILTERS: Filters = { status: [], style: [], regime: [] };

interface Row {
  id: string;
  p: Playbook;
  notes: TradeNote[];
  rec: PlaybookRecord;
}

const DAY = 86_400_000;
function usedText(at: number | undefined): string {
  if (at === undefined) return "-";
  const days = Math.floor((Date.now() - at) / DAY);
  return days <= 0 ? t("plan.b.today") : t("plan.b.daysAgo", { n: days });
}

/**
 * The trader's playbooks: the library (mockup 116) - a table of every
 * playbook's record, grouped and filtered, with one opened on the right -
 * and each one's builder (mockup 117).
 */
export function PlaybooksView({ ctx }: { ctx: PlanContext }) {
  const [editing, setEditing] = useKept<{ id: string; draft: Playbook } | undefined>(
    `plan.pbEdit:${ctx.accountKey}`,
    undefined,
  );
  const [picked, setPicked] = useKept<string | undefined>(
    `plan.pbPicked:${ctx.accountKey}`,
    undefined,
  );
  const [templates, setTemplates] = useState(false);
  // Drafts left open when the builder switched to another playbook, by id.
  const [drafts, setDrafts] = useKept<Record<string, Playbook>>(
    `plan.pbDrafts:${ctx.accountKey}`,
    {},
  );

  if (editing) {
    const stash = () => {
      const stored = ctx.playbooks.get(editing.id);
      const kept = { ...drafts };
      if (JSON.stringify(stored) !== JSON.stringify(editing.draft))
        kept[editing.id] = editing.draft;
      else delete kept[editing.id];
      return kept;
    };
    const ids = [
      ...ctx.playbooks.keys(),
      ...Object.keys(drafts).filter((id) => !ctx.playbooks.has(id)),
    ];
    if (!ids.includes(editing.id)) ids.push(editing.id);
    const nameOf = (id: string) =>
      (id === editing.id ? editing.draft : (drafts[id] ?? ctx.playbooks.get(id)))?.name ||
      t("plan.playbook.untitled");
    return (
      <PlaybookBuilder
        ctx={ctx}
        id={editing.id}
        draft={editing.draft}
        onDraft={(draft) => setEditing({ ...editing, draft })}
        onDone={(saved) => {
          const kept = { ...drafts };
          delete kept[editing.id];
          setDrafts(kept);
          setEditing(undefined);
          if (saved) setPicked(editing.id);
        }}
        onDuplicate={() => {
          setDrafts(stash());
          setEditing({ id: newId(), draft: duplicateOf(editing.draft) });
        }}
        playbookIds={ids.map((id) => ({
          value: id,
          label:
            drafts[id] && id !== editing.id
              ? `${nameOf(id)} · ${t("plan.b.draftShort")}`
              : nameOf(id),
        }))}
        onSwitch={(id) => {
          if (id === editing.id) return;
          const draft = drafts[id] ?? ctx.playbooks.get(id);
          if (!draft) return;
          setDrafts(stash());
          setEditing({ id, draft });
        }}
      />
    );
  }

  const startNew = () => setEditing({ id: newId(), draft: newPlaybook() });
  const fromTemplate = (id: string) => {
    const tpl = PLAYBOOK_TEMPLATES.find((x) => x.id === id);
    if (!tpl) return;
    setTemplates(false);
    setEditing({ id: newId(), draft: playbookFromTemplate(tpl, ctx.plan?.riskPct ?? 0.5) });
  };
  const actions = (
    <>
      <button type="button" className="jr-button" onClick={() => setTemplates((x) => !x)}>
        <LuLayoutGrid size={13} aria-hidden /> {t("plan.b.fromTemplate")}
      </button>
      <button type="button" className="jr-button jr-primary" onClick={startNew}>
        <LuPlus size={13} aria-hidden /> {t("plan.pb.new")}
      </button>
    </>
  );
  const picker = templates && (
    <TemplatePicker onPick={fromTemplate} onClose={() => setTemplates(false)} />
  );

  if (ctx.playbooks.size === 0)
    return (
      <div className="jr-view">
        <PageHead eyebrow={t("plan.tab.playbooks")} title={t("plan.pb.yours")} actions={actions} />
        {picker}
        <Card className="jr-fill">
          <Blank icon={<LuBookOpen size={22} aria-hidden />} title={t("plan.pb.emptyTitle")}>
            {t("plan.pb.none")}
          </Blank>
        </Card>
      </div>
    );

  return (
    <Library
      ctx={ctx}
      picked={picked}
      onPick={setPicked}
      onEdit={(id) => {
        const p = ctx.playbooks.get(id);
        if (p) setEditing({ id, draft: p });
      }}
      onDuplicate={(p) => setEditing({ id: newId(), draft: duplicateOf(p) })}
      actions={actions}
      picker={picker}
    />
  );
}

function TemplatePicker({
  onPick,
  onClose,
}: {
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <section className="jx-panel jb-pbtpl" aria-label={t("plan.b.fromTemplate")}>
      <header className="jx-head">
        <span className="jx-icon">
          <LuLayoutGrid size={15} aria-hidden />
        </span>
        <div className="jx-titles">
          <h3>{t("plan.b.fromTemplate")}</h3>
          <p>{t("plan.b.pbTemplatesSub")}</p>
        </div>
        <div className="jx-actions">
          <button type="button" className="jr-button jr-quiet" onClick={onClose}>
            {t("plan.cancel")}
          </button>
        </div>
      </header>
      <div className="jb-pbtpl-list">
        {PLAYBOOK_TEMPLATES.map((x) => (
          <button key={x.id} type="button" className="jb-pbtpl-item" onClick={() => onPick(x.id)}>
            <strong>{playbookTemplateName(x.id)}</strong>
            <span className="jb-muted">{playbookTemplateDesc(x.id)}</span>
            <span className="jb-pbtpl-tags">
              <span className="jr-pill jr-hued" style={hueOf(STYLE_HUES[x.style] ?? 235)}>
                {t(`plan.b.pbStyle.${x.style}` as const)}
              </span>
              <span className="jr-pill jr-hued" style={hueOf(DIRECTION_HUES[x.direction])}>
                {t(`plan.dir.${x.direction}` as const)}
              </span>
              <span className="jr-pill">{x.timeframe}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Library({
  ctx,
  picked,
  onPick,
  onEdit,
  onDuplicate,
  actions,
  picker,
}: {
  ctx: PlanContext;
  picked: string | undefined;
  onPick: (id: string) => void;
  onEdit: (id: string) => void;
  onDuplicate: (p: Playbook) => void;
  actions: ReactNode;
  picker: ReactNode;
}) {
  const [filters, setFilters] = useKept<Filters>("plan.pbFilters", NO_FILTERS);
  // The filters fold to a strip, giving the table their room; the detail stays.
  const [folded, setFolded] = useKept<boolean>("plan.pbFiltersFolded", false);
  const [groupBy, setGroupBy] = useKept<GroupBy>("plan.pbGroup", "style");
  const [sortBy, setSortBy] = useKept<SortBy>("plan.pbSort", "expect");
  const [search, setSearch] = useState("");
  const notes = useMemo(() => ctx.trades.map((x) => x.note), [ctx.trades]);

  const rows: Row[] = useMemo(
    () =>
      [...ctx.playbooks.entries()].map(([id, p]) => {
        const mine = notes.filter((n) => n.playbookId === id);
        return { id, p, notes: mine, rec: playbookRecord(mine) };
      }),
    [ctx.playbooks, notes],
  );

  const q = search.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (!filters.status.length || filters.status.includes(r.p.status)) &&
      (!filters.style.length || filters.style.includes(r.p.style || "none")) &&
      (!filters.regime.length || filters.regime.includes(r.p.regime)) &&
      (!q ||
        r.p.name.toLowerCase().includes(q) ||
        r.p.tags.some((x) => x.toLowerCase().includes(q))),
  );
  const sorted = [...shown].sort((a, b) => {
    switch (sortBy) {
      case "trades":
        return b.rec.group.trades - a.rec.group.trades;
      case "win":
        return winRate(b.rec.group) - winRate(a.rec.group);
      case "name":
        return a.p.name.localeCompare(b.p.name);
      case "used":
        return (b.rec.lastAt ?? 0) - (a.rec.lastAt ?? 0);
      default:
        return (avgR(b.rec.group) ?? -99) - (avgR(a.rec.group) ?? -99);
    }
  });
  const keyOf = (r: Row): string =>
    groupBy === "style"
      ? r.p.style || "none"
      : groupBy === "regime"
        ? r.p.regime
        : groupBy === "status"
          ? r.p.status
          : "all";
  const groups = new Map<string, Row[]>();
  for (const r of sorted) groups.set(keyOf(r), [...(groups.get(keyOf(r)) ?? []), r]);
  const groupLabel = (k: string) =>
    groupBy === "style"
      ? k === "none"
        ? t("plan.b.noStyle")
        : t(`plan.b.pbStyle.${k}` as "plan.b.pbStyle.pullback")
      : groupBy === "regime"
        ? t(`plan.b.regimeName.${k}` as "plan.b.regimeName.any")
        : groupBy === "status"
          ? t(`plan.pb.status.${k}` as "plan.pb.status.active")
          : "";

  const current = picked && ctx.playbooks.has(picked) ? picked : sorted[0]?.id;
  const sel = rows.find((r) => r.id === current);
  const toggle = <K extends keyof Filters>(k: K, v: Filters[K][number]) =>
    setFilters((f) => {
      const list = f[k] as string[];
      return { ...f, [k]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] };
    });
  const applied = filters.status.length + filters.style.length + filters.regime.length;
  const count = (pred: (r: Row) => boolean) => rows.filter(pred).length;

  return (
    <div className="jr-view jb">
      <PageHead eyebrow={t("plan.tab.playbooks")} title={t("plan.pb.yours")} actions={actions} />
      {picker}
      <LibraryFigures rows={rows} notes={notes} onPick={onPick} />

      <div className="jb-lib" data-folded={folded || undefined}>
        {folded ? (
          <aside className="jx-panel jb-filters jb-filters-folded">
            <button
              type="button"
              className="jb-funfold"
              aria-label={t("plan.b.showFilters")}
              title={t("plan.b.showFilters")}
              aria-expanded={false}
              onClick={() => setFolded(false)}
            >
              <span className="jx-icon">
                <LuFilter size={15} aria-hidden />
              </span>
              {applied > 0 && <span className="jb-fbadge pd-num">{applied}</span>}
              <span className="jb-fvert">{t("plan.b.filters")}</span>
            </button>
          </aside>
        ) : (
          <aside className="jx-panel jb-filters">
            <header className="jx-head">
              <span className="jx-icon">
                <LuFilter size={15} aria-hidden />
              </span>
              <div className="jx-titles">
                <h3>{t("plan.b.filters")}</h3>
                <p>{t("plan.b.nApplied", { n: applied })}</p>
              </div>
              <div className="jx-actions">
                {applied > 0 && (
                  <button type="button" className="jr-link" onClick={() => setFilters(NO_FILTERS)}>
                    {t("plan.b.clear")}
                  </button>
                )}
                <button
                  type="button"
                  className="jr-icon"
                  aria-label={t("plan.b.hideFilters")}
                  title={t("plan.b.hideFilters")}
                  aria-expanded
                  onClick={() => setFolded(true)}
                >
                  <LuPanelLeftClose size={14} aria-hidden />
                </button>
              </div>
            </header>
            <FilterGroup
              label={t("col.status")}
              items={PLAYBOOK_STATUSES.map((s) => ({
                value: s,
                label: t(`plan.pb.status.${s}` as const),
                n: count((r) => r.p.status === s),
                on: filters.status.includes(s),
                hue: STATUS_HUES[s],
              }))}
              onToggle={(v) => toggle("status", v as PlaybookStatus)}
            />
            <FilterGroup
              label={t("plan.b.style")}
              items={[...PLAYBOOK_STYLES, "none" as const].map((s) => ({
                value: s,
                label: s === "none" ? t("plan.b.noStyle") : t(`plan.b.pbStyle.${s}` as const),
                n: count((r) => (r.p.style || "none") === s),
                on: filters.style.includes(s),
                hue: s === "none" ? undefined : STYLE_HUES[s],
              }))}
              onToggle={(v) => toggle("style", v)}
            />
            <FilterGroup
              label={t("plan.b.regime")}
              items={REGIMES.map((s) => ({
                value: s,
                label: t(`plan.b.regimeName.${s}` as const),
                n: count((r) => r.p.regime === s),
                on: filters.regime.includes(s),
              }))}
              onToggle={(v) => toggle("regime", v as Regime)}
            />
          </aside>
        )}

        <section className="jx-panel jb-table-panel">
          <div className="jb-table-bar">
            <label className="jb-search">
              <LuSearch size={13} aria-hidden />
              <input
                value={search}
                placeholder={t("plan.b.searchPlaybooks")}
                aria-label={t("plan.b.searchPlaybooks")}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <Segment
              label={t("plan.b.groupBy")}
              size="sm"
              value={groupBy}
              options={(["style", "regime", "status", "none"] as const).map((g) => ({
                value: g,
                label: t(`plan.b.groupByName.${g}` as const),
              }))}
              onChange={setGroupBy}
            />
            <span className="jb-sort">
              <span className="jb-muted">{t("plan.b.sort")}</span>
              <Dropdown
                look="quiet"
                label={t("plan.b.sort")}
                value={sortBy}
                options={(["expect", "trades", "win", "used", "name"] as const).map((x) => ({
                  value: x,
                  label: t(`plan.b.sortName.${x}` as const),
                }))}
                onChange={setSortBy}
              />
            </span>
          </div>
          <div className="jb-table-wrap">
            <table className="jb-table">
              <thead>
                <tr>
                  <th>{t("plan.b.colPlaybook")}</th>
                  <th>{t("plan.b.regime")}</th>
                  <th title={t("plan.b.gradesHint")}>{t("plan.b.colGrades")}</th>
                  <th className="jb-num">{t("plan.trades")}</th>
                  <th>{t("plan.win")}</th>
                  <th className="jb-num">{t("plan.b.expect")}</th>
                  <th>{t("plan.b.lastN", { n: RECENT })}</th>
                  <th>{t("col.status")}</th>
                  <th className="jb-num">{t("plan.b.used")}</th>
                  <th aria-label={t("plan.edit")} />
                </tr>
              </thead>
              {[...groups.entries()].map(([k, list]) => {
                const total = list.reduce((s, r) => s + r.rec.group.totalR, 0);
                const withR = list.some((r) => r.rec.group.withR > 0);
                return (
                  <tbody key={k}>
                    {groupBy !== "none" && (
                      <tr className="jb-group-row">
                        <th colSpan={9}>
                          {groupLabel(k)}{" "}
                          <span className="jb-muted">
                            {t("plan.b.nPlaybooks", { n: list.length })}
                          </span>
                        </th>
                        <th className="jb-num">{withR && <RText r={total} digits={1} />}</th>
                      </tr>
                    )}
                    {list.map((r) => (
                      <TableRow
                        key={r.id}
                        row={r}
                        on={r.id === current}
                        onPick={() => onPick(r.id)}
                        onEdit={() => onEdit(r.id)}
                      />
                    ))}
                  </tbody>
                );
              })}
            </table>
            {sorted.length === 0 && <p className="jb-hint jb-pad">{t("plan.b.noneMatch")}</p>}
          </div>
        </section>

        {sel && (
          <Detail
            ctx={ctx}
            row={sel}
            inPlan={ctx.plan?.playbookIds.includes(sel.id) ?? false}
            onEdit={() => onEdit(sel.id)}
            onDuplicate={() => onDuplicate(sel.p)}
          />
        )}
      </div>
    </div>
  );
}

function FilterGroup({
  label,
  items,
  onToggle,
}: {
  label: string;
  items: { value: string; label: string; n: number; on: boolean; hue?: number }[];
  onToggle: (v: string) => void;
}) {
  return (
    <fieldset className="jb-fgroup">
      <legend className="jb-label">{label}</legend>
      {items.map((i) => (
        <label
          key={i.value}
          className="jb-fitem"
          data-empty={i.n === 0 || undefined}
          data-hue={i.hue === undefined ? undefined : ""}
          style={i.hue === undefined ? undefined : hueOf(i.hue)}
        >
          <input
            type="checkbox"
            className="jb-checkbox"
            checked={i.on}
            onChange={() => onToggle(i.value)}
          />
          <span className="jb-flabel">
            <span className="jb-fdot" aria-hidden />
            {i.label}
          </span>
          <span className="pd-num jb-muted">{i.n}</span>
        </label>
      ))}
    </fieldset>
  );
}

function GradeMix({ grades, n }: { grades: PlaybookRecord["grades"]; n: number }) {
  if (!n) return <span className="jb-muted">-</span>;
  const parts = [
    ["a", grades.A],
    ["b", grades.B],
    ["c", grades.C + grades.D + grades.F],
  ] as const;
  return (
    <span
      className="jb-gmix"
      title={t("plan.b.gradeMix", { a: grades.A, b: grades.B, c: grades.C + grades.D + grades.F })}
    >
      {parts.map(([k, v]) => (v ? <i key={k} data-g={k} style={{ flexGrow: v }} /> : null))}
    </span>
  );
}

function TableRow({
  row: r,
  on,
  onPick,
  onEdit,
}: {
  row: Row;
  on: boolean;
  onPick: () => void;
  onEdit: () => void;
}) {
  const g = r.rec.group;
  const recent = cumulativeR(r.notes).slice(-RECENT);
  const base = recent.length ? (cumulativeR(r.notes).at(-RECENT - 1)?.r ?? 0) : 0;
  return (
    <tr className="jb-row" aria-selected={on} onClick={onPick} onDoubleClick={onEdit}>
      <td>
        <button type="button" className="jb-row-name" onClick={onPick}>
          <span className="jb-row-icon">
            <LuBook size={13} aria-hidden />
          </span>
          <span>
            <strong>{r.p.name || t("plan.playbook.untitled")}</strong>
            <span className="jb-muted">
              {t(`plan.dir.${r.p.direction}` as const)} · {r.p.timeframe.replace(/, /g, " / ")}
            </span>
          </span>
        </button>
      </td>
      <td className="jb-muted">{t(`plan.b.regimeName.${r.p.regime}` as const)}</td>
      <td>
        <GradeMix grades={r.rec.grades} n={g.trades} />
      </td>
      <td className="jb-num pd-num">{g.trades || "-"}</td>
      <td>
        {g.trades ? (
          <span className="jb-win">
            <Track share={winRate(g)} />
            <span className="pd-num">{pct(winRate(g))}</span>
          </span>
        ) : (
          <span className="jb-muted">-</span>
        )}
      </td>
      <td className="jb-num">
        <RText r={avgR(g)} />
      </td>
      <td>
        <Sparkline points={recent.map((p) => ({ ...p, r: p.r - base }))} />
      </td>
      <td>
        <StatusPill status={r.p.status} />
      </td>
      <td className="jb-num jb-muted">{usedText(r.rec.lastAt)}</td>
      <td>
        <button
          type="button"
          className="jr-icon"
          aria-label={t("plan.b.editName", { name: r.p.name })}
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          <LuPencil size={13} aria-hidden />
        </button>
      </td>
    </tr>
  );
}

/** The four figures over the library: the whole, what's active, the best edge, what's fading. */
function LibraryFigures({
  rows,
  notes,
  onPick,
}: {
  rows: readonly Row[];
  notes: readonly TradeNote[];
  onPick: (id: string) => void;
}) {
  const withBook = notes.filter((n) => n.playbookId);
  const all = groupOf(withBook);
  const curve = cumulativeR(withBook);
  const by = (s: PlaybookStatus) => rows.filter((r) => r.p.status === s).length;
  const best = rows
    .filter((r) => r.rec.group.withR >= 5)
    .sort((a, b) => (avgR(b.rec.group) ?? 0) - (avgR(a.rec.group) ?? 0))[0];
  const fading = rows.filter((r) => r.rec.fading);
  return (
    <div className="jb-libfigs">
      <div className="jx-panel jb-libfig jb-libfig-wide">
        <span className="jb-label">{t("plan.b.allPlaybooks")}</span>
        <strong className="jb-big">
          <RText r={all.withR ? all.totalR : undefined} digits={1} />
        </strong>
        <span className="jb-muted">
          {t("plan.b.allLine", {
            n: all.trades,
            win: pct(winRate(all)),
            avg: formatR(avgR(all)),
          })}
        </span>
        <span className="jb-libfig-spark">
          <Sparkline points={curve} />
        </span>
      </div>
      <div className="jx-panel jb-libfig">
        <span className="jb-label">{t("plan.pb.status.active")}</span>
        <strong className="jb-big pd-num">
          {by("active")} <small>{t("plan.b.ofN", { n: rows.length })}</small>
        </strong>
        <span className="jb-muted">
          {t("plan.b.activeLine", { testing: by("testing"), drafts: by("draft") })}
        </span>
      </div>
      <button
        type="button"
        className="jx-panel jb-libfig"
        disabled={!best}
        onClick={() => best && onPick(best.id)}
      >
        <span className="jb-label">
          <LuTrophy size={11} aria-hidden /> {t("plan.b.bestEdge")}
        </span>
        <strong className="jb-mid">
          {best ? best.p.name || t("plan.playbook.untitled") : "-"}
        </strong>
        <span className="jb-muted">
          {best ? (
            <>
              <RText r={avgR(best.rec.group)} /> · {t("plan.tradesN", { n: best.rec.group.trades })}
              {best.p.status === "testing" && ` · ${t("plan.b.stillTesting")}`}
            </>
          ) : (
            t("plan.b.bestEdgeNone")
          )}
        </span>
      </button>
      <button
        type="button"
        className="jx-panel jb-libfig"
        disabled={!fading.length}
        onClick={() => fading[0] && onPick(fading[0].id)}
      >
        <span className="jb-label">
          <LuActivity size={11} aria-hidden /> {t("plan.b.needsLook")}
        </span>
        <strong className="jb-mid">
          {fading.length ? t("plan.b.nFading", { n: fading.length }) : t("plan.b.noneFading")}
        </strong>
        <span className="jb-muted">
          {fading.length
            ? fading.map((r) => r.p.name).join(", ")
            : t("plan.b.fadingLine", { n: RECENT })}
        </span>
      </button>
    </div>
  );
}

/** One playbook opened beside the table: its curve, figures, results and where it works. */
function Detail({
  ctx,
  row: r,
  inPlan,
  onEdit,
  onDuplicate,
}: {
  ctx: PlanContext;
  row: Row;
  inPlan: boolean;
  onEdit: () => void;
  onDuplicate: () => void;
}) {
  const g = r.rec.group;
  const points = useMemo(() => curveWithBook(r.notes), [r.notes]);
  const buckets = rBuckets(r.rec.rs);
  const top = Math.max(1, ...buckets.map((b) => b.n));
  const markets = byMarket(r.notes);
  const maxR = Math.max(0.1, ...markets.map((m) => Math.abs(avgR(m.group) ?? 0)));
  return (
    <aside className="jx-panel jb-detail">
      <div className="jb-detail-head">
        <span className="jb-detail-pills">
          <StatusPill status={r.p.status} />
          <span className="jr-pill">v{r.p.version}</span>
          {inPlan && (
            <span className="jr-pill" data-tone="strong">
              {t("plan.pb.inPlan")}
            </span>
          )}
        </span>
        <span className="jx-actions">
          <button type="button" className="jr-button jr-quiet" onClick={onDuplicate}>
            {t("plan.duplicate")}
          </button>
          <button type="button" className="jr-button" onClick={onEdit}>
            <LuPencil size={13} aria-hidden /> {t("plan.edit")}
          </button>
        </span>
      </div>
      <h3 className="jb-detail-name">{r.p.name || t("plan.playbook.untitled")}</h3>
      {r.p.thesis.trim() && <p className="jb-detail-thesis">{r.p.thesis}</p>}
      {points.length > 1 ? (
        <BookCurve points={points} />
      ) : (
        <p className="jb-hint">{t("plan.b.noTradesYet")}</p>
      )}
      <div className="jb-detail-figs">
        <span>
          <span className="jb-label">{t("plan.trades")}</span>
          <strong className="pd-num">{g.trades || "-"}</strong>
        </span>
        <span>
          <span className="jb-label">{t("plan.win")}</span>
          <strong className="pd-num">{g.trades ? pct(winRate(g)) : "-"}</strong>
        </span>
        <span>
          <span className="jb-label">{t("plan.b.expect")}</span>
          <strong>
            <RText r={avgR(g)} />
          </strong>
        </span>
      </div>
      {r.rec.rs.length > 0 && (
        <div className="jb-detail-block">
          <span className="jb-label">{t("plan.b.resultsInR")}</span>
          <div className="jb-hist" aria-hidden>
            {buckets.map((b) => (
              <i
                key={b.from}
                data-tone={b.from < 0 ? "down" : "up"}
                style={{ height: `${(b.n / top) * 100}%` }}
                title={`${b.n}`}
              />
            ))}
          </div>
          <span className="jb-hist-axis" aria-hidden>
            <span>−1R</span>
            <span>0</span>
            <span>+1R</span>
            <span>+2R</span>
            <span>+3R</span>
          </span>
        </div>
      )}
      {markets.length > 0 && (
        <div className="jb-detail-block">
          <span className="jb-label">{t("plan.b.whereWorks")}</span>
          <ul className="jb-where">
            {markets.map((m) => (
              <li key={m.market}>
                <span>{ctx.symbolFor(m.market)}</span>
                <Diverge value={avgR(m.group) ?? 0} max={maxR} />
                <RText r={avgR(m.group)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.rec.group.trades > 0 && r.rec.group.trades < 30 && (
        <p className="jb-hint">{t("plan.pb.smallSample")}</p>
      )}
    </aside>
  );
}
