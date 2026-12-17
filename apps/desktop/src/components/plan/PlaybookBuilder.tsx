import { formatMoney, Switch, t } from "@pewterdesk/ui";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import {
  LuBan,
  LuBook,
  LuChartColumn,
  LuCircleCheck,
  LuCopy,
  LuCrosshair,
  LuEye,
  LuFlag,
  LuGitBranch,
  LuGlobe,
  LuGripVertical,
  LuHistory,
  LuListChecks,
  LuPlus,
  LuRepeat,
  LuScale,
  LuSlidersHorizontal,
  LuSparkles,
  LuTrash2,
  LuTriangleAlert,
  LuWaves,
  LuX,
  LuZap,
} from "react-icons/lu";
import {
  type Condition,
  type Confluence,
  confluenceScore,
  type Direction,
  defaultGrades,
  ENTRY_TYPES,
  gradeFor,
  newId,
  PLAYBOOK_STATUSES,
  PLAYBOOK_STYLES,
  type Playbook,
  REGIMES,
} from "../../lib/journal";
import { avgR, winRate } from "../../lib/journalStats";
import {
  completion,
  PLAYBOOK_SECTIONS,
  type PlaybookSectionId,
  playbookRecord,
  playbookSections,
} from "../../lib/planBuilder";
import { CONDITION_RELATIONS, CONDITION_SUBJECTS, conditionWord } from "../../lib/planTemplates";
import { BuilderLayout, BuilderNav, Gauge, Labeled, Section, useSpy } from "./builderParts";
import { Dropdown, type Option, SuggestInput } from "./Dropdown";
import { Panel, Track } from "./insightParts";
import { MarketPicker } from "./MarketPicker";
import type { PlanContext } from "./PlanPage";
import {
  ConfirmButton,
  DIRECTION_HUES,
  LinesEditor,
  NumberInput,
  pct,
  RText,
  Segment,
  Sparkline,
  STATUS_HUES,
  STYLE_HUES,
  StatusPill,
  TagEditor,
  TextArea,
  TIMEFRAMES,
  timeframesOf,
} from "./parts";

const ICONS: Record<PlaybookSectionId, ReactNode> = {
  thesis: <LuSparkles size={14} aria-hidden />,
  context: <LuGlobe size={14} aria-hidden />,
  timeframes: <LuWaves size={14} aria-hidden />,
  trigger: <LuZap size={14} aria-hidden />,
  confluence: <LuChartColumn size={14} aria-hidden />,
  entry: <LuCrosshair size={14} aria-hidden />,
  stop: <LuBan size={14} aria-hidden />,
  targets: <LuFlag size={14} aria-hidden />,
  risk: <LuScale size={14} aria-hidden />,
  checklist: <LuListChecks size={14} aria-hidden />,
  mistakes: <LuTriangleAlert size={14} aria-hidden />,
  review: <LuRepeat size={14} aria-hidden />,
};

const DIRECTIONS: readonly Direction[] = ["long", "short", "both"];
const short = () => newId().slice(0, 8);

/**
 * A playbook's builder (mockup 117): its sections down the left, the head
 * with its record, then each part - the trigger as conditions, the
 * confluences and their weights, entry, stop, targets, risk, checklist,
 * mistakes and when to review it. On the right, what grade a setup would
 * earn and risk under the plan, and its versions. Each save is a new version.
 */
export function PlaybookBuilder({
  ctx,
  id,
  draft,
  onDraft,
  onDone,
  onDuplicate,
  playbookIds,
  onSwitch,
}: {
  ctx: PlanContext;
  id: string;
  draft: Playbook;
  onDraft: (p: Playbook) => void;
  onDone: (saved: boolean) => void;
  onDuplicate: () => void;
  /** Every playbook (and draft left open), to switch to another without going back. */
  playbookIds: readonly Option<string>[];
  onSwitch: (id: string) => void;
}) {
  const stored = ctx.playbooks.get(id);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const set = <K extends keyof Playbook>(key: K, value: Playbook[K]) =>
    onDraft({ ...draft, [key]: value });
  const changed = JSON.stringify(stored) !== JSON.stringify(draft);
  const version = stored ? stored.version + 1 : 1;
  const notes = useMemo(
    () => ctx.trades.filter((x) => x.note.playbookId === id).map((x) => x.note),
    [ctx.trades, id],
  );
  const record = useMemo(() => playbookRecord(notes), [notes]);
  const states = playbookSections(draft);
  const all = completion(Object.values(states));
  const spy = useSpy(PLAYBOOK_SECTIONS);

  const save = async () => {
    setBusy(true);
    setError(undefined);
    const next: Playbook = {
      ...draft,
      checklist: draft.checklist.filter((c) => c.text.trim()),
      conditions: draft.conditions.filter((c) => c.subject.trim() || c.value.trim()),
      confluences: draft.confluences.filter((c) => c.text.trim()),
      version,
      versions: [
        ...draft.versions,
        {
          version,
          at: Date.now(),
          note: note.trim() || (stored ? t("plan.plan.edited") : t("plan.pb.firstVersion")),
        },
      ],
    };
    try {
      await ctx.journal.savePlaybook(id, next);
      onDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await ctx.journal.removePlaybook(id);
      onDone(false);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="jr-view jb">
      <header className="jb-top">
        <div className="jb-top-title">
          <button type="button" className="jr-back" onClick={() => onDone(false)}>
            ← {t("plan.tab.playbooks")}
          </button>
          {playbookIds.length > 1 && (
            <Dropdown
              look="quiet"
              className="jb-switch"
              label={t("plan.b.switchPlaybook")}
              value={id}
              options={playbookIds}
              onChange={onSwitch}
            />
          )}
        </div>
        <span className="jb-status">
          <span className="jb-status-dot" data-unsaved={changed || undefined} aria-hidden />
          {changed ? t("plan.unsaved") : t("plan.b.noChanges")} ·{" "}
          {t("plan.b.editingV", { v: version })}
        </span>
        <div className="jr-head-actions">
          {stored && (
            <ConfirmButton
              className="jr-button jr-danger"
              title={t("plan.confirm.playbookTitle", {
                name: draft.name || t("plan.playbook.untitled"),
              })}
              body={t("plan.confirm.playbookBody")}
              action={t("plan.delete")}
              danger
              onConfirm={() => void remove()}
            >
              <LuTrash2 size={13} aria-hidden /> {t("plan.delete")}
            </ConfirmButton>
          )}
          {stored && (
            <button type="button" className="jr-button" onClick={onDuplicate}>
              <LuCopy size={13} aria-hidden /> {t("plan.duplicate")}
            </button>
          )}
          <button type="button" className="jr-button" onClick={() => onDone(false)}>
            {t("plan.discard")}
          </button>
          <button
            type="button"
            className="jr-button jr-primary"
            disabled={busy || !draft.name.trim() || !changed}
            onClick={() => void save()}
          >
            {busy ? t("plan.saving") : t("plan.b.publishV", { v: version })}
          </button>
        </div>
      </header>
      {error && <p className="jr-error">{error}</p>}

      <BuilderLayout>
        <BuilderNav
          icon={<LuBook size={15} aria-hidden />}
          title={draft.name || t("plan.pb.new")}
          sub={[
            draft.style ? t(`plan.b.pbStyle.${draft.style}` as const) : "",
            t("plan.b.vDraft", { v: version }),
          ]
            .filter(Boolean)
            .join(" · ")}
          doneLabel={t("plan.b.sectionsDone")}
          done={all.done}
          total={all.total}
          share={all.share}
          groups={[
            {
              label: t("plan.b.sections"),
              items: PLAYBOOK_SECTIONS.map((s) => ({
                id: s,
                label: t(`plan.b.pbSec.${s}` as const),
                icon: ICONS[s],
                done: states[s],
              })),
            },
          ]}
          active={spy}
        />

        <div className="jb-main">
          <Head draft={draft} onDraft={onDraft} record={record} notes={notes.length} />

          <Section
            id="thesis"
            icon={ICONS.thesis}
            title={t("plan.b.pbSec.thesis")}
            sub={t("plan.b.thesisSub")}
          >
            <TextArea
              value={draft.thesis}
              rows={3}
              onChange={(v) => set("thesis", v)}
              placeholder={t("plan.pb.thesisPh")}
              label={t("plan.pb.thesis")}
            />
          </Section>

          <Section
            id="context"
            icon={ICONS.context}
            title={t("plan.b.pbSec.context")}
            sub={t("plan.pb.contextFoot")}
          >
            <Labeled label={t("plan.b.regime")}>
              <Segment
                label={t("plan.b.regime")}
                value={draft.regime}
                options={REGIMES.map((r) => ({
                  value: r,
                  label: t(`plan.b.regimeName.${r}` as const),
                }))}
                onChange={(v) => set("regime", v)}
              />
            </Labeled>
            <Labeled label={t("plan.pb.context")}>
              <LinesEditor
                lines={draft.context}
                label={t("plan.pb.context")}
                placeholder={t("plan.pb.addCondition")}
                onChange={(v) => set("context", v)}
              />
            </Labeled>
          </Section>

          <Section
            id="timeframes"
            icon={ICONS.timeframes}
            title={t("plan.b.pbSec.timeframes")}
            sub={t("plan.pb.timeframesHint")}
          >
            <span className="jb-tfs">
              {TIMEFRAMES.map((tf) => {
                const now = timeframesOf(draft.timeframe);
                const on = now.includes(tf);
                return (
                  <button
                    key={tf}
                    type="button"
                    className="jb-tf"
                    aria-pressed={on}
                    onClick={() => {
                      const next = on ? now.filter((x) => x !== tf) : [...now, tf];
                      if (next.length) set("timeframe", timeframesOf(next.join(", ")).join(", "));
                    }}
                  >
                    {tf}
                  </button>
                );
              })}
            </span>
            <Labeled label={t("plan.plan.markets")}>
              <MarketPicker ctx={ctx} picked={draft.markets} onChange={(m) => set("markets", m)} />
            </Labeled>
          </Section>

          <Trigger draft={draft} onDraft={onDraft} />
          <Confluences
            ctx={ctx}
            draft={draft}
            onDraft={onDraft}
            ticked={ticked}
            setTicked={setTicked}
          />

          <Section
            id="entry"
            icon={ICONS.entry}
            title={t("plan.b.pbSec.entry")}
            sub={t("plan.b.entrySub")}
          >
            <Labeled label={t("plan.b.entryType")}>
              <Segment
                label={t("plan.b.entryType")}
                value={draft.entryType}
                options={ENTRY_TYPES.map((e) => ({
                  value: e,
                  label: t(`plan.b.entryName.${e}` as const),
                }))}
                onChange={(v) => set("entryType", v)}
              />
            </Labeled>
            <TextArea
              value={draft.entry}
              rows={2}
              onChange={(v) => set("entry", v)}
              placeholder={t("plan.b.entryPh")}
              label={t("plan.b.pbSec.entry")}
            />
            <div className="jb-fields jb-fields-3">
              <Labeled label={t("plan.pb.cancelAfter")}>
                <NumberInput
                  label={t("plan.pb.cancelAfter")}
                  unit={t("plan.pb.candles")}
                  min={0}
                  max={1000}
                  step={1}
                  value={draft.cancelAfter}
                  onChange={(v) => set("cancelAfter", v ?? 0)}
                />
              </Labeled>
            </div>
          </Section>

          <Section
            id="stop"
            icon={ICONS.stop}
            title={t("plan.b.pbSec.stop")}
            sub={t("plan.b.stopSub")}
          >
            <div className="jb-fields jb-fields-2">
              <Labeled label={t("plan.pb.stop")} wide>
                <input
                  className="pd-input"
                  value={draft.stop}
                  placeholder={t("plan.pb.stopPh")}
                  onChange={(e) => set("stop", e.target.value)}
                />
              </Labeled>
              <Labeled label={t("plan.pb.invalidIf")} wide>
                <TextArea
                  value={draft.invalidIf}
                  onChange={(v) => set("invalidIf", v)}
                  placeholder={t("plan.pb.invalidPh")}
                  label={t("plan.pb.invalidIf")}
                />
              </Labeled>
            </div>
          </Section>

          <Section
            id="targets"
            icon={ICONS.targets}
            title={t("plan.b.pbSec.targets")}
            sub={t("plan.b.targetsSub")}
          >
            <div className="jb-fields jb-fields-3">
              <Labeled label={t("plan.pb.target")} wide>
                <input
                  className="pd-input"
                  value={draft.target}
                  placeholder={t("plan.pb.targetPh")}
                  onChange={(e) => set("target", e.target.value)}
                />
              </Labeled>
              <Labeled label={t("plan.pb.minRR")}>
                <NumberInput
                  label={t("plan.pb.minRR")}
                  unit=": 1"
                  min={0}
                  max={100}
                  value={draft.minRR}
                  onChange={(v) => set("minRR", v ?? 0)}
                />
              </Labeled>
            </div>
            <Labeled label={t("plan.pb.management")}>
              <LinesEditor
                lines={draft.management}
                label={t("plan.pb.management")}
                placeholder={t("plan.pb.managementPh")}
                onChange={(v) => set("management", v)}
              />
            </Labeled>
          </Section>

          <Section
            id="risk"
            icon={ICONS.risk}
            title={t("plan.b.pbSec.risk")}
            sub={t("plan.b.riskSub")}
          >
            <div className="jb-fields jb-fields-3">
              <Labeled
                label={t("plan.riskPerTrade")}
                hint={
                  ctx.plan && draft.riskPct > ctx.plan.riskPct ? (
                    <span className="jr-warn">
                      {t("plan.pb.planCaps", { v: ctx.plan.riskPct })}
                    </span>
                  ) : undefined
                }
              >
                <NumberInput
                  label={t("plan.riskPerTrade")}
                  unit="%"
                  min={0}
                  max={100}
                  value={draft.riskPct}
                  onChange={(v) => set("riskPct", v ?? 0)}
                />
              </Labeled>
            </div>
            {ctx.plan && ctx.plan.grades.length > 0 && (
              <ul className="jb-firm-list">
                {[...ctx.plan.grades]
                  .sort((a, b) => b.minScore - a.minScore)
                  .map((g) => (
                    <li key={g.id}>
                      <span>
                        {t("plan.b.gradeN", { g: g.name })}{" "}
                        <span className="jb-muted">{t("plan.b.scoreN", { n: g.minScore })}</span>
                      </span>
                      <span className="pd-num">{g.riskPct}%</span>
                    </li>
                  ))}
              </ul>
            )}
          </Section>

          <Checklist draft={draft} onDraft={onDraft} />

          <Section
            id="mistakes"
            icon={ICONS.mistakes}
            title={t("plan.b.pbSec.mistakes")}
            sub={t("plan.b.mistakesSub")}
          >
            <LinesEditor
              lines={draft.mistakes}
              label={t("plan.b.pbSec.mistakes")}
              placeholder={t("plan.b.addMistake")}
              onChange={(v) => set("mistakes", v)}
            />
          </Section>

          <Section
            id="review"
            icon={ICONS.review}
            title={t("plan.b.pbSec.review")}
            sub={t("plan.b.pbReviewSub")}
          >
            <div className="jb-fields jb-fields-3">
              <Labeled
                label={t("plan.b.reviewAfter")}
                hint={
                  draft.reviewAfter > 0
                    ? t("plan.b.reviewAt", { n: record.group.trades, of: draft.reviewAfter })
                    : undefined
                }
              >
                <NumberInput
                  label={t("plan.b.reviewAfter")}
                  unit={t("plan.b.tradesUnit")}
                  min={0}
                  max={10000}
                  step={1}
                  value={draft.reviewAfter || undefined}
                  onChange={(v) => set("reviewAfter", v ?? 0)}
                />
              </Labeled>
              <Labeled label={t("plan.b.retireIf")} wide>
                <TextArea
                  value={draft.retireIf}
                  onChange={(v) => set("retireIf", v)}
                  placeholder={t("plan.b.retireIfPh")}
                  label={t("plan.b.retireIf")}
                />
              </Labeled>
            </div>
          </Section>
        </div>

        <aside className="jb-rail">
          <GradePreview ctx={ctx} draft={draft} ticked={ticked} />
          <Panel icon={<LuHistory size={15} aria-hidden />} title={t("plan.pb.versions")}>
            <ol className="jb-versions">
              <li data-current>
                <span className="jb-version-head">
                  <strong>v{version}</strong>
                  <span className="jr-pill">{stored ? t("plan.b.draft") : t("plan.b.new")}</span>
                </span>
                {stored && (
                  <input
                    className="pd-input"
                    value={note}
                    aria-label={t("plan.plan.whatChanged")}
                    placeholder={t("plan.plan.whatChangedPh")}
                    onChange={(e) => setNote(e.target.value)}
                  />
                )}
              </li>
              {[...(stored?.versions ?? [])]
                .reverse()
                .slice(0, 6)
                .map((v) => (
                  <li key={v.version}>
                    <span className="jb-version-head">
                      <strong>v{v.version}</strong>
                      <span className="jb-muted">
                        {t("plan.tradesN", {
                          n: notes.filter((n) => n.playbookVersion === v.version).length,
                        })}
                      </span>
                    </span>
                    {v.note && <p>{v.note}</p>}
                  </li>
                ))}
            </ol>
          </Panel>
          <Panel icon={<LuEye size={15} aria-hidden />} title={t("plan.pb.usedBy")}>
            <div className="jb-panel-body">
              {ctx.plan?.playbookIds.includes(id) ? (
                <p>
                  {ctx.plan.name} ·{" "}
                  <span className="jb-muted">{t("plan.pb.riskCap", { v: ctx.plan.riskPct })}</span>
                </p>
              ) : (
                <p className="jb-muted">{t("plan.pb.notInPlan")}</p>
              )}
            </div>
          </Panel>
        </aside>
      </BuilderLayout>
    </div>
  );
}

/** The playbook's head: its name, what kind it is, and its record so far. */
function Head({
  draft,
  onDraft,
  record,
  notes,
}: {
  draft: Playbook;
  onDraft: (p: Playbook) => void;
  record: ReturnType<typeof playbookRecord>;
  notes: number;
}) {
  const set = <K extends keyof Playbook>(key: K, value: Playbook[K]) =>
    onDraft({ ...draft, [key]: value });
  const g = record.group;
  const curve = useMemo(() => {
    let r = 0;
    return record.rs.map((x, i) => {
      r += x;
      return { at: i, r, kind: "followed" as const };
    });
  }, [record.rs]);
  return (
    <section className="jx-panel jb-pbhead">
      <span className="jb-pbhead-icon">
        <LuBook size={22} aria-hidden />
      </span>
      <div className="jb-pbhead-main">
        <span className="jb-pbhead-title">
          <input
            className="jb-name"
            value={draft.name}
            placeholder={t("plan.b.pbNamePh")}
            aria-label={t("plan.name")}
            onChange={(e) => set("name", e.target.value)}
          />
          <StatusPill status={draft.status} />
        </span>
        <span className="jb-pbhead-picks">
          <Dropdown
            look="pick"
            label={t("plan.b.style")}
            value={draft.style}
            options={[
              { value: "" as Playbook["style"], label: t("plan.b.noStyle") },
              ...PLAYBOOK_STYLES.map((st) => ({
                value: st as Playbook["style"],
                label: t(`plan.b.pbStyle.${st}` as const),
                hue: STYLE_HUES[st],
              })),
            ]}
            onChange={(v) => set("style", v)}
          />
          <Dropdown
            look="pick"
            label={t("plan.pb.direction")}
            value={draft.direction}
            options={DIRECTIONS.map((d) => ({
              value: d,
              label: t(`plan.dir.${d}` as const),
              hue: DIRECTION_HUES[d],
            }))}
            onChange={(v) => set("direction", v)}
          />
          <Dropdown
            look="pick"
            label={t("col.status")}
            value={draft.status}
            options={PLAYBOOK_STATUSES.map((st) => ({
              value: st,
              label: t(`plan.pb.status.${st}` as const),
              hue: STATUS_HUES[st],
            }))}
            onChange={(v) => set("status", v)}
          />
          <span className="jb-pick jb-pick-static">
            {t(`plan.b.regimeName.${draft.regime}` as const)}
          </span>
        </span>
        <TagEditor
          tags={draft.tags}
          label={t("plan.b.tags")}
          onChange={(tags) => set("tags", tags.slice(0, 12))}
        />
      </div>
      <div className="jb-pbhead-figs">
        <span>
          <span className="jb-label">{t("plan.trades")}</span>
          <strong className="pd-num">{notes || "-"}</strong>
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
        <Sparkline points={curve} />
      </div>
    </section>
  );
}

/** What must be true to enter, one condition a row; neighbours marked "any of" make a group. */
function Trigger({ draft, onDraft }: { draft: Playbook; onDraft: (p: Playbook) => void }) {
  const subjects = CONDITION_SUBJECTS.map(conditionWord);
  const relations = CONDITION_RELATIONS.map(conditionWord);
  const list = draft.conditions;
  const setList = (conditions: Condition[]) => onDraft({ ...draft, conditions });
  const patch = (id: string, p: Partial<Condition>) =>
    setList(list.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const blank = (anyOf: boolean): Condition => ({
    id: short(),
    subject: "",
    relation: "",
    value: "",
    timeframe: "",
    anyOf,
  });
  // Rows in steps: a lone condition, or a run of "any of" ones together.
  const steps: Condition[][] = [];
  for (const c of list) {
    const last = steps[steps.length - 1];
    if (c.anyOf && last?.[0]?.anyOf) last.push(c);
    else steps.push([c]);
  }
  const row = (c: Condition) => (
    <div key={c.id} className="jb-cond">
      <SuggestInput
        className="jb-cond-chip"
        suggestions={subjects}
        value={c.subject}
        placeholder={t("plan.b.condSubject")}
        label={t("plan.b.condSubject")}
        onChange={(v) => patch(c.id, { subject: v })}
      />
      <SuggestInput
        className="jb-cond-word"
        suggestions={relations}
        value={c.relation}
        placeholder={t("plan.b.condRelation")}
        label={t("plan.b.condRelation")}
        onChange={(v) => patch(c.id, { relation: v })}
      />
      <input
        className="jb-cond-chip jb-cond-value"
        value={c.value}
        placeholder={t("plan.b.condValue")}
        aria-label={t("plan.b.condValue")}
        onChange={(e) => patch(c.id, { value: e.target.value })}
      />
      <Dropdown
        look="chip"
        label={t("plan.pb.timeframe")}
        value={c.timeframe}
        options={[
          { value: "", label: t("plan.b.anyTf") },
          ...TIMEFRAMES.map((tf) => ({ value: tf as string, label: t("plan.b.onTf", { tf }) })),
        ]}
        onChange={(v) => patch(c.id, { timeframe: v })}
      />
      <span className="jb-cond-any">
        <Switch
          checked={c.anyOf}
          label={t("plan.b.anyOfToggle")}
          onChange={(anyOf) => patch(c.id, { anyOf })}
        />
        <span className="jb-muted">{t("plan.b.anyOfShort")}</span>
      </span>
      <button
        type="button"
        className="jr-icon"
        aria-label={t("plan.remove", { name: c.subject || c.value || "" })}
        onClick={() => setList(list.filter((x) => x.id !== c.id))}
      >
        <LuX size={13} aria-hidden />
      </button>
    </div>
  );
  return (
    <Section
      id="trigger"
      icon={ICONS.trigger}
      title={t("plan.b.pbSec.trigger")}
      sub={t("plan.b.triggerSub")}
      actions={
        <>
          <button
            type="button"
            className="jr-button jr-quiet"
            disabled={list.length >= 20}
            onClick={() => setList([...list, blank(false)])}
          >
            <LuPlus size={13} aria-hidden /> {t("plan.b.condition")}
          </button>
          <button
            type="button"
            className="jr-button jr-quiet"
            disabled={list.length >= 19}
            onClick={() => setList([...list, blank(true), blank(true)])}
          >
            <LuGitBranch size={13} aria-hidden /> {t("plan.b.group")}
          </button>
        </>
      }
    >
      {list.length === 0 && <p className="jb-hint">{t("plan.b.noConditions")}</p>}
      <ol className="jb-steps">
        {steps.map((step, i) => (
          <li key={step[0]?.id ?? i} className="jb-step">
            <span className="jb-step-n pd-num">{i + 1}</span>
            {step[0]?.anyOf ? (
              <div className="jb-anyof">
                <span className="jb-anyof-head">
                  <LuGitBranch size={12} aria-hidden /> {t("plan.b.anyOf")}
                </span>
                {step.map(row)}
              </div>
            ) : (
              step.map(row)
            )}
          </li>
        ))}
      </ol>
      <Labeled label={t("plan.b.triggerWords")}>
        <TextArea
          value={draft.trigger}
          onChange={(v) => onDraft({ ...draft, trigger: v })}
          placeholder={t("plan.pb.triggerPh")}
          label={t("plan.pb.trigger")}
        />
      </Labeled>
      <p className="jb-hint">{t("plan.b.youConfirm")}</p>
    </Section>
  );
}

/** What makes a setup better and how much each counts; ticked, the grade it earns. */
function Confluences({
  ctx,
  draft,
  onDraft,
  ticked,
  setTicked,
}: {
  ctx: PlanContext;
  draft: Playbook;
  onDraft: (p: Playbook) => void;
  /** The confluences the preview counts as holding. */
  ticked: ReadonlySet<string>;
  setTicked: (next: Set<string>) => void;
}) {
  const list = draft.confluences;
  const setList = (confluences: Confluence[]) => onDraft({ ...draft, confluences });
  const patch = (id: string, p: Partial<Confluence>) =>
    setList(list.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const total = list.reduce((s, c) => s + c.weight, 0);
  const balance = () => {
    if (total <= 0) {
      const each = Math.floor(100 / Math.max(1, list.length));
      setList(
        list.map((c, i) => ({ ...c, weight: i === 0 ? 100 - each * (list.length - 1) : each })),
      );
      return;
    }
    const scaled = list.map((c) => ({ ...c, weight: Math.round((c.weight * 100) / total) }));
    const diff = 100 - scaled.reduce((s, c) => s + c.weight, 0);
    const top = scaled.reduce((a, b) => (b.weight > a.weight ? b : a), scaled[0] as Confluence);
    setList(scaled.map((c) => (c === top ? { ...c, weight: c.weight + diff } : c)));
  };
  const grades = ctx.plan?.grades.length ? ctx.plan.grades : defaultGrades(draft.riskPct);
  const score = confluenceScore(list, ticked);
  const grade = gradeFor(score, grades);
  return (
    <Section
      id="confluence"
      icon={ICONS.confluence}
      title={t("plan.b.pbSec.confluence")}
      sub={t("plan.b.confluenceSub")}
      actions={
        <>
          {list.length > 0 && total !== 100 && (
            <button type="button" className="jr-button jr-quiet" onClick={balance}>
              <LuSlidersHorizontal size={13} aria-hidden /> {t("plan.b.balance")}
            </button>
          )}
          <button
            type="button"
            className="jr-button jr-quiet"
            disabled={list.length >= 20}
            onClick={() => setList([...list, { id: short(), text: "", weight: 0 }])}
          >
            <LuPlus size={13} aria-hidden /> {t("plan.b.confluence")}
          </button>
        </>
      }
    >
      <div className="jb-conf">
        <div className="jb-conf-list">
          {list.length === 0 && <p className="jb-hint">{t("plan.b.noConfluences")}</p>}
          {list.map((c) => (
            <div key={c.id} className="jb-conf-row">
              <input
                type="checkbox"
                className="jb-checkbox"
                checked={ticked.has(c.id)}
                aria-label={t("plan.b.tickHolds", { name: c.text || "" })}
                onChange={() => {
                  const next = new Set(ticked);
                  if (next.has(c.id)) next.delete(c.id);
                  else next.add(c.id);
                  setTicked(next);
                }}
              />
              <input
                className="pd-input"
                value={c.text}
                placeholder={t("plan.b.confluencePh")}
                aria-label={t("plan.b.confluence")}
                onChange={(e) => patch(c.id, { text: e.target.value })}
              />
              <input
                type="range"
                className="jb-range"
                min={0}
                max={60}
                step={5}
                value={c.weight}
                aria-label={t("plan.b.weightOf", { name: c.text || "" })}
                style={{ "--at": `${(c.weight / 60) * 100}%` } as CSSProperties}
                onChange={(e) => patch(c.id, { weight: Number(e.target.value) })}
              />
              <span className="pd-num jb-conf-w">{c.weight}</span>
              <button
                type="button"
                className="jr-icon"
                aria-label={t("plan.remove", { name: c.text || "" })}
                onClick={() => setList(list.filter((x) => x.id !== c.id))}
              >
                <LuX size={13} aria-hidden />
              </button>
            </div>
          ))}
          {list.length > 0 && (
            <p className="jb-hint" data-tone={total !== 100 ? "warn" : undefined}>
              {total === 100 ? t("plan.b.weights100") : t("plan.b.weightsN", { n: total })}
            </p>
          )}
        </div>
        <div className="jb-conf-gauge">
          <Gauge value={score}>
            <strong className="pd-num">{score}</strong>
            <span className="jb-muted">
              {grade
                ? t("plan.b.gradeRiskLine", { g: grade.name, v: grade.riskPct })
                : t("plan.b.noGrade")}
            </span>
          </Gauge>
          <span className="jb-hint">{t("plan.b.tickToSee")}</span>
        </div>
      </div>
    </Section>
  );
}

function Checklist({ draft, onDraft }: { draft: Playbook; onDraft: (p: Playbook) => void }) {
  const set = (checklist: Playbook["checklist"]) => onDraft({ ...draft, checklist });
  return (
    <Section
      id="checklist"
      icon={ICONS.checklist}
      title={t("plan.b.pbSec.checklist")}
      sub={t("plan.b.checklistSub")}
      actions={
        <button
          type="button"
          className="jr-button jr-quiet"
          onClick={() => set([...draft.checklist, { id: short(), text: "", required: true }])}
        >
          <LuPlus size={13} aria-hidden /> {t("plan.pb.item")}
        </button>
      }
    >
      <div className="jr-lines">
        {draft.checklist.map((c, i) => (
          <div key={c.id} className="jr-check-row">
            <LuGripVertical size={13} aria-hidden className="jr-muted" />
            <input
              className="pd-input"
              value={c.text}
              aria-label={t("plan.pb.itemN", { n: i + 1 })}
              onChange={(e) =>
                set(
                  draft.checklist.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)),
                )
              }
            />
            <span className="jr-check-req">
              <Switch
                checked={c.required}
                label={t("plan.required")}
                onChange={(required) =>
                  set(draft.checklist.map((x) => (x.id === c.id ? { ...x, required } : x)))
                }
              />
              <span className="jr-muted">
                {c.required ? t("plan.required") : t("plan.optional")}
              </span>
            </span>
            <button
              type="button"
              className="jr-icon"
              aria-label={t("plan.remove", { name: c.text || String(i + 1) })}
              onClick={() => set(draft.checklist.filter((x) => x.id !== c.id))}
            >
              <LuX size={13} aria-hidden />
            </button>
          </div>
        ))}
        {draft.checklist.length === 0 && <p className="jb-hint">{t("plan.b.noChecklist")}</p>}
      </div>
    </Section>
  );
}

/** The ticket as this playbook would set it: the grade the ticked confluences earn and its risk. */
function GradePreview({
  ctx,
  draft,
  ticked,
}: {
  ctx: PlanContext;
  draft: Playbook;
  ticked: ReadonlySet<string>;
}) {
  const grades = ctx.plan?.grades.length ? ctx.plan.grades : defaultGrades(draft.riskPct);
  const score = confluenceScore(draft.confluences, ticked);
  const grade = gradeFor(score, grades);
  const size = ctx.equity ?? ctx.plan?.startBalance ?? 0;
  const risk = grade?.riskPct ?? 0;
  const required = draft.checklist.filter((c) => c.required && c.text.trim()).length;
  const conds = draft.conditions.filter((c) => c.subject.trim() || c.value.trim()).length;
  return (
    <Panel
      className="jx-accent"
      icon={<LuEye size={15} aria-hidden />}
      title={t("plan.b.onTicket")}
      sub={t("plan.b.onTicketSub")}
    >
      <div className="jb-ticket">
        <span className="jb-ticket-head">
          <span className="jb-ticket-grade">{grade?.name ?? "-"}</span>
          <strong className="pd-num">{score}</strong>
          <span className="jb-muted">{t("plan.b.score")}</span>
          <span className="jr-pill" data-tone={grade ? "strong" : undefined}>
            {grade ? t("plan.b.ready") : t("plan.b.noTrade")}
          </span>
        </span>
        <Track share={score / 100} accent />
        <dl className="jb-ticket-rows">
          <div>
            <dt>{t("plan.pb.trigger")}</dt>
            <dd className="pd-num">{t("plan.b.nConditions", { n: conds })}</dd>
          </div>
          <div>
            <dt>{t("plan.b.risk")}</dt>
            <dd className="pd-num">
              {grade ? `${risk}%${size > 0 ? ` · ${formatMoney((size * risk) / 100)}` : ""}` : "-"}
            </dd>
          </div>
          <div>
            <dt>{t("plan.pb.minRR")}</dt>
            <dd className="pd-num">{draft.minRR ? `${draft.minRR} : 1` : "-"}</dd>
          </div>
          <div>
            <dt>{t("plan.checklist")}</dt>
            <dd className="pd-num">{t("plan.b.nRequired", { n: required })}</dd>
          </div>
        </dl>
        {!draft.invalidIf.trim() && (
          <p className="jb-ticket-warn">
            <LuTriangleAlert size={13} aria-hidden /> {t("plan.b.check.noInvalidationOne")}
          </p>
        )}
        {draft.invalidIf.trim() && (
          <p className="jb-ticket-ok">
            <LuCircleCheck size={13} aria-hidden /> {draft.invalidIf}
          </p>
        )}
      </div>
      <p className="jb-hint jb-pad">{t("plan.b.previewOnly")}</p>
    </Panel>
  );
}

/** A new playbook, a copy of this one as a draft. */
export function duplicateOf(p: Playbook): Playbook {
  return {
    ...p,
    name: t("plan.pb.copyOf", { name: p.name }),
    version: 1,
    versions: [],
    status: "draft",
    conditions: p.conditions.map((c) => ({ ...c, id: short() })),
    confluences: p.confluences.map((c) => ({ ...c, id: short() })),
  };
}
