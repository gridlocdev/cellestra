import { ChartPanel } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/**
 * The chart panel beside the grid (PRD §8.18), while a chart is selected or cells are picked for
 * one. Its edits are undoable; Esc goes back to the chart, and ✕ back to the cells.
 */
export function ChartPanelConnected({ app }: { readonly app: AppController }) {
  const s = app.session;
  const target = app.charts.target.value;
  if (!target || app.charts.panelClosed.value) return null;
  return (
    <ChartPanel
      workbook={s.workbook.value}
      chart={target.object.chart}
      chartKey={`${target.sheet.name}\u0000${target.object.name}`}
      version={s.version.value}
      onChange={(next, notice) => app.charts.set(next, notice)}
      onPick={(field) => app.charts.startPick(field)}
      onMakeTable={(name) => app.charts.makeTable(name)}
      onEditDataRange={() => app.charts.startDataPick()}
      onEscape={() => (app.charts.pick.peek() ? app.charts.cancelPick() : app.objects.focus())}
      onDone={() => (app.charts.panelClosed.value = true)}
      onClose={() => {
        app.charts.cancelPick();
        app.objects.clear();
      }}
    />
  );
}
