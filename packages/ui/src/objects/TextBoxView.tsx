import type { TextBox } from '@cellestra/core';
import { boxStyle, paragraphViews, runStyle } from './textBoxDom.ts';
import type { TextBoxEditor } from './textBoxEditor.ts';

/** The class of a text box's outer element for a vertical alignment. */
export function textBoxClass(box: TextBox): string {
  return `cs-tb cs-tb-${box.verticalAlign}`;
}

/**
 * A text box drawn from its model (PRD §8.22): fill, border, 8 px padding, the vertical alignment,
 * paragraphs with their alignment and bullets, and runs with their formatting, wrapping at the box's
 * width and clipped at its bottom. Drawn at 100%; the object layer scales it with the sheet's zoom.
 * While `editor` is given, the text is its `contenteditable` element, which it draws itself.
 */
export function TextBoxView({
  box,
  font,
  editor,
}: {
  readonly box: TextBox;
  /** The workbook's default font: what a run with no font of its own uses. */
  readonly font: string;
  readonly editor?: TextBoxEditor | null;
}) {
  return (
    <div class={textBoxClass(box)} style={boxStyle(box, font)}>
      {editor ? (
        <div
          key="editing"
          ref={editor.attach}
          class="cs-tb-text cs-tb-editing"
          contentEditable
          role="textbox"
          aria-multiline="true"
          aria-label="Text box text"
          spellcheck
          onKeyDown={editor.onKeyDown}
          onPointerDown={(e) => e.stopPropagation()}
          onDblClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
        />
      ) : (
        <div key="static" class="cs-tb-text">
          {paragraphViews(box).map((p, i) => (
            <p
              key={i}
              class={p.bullet ? 'cs-tb-p cs-tb-bullet' : 'cs-tb-p'}
              data-p={String(i)}
              style={{ textAlign: p.align }}
            >
              {p.runs.map((run, j) => (
                <span key={j} style={runStyle(run.format)}>
                  {run.pieces.map((piece, k) =>
                    piece.kind === 'text' ? piece.text : <br key={k} data-br="" />,
                  )}
                </span>
              ))}
              {p.filler && <br data-filler="" />}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
