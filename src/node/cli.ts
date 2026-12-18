import { link, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import JSZip from 'jszip';
import { validateOfficialConfig } from '../generators/officialProjectCore';
import { templates } from '../templates';
import { parseConfiguration } from '../utils/configuration';
import { createMatrixEntries } from './matrix';
import { getNodeOfficialProjectFiles } from './officialProject';

const usage = 'Usage: mc-builder validate --config <file> | export --config <file> --output <path> [--zip] | export-matrix --output <directory> | list-templates';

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

async function exportMatrix(output: string): Promise<void> {
  const destination = resolve(output);
  const parent = dirname(destination);
  await mkdir(parent, { recursive: true });
  try {
    const stats = await lstat(destination);
    if (!stats.isDirectory() || (await readdir(destination)).length > 0) {
      throw new Error(`Matrix output must be a new or empty directory: ${output}`);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const staging = await mkdtemp(join(parent, `.${basename(destination)}-`));
  try {
    const projectRoot = join(staging, 'projects');
    await mkdir(projectRoot);
    const manifest: Array<{
      name: string;
      kind: 'template' | 'resource' | 'variant';
      platform: 'Windows' | 'Linux';
      mode: 'Audit' | 'AuditAndSet';
      resources: number;
      dependencies: string[];
      needs: string[];
    }> = [];
    for (const entry of createMatrixEntries()) {
      const files = await getNodeOfficialProjectFiles(entry.config);
      const projectDirectory = join(projectRoot, entry.name);
      await exportFiles(projectDirectory, files, false);
      const config = JSON.parse(files['config.json']) as {
        platform: 'Windows' | 'Linux';
        mode: 'Audit' | 'AuditAndSet';
        resources: unknown[];
        dependencies: { name: string }[];
      };
      manifest.push({
        name: entry.name,
        kind: entry.kind,
        platform: config.platform,
        mode: config.mode,
        resources: config.resources.length,
        dependencies: config.dependencies.map(dependency => dependency.name),
        needs: entry.config.resources.some(resource => resource.schemaName === 'nxService') ? ['systemd'] : [],
      });
    }
    await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2));
    try {
      await rmdir(destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await rename(staging, destination);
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
  if (command === 'export-matrix') {
    if (rest.length !== 2 || rest[0] !== '--output' || rest[1].startsWith('--')) throw new Error(usage);
    await exportMatrix(rest[1]);
    console.log(`Exported authoring matrix to ${rest[1]}`);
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
