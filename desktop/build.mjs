// Сборка десктопного приложения NEUROHUB.
//
//   1) esbuild собирает main-процесс и preload в один CJS-файл каждый;
//   2) в dist/ копируется папка renderer (HTML/CSS/JS без сборки);
//   3) с флагом --package собирается готовый дистрибутив: копия бинарника
//      Electron + наше приложение в resources/app (запускается NEUROHUB.exe).
import { build } from 'esbuild';
import { cp, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(root, 'dist');
const withPackage = process.argv.includes('--package');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  logLevel: 'info',
};

await build({
  ...common,
  entryPoints: [path.join(root, 'src/main.ts')],
  outfile: path.join(dist, 'main.cjs'),
});
await build({
  ...common,
  entryPoints: [path.join(root, 'src/preload.ts')],
  outfile: path.join(dist, 'preload.cjs'),
});
await cp(path.join(root, 'src/renderer'), path.join(dist, 'renderer'), {
  recursive: true,
});
console.log('Сборка приложения завершена: dist/');

if (withPackage) {
  const electronDist = path.join(root, 'node_modules/electron/dist');
  try {
    await stat(path.join(electronDist, 'electron.exe'));
  } catch {
    throw new Error(
      `Не найден бинарник Electron (${electronDist}). Выполните npm install в desktop/.`,
    );
  }

  const releaseDir = path.join(root, process.env.NH_RELEASE_DIR || 'release');
  const outDir = path.join(releaseDir, 'NEUROHUB-win32-x64');
  await rm(releaseDir, { recursive: true, force: true });
  await cp(electronDist, outDir, { recursive: true });
  await rename(path.join(outDir, 'electron.exe'), path.join(outDir, 'NEUROHUB.exe'));

  const appDir = path.join(outDir, 'resources', 'app');
  await mkdir(appDir, { recursive: true });
  await writeFile(
    path.join(appDir, 'package.json'),
    `${JSON.stringify(
      {
        name: 'neurohub',
        productName: 'NEUROHUB',
        version: '1.0.0',
        main: 'dist/main.cjs',
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  await cp(dist, path.join(appDir, 'dist'), { recursive: true });

  console.log(`Готовый дистрибутив: ${outDir}\\NEUROHUB.exe`);
}
