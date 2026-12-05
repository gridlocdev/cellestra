import type { CommandSpec } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/**
 * The commands for objects on a sheet (PRD §8.21). They run on the selected objects and are
 * enabled only while there are some, apart from Select Objects, which starts from the cells.
 */
export function objectCommands(app: AppController): CommandSpec[] {
  const o = app.objects;
  const any = () => o.any.value;
  return [
    {
      id: 'object.select',
      title: 'Select Objects',
      description: 'Select the first chart, text box or other object on the sheet; Tab moves to the next',
      group: 'Edit',
      shortcut: 'mod+alt+shift+o',
      icon: 'layers',
      keywords: 'chart text box picture shape',
      enabled: () => !app.session.activeSheet.value.isChartSheet && o.objects.value.length > 0,
      run: () => void o.selectFirst(),
    },
    {
      id: 'object.duplicate',
      title: 'Duplicate',
      description: 'Copy the selected objects, a little right and down',
      group: 'Edit',
      shortcut: 'mod+d',
      icon: 'copy',
      enabled: any,
      run: () => o.duplicate(),
    },
    {
      id: 'object.delete',
      title: 'Delete Object',
      description: 'Delete the selected objects',
      group: 'Edit',
      icon: 'trash-2',
      enabled: any,
      run: () => o.remove(),
    },
    {
      id: 'object.bringToFront',
      title: 'Bring to Front',
      description: 'Put the selected objects in front of all the others',
      group: 'Format',
      shortcut: 'mod+shift+]',
      icon: 'chevrons-up',
      enabled: any,
      run: () => o.reorder('front'),
    },
    {
      id: 'object.bringForward',
      title: 'Bring Forward',
      description: 'Move the selected objects one step forward',
      group: 'Format',
      shortcut: 'mod+]',
      icon: 'chevron-up',
      enabled: any,
      run: () => o.reorder('forward'),
    },
    {
      id: 'object.sendBackward',
      title: 'Send Backward',
      description: 'Move the selected objects one step back',
      group: 'Format',
      shortcut: 'mod+[',
      icon: 'chevron-down',
      enabled: any,
      run: () => o.reorder('backward'),
    },
    {
      id: 'object.sendToBack',
      title: 'Send to Back',
      description: 'Put the selected objects behind all the others',
      group: 'Format',
      shortcut: 'mod+shift+[',
      icon: 'chevrons-down',
      enabled: any,
      run: () => o.reorder('back'),
    },
  ];
}

/** Edit, Format, Data and Insert commands that still work while objects are selected. */
export const OBJECT_SAFE = new Set([
  'edit.undo',
  'edit.redo',
  'edit.cut',
  'edit.copy',
  'edit.paste',
  'edit.selectAll',
  'edit.goTo',
  'edit.find',
  'edit.findReplace',
  'edit.findNext',
  'insert.sheet',
  'insert.namedRange',
  'insert.chartSheet',
  'formula.recalc',
  'formula.manualCalc',
  'format.cleanUpWorkbook',
]);
