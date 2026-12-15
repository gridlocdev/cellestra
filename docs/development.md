# Development

Cellestra is TypeScript in a pnpm workspace: a pure `.ods` and formula engine, Preact and `@preact/signals` for the UI, Vite for the web build, a small Rust program around the system's web view ([Tauri](https://tauri.app)) for the desktop app, and a dependency-free Node server and CLI that run straight from source with Node's type stripping. The rules in `AGENTS.md` at the repository root apply to everyone working on it, and the code layout and its layer rules are in [architecture.md](architecture.md). The product spec is [plans/prd.md](plans/prd.md).

## Getting set up

You need Node 22.18 or later, pnpm (through `corepack enable`) and [just](https://github.com/casey/just). Run `just` on its own to list every recipe. The desktop app also needs [Rust](https://rustup.rs) 1.94 or newer and [what Tauri needs on your system](https://tauri.app/start/prerequisites/).

```bash
just setup         # corepack enable, then pnpm install
just run-web       # web client on http://localhost:5173 plus the NAS server on :8787
just run-server    # the NAS server only, serving ./.nas-data, restarting on changes
just run-desktop   # the desktop app in dev mode (builds the web client first)
just preview-web   # the built NAS client served by the NAS server, as on a NAS (:8787)
just cli --help    # the cellestra CLI from source (any arguments)
```

- `just run-web`, `just run-server` and `just preview-web` serve `.nas-data/` in the repository as the root `Sample`. Put spreadsheets in it to try the NAS flow.
- The NAS open and save commands exist only in a NAS build (`VITE_CELLESTRA_NAS=1`), which `just run-web`, `just build-web-nas`, `just preview-web` and the Docker image make. `pnpm --filter @cellestra/web dev` is the browser-only app.

## Checking your work

```bash
just check        # everything CI checks: Prettier, ESLint, tsc -b, Vitest, the build, the desktop app's Rust code, and on a Mac the iOS app's Swift
just test         # the tests once; narrow with a file or -t "name"
just test-watch   # the tests in watch mode
just lint         # ESLint
just typecheck    # tsc -b over every package
just fmt          # format every file
just fmt-check    # check the formatting
```

`just check` must pass before you commit. When you change behaviour, add or update a test in that package's `test/` folder.

Random tests apply seeded random operations and check the rules still hold: the engine's (`packages/core/test/random*.test.ts`, cells, sheets and objects on a sheet, each step saved and read back) and random use of the app in a browser (`e2e/random-ui.spec.ts`, cells, charts and text boxes). `just fuzz` runs the engine's with more seeds; `just soak` runs both for a long while on new seeds, before a release or while you're away. A failure prints `FUZZ_SEED=<n>`, which replays it.

To measure how long reading a large `.ods` takes and how much memory it peaks at, generate a file once and read it in a fresh process each time:

```bash
node scripts/bench-ods-read.mjs generate /tmp/big.ods 100000 10   # 1M cells
node scripts/bench-ods-read.mjs read /tmp/big.ods
```

Two fixtures in `packages/core/test/serialization/fixtures` are files LibreOffice saved itself, and a test checks that saving them without edits keeps every element and attribute they have. The scripts that build them need LibreOffice in `/Applications`:

```bash
python3 scripts/make-libreoffice-sample.py    # values, formulas, formats, merges, validations
python3 scripts/make-libreoffice-outline.py   # groups, print titles, page breaks, macros and events
python3 scripts/make-libreoffice-objects.py   # a chart, a text frame, a picture and a page-anchored shape
```

## The cellestra CLI

`cellestra` reads and edits `.ods` files with the same engine as the app, for scripts and CI. It runs from source, from the folder you are in:

```bash
just cli --help                         # every command and option
just cli convert Budget.ods Budget.csv  # convert between .ods and CSV, both directions
just cli cat Budget.ods                 # print a sheet or range
just cli eval "=SUM(1,2,3)"             # evaluate a formula with no file
just cli validate Budget.ods            # exit 1 on formula, #REF! or circular errors
just cli diff Old.ods New.ods           # compare two workbooks; exit 1 if they differ
just cli functions                      # list the supported functions
```

Exit codes: `0` success, `1` a problem was found (validate, diff, find, `lint --strict`) or the input was bad (a missing file, a bad address), `2` a usage error (an unknown command or option, a missing argument). `just cli man` lists them all.

## The NAS server

```bash
just build-docker   # build the image (cellestra:latest)
just run-docker     # run it against ./.nas-data on http://localhost:8787
```

The server is configured only through environment variables, listed in [Getting started](getting-started.md#run-it-on-a-nas-docker) and in [architecture.md](architecture.md#server-appsserver). `compose.example.yaml` is the starting point for a NAS.

## Building and packaging the desktop app

```bash
just build                # the web client and the iOS app's web content
just build-web            # the web client only, into apps/web/dist
just build-web-nas        # the web client with NAS open and save, into apps/web/dist-nas
just build-desktop        # the desktop app for testing (a debug build, not packaged)
just package-desktop      # a .dmg and .zip (macOS), AppImage (Linux) or installer (Windows) in apps/desktop/release
just package-desktop-dir  # macOS: the .app only, faster for local testing
just install-desktop      # macOS: package and install into /Applications
```

- The package is signed ad hoc so it runs on Apple silicon. Swap `signingIdentity` in `apps/desktop/src-tauri/tauri.conf.json` for a Developer ID to distribute it.
- The release build has no developer tools, and the channel the checks use (`checks.rs`) is compiled into debug builds only. To check a package, run `codesign --verify --deep --strict` on the app.
- `just install-desktop` moves an existing copy to the Trash first. If Cellestra is running, a dialog asks to quit it, and it opens again after the install. It registers the installed copy with Launch Services, so it answers **Open With** for `.ods` and `.csv`.

### The app icon

The icon is drawn by hand in `assets/icon.svg`. After editing it, render the platform files and commit them, so builds don't need Inkscape:

```bash
just icons  # icon.icns (macOS), icon.ico (Windows) and icon.png in apps/desktop/build, and the iOS app's icon
```

It needs Inkscape and, for the `.icns`, macOS.

## The iOS app

`apps/ios` wraps the web build with Capacitor for iPhone and iPad (one universal app; [architecture.md](architecture.md#ios-appsios) explains the bridge). You need Xcode. You install it on your own devices from Xcode with your own Apple developer account; it isn't on the App Store.

```bash
just build-ios      # the web client, the bridge, then cap sync into apps/ios/ios
just open-ios       # build, then open the Xcode project: pick a device or simulator and press Run
just install-ios    # build and install on every iPhone and iPad paired with this Mac
just uninstall-ios  # remove it from them, with its own folder (asks first; --yes skips)
just check-swift    # compile the app's Swift with warnings as errors
```

- **Signing.** Put your team in `apps/ios/ios/signing.local.xcconfig`, which git ignores: one line, `DEVELOPMENT_TEAM = <your team ID>`. Don't choose a team in Xcode's Signing & Capabilities tab: that writes it into `project.pbxproj`, and `apps/ios/test/project.test.ts` fails. No Apple account details (team ID, certificate, profile, Apple ID) ever go in the repository.
- **Swift warnings fail `just check`.** After the build, `check` runs `xcodebuild` for a generic iOS Simulator with `CELLESTRA_SWIFT_STRICT=YES`, which `ios/debug.xcconfig` turns into `SWIFT_TREAT_WARNINGS_AS_ERRORS` for the app's own target only. Building in Xcode, warnings stay warnings. On anything but a Mac the step says it needs Xcode and passes. Fix a warning in the code; never turn the setting off.
- **Checking it on a simulator, headless.** Never open Simulator.app or Xcode for this. Build for a simulator, install, launch and take a screenshot:

  ```bash
  just build-ios
  xcodebuild -project apps/ios/ios/App/App.xcodeproj -scheme App -sdk iphonesimulator \
    -destination 'id=<simulator UDID>' -derivedDataPath /tmp/cellestra-ios build
  xcrun simctl boot <simulator UDID>
  xcrun simctl install <simulator UDID> /tmp/cellestra-ios/Build/Products/Debug-iphonesimulator/App.app
  xcrun simctl launch <simulator UDID> dev.gridloc.cellestra
  xcrun simctl io <simulator UDID> screenshot shot.png
  ```

  Read every `warning:` line the build prints. `xcrun simctl list devices` lists the simulators, `xcrun simctl create "iPhone 17" "iPhone 17"` makes one, and `xcrun simctl shutdown <UDID>` stops it. To try files, copy fixtures into `Documents/` under `xcrun simctl get_app_container <UDID> dev.gridloc.cellestra data`: the Open dialog lists that folder first as **Cellestra**. `xcrun simctl launch --console-pty …` shows the page's console.

- **The app icon** is rendered by `just icons` into `ios/App/App/Assets.xcassets` (an opaque 1024 px square; iOS rounds the corners) with the launch screen's tile.

## Releasing

Pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`. It packages the desktop app on macOS (Apple silicon and Intel), Windows and Linux, and publishes them on a GitHub release. The NAS image isn't published: people build it from the repository ([Getting started](getting-started.md#run-it-on-a-nas-docker)).

1. Set the same version in every `package.json` under `apps/` and `packages/`. The workflow stops if the tag doesn't match `apps/desktop/package.json`.
2. Add a `## X.Y.Z` section to `CHANGELOG.md`. It becomes the release notes.
3. Run `just check`, commit, then tag and push:

   ```bash
   git tag -a vX.Y.Z -m "Cellestra X.Y.Z"
   git push origin main vX.Y.Z
   ```

The apps aren't notarized or code-signed, so [Getting started](getting-started.md#download) tells people how to open them the first time.

## Cleaning up

```bash
just clean        # remove build output (apps/ios/www and apps/ios/dist too)
just clean-all    # also remove every node_modules (run just setup after)
```
