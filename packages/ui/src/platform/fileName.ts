/** A file name as a rename edits it: the part the user types, and the extension a rename keeps. */
export interface FileNameParts {
  readonly stem: string;
  /** With its dot (`.ods`), or '' when the name has none. */
  readonly extension: string;
}

export function splitFileName(name: string): FileNameParts {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { stem: name, extension: '' };
  return { stem: name.slice(0, dot), extension: name.slice(dot) };
}

/** What a typed name means for a rename: nothing to do, the new file name, or why it can't be used. */
export type RenameCheck =
  | { readonly kind: 'same' }
  | { readonly kind: 'ok'; readonly name: string }
  | { readonly kind: 'bad'; readonly error: string };

/** The longest file name most file systems take, in UTF-8 bytes. */
const MAX_NAME_BYTES = 255;
/** Characters a file name can't hold on macOS, Windows or a NAS share. */
const FORBIDDEN = /[/\\:*?"<>|]/;

/**
 * Check a new name for the file called `current` (PRD §6.1). The extension stays: a typed one that
 * matches is dropped, and any other is kept as part of the name, since changing the format is Save
 * As's job.
 */
export function checkRename(current: string, typed: string): RenameCheck {
  const { extension } = splitFileName(current);
  let stem = typed.normalize('NFC').trim();
  if (extension && stem.toLowerCase().endsWith(extension.toLowerCase()))
    stem = stem.slice(0, -extension.length).trimEnd();
  if (!stem) return bad('Type a name.');
  if (FORBIDDEN.test(stem)) return bad('A name can’t contain / \\ : * ? " < > or |.');
  if ([...stem].some((c) => c.charCodeAt(0) < 0x20 || c === '\u007f'))
    return bad('A name can’t contain tabs or line breaks.');
  if (stem.startsWith('.')) return bad('A name can’t start with a dot.');
  if (stem.endsWith('.')) return bad('A name can’t end with a dot.');
  const name = stem + extension;
  if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) return bad('That name is too long.');
  return name === current ? { kind: 'same' } : { kind: 'ok', name };
}

function bad(error: string): RenameCheck {
  return { kind: 'bad', error };
}
