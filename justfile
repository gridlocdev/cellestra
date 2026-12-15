# Cellestra — run `just` to list recipes.
set shell := ["bash", "-cu"]

app_name := "Cellestra"
nas_data := justfile_directory() / ".nas-data"
release := "apps/desktop/release"

default:
    @just --list --unsorted

# ── Run (dev) ─────────────────────────────────────────────────────────────

# Web client dev server (http://localhost:5173) plus the NAS file server it talks to. Ctrl-C stops both.
[group('run')]
run-web:
    mkdir -p "{{ nas_data }}"
    VITE_CELLESTRA_NAS=1 pnpm --parallel --filter @cellestra/server --filter @cellestra/web run dev

# NAS file server only (http://localhost:8787), serving ./.nas-data; restarts when its source changes.
[group('run')]
run-server:
    mkdir -p "{{ nas_data }}"
    pnpm --filter @cellestra/server dev

# Desktop app in dev mode (builds the web client first).
[group('run')]
run-desktop: build-web
    pnpm --filter @cellestra/desktop start

# The built web client served by the NAS server, as it runs on a NAS (http://localhost:8787).
[group('run')]
preview-web: build-web-nas
    mkdir -p "{{ nas_data }}"
    CELLESTRA_HOST=127.0.0.1 CELLESTRA_ROOTS="Sample={{ nas_data }}" CELLESTRA_STATIC="{{ justfile_directory() }}/apps/web/dist-nas" node apps/server/src/main.ts

# Run the cellestra CLI from source (paths resolve from where you run it; quoting is kept).
[group('run')]
[no-cd]
[positional-arguments]
cli *args:
    node "{{ justfile_directory() }}/apps/cli/src/main.ts" "$@"

# ── Build and package ─────────────────────────────────────────────────────

# Build everything: the web client, the desktop app and the iOS app's web content.
[group('build')]
build:
    pnpm build

# Build the web client into apps/web/dist.
[group('build')]
build-web:
    pnpm --filter @cellestra/web build

# Build the web client for the NAS server into apps/web/dist-nas (shows NAS open/save; `build-web` leaves it out).
# Its own folder, so `build-web` and `build-ios` can run while the browser checks serve this one.
[group('build')]
build-web-nas:
    VITE_CELLESTRA_NAS=1 pnpm --filter @cellestra/web exec vite build --outDir dist-nas

# Regenerate the app icons from assets/icon.svg: apps/desktop/build and the iOS app's (needs Inkscape; .icns needs macOS).
[group('build')]
icons:
    ./scripts/make-icons.sh

# Build the desktop app for testing, with the web client inside (a debug build, not packaged).
[group('build')]
build-desktop: build-web
    pnpm --filter @cellestra/desktop build:debug

# Package the desktop app for this OS into apps/desktop/release (.dmg and .zip on macOS).
[group('build')]
package-desktop: build-web
    pnpm --filter @cellestra/desktop package

# Package the .app only (macOS, faster; for local testing).
[group('build')]
package-desktop-dir: build-web
    pnpm --filter @cellestra/desktop package --dir

# Package and install into /Applications (macOS). The old copy goes to the Trash. If the app is
# running, a dialog asks to quit it, and it opens again after the install.
[group('build')]
[macos]
install-desktop: package-desktop-dir
    #!/usr/bin/env bash
    set -euo pipefail
    target="/Applications/{{ app_name }}.app"
    built=$(ls -d "{{ release }}"/mac*/"{{ app_name }}.app" | head -1)
    # Anchored, so a shell command that merely mentions the path does not count.
    running() { pgrep -f "^$target/Contents/MacOS/" >/dev/null; }
    restart=""
    if running; then
      # Ask in a native dialog; Cancel (or Escape) makes osascript fail, and the install stops.
      if ! osascript >/dev/null 2>&1 <<'APPLESCRIPT'
    display dialog "{{ app_name }} is running. Quit it, install the new version and open it again? Unsaved work is saved first." with title "Install {{ app_name }}" buttons {"Cancel", "Install and Restart"} default button "Install and Restart" cancel button "Cancel" with icon caution
    APPLESCRIPT
      then
        echo "Not installed: {{ app_name }} is still running." >&2
        exit 1
      fi
      # A normal quit, so every window saves before it closes (the same as ⌘Q).
      osascript -e "tell application \"$target\" to quit" >/dev/null
      for _ in $(seq 60); do running || break; sleep 0.5; done
      if running; then
        echo "{{ app_name }} didn't quit (a window may be asking something). Quit it, then run this again." >&2
        exit 1
      fi
      echo "Quit {{ app_name }}."
      restart=1
    fi
    trashed=""
    if [ -d "$target" ]; then
      trashed="$HOME/.Trash/{{ app_name }} $(date '+%Y-%m-%d %H.%M.%S').app"
      mv "$target" "$trashed"
      echo "Moved the old app to the Trash."
    fi
    ditto "$built" "$target"
    lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
    # Only the installed copy should answer "Open With" for the app's file types (.ods, .csv, .xlsx).
    "$lsregister" -u "$PWD/$built" 2>/dev/null || true
    if [ -n "$trashed" ]; then "$lsregister" -u "$trashed" 2>/dev/null || true; fi
    "$lsregister" -f "$target"
    echo "Installed $target"
    if [ -n "$restart" ]; then
      open "$target"
      echo "Reopened {{ app_name }}."
    fi

# Build the iOS app's web content and copy it into the Xcode project (apps/ios/ios).
[group('build')]
[macos]
build-ios: build-web
    pnpm --filter @cellestra/ios build
    cd apps/ios && pnpm exec cap sync ios

# Build, then open the Xcode project: pick your iPhone, iPad or a simulator and press Run.
[group('build')]
[macos]
open-ios: build-ios
    cd apps/ios && pnpm exec cap open ios

# Build and install the iOS app on every iPhone and iPad paired with this Mac, over Wi-Fi or a cable.
[group('build')]
[macos]
install-ios: build-ios
    @node apps/ios/scripts/devices.ts install

# Remove the iOS app from every paired iPhone and iPad, with its own folder on each (asks first; --yes skips).
[group('build')]
[macos]
[positional-arguments]
uninstall-ios *args:
    @node apps/ios/scripts/devices.ts uninstall "$@"

# Build the NAS Docker image.
[group('build')]
build-docker tag="cellestra:latest":
    docker build -t {{ tag }} .

# Run the NAS Docker image against ./.nas-data (http://localhost:8787).
[group('build')]
run-docker tag="cellestra:latest":
    mkdir -p "{{ nas_data }}"
    docker run --rm -p 127.0.0.1:8787:8787 -e CELLESTRA_NO_AUTH=1 -v "{{ nas_data }}:/data" {{ tag }}

# ── Quality ───────────────────────────────────────────────────────────────

# Everything CI checks: format, lint, typecheck, tests, build, the desktop app's Rust code, and on a Mac the iOS app's Swift.
[group('quality')]
check:
    pnpm check

# Run the tests once (pass a file or -t "name" to narrow them).
[group('quality')]
test *args:
    pnpm vitest run {{ args }}

# Run the random-operation tests with more seeds; a failure prints FUZZ_SEED=<n> to replay it.
[group('quality')]
fuzz runs="500":
    FUZZ_RUNS={{ runs }} pnpm vitest run -t random --testTimeout=0

# Redraw the save chart in docs/architecture.md from the table in saveChart.ts.
[group('quality')]
diagram:
    WRITE_DIAGRAM=1 pnpm vitest run apps/web/test/saveChart.test.ts -t "is drawn"

# Browser scenarios against the built client and the NAS server, on fixture data in ./.e2e-data.
# Every scenario runs again in WebKit, the engine of every browser on an iPhone or iPad and of the Mac app.
# (`--project=web` with the `=`: `--project` takes several names, so `just e2e saving` would read "saving" as one.)
[group('quality')]
[positional-arguments]
e2e *args: build-web-nas
    pnpm exec playwright test -c e2e/playwright.config.ts --project=web --project=webkit "$@"

# Accept the current screenshots as the new baseline (macOS; look at the diff in .e2e-results first).
[group('quality')]
e2e-update *args: build-web-nas
    pnpm exec playwright test -c e2e/playwright.config.ts --project=web --project=webkit --update-snapshots=changed {{ args }}

# Drive the app headlessly for a quick look: just drive click:budget.ods cmd:"Bold" shot:after aria (--phone, --ipad-mini or --ipad for a touch screen)
[group('quality')]
[positional-arguments]
drive *steps: build-web-nas
    node e2e/drive.ts "$@"

# Long random runs on new seeds, on this machine: before a release, or while you're away. No CI.
[group('quality')]
soak runs="1000": build-web-nas
    #!/usr/bin/env bash
    # Not -e: a failure in the unit half still runs random use, and the recipe fails at the end.
    set -uo pipefail
    status=0
    base=$(date +%s)
    echo "Seeds start at $base (FUZZ_SEED=<n> replays one)."
    FUZZ_RUNS={{ runs }} FUZZ_SEED_BASE=$base pnpm vitest run -t random --testTimeout=0 --silent=passed-only || status=1
    # Its own folder: a replay or the next soak clears .e2e-results, not this run's screenshots and traces.
    echo "Random-use failures keep their screenshots and traces in .e2e-soak/$base."
    FUZZ_RUNS=25 FUZZ_SEED_BASE=$base pnpm exec playwright test -c e2e/playwright.config.ts --project=web -g random --output=".e2e-soak/$base" || status=1
    exit $status

# Desktop checks: the built app, headless, on throwaway profiles and fixture workbooks.
[group('quality')]
e2e-desktop: build-desktop
    pnpm exec playwright test -c e2e/playwright.config.ts --project=desktop

# Run the tests in watch mode.
[group('quality')]
test-watch *args:
    pnpm vitest {{ args }}

# Lint with ESLint.
[group('quality')]
lint:
    pnpm lint

# Typecheck every package.
[group('quality')]
typecheck:
    pnpm typecheck

# Format every file.
[group('quality')]
fmt:
    pnpm format
    cd apps/desktop/src-tauri && cargo fmt

# Check formatting without changing anything.
[group('quality')]
fmt-check:
    pnpm format:check

# Compile the iOS app's Swift with warnings as errors, as `check` does last on a Mac (needs the build first).
[group('quality')]
[macos]
check-swift:
    pnpm --filter @cellestra/ios check:swift

# Architecture rules only: layers, entry points, platform APIs, timers, swallowed errors, file size. Part of `check`.
[group('quality')]
check-arch:
    pnpm vitest run test/architecture.test.ts

# Record today's architecture violations and exceptions (once, when adopting the rules; refuses after that).
[group('quality')]
arch-baseline:
    ARCH_BASELINE=write pnpm vitest run test/architecture.test.ts

# ── Housekeeping ──────────────────────────────────────────────────────────

# Install dependencies (pnpm via corepack).
[group('housekeeping')]
setup:
    corepack enable
    pnpm install

# Remove build output.
[group('housekeeping')]
clean:
    rm -rf apps/web/dist apps/web/dist-nas apps/ios/dist apps/ios/www apps/desktop/src-tauri/target "{{ release }}" .types-test .e2e-data .e2e-results .e2e-report .e2e-soak .types-e2e
    find . -name '*.tsbuildinfo' -not -path '*/node_modules/*' -delete

# Remove build output and every node_modules (run `just setup` after).
[group('housekeeping')]
clean-all: clean
    find . -name node_modules -type d -prune -exec rm -rf {} +

# Earlier names, kept so nothing that uses them breaks.
alias web := run-web
alias server := run-server
alias desktop := run-desktop
alias package := package-desktop
alias docker := build-docker
