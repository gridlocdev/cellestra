import type { ChartAggregate, ChartSeries, ChartStacking, ChartType } from '@cellestra/charts';
import {
  quoteSheetIfNeeded,
  TableCommands,
  tableNameError,
  type CellRange,
  type ChartField,
  type ChartSeriesFieldKind,
  type Workbook,
} from '@cellestra/core';
import type { ComponentChildren } from 'preact';
import { useCallback, useRef, useState } from 'preact/hooks';
import { Icon } from '../components/Icon.tsx';
import { submitOnKey } from '../components/submitKey.ts';

/** The chart panel's parts (PRD §8.18): the type picker, fields, the Make a Table offer, series rows. */

/** The data shape a chart type needs; drives which fields the panel shows. */
export type ChartFamily = 'cartesian' | 'radar' | 'partToWhole' | 'xy';

export function chartFamily(type: ChartType): ChartFamily {
  switch (type) {
    case 'pie':
    case 'doughnut':
      return 'partToWhole';
    case 'scatter':
    case 'bubble':
      return 'xy';
    case 'radar':
    case 'filledRadar':
      return 'radar';
    case 'area':
    case 'bar':
    case 'column':
    case 'line':
    default:
      return 'cartesian';
  }
}

export const CHART_TYPE_LABELS: readonly (readonly [ChartType, string])[] = [
  ['column', 'Column'],
  ['bar', 'Bar'],
  ['line', 'Line'],
  ['area', 'Area'],
  ['pie', 'Pie'],
  ['doughnut', 'Doughnut'],
  ['scatter', 'Scatter'],
  ['bubble', 'Bubble'],
  ['radar', 'Radar'],
  ['filledRadar', 'Filled Radar'],
];

/** The icon drawn for each chart type in the type picker. */
export const CHART_TYPE_ICONS: Record<ChartType, string> = {
  column: 'chart-column',
  bar: 'chart-bar',
  line: 'chart-line',
  area: 'chart-area',
  pie: 'chart-pie',
  doughnut: 'chart-doughnut',
  scatter: 'chart-scatter',
  bubble: 'chart-bubble',
  radar: 'chart-radar',
  filledRadar: 'chart-filled-radar',
};

export const AGGREGATE_LABELS: readonly (readonly [ChartAggregate, string])[] = [
  ['sum', 'Add up'],
  ['average', 'Average'],
  ['count', 'Count'],
  ['min', 'Lowest'],
  ['max', 'Highest'],
];

export const STACKING_LABELS: readonly (readonly [ChartStacking, string])[] = [
  ['none', 'None'],
  ['stacked', 'Stacked'],
  ['percent', '100% stacked'],
];

/** The props binding a text input to a draft field (preview on input, commit on change/Enter). */
export interface TextInputProps {
  readonly type: 'text';
  readonly value: string;
  readonly onInput: (e: Event) => void;
  readonly onChange: () => void;
  readonly onKeyDown: (e: KeyboardEvent) => void;
}

export const blank = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** A stable key for a reference field, for matching problems and naming their messages. */
export function fieldKey(field: ChartField): string {
  return field.kind === 'categories' ? 'categories' : `${field.kind}-${field.series}`;
}

/** A region as a reference, like `Data.A1:C7`. */
export const where = (region: { readonly sheet: string; readonly range: CellRange }): string =>
  `${quoteSheetIfNeeded(region.sheet)}.${region.range.toString()}`;

export const problemId = (field: ChartField): string => `cs-chart-problem-${fieldKey(field)}`;

/**
 * A titled field with a hover description on both the title and the control. A problem shows
 * beneath it, and the control (given `invalidProps`) points at it for screen readers.
 */
export function Field(props: {
  label: string;
  tip: string;
  problem?: { readonly id: string; readonly text: string } | null;
  /** What the field's reference points at ("Jan, Feb, Mar … 12 cells"), shown when it has no problem. */
  sample?: string | null;
  children: ComponentChildren;
}) {
  return (
    <div class="cs-chart-field-wrap">
      <label class="cs-chart-field" title={props.tip}>
        <span>{props.label}</span>
        {props.children}
      </label>
      {props.problem ? (
        <p class="cs-chart-problem" id={props.problem.id}>
          {props.problem.text}
        </p>
      ) : (
        props.sample && <p class="cs-chart-sample">{props.sample}</p>
      )}
    </div>
  );
}

/** The chart types as a row of pictures, one radio button each. */
export function ChartTypePicker(props: {
  value: ChartType;
  /** Types the data can't fill, with why. */
  unavailable: ReadonlyMap<ChartType, string>;
  onPick: (type: ChartType) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // Arrow keys move focus only; Space, Enter or a click picks. Picking on every arrow press would
  // add an undo step per type passed and let a pie on the way drop a bound chart's columns.
  const [focused, setFocused] = useState<ChartType | null>(null);
  const usable = CHART_TYPE_LABELS.map(([t]) => t).filter(
    (t) => t === props.value || !props.unavailable.has(t),
  );
  const current = focused !== null && usable.includes(focused) ? focused : props.value;
  const step = (by: number | 'first' | 'last') => {
    const at = usable.indexOf(current);
    const i =
      by === 'first' ? 0 : by === 'last' ? usable.length - 1 : (at + by + usable.length) % usable.length;
    const next = usable[i]!;
    setFocused(next);
    buttons.current[CHART_TYPE_LABELS.findIndex(([t]) => t === next)]?.focus();
  };
  const keys: Record<string, number | 'first' | 'last'> = {
    ArrowRight: 1,
    ArrowDown: 1,
    ArrowLeft: -1,
    ArrowUp: -1,
    Home: 'first',
    End: 'last',
  };
  return (
    <div class="cs-chart-field-wrap">
      <span class="cs-chart-label" id="cs-chart-type-label">
        Chart type
      </span>
      <div class="cs-chart-types" role="radiogroup" aria-labelledby="cs-chart-type-label">
        {CHART_TYPE_LABELS.map(([type, label], i) => {
          const on = type === props.value;
          const why = on ? undefined : props.unavailable.get(type);
          return (
            <button
              key={type}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={why ? true : undefined}
              aria-label={label}
              tabIndex={type === current ? 0 : -1}
              title={why ? `${label}: ${why}` : label}
              class={on ? 'cs-chart-type cs-chart-type-on' : 'cs-chart-type'}
              onClick={() => {
                setFocused(null);
                if (!why && !on) props.onPick(type);
              }}
              onKeyDown={(e) => {
                const by = keys[e.key];
                if (by === undefined) return;
                e.preventDefault();
                step(by);
              }}
            >
              <Icon name={CHART_TYPE_ICONS[type]} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * "Make a table": the offer to turn the chart's cells into a named table, so the chart plots
 * columns by name and follows the table as it grows. Opened, it asks for the table's name, filled
 * in from the labels above the data.
 */
export function MakeTableOffer(props: {
  workbook: Workbook;
  region: { readonly sheet: string; readonly range: CellRange; readonly header: readonly string[] | null };
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onCreate: (name: string) => string | null;
}) {
  const { region } = props;
  const [name, setName] = useState(() =>
    TableCommands.suggestName(props.workbook, region.sheet, region.range),
  );
  const [failure, setFailure] = useState<string | null>(null);
  // The name field only exists while the form is open, so it takes focus as it appears.
  const focusOnOpen = useCallback((el: HTMLInputElement | null) => {
    el?.focus();
    el?.select();
  }, []);
  const place = where(region);
  if (!props.open)
    return (
      <div class="cs-chart-offer">
        <p>
          Plot by column names? Make {place} a table, and the chart follows its columns as rows are added.
        </p>
        <button type="button" class="cs-btn" onClick={props.onOpen}>
          Make a Table…
        </button>
      </div>
    );
  const error =
    name.trim() === '' ? 'Give the table a name.' : (tableNameError(props.workbook, name.trim()) ?? failure);
  const create = () => {
    if (error) return;
    setFailure(props.onCreate(name.trim()));
  };
  return (
    <form
      class="cs-chart-offer"
      aria-label="Make a table"
      onKeyDown={(e) => submitOnKey(e.currentTarget, e)}
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
    >
      <p>Make {place} a table. The chart then plots its columns by name.</p>
      <p class="cs-chart-sample">
        {region.header
          ? `Column names: ${region.header.map((h, i) => h || `Column${i + 1}`).join(', ')}.`
          : 'The data has no row of labels, so a header row named Column 1, Column 2… is added above it.'}
      </p>
      <div class="cs-chart-field-wrap">
        <label class="cs-chart-field">
          <span>Table name</span>
          <input
            ref={focusOnOpen}
            type="text"
            value={name}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'cs-chart-table-name-problem' : undefined}
            onInput={(e) => {
              setName((e.currentTarget as HTMLInputElement).value);
              setFailure(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || e.isComposing) return;
              e.preventDefault();
              e.stopPropagation();
              props.onClose();
            }}
          />
        </label>
        {error && (
          <p class="cs-chart-problem" id="cs-chart-table-name-problem">
            {error}
          </p>
        )}
      </div>
      <div class="cs-chart-offer-buttons">
        <button type="submit" class="cs-btn primary" disabled={error !== null}>
          Create Table
        </button>
        <button type="button" class="cs-btn" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function categoryCopy(family: ChartFamily): { label: string; tip: string } {
  switch (family) {
    case 'partToWhole':
      return {
        label: 'Slice labels',
        tip: 'The cells naming each slice: one per value, e.g. Sheet1.A2:A7. Shown in the legend.',
      };
    case 'radar':
      return {
        label: 'Spoke labels',
        tip: 'The cells naming each spoke of the radar: one per value, e.g. Sheet1.A2:A7.',
      };
    case 'cartesian':
    case 'xy':
    default:
      return {
        label: 'Category labels',
        tip:
          'The cells holding the label for each data point: one per row, e.g. Sheet1.A2:A7. ' +
          'These name the columns, bars or points along the category axis.',
      };
  }
}

/**
 * The types one series of a column/bar/line/area chart can be drawn as: the chart's bar
 * orientation, a line or an area. Pie, scatter and the rest can't share category axes, so they
 * aren't offered (one already set, e.g. by a file, stays listed so the choice shows).
 */
export function drawAsOptions(
  chartType: ChartType,
  current: ChartType | null,
): (readonly [ChartType, string])[] {
  const bar: ChartType = chartType === 'bar' ? 'bar' : 'column';
  const allowed = new Set<ChartType>([bar, 'line', 'area']);
  if (current) allowed.add(current);
  return CHART_TYPE_LABELS.filter(([t]) => allowed.has(t));
}

export type TextBinder = (value: string, set: (s: ChartSeries, v: string) => void) => TextInputProps;

/** The reference fields a series row shows for a chart family. */
export function seriesFieldKinds(family: ChartFamily, bubble: boolean): ChartSeriesFieldKind[] {
  return [
    'nameCell',
    ...(family === 'xy' ? (['xValues'] as const) : []),
    'values',
    ...(bubble ? (['bubbleSizes'] as const) : []),
  ];
}

/**
 * One series of a range chart. Folded, it is one line (its name and values range) so a long list
 * stays short; it opens to show its fields, and stays open while one of them has a problem. A new
 * series with no values yet starts open.
 */
export function SeriesRow(props: {
  series: ChartSeries;
  /** The name the legend shows. */
  title: string;
  family: ChartFamily;
  bubble: boolean;
  chartType: ChartType;
  text: TextBinder;
  /** The "Pick on sheet" button for one of this series' reference fields. */
  pick: (kind: ChartSeriesFieldKind) => ComponentChildren;
  problem: (kind: ChartSeriesFieldKind) => { readonly id: string; readonly text: string } | null;
  sample: (kind: ChartSeriesFieldKind) => string | null;
  invalid: (kind: ChartSeriesFieldKind) => Record<string, unknown>;
  onTypeChange: (type: ChartType | null) => void;
  onRemove: () => void;
}) {
  const { series, family } = props;
  const [open, setOpen] = useState(() => series.valuesReference.trim() === '');
  const hasProblem = seriesFieldKinds(family, props.bubble).some((k) => props.problem(k) !== null);
  // A problem opens the row, and it stays open once fixed: folding it while the user types in it
  // would take the field away mid-edit.
  const held = useRef(false);
  if (hasProblem) held.current = true;
  const shown = open || held.current;
  return (
    <fieldset class="cs-chart-series">
      <legend>
        <button
          type="button"
          class="cs-chart-series-toggle"
          aria-expanded={shown}
          title={shown ? 'Hide this series’ fields.' : 'Show this series’ fields.'}
          onClick={() => {
            held.current = false;
            setOpen(!shown);
          }}
        >
          <Icon name={shown ? 'chevron-down' : 'chevron-right'} />
          <span class="cs-chart-series-name">{props.title}</span>
          {!shown && <span class="cs-chart-series-ref">{series.valuesReference}</span>}
        </button>
        <button
          type="button"
          class="cs-btn danger cs-chart-series-remove"
          title="Remove this series from the chart. Undo brings it back."
          aria-label={`Remove ${props.title}`}
          onClick={props.onRemove}
        >
          <Icon name="x" />
        </button>
      </legend>
      {shown && (
        <>
          <Field
            label="Name"
            tip={'A label for this series. Leave blank to take it from a cell, or to use "Series N".'}
          >
            <input
              placeholder="Series name (optional)"
              {...props.text(series.name ?? '', (s, v) => {
                s.name = blank(v);
              })}
            />
          </Field>
          <Field
            label="Take name from cell"
            tip="A single cell whose text names the series (e.g. the column header Sheet1.B1). It wins over the typed name."
            problem={props.problem('nameCell')}
            sample={props.sample('nameCell')}
          >
            <div class="cs-chart-ref">
              <input
                placeholder="e.g. Sheet1.B1"
                {...props.invalid('nameCell')}
                {...props.text(series.nameReference ?? '', (s, v) => {
                  s.nameReference = blank(v);
                })}
              />
              {props.pick('nameCell')}
            </div>
          </Field>
          {family === 'xy' && (
            <Field
              label="X values"
              tip="The horizontal position of each point, e.g. Sheet1.A2:A7. Defaults to 1, 2, 3… when blank."
              problem={props.problem('xValues')}
              sample={props.sample('xValues')}
            >
              <div class="cs-chart-ref">
                <input
                  placeholder="e.g. Sheet1.A2:A7"
                  {...props.invalid('xValues')}
                  {...props.text(series.xValuesReference ?? '', (s, v) => {
                    s.xValuesReference = blank(v);
                  })}
                />
                {props.pick('xValues')}
              </div>
            </Field>
          )}
          <Field
            label={family === 'xy' ? 'Y values' : 'Values'}
            tip={
              family === 'xy'
                ? 'The vertical position of each point: one per X value, e.g. Sheet1.B2:B7.'
                : "The cells holding this series' numbers: one per category, e.g. Sheet1.B2:B7. This is the data that gets plotted."
            }
            problem={props.problem('values')}
            sample={props.sample('values')}
          >
            <div class="cs-chart-ref">
              <input
                placeholder="e.g. Sheet1.B2:B7"
                {...props.invalid('values')}
                {...props.text(series.valuesReference, (s, v) => {
                  s.valuesReference = v;
                })}
              />
              {props.pick('values')}
            </div>
          </Field>
          {family === 'cartesian' && (
            <Field
              label="Draw as"
              tip="Override the chart type for just this series, e.g. draw one series as a Line over Column bars to make a combo chart."
            >
              <select
                value={series.type ?? ''}
                onChange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  props.onTypeChange(v === '' ? null : (v as ChartType));
                }}
              >
                <option value="">Same as chart</option>
                {drawAsOptions(props.chartType, series.type ?? null).map(([t, label]) => (
                  <option key={t} value={t}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {props.bubble && (
            <Field
              label="Bubble size"
              tip="The value that sizes each bubble: one per point, e.g. Sheet1.C2:C7."
              problem={props.problem('bubbleSizes')}
              sample={props.sample('bubbleSizes')}
            >
              <div class="cs-chart-ref">
                <input
                  placeholder="e.g. Sheet1.C2:C7"
                  {...props.invalid('bubbleSizes')}
                  {...props.text(series.bubbleSizeReference ?? '', (s, v) => {
                    s.bubbleSizeReference = blank(v);
                  })}
                />
                {props.pick('bubbleSizes')}
              </div>
            </Field>
          )}
        </>
      )}
    </fieldset>
  );
}
