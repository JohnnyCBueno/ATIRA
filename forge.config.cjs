const fs = require('node:fs');
const path = require('node:path');

module.exports = {
  packagerConfig: {
    asar: false,
    prune: false,
    executableName: 'ATIRA',
    icon: path.resolve(__dirname, 'assets', 'atira'),
    ignore: (filePath) => {
      const relativePath = /^[A-Za-z]:[\\/]/.test(filePath) || filePath.startsWith('\\\\')
        ? path.relative(__dirname, filePath)
        : filePath.replace(/^[\\/]+/, '');
      if (!relativePath || relativePath.startsWith('..')) return false;
      const normalizedPath = relativePath.replaceAll('\\', '/');
      // Runtime history and credentials must never enter a distributable.
      if (normalizedPath === 'desktop/data' || normalizedPath.startsWith('desktop/data/')) return true;
      if (/(^|\/)\.env(?:\.|$)|\.(?:atira|atira-sync|ndjson|log|pid)$/.test(normalizedPath)) return true;
      if (/\.test\.(?:mjs|ts)$/.test(normalizedPath)) return true;
      const topLevelEntry = relativePath.split(/[\\/]/)[0];
      return !['assets', 'desktop', 'dist', 'package.json'].includes(topLevelEntry);
    },
    afterCopy: [async ({ buildPath }) => {
        const packagePath = path.join(buildPath, 'package.json');
        const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
        packageJson.main = 'desktop/app/main.mjs';
        packageJson.dependencies = {};
        packageJson.devDependencies = {};
        fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`, 'utf8');
    }],
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        name: 'ATIRA',
        authors: 'ATIRA',
        description: 'A private, passive life timeline and personal analytics companion.',
        setupIcon: path.resolve(__dirname, 'assets', 'atira.ico'),
      },
    },
  ],
};
