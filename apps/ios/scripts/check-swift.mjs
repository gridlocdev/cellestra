// Compiles the iOS app's own Swift with every warning an error, so a compiler warning fails `just check` on a Mac
// instead of waiting in Xcode's issue list. Needs Xcode; elsewhere it says so and passes. Run after the build
// (`just check` runs it last), since it syncs the built web client into the Xcode project first.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const project = fileURLToPath(new URL('../ios/App/', import.meta.url));
// Git-ignored, and kept between runs so a second check only compiles what changed.
const derived = fileURLToPath(new URL('../ios/DerivedData/', import.meta.url));

if (process.platform !== 'darwin') {
  console.log('Swift check skipped: it needs Xcode on a Mac.');
  process.exit(0);
}

const run = (command, args, cwd) => {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run('pnpm', ['exec', 'cap', 'sync', 'ios'], app);
run(
  'xcodebuild',
  [
    '-scheme',
    'App',
    '-configuration',
    'Debug',
    '-destination',
    'generic/platform=iOS Simulator',
    '-derivedDataPath',
    derived,
    '-quiet',
    'build',
    'CODE_SIGNING_ALLOWED=NO',
    // Only the App target's xcconfig reads this, so Capacitor's own packages keep their warnings as warnings.
    'CELLESTRA_SWIFT_STRICT=YES',
  ],
  project,
);
console.log('Swift check passed: no compiler warnings in the app.');
