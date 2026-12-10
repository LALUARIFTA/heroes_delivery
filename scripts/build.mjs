import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const source = 'frontend';
const output = 'dist';
const stylesheet = join('assets', 'css', 'dashboard.css');
const vendor = join(output, 'assets', 'vendor');

rmSync(output, { recursive: true, force: true });
cpSync(source, output, {
  recursive: true,
  filter: (path) => path !== join(source, stylesheet),
});
mkdirSync(vendor, { recursive: true });

for (const [sourceFile, outputFile] of [
  ['chart.js/dist/chart.umd.js', 'chart.umd.js'],
  ['chart.js/LICENSE.md', 'chart.LICENSE.md'],
  ['lucide/dist/umd/lucide.min.js', 'lucide.min.js'],
  ['lucide/LICENSE', 'lucide.LICENSE'],
]) {
  cpSync(join('node_modules', sourceFile), join(vendor, outputFile));
}

execFileSync(process.execPath, [
  'node_modules/tailwindcss/lib/cli.js',
  '--input', join(source, stylesheet),
  '--output', join(output, stylesheet),
  '--minify',
], { stdio: 'inherit' });
