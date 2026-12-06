import { build, transform } from 'esbuild';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'public', 'assets');
const watch = process.argv.includes('--watch');

async function ensureDir() {
  await mkdir(outDir, { recursive: true });
}

async function bundleAdmin() {
  await build({
    entryPoints: [path.join(root, 'src/client/admin.ts')],
    outfile: path.join(outDir, 'admin.js'),
    bundle: true,
    format: 'iife',
    target: ['es2020'],
    minify: !watch,
    sourcemap: watch ? 'inline' : false,
    logLevel: 'info',
  });
}

async function bundleCss() {
  const src = await readFile(path.join(root, 'src/client/styles.css'), 'utf8');
  const result = await transform(src, { loader: 'css', minify: true, target: 'es2020' });
  await writeFile(path.join(outDir, 'site.css'), result.code, 'utf8');
}

async function report() {
  for (const file of ['admin.js', 'site.css']) {
    const full = path.join(outDir, file);
    if (!existsSync(full)) continue;
    const info = await stat(full);
    console.log(`  ✓ ${file}  ${(info.size / 1024).toFixed(1)} kB`);
  }
}

async function main() {
  await ensureDir();
  console.log('building assets…');
  await Promise.all([bundleAdmin(), bundleCss()]);
  await report();
  if (watch) console.log('watching src/client/admin.ts (css rebuilt once)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
