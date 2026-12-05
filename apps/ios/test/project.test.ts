import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(`../ios/${p}`, import.meta.url), 'utf8');
const bytes = (p: string) => readFileSync(new URL(`../ios/${p}`, import.meta.url));

/** Capacitor's own placeholder app icon and splash, which `cap add ios` writes. */
const CAPACITOR_PLACEHOLDERS = new Set([
  '29e4777e319de3ee5a52c3a8004ec19d0568414004257e36d7c94a077d71c93b',
  '1b5002b74a5500e697298ced06ca2811ac33f2771f236f3c720ff23243890530',
]);

describe('the Xcode project', () => {
  it('names no Apple team: the team ID goes in the untracked signing.local.xcconfig', () => {
    const project = read('App/App.xcodeproj/project.pbxproj');
    expect(
      project,
      'Picking a team in Xcode wrote it into project.pbxproj. Remove the DEVELOPMENT_TEAM line and put ' +
        '"DEVELOPMENT_TEAM = <team ID>" in apps/ios/ios/signing.local.xcconfig instead.',
    ).not.toMatch(/DEVELOPMENT_TEAM|PROVISIONING_PROFILE/);
    for (const config of ['debug.xcconfig', 'release.xcconfig'])
      expect(read(config)).toContain('#include? "signing.local.xcconfig"');
    expect(read('.gitignore')).toMatch(/^signing\.local\.xcconfig$/m);
  });

  it('builds one app for iPhone and iPad, running full screen on an iPad', () => {
    const families = [
      ...read('App/App.xcodeproj/project.pbxproj').matchAll(/TARGETED_DEVICE_FAMILY = "([^"]*)"/g),
    ];
    expect(families.map((m) => m[1])).toEqual(['1,2', '1,2']);
  });

  it('shows its Documents folder in the Files app', () => {
    const plist = read('App/App/Info.plist');
    for (const key of ['UIFileSharingEnabled', 'LSSupportsOpeningDocumentsInPlace'])
      expect(plist).toMatch(new RegExp(`<key>${key}</key>\\s*<true/>`));
  });

  it('turns Swift warnings into errors when `just check` asks', () => {
    expect(read('debug.xcconfig')).toContain('SWIFT_TREAT_WARNINGS_AS_ERRORS = $(CELLESTRA_SWIFT_STRICT)');
    const check = readFileSync(new URL('../scripts/check-swift.mjs', import.meta.url), 'utf8');
    expect(check).toContain("'CELLESTRA_SWIFT_STRICT=YES'");
  });
});

describe('the app icon and launch screen', () => {
  const assets = 'App/App/Assets.xcassets';
  const images = (set: string) =>
    (JSON.parse(read(`${assets}/${set}/Contents.json`)) as { images: { filename: string }[] }).images.map(
      (i) => `${assets}/${set}/${i.filename}`,
    );

  it('are Cellestra’s, rendered by `just icons`, not Capacitor’s placeholders', () => {
    for (const file of [...images('AppIcon.appiconset'), ...images('Splash.imageset')]) {
      expect(existsSync(new URL(`../ios/${file}`, import.meta.url)), file).toBe(true);
      const hash = createHash('sha256').update(bytes(file)).digest('hex');
      expect(CAPACITOR_PLACEHOLDERS.has(hash), `${file} is Capacitor's placeholder: run just icons`).toBe(
        false,
      );
    }
  });

  it('has an opaque 1024 px icon, as iOS requires', () => {
    const [icon] = images('AppIcon.appiconset');
    const png = bytes(icon!);
    // The PNG header: width and height, then colour type 2 (RGB, no alpha).
    expect(png.readUInt32BE(16)).toBe(1024);
    expect(png.readUInt32BE(20)).toBe(1024);
    expect(png[25]).toBe(2);
  });
});

describe('the native shell', () => {
  it('registers the file and print plugins and turns on the edge swipe for Back', () => {
    const scene = read('App/App/SceneDelegate.swift');
    expect(scene, 'SceneDelegate must start MainViewController, which registers the plugins').toContain(
      'rootViewController = MainViewController()',
    );
    const main = read('App/App/MainViewController.swift');
    expect(main).toContain('registerPluginInstance(CellestraFilesPlugin())');
    expect(main).toContain('registerPluginInstance(CellestraPrintPlugin())');
    expect(main).toContain('allowsBackForwardNavigationGestures = true');
    const project = read('App/App.xcodeproj/project.pbxproj');
    for (const file of [
      'MainViewController.swift',
      'CellestraFilesPlugin.swift',
      'CellestraPrintPlugin.swift',
    ])
      expect(project).toContain(`${file} in Sources`);
  });

  it('offers the bridge every call the plugins answer', () => {
    const src = (p: string) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
    const swift = (p: string) =>
      [...read(`App/App/${p}`).matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map((m) => m[1]!).sort();
    const methods = (ts: string) => {
      const block = /interface Plugin \{([\s\S]*?)\n\}/.exec(ts)![1]!;
      return [...block.matchAll(/^ {2}(\w+)\(/gm)]
        .map((m) => m[1]!)
        .filter((m) => m !== 'addListener')
        .sort();
    };
    expect(methods(src('files.ts'))).toEqual(swift('CellestraFilesPlugin.swift'));
    expect(methods(src('print.ts'))).toEqual(swift('CellestraPrintPlugin.swift'));
  });
});
