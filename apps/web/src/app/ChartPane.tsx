import { ChartSheetView } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/** A chart sheet's page: the chart plus its data and look controls; edits are undoable. */
export function ChartPane({ app }: { readonly app: AppController }) {
  const s = app.session;
  return (
    <ChartSheetView
      workbook={s.workbook.value}
      sheet={s.activeSheet.value}
      version={s.version.value}
      dark={app.isGridDark.value}
      onChange={(next, notice) => app.setChart(next, notice)}
      onPick={(field) => app.startChartPick(field)}
      onMakeTable={(name) => app.makeChartTable(name)}
      onEditDataRange={() => app.startChartDataPick()}
    />
  );
}
