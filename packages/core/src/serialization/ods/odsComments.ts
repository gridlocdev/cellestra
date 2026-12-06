import type { CellComment } from '../../model/cell.ts';
import { XmlElement } from '../../xml/index.ts';
import { paragraphText } from './odsContentShared.ts';
import { Dc, Office, Text } from './odsXmlNames.ts';

/**
 * A cell's comment as LibreOffice writes it (PRD §8.24): an `office:annotation` with `dc:creator`,
 * `dc:date` and a `text:p` per line. Reading keeps the element, so an unchanged comment is written
 * back exactly; a changed one is written fresh.
 */
export const OdsComments = {
  read(annotation: XmlElement): CellComment {
    const text = annotation.elements(Text('p')).map(paragraphText).join('\n');
    const author = annotation.element(Dc('creator'))?.value.trim() || null;
    const date = annotation.element(Dc('date'))?.value.trim() || null;
    return { text, author, date, source: { text, element: annotation.clone() } };
  },

  write(comment: CellComment): XmlElement {
    if (comment.source && comment.source.text === comment.text) return comment.source.element.clone();
    const element = new XmlElement(Office('annotation'));
    // An edited comment keeps LibreOffice's show setting.
    const display = comment.source?.element.attr(Office('display'));
    if (display) element.setAttr(Office('display'), display);
    if (comment.author) element.add(new XmlElement(Dc('creator'), comment.author));
    if (comment.date) element.add(new XmlElement(Dc('date'), comment.date));
    for (const line of comment.text.split('\n')) element.add(new XmlElement(Text('p'), line));
    return element;
  },
};
