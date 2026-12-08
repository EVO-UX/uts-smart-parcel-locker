import { spawnSync } from 'node:child_process';
for (const script of ['test:rules', 'test:e2e']) {
  const windows = process.platform === 'win32';
  const result = spawnSync(
    windows ? (process.env.ComSpec ?? 'cmd.exe') : 'npm',
    windows ? ['/d', '/s', '/c', `npm run ${script}`] : ['run', script],
    {
      stdio: 'inherit',
      env: process.env,
    },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
