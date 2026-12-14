// Drives the built site like a user: load a template, download the source project, and check the ZIP.
// Usage: node e2e/smoke/site-download.mjs --url <site url> --template "<template name>" --out <dir>
// Prints the extracted project path on the last line so a workflow can run package.ps1 and test.ps1 in it.
import { chromium } from 'playwright';
import JSZip from 'jszip';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const url = args.get('url');
const template = args.get('template');
const out = resolve(args.get('out') ?? 'site-download');
if (!url || !template) throw new Error('Usage: --url <site url> --template "<template name>" [--out <dir>]');

const required = ['package.ps1', 'test.ps1', 'deploy.ps1', 'compile.ps1', 'config.json', 'Configuration.ps1', 'McBuilder.psm1', 'toolchain.lock.json', 'README.md'];
const problems = [];

const browser = await chromium.launch({ channel: process.env.MC_BROWSER_CHANNEL || undefined });
try {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  page.on('pageerror', e => problems.push(`page error: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });
  page.on('dialog', d => { problems.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });

  await page.goto(url, { waitUntil: 'networkidle' });
  // Fluent tooltips with relationship="label" replace the accessible name, so buttons are found by their visible text.
  await page.locator('button', { hasText: /^Templates$/ }).click();
  const heading = page.getByRole('heading', { name: template, exact: true });
  await heading.waitFor({ timeout: 30_000 });
  await heading.locator('xpath=ancestor::div[.//button[normalize-space()="Load Template"]][1]').locator('button', { hasText: /^Load Template$/ }).click();
  await page.getByRole('heading', { name: 'Template Gallery' }).waitFor({ state: 'hidden' });

  const download = page.locator('button', { hasText: /^Download source project$/ });
  await download.waitFor();
  if (!(await download.isEnabled())) problems.push('Download source project is disabled for a built-in template');
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), download.click()]);
  mkdirSync(out, { recursive: true });
  const zipPath = join(out, file.suggestedFilename());
  await file.saveAs(zipPath);

  const zip = await JSZip.loadAsync(await readFile(zipPath));
  const names = Object.keys(zip.files).filter(n => !zip.files[n].dir);
  const root = names.every(n => n.includes('/')) ? names[0].split('/')[0] + '/' : '';
  for (const name of required) if (!names.includes(root + name)) problems.push(`ZIP is missing ${name}`);
  const config = JSON.parse(await zip.file(root + 'config.json').async('string'));
  if (!Array.isArray(config.resources) || config.resources.length === 0) problems.push('config.json has no resources');

  const projectDir = join(out, 'project');
  for (const name of names) {
    const target = join(projectDir, name.slice(root.length));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, await zip.files[name].async('nodebuffer'));
  }
  console.log(`Downloaded ${file.suggestedFilename()}: ${names.length} files, ${config.resources.length} resources (${config.configName}).`);
  if (problems.length) throw new Error(problems.join('\n'));
  console.log(projectDir);
} finally {
  await browser.close();
}
