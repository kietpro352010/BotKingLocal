'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const { startLocalServer, detectRunningInstance } = require('../src/index');

function createMockMineflayerFactory() {
  const createdBots = [];

  function createBot(options = {}) {
    const bot = new EventEmitter();
    bot.username = options.username || 'MockBot';
    bot.options = options;
    bot.settings = {};
    bot.health = 20;
    bot.food = 20;
    bot.quickBarSlot = 0;
    bot.player = { username: bot.username, ping: 32 };
    bot.players = { [bot.username]: bot.player };
    bot.entity = {
      id: 1,
      position: {
        x: 120,
        y: 65,
        z: -80,
        distanceTo(other) {
          if (!other) return 0;
          return Math.hypot((this.x - other.x) || 0, (this.y - other.y) || 0, (this.z - other.z) || 0);
        }
      }
    };
    bot.game = { dimension: 'minecraft:overworld', gameMode: 'survival' };
    bot.currentWindow = null;

    const client = new EventEmitter();
    client.socket = new EventEmitter();
    client.ended = false;
    client.end = () => {
      if (!client.ended) {
        client.ended = true;
        client.emit('end', 'client_end');
      }
    };
    bot._client = client;

    const inv = new EventEmitter();
    inv.slots = {
      9: { name: 'totem_of_undying', displayName: 'Totem of Undying', count: 1, slot: 9 },
      36: { name: 'golden_apple', displayName: 'Golden Apple', count: 4, slot: 36 }
    };
    inv.items = () => Object.values(inv.slots).filter(Boolean);
    bot.inventory = inv;

    bot.sentChats = [];
    bot.chat = (msg) => {
      bot.sentChats.push(String(msg));
    };
    bot.look = async () => {};
    bot.setControlState = () => {};
    bot.clearControlStates = () => {};
    bot.blockAt = () => null;
    bot.moveSlotItem = async (src, dst) => {
      const a = inv.slots[src] || null;
      const b = inv.slots[dst] || null;
      if (a) inv.slots[dst] = { ...a, slot: dst }; else delete inv.slots[dst];
      if (b) inv.slots[src] = { ...b, slot: src }; else delete inv.slots[src];
      inv.emit('updateSlot', src);
      inv.emit('updateSlot', dst);
    };
    bot.equip = async (item, dest) => {
      const targetSlot = dest === 'off-hand' ? 45 : 36;
      if (item && Number.isInteger(item.slot)) {
        delete inv.slots[item.slot];
        inv.slots[targetSlot] = { ...item, slot: targetSlot };
        inv.emit('updateSlot', targetSlot);
      }
    };
    bot.unequip = async (dest) => {
      const srcSlot = dest === 'off-hand' ? 45 : 36;
      const item = inv.slots[srcSlot];
      if (item) {
        delete inv.slots[srcSlot];
        inv.slots[10] = { ...item, slot: 10 };
        inv.emit('updateSlot', 10);
      }
    };
    bot.tossStack = async (item) => {
      if (item && Number.isInteger(item.slot)) {
        delete inv.slots[item.slot];
        inv.emit('updateSlot', item.slot);
      }
    };
    bot.setQuickBarSlot = (s) => {
      bot.quickBarSlot = Number(s) || 0;
    };
    bot.clickedWindowSlots = [];
    bot.clickWindow = async (slot) => {
      bot.clickedWindowSlots.push(slot);
    };
    bot.closeWindow = (win) => {
      if (bot.currentWindow === win || !win) {
        const closed = bot.currentWindow;
        bot.currentWindow = null;
        if (closed) bot.emit('windowClose', closed);
      }
    };
    bot.quit = (reason) => {
      bot._kbotEnded = true;
      bot.emit('end', reason || 'quit');
    };
    bot.end = (reason) => {
      bot._kbotEnded = true;
      bot.emit('end', reason || 'end');
    };

    createdBots.push(bot);
    setImmediate(() => {
      if (!bot._kbotEnded) {
        bot.emit('login');
        bot.emit('spawn');
      }
    });
    return bot;
  }

  return { createBot, createdBots };
}

function rawHttpRequest(urlStr, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method,
      headers
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks)
        });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('KBOT Local Edition end-to-end suite', async (t) => {
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbot-local-test-'));
  const mockFactory = createMockMineflayerFactory();
  let rt = await startLocalServer({
    port: 0,
    dataDir: tempDataDir,
    autoOpenBrowser: false,
    createBot: mockFactory.createBot
  });

  t.after(async () => {
    try { await rt?.shutdown(); } catch (_) {}
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  });

  // 1. Dashboard Zero-Login HTML, Hashed Assets & ETag 304
  const pageRes = await fetch(`${rt.url}/`);
  assert.equal(pageRes.status, 200);
  const html = await pageRes.text();
  assert.match(html, /KBOT Local/i);
  assert.ok(!html.includes('id="loginGate"'), 'Login gate must not exist in Local UI');
  assert.ok(!html.includes('link4m'), 'Link4M shortlink SaaS UI must be removed');
  assert.ok(!html.includes('keyManagementModal'), 'License key modal must be removed');

  const cssMatch = html.match(/href="(\/assets\/dashboard\.[a-f0-9]+\.css)"/);
  const jsMatch = html.match(/src="(\/assets\/dashboard\.[a-f0-9]+\.js)"/);
  assert.ok(cssMatch && jsMatch, 'Hashed CSS and JS bundles must be linked');

  const jsRes = await fetch(`${rt.url}${jsMatch[1]}`);
  assert.equal(jsRes.status, 200);
  const etag = jsRes.headers.get('etag');
  assert.ok(etag, 'Asset should include ETag');
  const js304 = await fetch(`${rt.url}${jsMatch[1]}`, { headers: { 'If-None-Match': etag } });
  assert.equal(js304.status, 304);

  // Local offline textures & Local Host Stats / Auto-Resume settings (at 0 bots)
  const texRes = await fetch(`${rt.url}/textures/item/totem_of_undying.png`);
  assert.equal(texRes.status, 200, 'Offline texture PNG must be served locally');

  const initialFleet = await (await fetch(`${rt.url}/api/manager/bots`)).json();
  assert.equal(initialFleet.bots.length, 0);
  assert.ok(initialFleet.hostStats && initialFleet.hostStats.processRssMb > 0, 'hostStats.processRssMb must populate even with 0 bots');
  assert.ok(initialFleet.hostStats.hostRamTotalMb > 0, 'hostStats.hostRamTotalMb must populate even with 0 bots');
  assert.ok(initialFleet.hostStats.cpuCores >= 1, 'hostStats.cpuCores must be >= 1');
  assert.equal(initialFleet.autoResumeOnStartup, true);

  const disableResumeRes = await fetch(`${rt.url}/api/manager/settings/local`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoResumeOnStartup: false })
  });
  assert.equal(disableResumeRes.status, 200);
  assert.equal((await disableResumeRes.json()).autoResumeOnStartup, false);

  const getLocalCfg = await (await fetch(`${rt.url}/api/manager/settings/local`)).json();
  assert.equal(getLocalCfg.autoResumeOnStartup, false);

  const enableResumeRes = await fetch(`${rt.url}/api/manager/settings/local`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoResumeOnStartup: true })
  });
  assert.equal((await enableResumeRes.json()).autoResumeOnStartup, true);

  // 2. Removed SaaS Endpoints -> 404
  for (const deadRoute of [
    '/api/auth/login',
    '/api/admin/users',
    '/api/admin/stats',
    '/api/rewards/link4m/start',
    '/api/manager/keys'
  ]) {
    const r = await fetch(`${rt.url}${deadRoute}`);
    assert.equal(r.status, 404, `SaaS route ${deadRoute} must return 404`);
  }

  // 3. Local-PC Host & Origin rules (allow local hostnames/LAN, block untrusted remote Origin on mutations)
  const localHostnameRes = await rawHttpRequest(`${rt.url}/api/health`, {
    headers: { Host: 'my-pc.local:3210' }
  });
  assert.equal(localHostnameRes.status, 200);

  const lanHostRes = await rawHttpRequest(`${rt.url}/api/health`, {
    headers: { Host: '192.168.1.50:3210' }
  });
  assert.equal(lanHostRes.status, 200);

  const lanOriginMutation = await fetch(`${rt.url}/api/manager/settings/local`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://192.168.1.50:3210'
    },
    body: JSON.stringify({ autoResumeOnStartup: true })
  });
  assert.equal(lanOriginMutation.status, 200);

  const badOrigin = await fetch(`${rt.url}/api/manager/bots`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://evil.example'
    },
    body: JSON.stringify({ count: 1 })
  });
  assert.equal(badOrigin.status, 403);

  // 4. Unlimited Bot Batch Creation + Multi-Format Account Import + Plain Portable JSON Storage
  const batchRes = await fetch(`${rt.url}/api/manager/bots`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      count: 25,
      label: 'Farm',
      tags: ['farm', 'vip'],
      serverHost: 'play.example.vn:25566'
    })
  });
  assert.equal(batchRes.status, 201);
  const batchJson = await batchRes.json();
  assert.equal(batchJson.ok, true);
  assert.equal(batchJson.count, 25);

  const bulkAccRes = await fetch(`${rt.url}/api/manager/bots`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      accountsText: [
        'AlphaAFK:PassAlpha123',
        'BetaAFK|PassBeta456',
        'GammaAFK:PassGamma789:127.0.0.1:1080:proxyUser:SecretProxyPass'
      ].join('\n'),
      serverHost: 'kingmc.vn'
    })
  });
  assert.equal(bulkAccRes.status, 201);
  const bulkAccJson = await bulkAccRes.json();
  assert.equal(bulkAccJson.count, 3);

  const listRes = await fetch(`${rt.url}/api/manager/bots`);
  const listJson = await listRes.json();
  assert.equal(listJson.bots.length, 28);
  const gammaDto = listJson.bots.find((b) => b.username === 'GammaAFK');
  assert.ok(gammaDto, 'GammaAFK bot should exist');
  assert.equal(gammaDto.proxyEnabled, true);
  assert.equal(gammaDto.ipAddress, '127.0.0.1:1080');
  const gammaInitialSnap = await (await fetch(`${rt.url}/api/manager/bot/${gammaDto.id}/snapshot`)).json();
  assert.equal(gammaInitialSnap.settings.proxy.password, 'SecretProxyPass', 'Local UI must receive plain proxy password');

  assert.equal(fs.existsSync(path.join(tempDataDir, '.local-key')), false, '.local-key file must not be created');
  const rawStateOnDisk = fs.readFileSync(path.join(tempDataDir, 'state.json'), 'utf8');
  assert.ok(!rawStateOnDisk.includes('enc:v1:'), 'state.json must store plain JSON without enc:v1');
  assert.ok(!rawStateOnDisk.includes('Ciphertext'), 'state.json must not contain Ciphertext fields');
  assert.ok(rawStateOnDisk.includes('PassAlpha123'), 'MC password should be stored in plain readable state.json');
  assert.ok(rawStateOnDisk.includes('SecretProxyPass'), 'Proxy password should be stored in plain readable state.json');

  // 5. Full Mocked Mineflayer Bot Lifecycle (Start, Chat, GUI Window, Inventory, Settings, Schedules, Stop, Reset, Delete)
  const alphaDto = listJson.bots.find((b) => b.username === 'AlphaAFK');
  assert.ok(alphaDto);

  const startRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/start`, { method: 'POST' });
  assert.equal(startRes.status, 200);
  await new Promise((r) => setTimeout(r, 80));

  const alphaMock = mockFactory.createdBots.find((b) => b.username === 'AlphaAFK');
  assert.ok(alphaMock, 'Mock mineflayer bot should be created');

  const chatRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: '/spawn' })
  });
  assert.equal(chatRes.status, 200);
  assert.ok(alphaMock.sentChats.includes('/spawn'));

  const sendAliasRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '/bal' })
  });
  assert.equal(sendAliasRes.status, 200);
  assert.ok(alphaMock.sentChats.includes('/bal'));

  const respawnRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/respawn`, { method: 'POST' });
  assert.equal(respawnRes.status, 200);

  // Open GUI window & click slot 24, then close
  const mockWin = {
    title: 'Chọn Máy Chủ',
    type: 'minecraft:generic_9x3',
    slots: Array.from({ length: 27 }, (_v, idx) => (idx === 24 ? { name: 'diamond_sword', displayName: 'KingSMP', count: 1 } : null))
  };
  alphaMock.currentWindow = mockWin;
  alphaMock.emit('windowOpen', mockWin);

  const winClickRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/window/click`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ slot: 24, mouseButton: 0 })
  });
  assert.equal(winClickRes.status, 200);
  assert.deepEqual(alphaMock.clickedWindowSlots, [24]);

  const winCloseRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/window/close`, { method: 'POST' });
  assert.equal(winCloseRes.status, 200);
  assert.equal(alphaMock.currentWindow, null);

  // Inventory auto-totem on spawn + move & drop
  const snapBeforeInv = await (await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/snapshot`)).json();
  assert.equal(snapBeforeInv.inventory.slots['45']?.name, 'totem_of_undying', 'Auto-Totem should move totem to off-hand slot 45 on spawn');
  const invMoveRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/inventory/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceSlot: 36, destSlot: 12, revision: snapBeforeInv.inventory.revision })
  });
  assert.equal(invMoveRes.status, 200);
  const invMoveJson = await invMoveRes.json();
  assert.equal(invMoveJson.inventory.slots['12']?.name, 'golden_apple');

  const invDropRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/inventory/drop`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceSlot: 12, revision: invMoveJson.inventory.revision })
  });
  assert.equal(invDropRes.status, 200);
  const invDropJson = await invDropRes.json();
  assert.equal(invDropJson.inventory.slots['12'], undefined);

  // Settings, Auto Chat, Bot Schedules
  const settingsRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings: { serverHost: 'custom.mc.local:25567', ecoMode: false, spawnCommands: '/is home' } })
  });
  assert.equal(settingsRes.status, 200);
  const settingsJson = await settingsRes.json();
  assert.equal(settingsJson.settings.serverHost, 'custom.mc.local:25567');
  assert.equal(settingsJson.settings.ecoMode, false);

  const autoChatRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/auto-chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoChatSchedules: [{ id: 'ac1', enabled: true, mode: 'interval', intervalSeconds: 60, messages: ['hello'], messageDelaySeconds: 1 }] })
  });
  assert.equal(autoChatRes.status, 200);

  const botSchedRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/bot-schedules`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botSchedules: [{ id: 'bs1', enabled: true, mode: 'fixed', items: [{ id: 's1', action: 'stop', time: '04:30' }] }] })
  });
  assert.equal(botSchedRes.status, 200);

  const stopRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/stop`, { method: 'POST' });
  assert.equal(stopRes.status, 200);

  const resetRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/reset-customer`, { method: 'POST' });
  assert.equal(resetRes.status, 200);
  const afterReset = await (await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}/state`)).json();
  assert.equal(afterReset.username, 'Chưa đặt');

  // 5b. Account/Credentials autoStart toggle, mcVersion: 'auto', maintenancePauseEnabled, & Tag-Scoped All-Start
  const betaDto = listJson.bots.find((b) => b.username === 'BetaAFK');
  const vipFarmDto = listJson.bots.find((b) => Array.isArray(b.tags) && b.tags.includes('vip'));
  assert.ok(betaDto && vipFarmDto);

  const accountAliasRes = await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/account`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'BetaRenamed', password: 'BetaNewPass' })
  });
  assert.equal(accountAliasRes.status, 200);
  assert.equal((await (await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/state`)).json()).username, 'BetaRenamed');
  assert.ok(!mockFactory.createdBots.some((b) => b.username === 'BetaRenamed'), '/account must save without starting');

  const credNoStartRes = await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'BetaAFK', password: 'PassBeta456', autoStart: false })
  });
  assert.equal(credNoStartRes.status, 200);
  assert.ok(!mockFactory.createdBots.some((b) => b.username === 'BetaAFK'), 'autoStart:false must not start bot immediately');

  const betaSettingsRes = await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings: { mcVersion: 'auto', maintenancePauseEnabled: false, serverHost: 'play.example.vn' } })
  });
  assert.equal(betaSettingsRes.status, 200);
  const betaSettingsJson = await betaSettingsRes.json();
  assert.equal(betaSettingsJson.settings.mcVersion, 'auto');
  assert.equal(betaSettingsJson.settings.maintenancePauseEnabled, false);

  const credAutoStartRes = await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'BetaAFK', password: 'PassBeta456', autoStart: true })
  });
  assert.equal(credAutoStartRes.status, 200);
  await new Promise((r) => setTimeout(r, 80));
  const betaMock = mockFactory.createdBots.find((b) => b.username === 'BetaAFK');
  assert.ok(betaMock, 'autoStart:true must start BetaAFK');
  assert.equal(betaMock.options.version, false, 'mcVersion: auto must pass version: false to Mineflayer');

  await fetch(`${rt.url}/api/manager/bot/${vipFarmDto.id}/credentials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'VipFarm01', password: 'VipPass', autoStart: false })
  });
  const tagStartRes = await fetch(`${rt.url}/api/manager/all/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tag: 'vip' })
  });
  assert.equal(tagStartRes.status, 200);
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(mockFactory.createdBots.some((b) => b.username === 'VipFarm01'), 'Tag-scoped start must launch vip bot');
  assert.ok(!mockFactory.createdBots.some((b) => b.username === 'GammaAFK'), 'Tag-scoped start must leave non-vip GammaAFK stopped');
  await fetch(`${rt.url}/api/manager/bot/${vipFarmDto.id}/stop`, { method: 'POST' });
  await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/stop`, { method: 'POST' });

  // 6. Proxy Vault (Local Ephemeral TCP Server + Import + Multi-Bot Assign + Export + Delete)
  const ephemeralProxySrv = net.createServer((sock) => sock.end());
  await new Promise((resolve) => ephemeralProxySrv.listen(0, '127.0.0.1', resolve));
  const proxyPort = ephemeralProxySrv.address().port;
  t.after(() => ephemeralProxySrv.close());

  const importProxyRes = await fetch(`${rt.url}/api/admin/proxies/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      rawText: `127.0.0.1:${proxyPort}:localUser:localPass`,
      note: 'Local Box Test'
    })
  });
  assert.equal(importProxyRes.status, 200);
  const importProxyJson = await importProxyRes.json();
  assert.equal(importProxyJson.addedCount, 1);
  const proxyId = importProxyJson.touchedIds[0];

  const assignRes = await fetch(`${rt.url}/api/admin/proxies/${proxyId}/assign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botIds: [alphaDto.id, gammaDto.id], mode: 'set' })
  });
  assert.equal(assignRes.status, 200);
  const assignJson = await assignRes.json();
  assert.equal(assignJson.assignedBotIds.length, 2);

  const testProxyRes = await fetch(`${rt.url}/api/admin/proxies/${proxyId}/test`, { method: 'POST' });
  assert.equal(testProxyRes.status, 200);
  const testProxyJson = await testProxyRes.json();
  assert.equal(testProxyJson.ok, true);

  const singleBotProxyTestRes = await fetch(`${rt.url}/api/manager/bot/${gammaDto.id}/proxy/test`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      proxy: { protocol: 'socks5', host: '127.0.0.1', port: proxyPort, username: 'localUser', password: 'localPass' }
    })
  });
  assert.equal(singleBotProxyTestRes.status, 200);
  const singleBotProxyTestJson = await singleBotProxyTestRes.json();
  assert.equal(singleBotProxyTestJson.ok, true);
  assert.equal(typeof singleBotProxyTestJson.latencyMs, 'number');

  const exportTxtRes = await fetch(`${rt.url}/api/admin/proxies/export?format=colon`);
  assert.equal(exportTxtRes.status, 200);
  const exportTxt = await exportTxtRes.text();
  assert.ok(exportTxt.includes(`127.0.0.1:${proxyPort}:localUser:localPass`));

  // 7. Snapshot Backup, Export JSON, Delete Bot, Restore & Restart Persistence
  const bkpCreateRes = await fetch(`${rt.url}/api/manager/backups/create`, { method: 'POST' });
  assert.equal(bkpCreateRes.status, 201);
  const bkpCreateJson = await bkpCreateRes.json();
  const bkpFilename = bkpCreateJson.backup.filename;

  const delBotRes = await fetch(`${rt.url}/api/manager/bot/${alphaDto.id}`, { method: 'DELETE' });
  assert.equal(delBotRes.status, 200);
  const afterDelList = await (await fetch(`${rt.url}/api/manager/bots`)).json();
  assert.equal(afterDelList.bots.length, 27);

  const restoreRes = await fetch(`${rt.url}/api/manager/backups/${encodeURIComponent(bkpFilename)}/restore`, { method: 'POST' });
  assert.equal(restoreRes.status, 200);
  const afterRestoreList = await (await fetch(`${rt.url}/api/manager/bots`)).json();
  assert.equal(afterRestoreList.bots.length, 28);

  const fullExportRes = await fetch(`${rt.url}/api/manager/backups/export-json`);
  assert.equal(fullExportRes.status, 200);
  const fullSnapshot = await fullExportRes.json();
  assert.equal(fullSnapshot.format, 'kbot-local-snapshot-v1');
  assert.equal(Object.keys(fullSnapshot.state.bots).length, 28);

  const importJsonRes = await fetch(`${rt.url}/api/manager/backups/import-json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ snapshot: fullSnapshot })
  });
  assert.equal(importJsonRes.status, 200);

  // Webhook save & plain local read
  const whSaveRes = await fetch(`${rt.url}/api/manager/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      enabled: true,
      discordUrl: 'https://discord.com/api/webhooks/123456/abcdef',
      telegramToken: '999999:SecretTgToken',
      telegramChatId: '-10012345'
    })
  });
  assert.equal(whSaveRes.status, 200);
  const whGetJson = await (await fetch(`${rt.url}/api/manager/webhook`)).json();
  assert.equal(whGetJson.webhook.hasTelegramToken, true);
  assert.equal(whGetJson.webhook.telegramToken, '999999:SecretTgToken');

  // Verify persistence & Auto-Resume across full server shutdown + restart
  await fetch(`${rt.url}/api/manager/settings/local`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ autoResumeOnStartup: true })
  });
  await fetch(`${rt.url}/api/manager/bot/${betaDto.id}/start`, { method: 'POST' });
  await new Promise((r) => setTimeout(r, 80));
  const betaCreatedBeforeRestart = mockFactory.createdBots.filter((b) => b.username === 'BetaAFK').length;
  const gammaCreatedBeforeRestart = mockFactory.createdBots.filter((b) => b.username === 'GammaAFK').length;

  await rt.shutdown();
  rt = await startLocalServer({
    port: 0,
    dataDir: tempDataDir,
    autoOpenBrowser: false,
    createBot: mockFactory.createBot
  });
  await new Promise((r) => setTimeout(r, 140));

  const afterRestartList = await (await fetch(`${rt.url}/api/manager/bots`)).json();
  assert.equal(afterRestartList.bots.length, 28);
  const betaCreatedAfterRestart = mockFactory.createdBots.filter((b) => b.username === 'BetaAFK').length;
  const gammaCreatedAfterRestart = mockFactory.createdBots.filter((b) => b.username === 'GammaAFK').length;
  assert.ok(betaCreatedAfterRestart > betaCreatedBeforeRestart, 'desiredRunning bot BetaAFK must auto-resume after restart');
  assert.equal(gammaCreatedAfterRestart, gammaCreatedBeforeRestart, 'Manually stopped bot GammaAFK must remain stopped after restart');
  const betaAfterRestartDto = afterRestartList.bots.find((b) => b.username === 'BetaAFK');
  const gammaAfterRestartDto = afterRestartList.bots.find((b) => b.username === 'GammaAFK');
  assert.equal(betaAfterRestartDto.online, true);
  assert.equal(gammaAfterRestartDto.manuallyStopped, true);

  // Verify cross-PC portability: import snapshot on a brand-new dataDir without any encryption key
  const tempDataDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kbot-local-portable-'));
  let rt2 = null;
  try {
    rt2 = await startLocalServer({
      port: 0,
      dataDir: tempDataDir2,
      autoOpenBrowser: false,
      createBot: mockFactory.createBot
    });
    assert.equal(fs.existsSync(path.join(tempDataDir2, '.local-key')), false);
    const portableImport = await fetch(`${rt2.url}/api/manager/backups/import-json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshot: fullSnapshot })
    });
    assert.equal(portableImport.status, 200);
    const betaPortableSnap = await (await fetch(`${rt2.url}/api/manager/bot/${betaDto.id}/snapshot`)).json();
    const gammaPortableSnap = await (await fetch(`${rt2.url}/api/manager/bot/${gammaDto.id}/snapshot`)).json();
    const vaultPortable = await (await fetch(`${rt2.url}/api/admin/proxies`)).json();
    assert.equal(betaPortableSnap.settings.mcPassword, 'PassBeta456');
    assert.equal(gammaPortableSnap.settings.proxy.password, 'localPass');
    assert.equal(vaultPortable.proxies[0].password, 'localPass');

    // Open data folder endpoint (dryRun)
    const openDataRes = await fetch(`${rt.url}/api/manager/open-data-folder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: true })
    });
    assert.equal(openDataRes.status, 200);
    const openDataJson = await openDataRes.json();
    assert.equal(openDataJson.ok, true);
    assert.equal(path.resolve(openDataJson.dataDir), path.resolve(tempDataDir));

    // One-click create + autoStart:true immediately boots bots with credentials
    const instantRes = await fetch(`${rt2.url}/api/manager/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountsText: 'InstantAFK:PassInstant',
        serverHost: 'kingmc.vn',
        autoStart: true
      })
    });
    assert.equal(instantRes.status, 201);
    const instantJson = await instantRes.json();
    assert.equal(instantJson.startedCount, 1);
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(mockFactory.createdBots.some((b) => b.username === 'InstantAFK'), 'autoStart:true must launch InstantAFK automatically');

    // Single-instance running.json + detectRunningInstance lifecycle
    const singleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbot-local-single-'));
    let rtSingle = null;
    try {
      const freePort = await new Promise((resolve, reject) => {
        const probeSrv = net.createServer();
        probeSrv.once('error', reject);
        probeSrv.listen(0, '127.0.0.1', () => {
          const p = probeSrv.address().port;
          probeSrv.close(() => resolve(p));
        });
      });
      rtSingle = await startLocalServer({
        port: freePort,
        dataDir: singleDir,
        autoOpenBrowser: false,
        createBot: mockFactory.createBot
      });
      assert.equal(fs.existsSync(path.join(singleDir, 'running.json')), true, 'Non-ephemeral server must write running.json');
      const liveInst = await detectRunningInstance(singleDir);
      assert.ok(liveInst && liveInst.port === freePort, 'detectRunningInstance must detect active instance');
      await rtSingle.shutdown();
      rtSingle = null;
      assert.equal(fs.existsSync(path.join(singleDir, 'running.json')), false, 'shutdown must remove running.json');
      assert.equal(await detectRunningInstance(singleDir), null);
    } finally {
      try { await rtSingle?.shutdown(); } catch (_) {}
      fs.rmSync(singleDir, { recursive: true, force: true });
    }
  } finally {
    try { await rt2?.shutdown(); } catch (_) {}
    fs.rmSync(tempDataDir2, { recursive: true, force: true });
  }
});

test('MinecraftSession & Local API full in-game workflow parity', async () => {
  const { WebhookNotifier } = require('../src/services/webhook-notifier');
  const { renderDashboardHtml } = require('../src/http/views/dashboard');
  const vm = require('node:vm');

  // Verify bundled Dashboard HTML & inline <script> parses cleanly in a JS VM
  const html = renderDashboardHtml();
  const scriptMatches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length >= 2, 'Dashboard HTML must render bootstrap & main script blocks');
  for (let i = 0; i < scriptMatches.length; i += 1) {
    new vm.Script(scriptMatches[i][1], { filename: `dashboard-inline-${i}.js` });
  }

  async function waitUntil(pred, timeoutMs = 15000, stepMs = 40) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const val = await pred();
      if (val) return val;
      await new Promise((r) => setTimeout(r, stepMs));
    }
    throw new Error(`waitUntil timed out after ${timeoutMs}ms`);
  }

  function createWorkflowMockFactory(getSpawnPosForUser) {
    const createdBots = [];

    function createBot(options = {}) {
      const bot = new EventEmitter();
      bot.username = options.username || 'WorkflowBot';
      bot.options = options;
      bot.settings = {};
      bot.health = 20;
      bot.food = 20;
      bot.quickBarSlot = 0;
      bot.heldItem = null;
      bot.player = { username: bot.username, ping: 28 };
      bot.players = { [bot.username]: bot.player };
      const spawnPos = getSpawnPosForUser(bot.username, options) || { x: 5, y: 119, z: 4 };
      bot.entity = {
        id: 1,
        position: {
          x: spawnPos.x,
          y: spawnPos.y,
          z: spawnPos.z,
          distanceTo(other) {
            if (!other) return 0;
            return Math.hypot((this.x - other.x) || 0, (this.y - other.y) || 0, (this.z - other.z) || 0);
          }
        }
      };
      bot.game = { dimension: 'minecraft:overworld', gameMode: 'survival' };
      bot.currentWindow = null;

      const client = new EventEmitter();
      client.socket = new EventEmitter();
      client.ended = false;
      client.end = () => {
        if (!client.ended) {
          client.ended = true;
          client.emit('end', 'client_end');
        }
      };
      bot._client = client;

      const inv = new EventEmitter();
      inv.slots = {
        9: { name: 'totem_of_undying', displayName: 'Totem of Undying', count: 1, slot: 9 },
        11: { name: 'cooked_beef', displayName: 'Cooked Beef', count: 8, slot: 11 },
        36: { name: 'compass', displayName: 'Chọn Máy Chủ', count: 1, slot: 36 }
      };
      inv.items = () => Object.values(inv.slots).filter(Boolean);
      bot.inventory = inv;

      const openMenuWindow = () => {
        if (bot.currentWindow) return;
        const slots = Array(54).fill(null);
        slots[20] = { name: 'emerald_block', displayName: 'SkyBlock', count: 1, slot: 20 };
        slots[22] = { name: 'nether_star', displayName: 'Event', count: 1, slot: 22 };
        slots[24] = { name: 'diamond_sword', displayName: 'KingSMP', count: 1, slot: 24 };
        const win = { id: 1, type: 'minecraft:generic_9x6', title: 'Menu Cụm KingMC', slots };
        bot.currentWindow = win;
        setImmediate(() => {
          if (!bot._kbotEnded && bot.currentWindow === win) {
            bot.emit('windowOpen', win);
          }
        });
      };

      bot.sentChats = [];
      bot.chat = (msg) => {
        const s = String(msg);
        bot.sentChats.push(s);
        if (/^\/(?:menu|gui)\b/i.test(s.trim())) {
          openMenuWindow();
        }
      };
      bot.activateItem = () => {
        openMenuWindow();
      };
      bot.consumedItems = [];
      bot.consume = async () => {
        bot.consumedItems.push(bot.heldItem?.name || 'cooked_beef');
        bot.food = 20;
      };
      bot.lookCalls = [];
      bot.look = async (yaw, pitch) => {
        bot.lookCalls.push({ yaw: Number(yaw), pitch: Number(pitch) });
      };
      bot.setControlState = () => {};
      bot.clearControlStates = () => {};
      bot.blockAt = () => null;
      bot.moveSlotItem = async (src, dst) => {
        const a = inv.slots[src] || null;
        const b = inv.slots[dst] || null;
        if (a) inv.slots[dst] = { ...a, slot: dst }; else delete inv.slots[dst];
        if (b) inv.slots[src] = { ...b, slot: src }; else delete inv.slots[src];
        inv.emit('updateSlot', src);
        inv.emit('updateSlot', dst);
      };
      bot.equip = async (item, dest) => {
        if (dest === 'hand') {
          bot.heldItem = item || null;
          return;
        }
        const targetSlot = dest === 'off-hand' ? 45 : 36;
        if (item && Number.isInteger(item.slot)) {
          delete inv.slots[item.slot];
          inv.slots[targetSlot] = { ...item, slot: targetSlot };
          inv.emit('updateSlot', targetSlot);
        }
      };
      bot.unequip = async (dest) => {
        const srcSlot = dest === 'off-hand' ? 45 : 36;
        const item = inv.slots[srcSlot];
        if (item) {
          delete inv.slots[srcSlot];
          inv.slots[10] = { ...item, slot: 10 };
          inv.emit('updateSlot', 10);
        }
      };
      bot.tossStack = async (item) => {
        if (item && Number.isInteger(item.slot)) {
          delete inv.slots[item.slot];
          inv.emit('updateSlot', item.slot);
        }
      };
      bot.setQuickBarSlot = (s) => {
        bot.quickBarSlot = Number(s) || 0;
      };
      bot.clickedWindowSlots = [];
      bot.clickWindow = async (slot) => {
        bot.clickedWindowSlots.push(slot);
      };
      bot.closeWindow = (win) => {
        if (bot.currentWindow === win || !win) {
          const closed = bot.currentWindow;
          bot.currentWindow = null;
          if (closed) bot.emit('windowClose', closed);
        }
      };
      let mockClosed = false;
      bot.quit = (reason) => {
        if (mockClosed) return;
        mockClosed = true;
        bot.emit('end', reason || 'quit');
      };
      bot.end = (reason) => {
        if (mockClosed) return;
        mockClosed = true;
        bot.emit('end', reason || 'end');
      };

      createdBots.push(bot);
      setImmediate(() => {
        if (!mockClosed && !bot._kbotEnded) {
          bot.emit('login');
          bot.emit('spawn');
        }
      });
      return bot;
    }

    return { createBot, createdBots };
  }

  const spawnMap = {
    WorkflowBot: { x: 5, y: 119, z: 4 },
    CustomBot: { x: 500, y: 80, z: 500 },
    StoppedBot: { x: 200, y: 65, z: 200 },
    ReconnectBot: { x: 210, y: 65, z: 210 }
  };
  const wfFactory = createWorkflowMockFactory((u) => spawnMap[u]);
  const wfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbot-local-workflow-'));
  let rt = null;

  try {
    rt = await startLocalServer({
      port: 0,
      dataDir: wfDir,
      autoOpenBrowser: false,
      joinDelayMs: 60,
      createBot: wfFactory.createBot
    });

    // 1. Create bots covering KingMC workflow, custom server auth, and reconnect edge cases
    const createRes = await fetch(`${rt.url}/api/manager/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountsText: [
          'WorkflowBot:SecretPass123',
          'StoppedBot:PassStop123',
          'ReconnectBot:PassRec123'
        ].join('\n'),
        serverHost: 'kingmc.vn',
        autoStart: false
      })
    });
    assert.equal(createRes.status, 201);
    const createdBots = (await createRes.json()).created;
    const wfId = createdBots.find((b) => b.username === 'WorkflowBot').id;
    const stoppedId = createdBots.find((b) => b.username === 'StoppedBot').id;
    const reconnectId = createdBots.find((b) => b.username === 'ReconnectBot').id;

    // Create CustomBot on non-KingMC host
    const customCreateRes = await fetch(`${rt.url}/api/manager/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountsText: 'CustomBot:CustomPass99',
        serverHost: 'play.customserver.net',
        autoStart: false
      })
    });
    assert.equal(customCreateRes.status, 201);
    const customId = (await customCreateRes.json()).created[0].id;

    // Disable maintenance pause on all test bots so test is time-of-day deterministic
    const disableMaintRes = await fetch(`${rt.url}/api/manager/all/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: { maintenancePauseEnabled: false } })
    });
    assert.equal(disableMaintRes.status, 200);

    // 2. Configure joinSlot: 20 & spawnCommands on WorkflowBot, start it in Auth lobby (5, 119, 4)
    const cfgRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        settings: {
          joinSlot: 20,
          spawnCommands: '/is warp farm',
          autoTotem: true,
          antiHungry: true,
          maintenancePauseEnabled: false
        }
      })
    });
    assert.equal(cfgRes.status, 200);
    assert.equal((await cfgRes.json()).settings.joinSlot, 20);

    const startRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/start`, { method: 'POST' });
    assert.equal(startRes.status, 200);

    const wfBot = await waitUntil(() => wfFactory.createdBots.find((b) => b.username === 'WorkflowBot'));
    await waitUntil(async () => {
      const st = await (await fetch(`${rt.url}/api/manager/bot/${wfId}/state`)).json();
      return st.status === 'authenticating';
    });

    // Manual /dn while authenticating must succeed and redact password from chat logs
    const manualDnRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '/dn SecretPass123' })
    });
    assert.equal(manualDnRes.status, 200);
    assert.ok(wfBot.sentChats.includes('/dn SecretPass123'));

    // Auto /login on server AuthMe prompt
    wfBot.emit('message', { toPlainText: () => 'Vui lòng sử dụng /login <mật khẩu> để tiếp tục!' });
    await waitUntil(() => wfBot.sentChats.includes('/login SecretPass123'));

    const authChatJson = await (await fetch(`${rt.url}/api/manager/bot/${wfId}/chat-logs`)).json();
    const joinedChat = authChatJson.logs.map((l) => l.message).join('\n');
    assert.equal(joinedChat.includes('SecretPass123'), false, 'Password must never appear in chat logs');
    assert.ok(joinedChat.includes('/dn ***'), 'Manual /dn password must be redacted in chat logs');

    // 3. Teleport to Lobby (1, 41, 1) -> LobbyNavigator opens menu and clicks joinSlot 20
    wfBot.entity.position.x = 1;
    wfBot.entity.position.y = 41;
    wfBot.entity.position.z = 1;
    wfBot.emit('move');

    await waitUntil(() => wfBot.clickedWindowSlots.includes(20), 10000);
    assert.equal(wfBot.clickedWindowSlots[0], 20, 'LobbyNavigator must click configured joinSlot 20');

    // 4. Simulate subserver warp to Survival (250, 70, -140)
    wfBot.currentWindow = null;
    wfBot.entity.position.x = 250;
    wfBot.entity.position.y = 70;
    wfBot.entity.position.z = -140;
    wfBot.emit('move');

    await waitUntil(async () => {
      const st = await (await fetch(`${rt.url}/api/manager/bot/${wfId}/state`)).json();
      return st.status === 'online';
    }, 6000);

    // Trigger Auto-Totem & Anti-Hungry in survival
    wfBot.health = 10;
    wfBot.food = 10;
    wfBot.emit('health');

    await waitUntil(() => wfBot.inventory.slots[45]?.name === 'totem_of_undying', 5000);
    await waitUntil(() => wfBot.consumedItems.length > 0, 5000);

    // Wait for spawnCommands execution
    await waitUntil(() => wfBot.sentChats.includes('/is warp farm'), 12000);

    // 5. Inventory drop stale revision returns 409 conflict when slot is emptied or item differs
    const staleEmptyDropRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/inventory/drop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 9, revision: 9999 })
    });
    assert.equal(staleEmptyDropRes.status, 409);

    const staleItemDropRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/inventory/drop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 11, item: 'diamond', revision: 9999 })
    });
    assert.equal(staleItemDropRes.status, 409);

    // 6. Test new/updated routes: /account, /proxy, /position-logs, /alias, /tags, /look, /enter-server
    const accRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/account`);
    assert.equal(accRes.status, 200);
    const accJson = await accRes.json();
    assert.equal(accJson.username, 'WorkflowBot');
    assert.equal(accJson.hasPassword, true);

    const proxyGetRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/proxy`);
    assert.equal(proxyGetRes.status, 200);
    assert.equal((await proxyGetRes.json()).proxy.enabled, false);

    const posRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/position-logs`);
    assert.equal(posRes.status, 200);
    assert.ok((await posRes.json()).logs.length >= 1, 'Position logs should track lobby -> survival warp');

    const aliasRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/alias`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alias: 'Farmer VIP' })
    });
    assert.equal(aliasRes.status, 200);
    assert.equal((await aliasRes.json()).bot.label, 'Farmer VIP');

    const tagsRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags: ['survival', 'vip'] })
    });
    assert.equal(tagsRes.status, 200);
    assert.deepEqual((await tagsRes.json()).bot.tags, ['survival', 'vip']);

    const lookRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/look`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yaw: 0.75, pitch: -0.25 })
    });
    assert.equal(lookRes.status, 200);
    assert.ok(wfBot.lookCalls.some((l) => Math.abs(l.yaw - 0.75) < 0.01));

    // Manual /enter-server while in gameplay coordinates with custom slot override
    wfBot.currentWindow = null;
    const enterRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/enter-server`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot: 22 })
    });
    assert.equal(enterRes.status, 200);
    await waitUntil(() => wfBot.clickedWindowSlots.includes(22), 8000);
    wfBot.currentWindow = null;

    // 7. Auto-chat & Bot Schedules HH:mm normalization ("8:05" -> "08:05", "4:30" -> "04:30")
    const acNormRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/auto-chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        autoChatSchedules: [{ id: 'ac1', mode: 'fixed', times: ['8:05', '08:05', '9:30'], messages: ['hi all'] }]
      })
    });
    assert.equal(acNormRes.status, 200);
    assert.deepEqual((await acNormRes.json()).autoChatSchedules[0].times, ['08:05', '09:30']);

    const bsNormRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/bot-schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botSchedules: [{ id: 'bs1', mode: 'fixed', enabled: true, items: [{ action: 'stop', time: '4:30' }] }]
      })
    });
    assert.equal(bsNormRes.status, 200);
    assert.equal((await bsNormRes.json()).botSchedules[0].items[0].time, '04:30');

    // 8. Live serverHost change must trigger MinecraftSession restart onto new host
    const countBeforeHostChange = wfFactory.createdBots.filter((b) => b.username === 'WorkflowBot').length;
    const hostPatchRes = await fetch(`${rt.url}/api/manager/bot/${wfId}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: { serverHost: 'play.otherhost.vn' } })
    });
    assert.equal(hostPatchRes.status, 200);
    await waitUntil(
      () => wfFactory.createdBots.filter((b) => b.username === 'WorkflowBot').length > countBeforeHostChange,
      12000
    );
    const latestWfBot = wfFactory.createdBots.filter((b) => b.username === 'WorkflowBot').pop();
    assert.equal(latestWfBot.options.host, 'play.otherhost.vn');

    // 9. Custom non-KingMC AuthMe handling at arbitrary coordinates (500, 80, 500)
    await fetch(`${rt.url}/api/manager/bot/${customId}/start`, { method: 'POST' });
    const customBot = await waitUntil(() => wfFactory.createdBots.find((b) => b.username === 'CustomBot'), 12000);
    await new Promise((r) => setTimeout(r, 80));
    customBot.emit('message', { toPlainText: () => 'Please login using /login <password>' });
    await waitUntil(() => customBot.sentChats.includes('/login CustomPass99'), 8000);

    // 10. /api/manager/all/reconnect must skip manuallyStopped bots while reconnecting non-stopped offline bots
    await fetch(`${rt.url}/api/manager/bot/${stoppedId}/start`, { method: 'POST' });
    await waitUntil(() => wfFactory.createdBots.some((b) => b.username === 'StoppedBot'), 12000);
    await fetch(`${rt.url}/api/manager/bot/${stoppedId}/stop`, { method: 'POST' });

    await fetch(`${rt.url}/api/manager/bot/${reconnectId}/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: { autoReconnect: false } })
    });
    await fetch(`${rt.url}/api/manager/bot/${reconnectId}/start`, { method: 'POST' });
    const recBot = await waitUntil(() => wfFactory.createdBots.find((b) => b.username === 'ReconnectBot'), 12000);
    recBot.emit('kicked', 'temporary disconnect');
    await waitUntil(async () => {
      const st = await (await fetch(`${rt.url}/api/manager/bot/${reconnectId}/state`)).json();
      return st.status === 'error' && st.manuallyStopped === false;
    });

    const stoppedCountBefore = wfFactory.createdBots.filter((b) => b.username === 'StoppedBot').length;
    const recCountBefore = wfFactory.createdBots.filter((b) => b.username === 'ReconnectBot').length;
    const allRecRes = await fetch(`${rt.url}/api/manager/all/reconnect`, { method: 'POST' });
    assert.equal(allRecRes.status, 200);
    await waitUntil(
      () => wfFactory.createdBots.filter((b) => b.username === 'ReconnectBot').length > recCountBefore,
      12000
    );
    assert.equal(
      wfFactory.createdBots.filter((b) => b.username === 'StoppedBot').length,
      stoppedCountBefore,
      'all/reconnect must skip manuallyStopped bot'
    );

    // 11. WebhookNotifier handles bot_death and ip_limited events
    const webhookCalls = [];
    const notifier = new WebhookNotifier({
      store: {
        getSetting: () => ({
          enabled: true,
          discordUrl: 'https://discord.com/api/webhooks/1/test',
          telegramToken: '',
          telegramChatId: '',
          notifyOffline: true,
          notifyDeath: true
        })
      },
      fetchImpl: async (url, opts) => {
        webhookCalls.push({ url, body: JSON.parse(opts.body) });
        return { ok: true };
      }
    });
    await notifier.onBotEvent({ id: '01', botNumber: 1, alias: 'WorkflowBot' }, { type: 'bot_death', message: 'Creeper blew up' });
    await notifier.onBotEvent({ id: '01', botNumber: 1, alias: 'WorkflowBot' }, { type: 'ip_limited', message: 'Too many connections' });
    assert.equal(webhookCalls.length, 2);
    assert.ok(webhookCalls[0].body.embeds[0].title.includes('tử vong'));
    assert.ok(webhookCalls[1].body.embeds[0].title.includes('giới hạn IP'));
  } finally {
    try { await rt?.shutdown(); } catch (_) {}
    fs.rmSync(wfDir, { recursive: true, force: true });
  }
});
