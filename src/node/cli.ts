import { link, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import JSZip from 'jszip';
import { validateOfficialConfig } from '../generators/officialProjectCore';
import { templates } from '../templates';
import { parseConfiguration } from '../utils/configuration';
import { getNodeOfficialProjectFiles } from './officialProject';

const usage = 'Usage: mc-builder validate --config <file> | export --config <file> --output <path> [--zip] | list-templates';

async function exportFiles(output: string, files: Record<string, string>, zip: boolean): Promise<void> {
  const destination = resolve(output);
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  try {
    await lstat(destination);
    throw new Error(`Output already exists: ${output}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const staging = await mkdtemp(join(parent, `.${basename(destination)}-`));
  try {
    if (zip) {
      const archive = new JSZip();
      for (const [name, content] of Object.entries(files)) archive.file(name, content);
      const stagedZip = join(staging, 'project.zip');
      await writeFile(stagedZip, await archive.generateAsync({ type: 'nodebuffer' }));
      await link(stagedZip, destination);
    } else {
      const stagedDir = join(staging, 'project');
      await mkdir(stagedDir);
      for (const [name, content] of Object.entries(files)) await writeFile(join(stagedDir, name), content);
      await rename(stagedDir, destination);
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function main(args: string[]): Promise<void> {
  const [command, ...rest] = args;
  if (command === 'list-templates' && rest.length === 0) {
    for (const template of templates) console.log(`${template.name}\t${template.platform}\t${template.resourceCount}`);
    return;
  }
  if (command !== 'validate' && command !== 'export') throw new Error(usage);
  let configPath: string | undefined;
  let output: string | undefined;
  let zip = false;
  for (let i = 0; i < rest.length; i++) {
    const option = rest[i];
    if (option === '--config' && !configPath && rest[i + 1] && !rest[i + 1].startsWith('--')) configPath = rest[++i];
    else if (command === 'export' && option === '--output' && !output && rest[i + 1] && !rest[i + 1].startsWith('--')) output = rest[++i];
    else if (command === 'export' && option === '--zip' && !zip) zip = true;
    else throw new Error(usage);
  }
  if (!configPath || (command === 'export' && !output)) throw new Error(usage);
  const config = parseConfiguration(await readFile(configPath, 'utf8'));
  validateOfficialConfig(config);
  if (command === 'validate') {
    console.log('Configuration is valid.');
  } else {
    await exportFiles(output!, await getNodeOfficialProjectFiles(config), zip);
    console.log(`Exported project to ${output}`);
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(`mc-builder: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
