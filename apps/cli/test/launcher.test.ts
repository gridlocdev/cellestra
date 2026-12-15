import { describe, expect, it } from 'vitest';
import { launchArgs } from '../src/infra/launcher.ts';

describe('launchArgs', () => {
  it('names the installed app by bundle ID, not by name, which another app may share', () => {
    expect(launchArgs(null)).toEqual(['-b', 'dev.gridloc.cellestra']);
  });

  it('passes the document after the bundle ID', () => {
    expect(launchArgs('/tmp/a b.ods')).toEqual(['-b', 'dev.gridloc.cellestra', '/tmp/a b.ods']);
  });
});
