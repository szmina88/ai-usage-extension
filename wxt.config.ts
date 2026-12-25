// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from 'wxt';
import pkg from './package.json';

function resolveTargetBrand(): 'edge' | 'chrome' {
  const argv =
    (globalThis as { process?: { argv?: string[] } }).process?.argv ?? [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-b' || arg === '--browser') {
      return argv[i + 1]?.toLowerCase() === 'edge' ? 'edge' : 'chrome';
    }
    if (arg?.startsWith('--browser=')) {
      return arg.slice('--browser='.length).toLowerCase() === 'edge' ? 'edge' : 'chrome';
    }
  }
  return 'chrome';
}

const brand = resolveTargetBrand();
const packageBaseName = `${pkg.name}-${brand}-v${pkg.version}`;

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  outDir: 'dist',
  outDirTemplate: `${brand}/${packageBaseName}{{modeSuffix}}`,
  zip: {
    artifactTemplate: `${brand}/${pkg.name}-${brand}-v{{packageVersion}}{{modeSuffix}}.zip`,
  },
  hooks: {
    // The same notices must ship with unpacked builds and both release archives.
    'build:publicAssets'(wxt, assets) {
      for (const name of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.txt']) {
        assets.push({ absoluteSrc: wxt.config.root + '/' + name, relativeDest: name });
      }
    },
  },
  manifest: {
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    version: pkg.version,
    default_locale: 'zh_CN',
    permissions: ['storage', 'sidePanel', 'alarms'],
    host_permissions: ['https://gemini.google.com/*', 'https://one.google.com/*'],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: '__MSG_extName__',
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        128: 'icon/128.png',
      },
    },
  },
});
