import { ChartTypes, type ChartAggregate } from '@cellestra/charts';
import type { ChartObject } from '@cellestra/core';
import type { ObjectLayerHost } from './ObjectLayer.tsx';

const AGGREGATES: readonly (readonly [ChartAggregate, string])[] = [
  ['sum', 'Sum'],
  ['average', 'Average'],
  ['count', 'Count'],
  ['min', 'Min'],
  ['max', 'Max'],
];

/**
 * A selected category chart whose rows merge names its aggregate at its top-right corner; picking
 * another changes it in one undo step (PRD §8.18), so a summary can be tried several ways.
 */
export function QuickAggregate({ host, object }: { host: ObjectLayerHost; object: ChartObject }) {
  const resolved = host.chart(object);
  if (!resolved?.rowCounts || !ChartTypes.groupsCategories(object.chart.type)) return null;
  const stop = (e: Event) => e.stopPropagation();
  return (
    <select
      class="cs-object-aggregate"
      aria-label="Combine repeated rows"
      title="How rows that repeat a category combine"
      value={object.chart.aggregate}
      onPointerDown={stop}
      onKeyDown={stop}
      onDblClick={stop}
      onChange={(e) =>
        host.setAggregate?.(object.name, (e.currentTarget as HTMLSelectElement).value as ChartAggregate)
      }
    >
      {AGGREGATES.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </select>
  );
}
