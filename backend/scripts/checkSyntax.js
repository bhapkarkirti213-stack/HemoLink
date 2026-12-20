'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..', '..');
const sourceRoots = [
  path.join(root, 'backend'),
  path.join(root, 'stitch_blood360_healthcare_donation_platform')
];

function collectJavaScript(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...collectJavaScript(filePath));
    else if (entry.isFile() && filePath.endsWith('.js')) files.push(filePath);
  }
  return files;
}

const files = sourceRoots.flatMap(collectJavaScript);
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || `Syntax check failed: ${file}\n`);
    process.exit(result.status || 1);
  }
}
console.log(`Syntax OK: ${files.length} JavaScript files checked.`);
