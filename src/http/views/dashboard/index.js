'use strict';

const fs = require('fs');
const path = require('path');

const DASHBOARD_DIR = __dirname;

function readBundleFiles(subDir, fileNames, separator = '\n') {
  return fileNames
    .map((fileName) => {
      const fullPath = path.join(DASHBOARD_DIR, subDir, fileName);
      return fs.readFileSync(fullPath, 'utf8');
    })
    .join(separator);
}

const HEAD_HTML = fs.readFileSync(path.join(DASHBOARD_DIR, 'head.html'), 'utf8');

const PARTIAL_FILES = [
  '01-overlays-and-stage.html',
  '02-shell-sidebar-header.html',
  '03-fleet-and-detail.html',
  '04-local-pages.html',
  '05-modals-core.html',
  '06-modals-extra.html'
];

const BODY_HTML = readBundleFiles('partials', PARTIAL_FILES, '\n');

const STYLE_FILES = [
  '01-tokens-and-base.css',
  '02-shell-and-fleet.css',
  '03-modals-and-profile.css',
  '04-detail-and-inventory.css',
  '05-admin-and-landing.css',
  '06-responsive-and-themes.css',
  '07-local-edition.css'
];

const DASHBOARD_STYLES = readBundleFiles('styles', STYLE_FILES, '\n');

const SCRIPT_FILES = [
  '01-core-and-cards.js',
  '02-theme-canvas-backup.js',
  '03-navigation.js',
  '04-fleet-modals.js',
  '05-detail-gui-and-logs.js',
  '06-detail-inventory-sched.js',
  '06b-proxies.js',
  '07-sse-palette-boot.js'
];

const DASHBOARD_SCRIPTS = readBundleFiles('scripts', SCRIPT_FILES, '\n\n');

const INITIAL_LOCAL_OWNER = {
  id: 'local-owner',
  username: 'Local Owner',
  role: 'admin',
  allowAccountChange: true
};

function renderDashboardHtml({ cssHref = '', jsSrc = '' } = {}) {
  const bootstrapScript = `<script>window.__INITIAL_USER__=${JSON.stringify(INITIAL_LOCAL_OWNER)};</script>`;
  const styleTag = cssHref ? `<link rel="stylesheet" href="${cssHref}">` : `<style>${DASHBOARD_STYLES}</style>`;
  const scriptTag = jsSrc ? `<script defer src="${jsSrc}"></script>` : `<script>${DASHBOARD_SCRIPTS}</script>`;
  return [
    HEAD_HTML,
    styleTag,
    bootstrapScript,
    '</head>',
    '<body>',
    BODY_HTML,
    scriptTag,
    '</body>',
    '</html>'
  ].join('\n');
}

module.exports = {
  HEAD_HTML,
  BODY_HTML,
  DASHBOARD_STYLES,
  DASHBOARD_SCRIPTS,
  PARTIAL_FILES,
  STYLE_FILES,
  SCRIPT_FILES,
  INITIAL_LOCAL_OWNER,
  renderDashboardHtml
};
