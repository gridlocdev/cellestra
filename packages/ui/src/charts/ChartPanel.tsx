import type { ChartAggregate, ChartDefinition, ChartStacking } from '@cellestra/charts';
import { cloneChart, createSeries, ChartTypes } from '@cellestra/charts';
import {
  ChartChecks,
  ChartDataResolver,
  ChartFields,
  ChartTableBinding,
  type ChartField,
  type FromRangesResult,
  type Workbook,
} from '@cellestra/core';
import { useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from '../components/Icon.tsx';
import { phone } from '../components/touch.ts';
import { ChartTableFields } from './ChartTableFields.tsx';
import {
  AGGREGATE_LABELS,
  blank,
  categoryCopy,
  chartFamily,
  ChartTypePicker,
  Field,
  fieldKey,
  MakeTableOffer,
  problemId,
  SeriesRow,
  STACKING_LABELS,
  type TextInputProps,
  where,
} from './chartPanelParts.tsx';

export interface ChartPanelProps {
  readonly workbook: Workbook;
  /** The chart shown and edited. */
  readonly chart: ChartDefinition;
  /** Which chart it is (its sheet and name): the panel starts afresh when this changes. */
  readonly chartKey: string;
  /** Bumped whenever the workbook changes, so the chart re-resolves its ranges. */
  readonly version: number;
  /**
   * A committed edit: the host applies it (e.g. via `ChartEditCommands.setChart`). `notice` is set
   * for an edit worth announcing with Undo, such as removing a series ("Removed Sales").
   */
  readonly onChange: (next: ChartDefinition, notice?: string) => void;
  /**
   * "Pick on sheet" for a reference field: the host shows the data sheet, lets the user select
   * cells, and sets the field. Omitted, the buttons don't show.
   */
  readonly onPick?: (field: ChartField) => void;
  /**
   * "Make a table": the host makes the chart's data a table called `name` and binds the chart to it
   * (`ChartEditCommands.makeTableForChart`), returning why it couldn't, or null. Omitted, the panel
   * doesn't offer it.
   */
  readonly onMakeTable?: (name: string) => string | null;
  /**
   * "Edit Data Range…": the host shows the data sheet, lets the user select one block, and re-plots
   * the chart from it. Omitted, the button doesn't show.
   */
  readonly onEditDataRange?: () => void;
  /** The close button: the panel goes away. */
  readonly onClose: () => void;
  /** Done, at the foot of the phone's sheet: the sheet goes away and the chart stays selected (PRD §6.9). */
  readonly onDone?: () => void;
  /** Esc inside the panel: back to the chart on the sheet. */
  readonly onEscape: () => void;
}

/**
 * The chart panel (PRD §8.18), beside the grid while a chart is selected: it edits the chart's data
 * and presentation. A line at the top says where the data comes from; then the title, the type (as
 * pictures) and the data, which adapts to the type's family so each chart only asks for what it
 * plots. A Table / Range toggle picks how the data is given: by a named table's columns
 * (`ChartTableFields`), or by cell ranges typed or picked on the sheet. Ranges that can't plot say
 * why under their field, and cells that could be a table get a "Make a Table" offer. Text fields
 * preview while typing and commit on change (blur/Enter); pickers, toggles, and add/remove series
 * commit at once.
 */
/** Whether a chart has anything set under Labels: an axis title, or its legend hidden. */
function hasLabels(chart: ChartDefinition): boolean {
  return chart.xAxisTitle !== null || chart.yAxisTitle !== null || !chart.showLegend;
}

export function ChartPanel(props: ChartPanelProps) {
  const source = props.chart;
  const [draft, setDraft] = useState<ChartDefinition>(source);
  const draftRef = useRef(draft);
  // A chart changed from elsewhere (undo, the Chart menu, another chart picked) replaces the draft.
  const seen = useRef(source);
  if (seen.current !== source) {
    seen.current = source;
    if (source !== draftRef.current) {
      draftRef.current = source;
      setDraft(source);
    }
  }
  // Table or Range: a bound chart is always in table mode; otherwise the user's last choice, else
  // table mode when there is a table to plot and nothing plotted yet.
  const [chosenMode, setChosenMode] = useState<'table' | 'range' | null>(null);
  // Why the last switch to Table failed, kept only while the chart and cells are as they were then.
  const [modeFailure, setModeFailure] = useState<{
    readonly result: Extract<FromRangesResult, { ok: false }>;
    readonly key: string;
  } | null>(null);
  const [offerOpen, setOfferOpen] = useState(false);
  // Labels opens on a chart that has some set, then stays as the user leaves it: ticking Show legend
  // inside it doesn't fold it away.
  const [labelsOpen, setLabelsOpen] = useState(() => hasLabels(source));
  // Another chart starts with no choices made.
  const shownKey = useRef(props.chartKey);
  if (shownKey.current !== props.chartKey) {
    shownKey.current = props.chartKey;
    setChosenMode(null);
    setModeFailure(null);
    setOfferOpen(false);
    setLabelsOpen(hasLabels(source));
  }
  const tableMode =
    draft.source !== null ||
    (chosenMode ?? (ChartTableBinding.startsInTableMode(props.workbook, draft) ? 'table' : 'range')) ===
      'table';
  /** Replace the whole chart and commit it (table-mode picks, the mode toggle, the type). */
  const replaceChart = (next: ChartDefinition) => {
    draftRef.current = next;
    setDraft(next);
    setModeFailure(null);
    props.onChange(next);
  };

  // Re-read cells only when what the data depends on changes, not on every title keystroke.
  const dataKey = JSON.stringify([
    draft.type,
    draft.categoriesReference,
    draft.series,
    draft.source,
    draft.aggregate,
  ]);
  // A key per series row, so a row's open/folded state stays with its series when one above is
  // removed. Removing and adding keep the keys in step; a change from elsewhere that adds or drops
  // series (undo, Swap Rows and Columns) starts the rows afresh.
  const rowKeys = useRef<number[]>([]);
  const nextRowKey = useRef(0);
  const newRowKey = () => nextRowKey.current++;
  if (rowKeys.current.length !== draft.series.length) rowKeys.current = draft.series.map(newRowKey);

  const failureKey = `${dataKey}|${props.version}`;
  const failure = modeFailure?.key === failureKey ? modeFailure.result : null;
  const data = useMemo(
    () => ChartDataResolver.resolve(props.workbook, draft),
    [props.workbook, dataKey, props.version],
  );
  const problems = useMemo(() => {
    const byField = new Map<string, string>();
    for (const p of ChartChecks.problems(props.workbook, draft))
      if (!byField.has(fieldKey(p.field))) byField.set(fieldKey(p.field), p.message);
    return byField;
  }, [props.workbook, dataKey, props.version]);
  const summary = useMemo(
    () => ChartChecks.summary(props.workbook, draft),
    [props.workbook, dataKey, props.version],
  );
  const region = useMemo(
    () => (props.onMakeTable ? ChartTableBinding.tableRegion(props.workbook, draft) : null),
    [props.workbook, dataKey, props.version, props.onMakeTable !== undefined],
  );
  const unavailable = useMemo(
    () => ChartTableBinding.unavailableTypes(props.workbook, draft),
    [props.workbook, dataKey, props.version],
  );

  const switchMode = (mode: 'table' | 'range') => {
    setOfferOpen(false);
    if (mode === 'range') {
      setChosenMode('range');
      setModeFailure(null);
      if (draft.source) replaceChart(ChartTableBinding.toRanges(props.workbook, draft));
      return;
    }
    if (tableMode) return;
    const result = ChartTableBinding.toTable(props.workbook, draft);
    if (result.ok) {
      setChosenMode('table');
      replaceChart(result.chart);
    } else if ((result.code === 'notInTable' || result.code === 'noTable') && region) {
      // The data isn't a table yet: ask for a name and make it one.
      setModeFailure(null);
      setOfferOpen(true);
    } else {
      setModeFailure({ result, key: failureKey });
    }
  };
  /** "Use Whole Columns": bind each range to the table column it sits in. */
  const bindWholeColumns = () => {
    const result = ChartTableBinding.fromRanges(props.workbook, draft, { wholeColumns: true });
    if (result.ok) {
      setChosenMode('table');
      replaceChart(result.chart);
    } else setModeFailure({ result, key: failureKey });
  };
  const makeTable = (name: string): string | null => {
    const why = props.onMakeTable?.(name) ?? null;
    if (why === null) {
      setOfferOpen(false);
      setChosenMode('table');
    }
    return why;
  };

  /** A "Pick on sheet" button for `field`, when the host supports picking. */
  const pick = (field: ChartField) =>
    props.onPick && (
      <button
        type="button"
        class="cs-btn cs-chart-pick"
        title="Pick on sheet: select the cells on the data sheet, then press Enter. Esc cancels."
        aria-label="Pick on sheet"
        onClick={() => props.onPick!(field)}
      >
        ⌖
      </button>
    );
  const problemOf = (field: ChartField) => {
    const text = problems.get(fieldKey(field));
    return text ? { id: problemId(field), text } : null;
  };
  /** The first cells a field's reference points at, re-read as it is typed. */
  const sampleOf = (field: ChartField) => ChartChecks.sample(props.workbook, ChartFields.get(draft, field));
  /** `aria-invalid` and the message's id for a reference input with a problem. */
  const invalid = (field: ChartField) =>
    problems.has(fieldKey(field))
      ? { 'aria-invalid': true as const, 'aria-describedby': problemId(field) }
      : {};

  /** The draft as it is committed: whole columns typed as `A:A` written out as cells. */
  const settle = (draftNow: ChartDefinition): ChartDefinition => {
    const next = ChartFields.expandWholeLines(draftNow);
    if (next !== draftNow) {
      draftRef.current = next;
      setDraft(next);
    }
    return next;
  };
  const update = (mutate: (c: ChartDefinition) => void, commit: boolean, notice?: string) => {
    const next = cloneChart(draftRef.current);
    mutate(next);
    draftRef.current = next;
    setDraft(next);
    if (commit) props.onChange(settle(next), notice);
  };
  const commitDraft = () => {
    const next = settle(draftRef.current);
    if (next !== source) props.onChange(next);
  };
  /** Props for a text input bound to a draft field. */
  const text = (value: string, set: (c: ChartDefinition, v: string) => void): TextInputProps => ({
    type: 'text',
    value,
    onInput: (e: Event) => {
      const v = (e.currentTarget as HTMLInputElement).value;
      update((c) => set(c, v), false);
    },
    onChange: commitDraft,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') commitDraft();
    },
  });

  const family = chartFamily(draft.type);
  const categoryField = (
    <Field
      {...categoryCopy(family)}
      problem={problemOf({ kind: 'categories' })}
      sample={sampleOf({ kind: 'categories' })}
    >
      <div class="cs-chart-ref">
        <input
          placeholder="e.g. Sheet1.A2:A7"
          {...invalid({ kind: 'categories' })}
          {...text(draft.categoriesReference ?? '', (c, v) => {
            c.categoriesReference = blank(v);
          })}
        />
        {pick({ kind: 'categories' })}
      </div>
    </Field>
  );
  const sliceValues = { kind: 'values', series: 0 } as const;

  return (
    <div
      class={phone.value ? 'cs-chart-panel-host cs-chart-panel-phone' : 'cs-chart-panel-host'}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        props.onEscape();
      }}
    >
      <aside class="cs-chart-panel" aria-label="Chart data">
        <div class="cs-chart-panel-head">
          <h2>Chart data</h2>
          {!(phone.value && props.onDone) && (
            <button
              type="button"
              class="cs-btn cs-chart-panel-close"
              aria-label="Close"
              title="Close (Esc)"
              onClick={props.onClose}
            >
              <Icon name="x" />
            </button>
          )}
        </div>
        <p class="cs-chart-summary" role="status">
          {summary}
        </p>
        {data.series.length === 0 && (
          <p class="cs-chart-hint cs-chart-howto">
            {tableMode
              ? 'Pick a table below, then tick the columns to plot.'
              : 'Type a range such as Sheet1.B2:B7 into a field and press Enter, or press ⌖ beside it to select the cells on the sheet.'}
          </p>
        )}
        <Field label="Title" tip="The heading shown above the chart. Leave blank for no title.">
          <input
            {...text(draft.title, (c, v) => {
              c.title = v;
            })}
          />
        </Field>
        <ChartTypePicker
          value={draft.type}
          unavailable={unavailable}
          onPick={(type) => replaceChart(ChartTableBinding.retype(props.workbook, draftRef.current, type))}
        />

        {ChartTypes.supportsStacking(draft.type) && (
          <Field
            label="Stacking"
            tip="Stack each category's series on top of one another, or scale every category to 100%."
          >
            <select
              value={draft.stacking}
              onChange={(e) => {
                const v = (e.currentTarget as HTMLSelectElement).value as ChartStacking;
                update((c) => {
                  c.stacking = v;
                }, true);
              }}
            >
              {STACKING_LABELS.map(([s, label]) => (
                <option key={s} value={s}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        )}

        <hr />

        <div class="cs-chart-mode" role="radiogroup" aria-label="Plot from">
          {(['table', 'range'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={tableMode === (mode === 'table')}
              class={tableMode === (mode === 'table') ? 'cs-chart-mode-on' : ''}
              title={
                mode === 'table'
                  ? 'Plot a named table by picking its columns. The chart follows the table as it grows.'
                  : 'Plot cell ranges you type or pick on the sheet.'
              }
              onClick={() => switchMode(mode)}
            >
              {mode === 'table' ? 'Table' : 'Range'}
            </button>
          ))}
        </div>
        {failure && (
          <div class="cs-chart-offer cs-chart-offer-error" role="alert">
            <p>{failure.reason}</p>
            {failure.code === 'notWholeColumns' && (
              <button type="button" class="cs-btn" onClick={bindWholeColumns}>
                Use Whole Columns
              </button>
            )}
          </div>
        )}
        {props.onEditDataRange && (
          <button
            type="button"
            class="cs-btn cs-chart-data-range"
            title="Select one block on the sheet: labels in the first column, a series in each other column."
            onClick={props.onEditDataRange}
          >
            Edit Data Range…
          </button>
        )}
        {!tableMode && region && props.onMakeTable && (
          <MakeTableOffer
            key={where(region)}
            workbook={props.workbook}
            region={region}
            open={offerOpen}
            onOpen={() => setOfferOpen(true)}
            onClose={() => setOfferOpen(false)}
            onCreate={makeTable}
          />
        )}

        {tableMode ? (
          <ChartTableFields
            workbook={props.workbook}
            version={props.version}
            chart={draft}
            family={family}
            onChange={replaceChart}
            onKeepCells={() => switchMode('range')}
          />
        ) : family === 'partToWhole' ? (
          <>
            {categoryField}
            <Field
              label="Slice values"
              tip="The cells holding the value for each slice: one per slice label, e.g. Sheet1.B2:B7."
              problem={problemOf(sliceValues)}
              sample={sampleOf(sliceValues)}
            >
              <div class="cs-chart-ref">
                <input
                  placeholder="e.g. Sheet1.B2:B7"
                  {...invalid(sliceValues)}
                  {...text(draft.series[0]?.valuesReference ?? '', (c, v) => {
                    // A part-to-whole chart only draws its first series; create it on first edit.
                    const first = c.series[0];
                    if (first) first.valuesReference = v;
                    else c.series.push(createSeries({ valuesReference: v }));
                  })}
                />
                {pick(sliceValues)}
              </div>
            </Field>
          </>
        ) : (
          <>
            {family !== 'xy' && categoryField}
            <h3>Series</h3>
            <p class="cs-chart-hint">
              {family === 'xy'
                ? 'Each series is a set of points. Give each its own X and Y values.'
                : family === 'radar'
                  ? 'Each series is one outline plotted across the spokes.'
                  : 'Each series is one set of values plotted across the categories.'}
            </p>
            <div class="cs-chart-series-list">
              {draft.series.map((series, i) => {
                const title = data.series[i]?.name ?? `Series ${i + 1}`;
                return (
                  <SeriesRow
                    key={rowKeys.current[i]}
                    series={series}
                    title={title}
                    family={family}
                    bubble={draft.type === 'bubble'}
                    chartType={draft.type}
                    text={(value, set) => text(value, (c, v) => set(c.series[i]!, v))}
                    pick={(kind) => pick({ kind, series: i })}
                    problem={(kind) => problemOf({ kind, series: i })}
                    sample={(kind) => sampleOf({ kind, series: i })}
                    invalid={(kind) => invalid({ kind, series: i })}
                    onTypeChange={(t) =>
                      update((c) => {
                        c.series[i]!.type = t;
                      }, true)
                    }
                    onRemove={() => {
                      rowKeys.current.splice(i, 1);
                      update(
                        (c) => {
                          c.series.splice(i, 1);
                        },
                        true,
                        `Removed ${title}`,
                      );
                    }}
                  />
                );
              })}
            </div>
            <button
              type="button"
              class="cs-btn cs-chart-add"
              title={
                family === 'xy'
                  ? 'Add another set of points to plot. Give each its own X and Y values.'
                  : 'Add another set of values to plot (a second column, line, etc.). Give each its own values range.'
              }
              onClick={() => {
                rowKeys.current.push(newRowKey());
                update((c) => {
                  c.series.push(createSeries({ valuesReference: '' }));
                }, true);
              }}
            >
              + Add series
            </button>
          </>
        )}

        {ChartTypes.groupsCategories(draft.type) && (
          <Field
            label="Combine rows with the same label"
            tip="Rows with the same category label become one category. This is how their values combine."
          >
            <select
              value={draft.aggregate}
              onChange={(e) => {
                const v = (e.currentTarget as HTMLSelectElement).value as ChartAggregate;
                update((c) => {
                  c.aggregate = v;
                }, true);
              }}
            >
              {AGGREGATE_LABELS.map(([a, label]) => (
                <option key={a} value={a}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        )}

        <hr />

        <details
          class="cs-chart-more"
          open={labelsOpen}
          onToggle={(e) => setLabelsOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary>Labels</summary>
          {(family === 'cartesian' || family === 'xy') && (
            <>
              <Field label="X-axis title" tip="Optional label drawn beneath the horizontal axis.">
                <input
                  {...text(draft.xAxisTitle ?? '', (c, v) => {
                    c.xAxisTitle = blank(v);
                  })}
                />
              </Field>
              <Field label="Y-axis title" tip="Optional label for the value axis.">
                <input
                  {...text(draft.yAxisTitle ?? '', (c, v) => {
                    c.yAxisTitle = blank(v);
                  })}
                />
              </Field>
            </>
          )}
          <label
            class="cs-chart-check"
            title={
              family === 'partToWhole'
                ? 'Show a key naming each slice.'
                : 'Show a key naming each series. Hide it when a single series needs no label.'
            }
          >
            <input
              type="checkbox"
              checked={draft.showLegend}
              onChange={(e) => {
                const v = (e.currentTarget as HTMLInputElement).checked;
                update((c) => {
                  c.showLegend = v;
                }, true);
              }}
            />
            Show legend
          </label>
        </details>
      </aside>
      {phone.value && props.onDone && (
        <div class="cs-chart-panel-done">
          <button type="button" class="cs-btn primary" onClick={props.onDone}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
