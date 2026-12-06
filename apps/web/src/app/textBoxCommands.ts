import type { CommandSpec } from '@cellestra/ui';
import type { AppController } from './controller.ts';

/**
 * The text commands that mean something for a text box (PRD §8.22): while one is edited they act on
 * its selection (or what is typed next), and while one is selected on all its text. They run through
 * `AppController.style`, which hands the change to the text box, so they stay one command each.
 */
export const TEXT_BOX_FORMATTING = new Set([
  'format.bold',
  'format.italic',
  'format.underline',
  'format.strikethrough',
  'format.alignLeft',
  'format.alignCenter',
  'format.alignRight',
  'format.alignTop',
  'format.alignMiddle',
  'format.alignBottom',
  'format.bullets',
  'format.textColor',
]);

/** The commands text boxes add: Insert ▸ Text Box, Bullets, Text Color…, Edit Text and Format Text Box…. */
export function textBoxCommands(app: AppController): CommandSpec[] {
  const t = app.textBoxes;
  const target = () => t.target.value !== null;
  return [
    {
      id: 'insert.textBox',
      title: 'Text Box',
      description: 'Draw a box of text that floats over the cells',
      group: 'Insert',
      icon: 'type',
      keywords: 'text box label note caption frame',
      run: () => t.insert(),
      // Pressed while the crosshair is up, so the button shows the mode it started.
      active: () => t.drawing.value,
    },
    {
      id: 'format.bullets',
      title: 'Bullets',
      description: 'Make the text box’s paragraphs a bulleted list, or plain again',
      group: 'Format',
      shortcut: 'mod+shift+8',
      icon: 'list',
      keywords: 'bullet list text box',
      enabled: target,
      active: () => (app.session.version.value, target() && t.bullets),
      run: () => t.toggleBullets(),
    },
    {
      id: 'format.textColor',
      title: 'Text Color…',
      description: 'Pick the colour of the text',
      group: 'Format',
      icon: 'baseline',
      keywords: 'font colour color text',
      run: () => void (app.dialog.value = { kind: 'textColor' }),
    },
    {
      id: 'object.editText',
      title: 'Edit Text',
      description: 'Type in the selected text box',
      group: 'Edit',
      icon: 'pencil',
      keywords: 'text box type',
      enabled: () => target() && t.editing.value === null,
      run: () => {
        const box = t.target.peek();
        if (box) t.edit(box.name, { kind: 'end' });
      },
    },
    {
      id: 'object.formatTextBox',
      title: 'Format Text Box…',
      description: 'The text box’s fill, border and where its text sits',
      group: 'Format',
      icon: 'paint-bucket',
      keywords: 'text box fill border background vertical alignment',
      enabled: target,
      run: () => void (app.dialog.value = { kind: 'textBoxFormat' }),
    },
  ];
}

/**
 * The catalog's commands with their text box meaning: the text commands are enabled for a text box
 * even though objects are selected, and Undo and Redo work inside the box while it is edited.
 */
export function withTextBoxMeaning(app: AppController, specs: readonly CommandSpec[]): CommandSpec[] {
  const t = app.textBoxes;
  return specs.map((c): CommandSpec => {
    if (TEXT_BOX_FORMATTING.has(c.id)) {
      const enabled = c.enabled;
      return { ...c, enabled: () => t.target.value !== null || (enabled?.() ?? true) };
    }
    if (c.id === 'edit.undo' || c.id === 'edit.redo') {
      const undo = c.id === 'edit.undo';
      const { run, enabled } = c;
      return {
        ...c,
        enabled: () => t.editing.value !== null || (enabled?.() ?? true),
        run: () => {
          const editor = t.editor;
          if (!editor) return run();
          if (undo) editor.undo();
          else editor.redo();
        },
      };
    }
    return c;
  });
}
