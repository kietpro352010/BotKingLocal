'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const dotenvPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(dotenvPath)) {
  try {
    require('dotenv').config({ path: dotenvPath });
  } catch (_) {}
}

const { createLogger } = require('./utils/logger');
const { LocalStore } = require('./services/local-store');
const { WebhookNotifier } = require('./services/webhook-notifier');
const { LocalFleetManager } = require('./services/local-fleet-manager');
const { createProxyVaultService } = require('./services/proxy-vault');
const { createLocalApiRouter } = require('./http/routes/local-api');
const { createApp } = require('./http/app');

function isPortAvailable(port, host) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => {
      tester.close(() => resolve(true));
    });
    tester.listen(port, host);
  });
}

async function resolveOpenPort(preferredPort, host) {
  const base = Number(preferredPort);
  if (Number.isInteger(base) && base > 0) {
    if (await isPortAvailable(base, host)) return base;
    if (process.env.PORT) return base;
  }
  for (let p = 3210; p <= 3230; p += 1) {
    if (await isPortAvailable(p, host)) return p;
  }
  return 0;
}

function openLocalBrowser(url, logger) {
  try {
    const safeUrl = String(url);
    if (process.platform === 'win32') {
      const child = spawn('cmd.exe', ['/c', 'start', '', safeUrl], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [safeUrl], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [safeUrl], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch (err) {
    logger?.warn?.('browser_open_failed', { error: err?.message });
  }
}

async function detectRunningInstance(dataDir) {
  try {
    const runningFile = path.join(path.resolve(dataDir), 'running.json');
    if (!fs.existsSync(runningFile)) return null;
    const info = JSON.parse(fs.readFileSync(runningFile, 'utf8'));
    const port = Number(info?.port);
    if (!Number.isInteger(port) || port <= 0) return null;
    const url = `http://127.0.0.1:${port}`;
    const res = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1000) });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    if (json?.ok === true && json?.mode === 'local') {
      return { pid: Number(info?.pid) || null, port, url };
    }
    return null;
  } catch {
    return null;
  }
}

async function startLocalServer(options = {}) {
  const logger = options.logger || createLogger('kbot-local');
  const dataDir = options.dataDir || process.env.DATA_DIR || path.resolve(__dirname, '../data');
  const allowLan = options.allowLan ?? (process.env.LOCAL_LAN_ACCESS === 'true');
  const bindHost = options.host || (allowLan ? '0.0.0.0' : '127.0.0.1');

  const store = new LocalStore({ dataDir, logger });
  store.initialize();

  const webhookNotifier = new WebhookNotifier({
    store,
    logger,
    fetchImpl: options.fetchImpl
  });

  const fleet = new LocalFleetManager({
    store,
    webhookNotifier,
    config: {
      mcHosts: process.env.MC_HOST
        ? String(process.env.MC_HOST).split(',').map((s) => s.trim()).filter(Boolean)
        : ['kingmc.vn', 'sgp.kingmc.vn'],
      mcPort: Number(process.env.MC_PORT) || 25565,
      mcVersion: process.env.MC_VERSION || '1.20.1',
      autoResumeOnStartup: options.autoResumeOnStartup,
      createBot: options.createBot
    },
    logger
  });
  fleet.initialize();

  const proxyVault = createProxyVaultService({ store, registry: fleet });
  const apiRouter = createLocalApiRouter({ store, fleet, proxyVault, webhookNotifier, logger });
  const app = createApp({ apiRouter, allowLan });

  const requestedPort = options.port !== undefined
    ? Number(options.port)
    : (process.env.PORT ? Number(process.env.PORT) : 3210);
  const listenPort = requestedPort === 0 ? 0 : await resolveOpenPort(requestedPort, bindHost);

  const server = await new Promise((resolve, reject) => {
    const srv = app.listen(listenPort, bindHost, () => resolve(srv));
    srv.once('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
  const url = `http://127.0.0.1:${actualPort}`;
  const runningFile = requestedPort !== 0 ? path.join(store.dataDir, 'running.json') : null;
  if (runningFile) {
    try {
      fs.writeFileSync(
        runningFile,
        JSON.stringify({ pid: process.pid, port: actualPort, url, startedAt: new Date().toISOString() }, null, 2),
        'utf8'
      );
    } catch (_) {}
  }

  logger.info('kbot_local_started', {
    url,
    botsCount: fleet.listRaw().length,
    dataDir
  });

  const shouldOpenBrowser = options.autoOpenBrowser !== undefined
    ? Boolean(options.autoOpenBrowser)
    : (process.env.AUTO_OPEN_BROWSER !== 'false' && process.env.NODE_ENV !== 'test');

  if (shouldOpenBrowser) {
    openLocalBrowser(url, logger);
  }

  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    logger.info('kbot_local_stopping', {});
    try {
      await fleet.shutdownAll();
    } catch (_) {}
    try {
      store.flushNow();
    } catch (_) {}
    if (runningFile) {
      try { fs.unlinkSync(runningFile); } catch (_) {}
    }
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return {
    app,
    server,
    port: actualPort,
    url,
    store,
    fleet,
    proxyVault,
    webhookNotifier,
    shutdown
  };
}

if (require.main === module) {
  let activeRuntime = null;
  const dataDir = process.env.DATA_DIR || path.resolve(__dirname, '../data');
  void (async () => {
    const existing = await detectRunningInstance(dataDir);
    if (existing) {
      console.log('');
      console.log('============================================================');
      console.log(`  KBOT Local dang chay san tai: ${existing.url}`);
      console.log('  Dang mo lai Dashboard tren trinh duyet...');
      console.log('============================================================');
      openLocalBrowser(existing.url);
      process.exit(0);
      return;
    }
    const rt = await startLocalServer();
    activeRuntime = rt;
    console.log('');
    console.log('============================================================');
    console.log(`  KBOT Local Dashboard dang chay tai: ${rt.url}`);
    console.log(`  Thu muc du lieu JSON: ${rt.store.dataDir}`);
    console.log(`  So bot hien co: ${rt.fleet.listRaw().length} (Unlimited)`);
    console.log('============================================================');
  })().catch((err) => {
    console.error('Khong the khoi dong KBOT Local:', err);
    process.exit(1);
  });

  const onSignal = () => {
    if (activeRuntime) {
      activeRuntime.shutdown().finally(() => process.exit(0));
    } else {
      process.exit(0);
    }
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
}

module.exports = { startLocalServer, detectRunningInstance };
