/**
 * Сборка одиночного `agent/neurohub.exe` через Node SEA (Single Executable
 * Application) — exe не требует установленного Node.js.
 *
 * Запуск: npm run agent:exe
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const agentDir = dirname(fileURLToPath(import.meta.url));
const rootDir = join(agentDir, '..');
const buildDir = join(agentDir, 'build');
const exePath = join(agentDir, 'neurohub.exe');
const SENTINEL = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function run(command, cwd) {
  console.log(`$ ${command}`);
  execFileSync(command, { cwd, stdio: 'inherit', shell: true });
}

// 1. Компиляция TypeScript в dist/.
run(`npx tsc -p "${join(agentDir, 'tsconfig.json')}"`, rootDir);

// 2. Единый CJS-бандл из dist/ (все модули в один файл).
rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });
run(
  'npx esbuild dist/index.js --bundle --platform=node --target=node20 --format=cjs --outfile=build/bundle.cjs',
  agentDir,
);

// 3. Подготовка blob для SEA.
writeFileSync(
  join(buildDir, 'sea-config.json'),
  `${JSON.stringify(
    {
      main: 'bundle.cjs',
      output: 'sea-prep.blob',
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
    },
    null,
    2,
  )}\n`,
);
run('node --experimental-sea-config sea-config.json', buildDir);

// 4. Копия текущего node.exe → neurohub.exe.
copyFileSync(process.execPath, exePath);

// 5. Внедрение blob в exe.
run(`npx postject "${exePath}" NODE_SEA_BLOB sea-prep.blob --sentinel-fuse ${SENTINEL}`, buildDir);

console.log(`\nГотово: ${exePath}`);
