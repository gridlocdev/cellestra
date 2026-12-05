// Installs the iOS app on every iPhone and iPad paired with this Mac, or removes it from them, over Wi-Fi or a
// cable: `node devices.ts install` (`just install-ios`) or `node devices.ts uninstall [--yes]`
// (`just uninstall-ios`). The devices come from `xcrun devicectl list devices`, so no device ID is written down
// anywhere. Install builds for each device; run `just build-ios` first (`just install-ios` does), so the Xcode
// project has the latest web client.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** A device to install on: its name as the Settings app shows it, and its UDID. */
export interface Target {
  readonly name: string;
  readonly udid: string;
}

interface ListedDevice {
  readonly deviceProperties?: { readonly name?: string };
  readonly hardwareProperties?: {
    readonly platform?: string;
    readonly reality?: string;
    readonly udid?: string;
  };
  readonly connectionProperties?: { readonly pairingState?: string };
}

/**
 * The real iPhones and iPads paired with this Mac in `devicectl list devices --json-output`: not simulators,
 * not an Apple TV, and not a device that was seen but never paired.
 */
export function installTargets(json: string): Target[] {
  const parsed = JSON.parse(json) as { result?: { devices?: readonly ListedDevice[] } };
  const targets: Target[] = [];
  for (const d of parsed.result?.devices ?? []) {
    const hw = d.hardwareProperties;
    if (hw?.platform !== 'iOS' || hw.reality !== 'physical' || !hw.udid) continue;
    if (d.connectionProperties?.pairingState !== 'paired') continue;
    targets.push({ name: d.deviceProperties?.name ?? hw.udid, udid: hw.udid });
  }
  return targets;
}

function listDevices(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cellestra-devices-'));
  try {
    const file = join(dir, 'devices.json');
    const r = spawnSync('xcrun', ['devicectl', 'list', 'devices', '--json-output', file], {
      stdio: 'ignore',
    });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('xcrun devicectl list devices failed. Is Xcode installed?');
    return readFileSync(file, 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Run `step` on each device, carrying on past one it can't reach, and say how it went. */
function eachDevice(targets: readonly Target[], verb: string, step: (t: Target) => boolean): void {
  const failed: string[] = [];
  for (const t of targets) {
    console.log(`\n== ${t.name}`);
    if (!step(t)) failed.push(t.name);
  }
  console.log(`\n${verb} ${targets.length - failed.length} of ${targets.length} devices.`);
  if (failed.length > 0) {
    // One device asleep or off the network shouldn't stop the others.
    console.error(`Not done on ${failed.join(', ')}. Unlock it, keep it on the same Wi-Fi, and run again.`);
    process.exit(1);
  }
}

function install(targets: readonly Target[]): void {
  const project = fileURLToPath(new URL('../ios/App/', import.meta.url));
  const derived = fileURLToPath(new URL('../ios/DerivedData/', import.meta.url));
  const app = join(derived, 'Build/Products/Debug-iphoneos/App.app');
  eachDevice(targets, 'Installed on', (t) => {
    // Building for the device itself lets Xcode add a new device to the signing profile.
    const build = spawnSync(
      'xcodebuild',
      [
        '-scheme',
        'App',
        '-configuration',
        'Debug',
        '-destination',
        `id=${t.udid}`,
        '-derivedDataPath',
        derived,
        '-allowProvisioningUpdates',
        '-quiet',
        'build',
      ],
      { cwd: project, stdio: 'inherit' },
    );
    return (
      build.status === 0 &&
      spawnSync('xcrun', ['devicectl', 'device', 'install', 'app', '--device', t.udid, app], {
        stdio: 'inherit',
      }).status === 0
    );
  });
}

async function uninstall(targets: readonly Target[], confirmed: boolean): Promise<void> {
  const { default: config } = (await import('../capacitor.config.ts')) as { default: { appId: string } };
  if (!confirmed) {
    console.log(`Remove Cellestra from ${targets.map((t) => t.name).join(', ')}?`);
    console.log(
      'This also deletes its own folder on each device (On My iPhone/iPad › Cellestra) and the files in it.',
    );
    console.log('Spreadsheets in iCloud Drive or other folders you added stay.');
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('Type "remove" to go ahead: ');
    rl.close();
    if (answer.trim() !== 'remove') {
      console.log('Nothing removed.');
      return;
    }
  }
  eachDevice(
    targets,
    'Removed from',
    (t) =>
      spawnSync('xcrun', ['devicectl', 'device', 'uninstall', 'app', '--device', t.udid, config.appId], {
        stdio: 'inherit',
      }).status === 0,
  );
}

async function main(): Promise<void> {
  const [command, ...flags] = process.argv.slice(2);
  if (command !== 'install' && command !== 'uninstall') {
    console.error('Usage: node devices.ts install | uninstall [--yes]');
    process.exit(2);
  }
  if (process.platform !== 'darwin') {
    console.error('This needs Xcode on a Mac.');
    process.exit(1);
  }
  const targets = installTargets(listDevices());
  if (targets.length === 0) {
    console.error(
      'No paired iPhone or iPad. Connect one with a cable once and trust this Mac, then try again.',
    );
    process.exit(1);
  }
  if (command === 'install') install(targets);
  else await uninstall(targets, flags.includes('--yes'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
