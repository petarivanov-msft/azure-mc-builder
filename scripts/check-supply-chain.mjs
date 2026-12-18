import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const workflows = readdirSync('.github/workflows').map(file => join('.github/workflows', file));
const issues = [];
const immutableReleaseTags = new Set(['azure/login@v2.4.0']);

for (const path of workflows) {
  const content = readFileSync(path, 'utf8');
  for (const [index, line] of content.split(/\r?\n/).entries()) {
    const match = line.match(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/);
    if (!match || match[1].startsWith('./')) continue;
    const ref = match[1].split('@').at(-1);
    if (!/^[a-f0-9]{40}$/i.test(ref ?? '') && !immutableReleaseTags.has(match[1])) {
      issues.push(`${path}:${index + 1}: action is not pinned to a full commit SHA or approved immutable release: ${match[1]}`);
    }
  }
}

for (const path of [
  'e2e/linux/Containerfile',
  'e2e/linux/Containerfile.rpm',
  'e2e/linux/run.ps1',
  ...workflows,
]) {
  const content = readFileSync(path, 'utf8');
  for (const [index, line] of content.split(/\r?\n/).entries()) {
    for (const image of line.matchAll(/mcr\.microsoft\.com\/powershell:[^\s'"]+/g)) {
      if (!/@sha256:[a-f0-9]{64}/i.test(image[0])) {
        issues.push(`${path}:${index + 1}: container image is not digest-pinned: ${image[0]}`);
      }
    }
  }
}

if (issues.length) {
  console.error(issues.join('\n'));
  process.exitCode = 1;
} else {
  console.log('All external workflow actions and PowerShell test images are pinned.');
}
