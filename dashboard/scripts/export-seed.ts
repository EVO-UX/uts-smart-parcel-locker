import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { initialCloudState } from '../lib/initial-data';

async function main() {
  const output = resolve(process.argv[2] ?? '../firebase/seed/initial-state.json');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(initialCloudState(), null, 2) + '\n', { flag: 'wx' });
  console.log(
    'Initial state exported. This file is a structure reference; use bootstrap for a non-overwriting cloud initialization.',
  );
}
main().catch(() => {
  console.error('Export failed. Existing files are preserved; choose a new output path.');
  process.exitCode = 1;
});
