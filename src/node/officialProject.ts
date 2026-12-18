import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { ConfigurationState } from '../types';
import { getOfficialProjectFiles, type OfficialProjectAssets } from '../generators/officialProjectCore';

const root = new URL('../../', import.meta.url);

export async function loadOfficialProjectAssets(): Promise<OfficialProjectAssets> {
  const read = (path: string) => readFile(fileURLToPath(new URL(path, root)), 'utf8');
  const [runtime, compiler, packager, tester, deployer, lock, packageJson] = await Promise.all([
    read('scripts/McBuilder.psm1'), read('scripts/compile.ps1'), read('scripts/package.ps1'),
    read('scripts/test.ps1'), read('scripts/deploy.ps1'), read('scripts/toolchain.lock.json'),
    read('package.json'),
  ]);
  return {
    generatorVersion: (JSON.parse(packageJson) as { version: string }).version,
    scripts: { runtime, compiler, packager, tester, deployer },
    toolchainLock: JSON.parse(lock) as OfficialProjectAssets['toolchainLock'],
  };
}

export async function getNodeOfficialProjectFiles(config: ConfigurationState): Promise<Record<string, string>> {
  return getOfficialProjectFiles(config, await loadOfficialProjectAssets());
}
