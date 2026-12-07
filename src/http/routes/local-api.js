'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const express = require('express');
const { parseSocksProxy } = require('../../config/proxy');
const {
  buildProxyUrlFromParts,
  parseProxyUrlToObject,
  probeProxyTcpLatency
} = require('../../services/proxy-vault');
const { sanitizeDiscordWebhookUrl } = require('../../services/webhook-notifier');

function wrapAsync(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch((err) => {
      const rawMsg = String(err?.message || '');
      let status = Number(err?.status) || 0;
      let message = rawMsg || 'Yêu cầu không hợp lệ.';
      if (!status) {
        if (err?.code === 'RATE_LIMIT') status = 429;
        else if (err?.code === 'LIFECYCLE_CONFLICT') status = 409;
        else if (err?.code === 'CREDENTIALS_MISSING') status = 422;
        else if (/not connected to minecraft|worker is not connected/i.test(rawMsg)) {
          status = 409;
          message = 'Bot hiện chưa kết nối vào server Minecraft.';
        } else {
          status = 400;
        }
      } else if (/not connected to minecraft|worker is not connected/i.test(rawMsg)) {
        message = 'Bot hiện chưa kết nối vào server Minecraft.';
      }
      return res.status(status).json({
        ok: false,
        error: message
      });
    });
  };
}

function createLocalApiRouter({ store, fleet, proxyVault, webhookNotifier, logger } = {}) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      mode: 'local',
      uptime: Math.floor(process.uptime()),
      bots: fleet.listRaw().length
    });
  });

  // ---- Fleet Overview & Creation (Unlimited Bots) ----
  router.get(['/manager/bots', '/manager/registry'], (req, res) => {
    const reqSig = String(req.query.sig || '').trim();
    const payload = fleet.getFleetPayload(reqSig);
    return res.json(payload);
  });

  router.post('/manager/bots', wrapAsync(async (req, res) => {
    const result = await fleet.createBots(req.body || {});
    return res.status(201).json(result);
  }));

  router.post('/manager/bots/reorder', wrapAsync(async (req, res) => {
    const order = fleet.reorderBots(req.body?.botIds || []);
    return res.json({ ok: true, order });
  }));

  // ---- SSE Live Pulse Stream ----
  router.get('/manager/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, rev: Date.now() })}\n\n`);

    const unsubscribe = fleet.subscribePulse((ev) => {
      try {
        res.write(`event: fleet_pulse\ndata: ${JSON.stringify(ev)}\n\n`);
      } catch (_) {}
    });

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch (_) {}
    }, 20000);
    if (typeof keepAlive.unref === 'function') keepAlive.unref();

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // ---- Batch / All Actions & Credentials ----
  router.post('/manager/all/settings', wrapAsync(async (req, res) => {
    const body = req.body || {};
    const settings = body.settings || {};
    const targetTag = String(body.targetTag || body.tag || '').trim();
    const hasSpawnCommands = Object.hasOwn(settings, 'spawnCommands') || Object.hasOwn(body, 'spawnCommands');
    const spawnCommands = Object.hasOwn(settings, 'spawnCommands') ? settings.spawnCommands : body.spawnCommands;
    const syncSchedule = Array.isArray(body.botSchedules);
    const out = fleet.applyBatchSettings({
      targetTag,
      settings,
      syncSpawnCommands: hasSpawnCommands,
      spawnCommands,
      syncSchedule,
      botSchedules: body.botSchedules || []
    });
    return res.json({
      ok: true,
      total: out.affected,
      okCount: out.affected,
      affected: out.affected,
      message: `Đã đồng bộ cài đặt cho ${out.affected} bot.`
    });
  }));

  router.post(['/manager/all/reset-workers', '/manager/all/reset'], wrapAsync(async (_req, res) => {
    const out = await fleet.resetAllBots();
    return res.json({
      ok: true,
      count: out.count,
      message: `Đã reset dữ liệu cho toàn bộ ${out.count} bot.`
    });
  }));

  router.get('/manager/settings/local', (_req, res) => {
    return res.json({
      ok: true,
      autoResumeOnStartup: fleet.getAutoResumeOnStartup()
    });
  });

  router.post('/manager/settings/local', wrapAsync(async (req, res) => {
    const body = req.body || {};
    const autoResumeOnStartup = body.autoResumeOnStartup !== undefined
      ? fleet.setAutoResumeOnStartup(Boolean(body.autoResumeOnStartup))
      : fleet.getAutoResumeOnStartup();
    return res.json({
      ok: true,
      autoResumeOnStartup,
      message: autoResumeOnStartup
        ? 'Đã BẬT Tự chạy lại bot khi mở ứng dụng.'
        : 'Đã TẮT Tự chạy lại bot khi mở ứng dụng.'
    });
  }));

  router.post('/manager/all/:action', wrapAsync(async (req, res) => {
    const tag = String(req.body?.tag || req.query?.tag || '').trim();
    const result = await fleet.runAllAction(req.params.action, { tag });
    return res.json(result);
  }));

  router.get('/manager/credentials', (_req, res) => {
    return res.json({ ok: true, bots: fleet.getAllCredentials() });
  });

  router.post('/manager/credentials/bulk', wrapAsync(async (req, res) => {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    let updated = 0;
    for (const item of entries) {
      if (!item || !item.botId) continue;
      const rec = fleet.find(item.botId);
      if (!rec) continue;
      if (item.serverHost !== undefined) {
        fleet.updateBotMeta(rec.id, { serverHost: String(item.serverHost || '').trim() });
      }
      const uname = String(item.username || '').trim();
      if (uname) {
        await fleet.updateCredentials(rec.id, { username: uname, password: String(item.password ?? '') });
      }
      updated += 1;
    }
    return res.json({ ok: true, updated, message: `Đã lưu tài khoản cho ${updated} bot.` });
  }));

  // ---- Local Snapshot Backups & Full JSON Import/Export ----
  router.get('/manager/backups', (_req, res) => {
    return res.json({ ok: true, backups: store.listBackups() });
  });

  router.post('/manager/backups/create', wrapAsync(async (req, res) => {
    const backup = store.createBackup(req.body?.label || 'manual');
    return res.status(201).json({
      ok: true,
      backup,
      message: `Đã tạo bản sao lưu ${backup.filename}.`
    });
  }));

  router.get('/manager/backups/export-json', (_req, res) => {
    const snapshot = store.exportFullSnapshot();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kbot-local-backup-${stamp}.json"`);
    return res.send(JSON.stringify(snapshot, null, 2));
  });

  router.post('/manager/backups/import-json', wrapAsync(async (req, res) => {
    const raw = req.body?.snapshot || req.body;
    await fleet.shutdownAll();
    store.importFullSnapshot(raw);
    fleet.reloadFromStore();
    return res.json({
      ok: true,
      botsCount: fleet.listRaw().length,
      message: `Đã nhập & khôi phục ${fleet.listRaw().length} bot từ file JSON.`
    });
  }));

  router.post('/manager/backups/:filename/restore', wrapAsync(async (req, res) => {
    await fleet.shutdownAll();
    store.restoreBackup(req.params.filename);
    fleet.reloadFromStore();
    return res.json({
      ok: true,
      botsCount: fleet.listRaw().length,
      message: `Đã khôi phục bản sao lưu (${fleet.listRaw().length} bot).`
    });
  }));

  router.delete('/manager/backups/:filename', wrapAsync(async (req, res) => {
    store.deleteBackup(req.params.filename);
    return res.json({ ok: true, message: 'Đã xóa bản sao lưu.' });
  }));

  router.post('/manager/open-data-folder', wrapAsync(async (req, res) => {
    fs.mkdirSync(store.dataDir, { recursive: true });
    if (process.env.NODE_ENV !== 'test' && req.body?.dryRun !== true) {
      if (process.platform === 'win32') {
        const child = spawn('explorer.exe', [store.dataDir], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        });
        child.unref();
      } else if (process.platform === 'darwin') {
        const child = spawn('open', [store.dataDir], { detached: true, stdio: 'ignore' });
        child.unref();
      } else {
        const child = spawn('xdg-open', [store.dataDir], { detached: true, stdio: 'ignore' });
        child.unref();
      }
    }
    return res.json({
      ok: true,
      dataDir: store.dataDir,
      message: 'Đã mở thư mục dữ liệu data/ trên máy tính!'
    });
  }));

  // ---- Webhook Notifications (Optional Discord / Telegram) ----
  router.get('/manager/webhook', (_req, res) => {
    const cfg = webhookNotifier.getConfig();
    return res.json({
      ok: true,
      webhook: {
        ...cfg,
        notifyOnOffline: cfg.notifyOffline,
        notifyOnRecover: cfg.notifyRecover,
        notifyOnLowTotem: cfg.notifyLowTotem,
        notifyOnLowHealth: cfg.notifyLowHealth,
        notifyOnDeath: cfg.notifyDeath
      }
    });
  });

  router.post('/manager/webhook', wrapAsync(async (req, res) => {
    const body = req.body || {};
    const discordUrl = sanitizeDiscordWebhookUrl(body.discordUrl || '');
    const telegramToken = String(body.telegramToken ?? '').trim();

    const nextCfg = {
      enabled: Boolean(body.enabled),
      discordUrl,
      telegramToken,
      telegramChatId: String(body.telegramChatId || '').trim().slice(0, 64),
      notifyOffline: body.notifyOnOffline !== false && body.notifyOffline !== false,
      notifyRecover: body.notifyOnRecover !== false && body.notifyRecover !== false,
      notifyLowTotem: body.notifyOnLowTotem !== false && body.notifyLowTotem !== false,
      notifyLowHealth: body.notifyOnLowHealth !== false && body.notifyLowHealth !== false,
      notifyDeath: body.notifyOnDeath !== false && body.notifyDeath !== false,
      offlineThresholdMinutes: Math.max(1, Math.min(60, Number(body.offlineThresholdMinutes) || 5))
    };
    store.setSetting('webhook', nextCfg);
    store.flushNow();
    return res.json({ ok: true, message: 'Đã lưu cấu hình Webhook.' });
  }));

  router.post('/manager/webhook/test', wrapAsync(async (req, res) => {
    const body = req.body || {};
    const existing = webhookNotifier.getRawConfig();
    const discordUrl = sanitizeDiscordWebhookUrl(body.discordUrl !== undefined ? body.discordUrl : existing.discordUrl);
    const telegramToken = body.telegramToken !== undefined ? String(body.telegramToken ?? '').trim() : existing.telegramToken;
    const telegramChatId = String(body.telegramChatId !== undefined ? body.telegramChatId : existing.telegramChatId).trim();

    if (!discordUrl && !(telegramToken && telegramChatId)) {
      return res.status(400).json({ ok: false, error: 'Chưa nhập Discord Webhook URL hoặc Telegram Token + Chat ID.' });
    }

    const jobs = [];
    if (discordUrl) {
      jobs.push(
        webhookNotifier.fetch(discordUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            embeds: [{
              title: '🔔 KBOT Local Test',
              description: 'Thông báo thử nghiệm từ KBOT Local Edition hoạt động bình thường!',
              color: 0x38bdf8,
              timestamp: new Date().toISOString()
            }]
          }),
          signal: AbortSignal.timeout(8000)
        })
      );
    }
    if (telegramToken && telegramChatId) {
      jobs.push(
        webhookNotifier.fetch(`https://api.telegram.org/bot${encodeURIComponent(telegramToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: telegramChatId,
            text: '🔔 KBOT Local Test\nThông báo thử nghiệm từ KBOT Local Edition hoạt động bình thường!'
          }),
          signal: AbortSignal.timeout(8000)
        })
      );
    }

    const settled = await Promise.allSettled(jobs);
    const anyOk = settled.some((r) => r.status === 'fulfilled' && r.value?.ok);
    if (!anyOk) {
      return res.status(502).json({ ok: false, error: 'Không gửi được tới Discord/Telegram. Kiểm tra lại URL hoặc Token.' });
    }
    return res.json({ ok: true, message: 'Gửi thử thông báo Webhook thành công!' });
  }));

  // ---- Proxy Vault (Local & Public SOCKS5) ----
  router.get('/admin/proxies', wrapAsync(async (_req, res) => {
    const snap = await proxyVault.listSnapshot();
    return res.json({ ok: true, proxies: snap.proxies, bots: snap.bots });
  }));

  router.post('/admin/proxies/import', wrapAsync(async (req, res) => {
    const out = await proxyVault.importProxies(req.body || {});
    const total = (out.addedCount || 0) + (out.updatedCount || 0);
    if (total === 0 && out.invalidLines?.length) {
      return res.status(400).json({
        ok: false,
        error: out.invalidLines[0].error || 'Không có Proxy SOCKS5 hợp lệ.',
        invalidLines: out.invalidLines
      });
    }
    return res.json({
      ok: true,
      ...out,
      message: `Đã thêm ${out.addedCount} mới, cập nhật ${out.updatedCount} Proxy.`
    });
  }));

  router.get('/admin/proxies/export', wrapAsync(async (req, res) => {
    const rawFmt = String(req.query.format || 'colon').toLowerCase();
    const fmt = rawFmt === 'colon' ? 'colon' : 'url';
    const text = await proxyVault.exportProxiesText(fmt);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kbot-proxies-${fmt}.txt"`);
    return res.send(text);
  }));

  router.post('/admin/proxies/bulk-delete', wrapAsync(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const out = await proxyVault.deleteProxies(ids, { clearBots: req.body?.clearBots !== false });
    return res.json({ ok: true, ...out, message: `Đã xóa ${out.deletedCount} Proxy.` });
  }));

  router.post('/admin/proxies/:id/assign', wrapAsync(async (req, res) => {
    const out = await proxyVault.assignProxyToBots(
      req.params.id,
      req.body?.botIds || [],
      { mode: req.body?.mode || 'set' }
    );
    return res.json({
      ok: true,
      ...out,
      message: `Đã gán Proxy cho ${out.assignedBotIds.length} bot.`
    });
  }));

  router.post('/admin/proxies/:id/test', wrapAsync(async (req, res) => {
    const out = await proxyVault.testProxyById(req.params.id, { skipTcpProbe: Boolean(req.body?.skipTcpProbe) });
    return res.json(out);
  }));

  router.patch('/admin/proxies/:id', wrapAsync(async (req, res) => {
    const out = await proxyVault.updateProxyRecord(req.params.id, req.body || {});
    return res.json({ ok: true, ...out, message: 'Đã cập nhật thông tin Proxy.' });
  }));

  router.delete('/admin/proxies/:id', wrapAsync(async (req, res) => {
    const out = await proxyVault.deleteProxies([req.params.id], { clearBots: true });
    return res.json({ ok: true, ...out, message: 'Đã xóa Proxy.' });
  }));

  // ---- Individual Bot Control & Telemetry ----
  function resolveBotOr404(req, res) {
    const rec = fleet.find(req.params.id);
    if (!rec) {
      res.status(404).json({ ok: false, error: `Không tìm thấy Bot '${req.params.id}'.` });
      return null;
    }
    return rec;
  }

  router.patch('/manager/bot/:id', wrapAsync(async (req, res) => {
    const updated = fleet.updateBotMeta(req.params.id, req.body || {});
    return res.json({ ok: true, bot: updated, message: 'Đã cập nhật thông tin Bot.' });
  }));

  router.delete('/manager/bot/:id', wrapAsync(async (req, res) => {
    const out = await fleet.deleteBot(req.params.id);
    return res.json({ ok: true, ...out, message: 'Đã xóa Bot.' });
  }));

  router.get('/manager/bot/:id/snapshot', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json(fleet.getSnapshotPayload(rec, String(req.query.rev || '')));
  });

  router.get('/manager/bot/:id/state', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json(fleet.buildBotDto(rec, { compact: false }));
  });

  router.get('/manager/bot/:id/inventory', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const dto = fleet.buildBotDto(rec, { compact: false });
    return res.json({ ok: true, inventory: dto.inventory });
  });

  router.get('/manager/bot/:id/position-logs', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json({ ok: true, logs: rec.positionLogs || [] });
  });

  router.post('/manager/bot/:id/alias', wrapAsync(async (req, res) => {
    const updated = fleet.updateBotMeta(req.params.id, {
      label: req.body?.alias ?? req.body?.label ?? req.body?.name
    });
    return res.json({ ok: true, bot: updated, message: 'Đã cập nhật tên gợi nhớ Bot.' });
  }));

  router.post('/manager/bot/:id/tags', wrapAsync(async (req, res) => {
    const updated = fleet.updateBotMeta(req.params.id, { tags: req.body?.tags });
    return res.json({ ok: true, bot: updated, message: 'Đã cập nhật nhãn (tags) Bot.' });
  }));

  router.get('/manager/bot/:id/account', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const creds = fleet.getCredentials(rec);
    return res.json({
      ok: true,
      configured: Boolean(creds.username),
      username: creds.username,
      mcUsername: creds.username,
      hasPassword: Boolean(creds.password)
    });
  });

  router.get('/manager/bot/:id/proxy', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const dto = fleet.buildBotDto(rec, { compact: true });
    return res.json({ ok: true, proxy: dto.settings.proxy });
  });

  router.get('/manager/bot/:id/settings', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json({ ok: true, settings: fleet.getSnapshotPayload(rec).settings });
  });

  router.post('/manager/bot/:id/settings', wrapAsync(async (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const patch = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : (req.body || {});
    fleet.updateSettings(rec.id, patch);
    return res.json({
      ok: true,
      settings: fleet.getSnapshotPayload(rec).settings,
      message: 'Đã lưu cài đặt Bot.'
    });
  }));

  router.get(['/manager/bot/:id/autoChat', '/manager/bot/:id/auto-chat'], (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json({ ok: true, autoChatSchedules: [...(rec.settings.autoChatSchedules || [])] });
  });

  router.post('/manager/bot/:id/auto-chat', wrapAsync(async (req, res) => {
    const schedules = fleet.updateAutoChat(req.params.id, req.body?.autoChatSchedules || []);
    return res.json({ ok: true, autoChatSchedules: schedules, message: 'Đã lưu lịch Auto Chat.' });
  }));

  router.get(['/manager/bot/:id/botSchedules', '/manager/bot/:id/bot-schedules'], (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json({ ok: true, botSchedules: [...(rec.settings.botSchedules || [])] });
  });

  router.post('/manager/bot/:id/bot-schedules', wrapAsync(async (req, res) => {
    const schedules = fleet.updateBotSchedules(req.params.id, req.body?.botSchedules || []);
    return res.json({ ok: true, botSchedules: schedules, message: 'Đã lưu Hẹn giờ Bot.' });
  }));

  router.post('/manager/bot/:id/credentials', wrapAsync(async (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const result = await fleet.updateCredentials(rec.id, req.body || {});
    if (req.body?.autoStart !== false) {
      const st = rec.session.getStatus();
      const act = (st.connected || st.state === 'online' || st.state === 'afk') ? 'restart' : 'start';
      await fleet.runBotAction(rec.id, act, {});
    }
    return res.json({
      ok: true,
      ...result,
      message: `Đã lưu tài khoản ${result.username}${req.body?.autoStart !== false ? ' & khởi động lại Bot!' : '.'}`
    });
  }));

  router.post('/manager/bot/:id/account', wrapAsync(async (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const result = await fleet.updateCredentials(rec.id, req.body || {});
    return res.json({
      ok: true,
      ...result,
      message: `Đã lưu tài khoản ${result.username}.`
    });
  }));

  router.post('/manager/bot/:id/proxy/test', wrapAsync(async (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const p = (req.body?.proxy && typeof req.body.proxy === 'object') ? req.body.proxy : (req.body || {});
    const host = String(p.host || '').trim();
    const port = Number(p.port || 0);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      return res.status(400).json({ ok: false, error: 'Host/IP và Port Proxy không hợp lệ (1–65535).' });
    }
    const existingUrl = fleet.getProxyUrl(rec);
    const existingMeta = existingUrl ? parseProxyUrlToObject(existingUrl) : null;
    const user = String(p.username || '').trim();
    let pass = String(p.password ?? '');
    if (!pass && existingMeta && user && user === existingMeta.username && existingMeta.password) {
      pass = existingMeta.password;
    }
    const proxyUrl = buildProxyUrlFromParts({
      protocol: String(p.protocol || 'socks5').trim().toLowerCase() || 'socks5',
      host,
      port,
      username: user,
      password: pass
    });
    parseSocksProxy(proxyUrl, 'Proxy', { allowLocal: true });
    const probe = req.body?.skipTcpProbe
      ? { ok: true, latencyMs: 0, error: null }
      : await probeProxyTcpLatency(proxyUrl, 3500);
    return res.json({
      ok: Boolean(probe.ok),
      latencyMs: probe.latencyMs ?? null,
      error: probe.error || null,
      message: probe.ok
        ? `Kết nối Proxy thành công! Ping TCP: ${probe.latencyMs}ms.`
        : `Không thể kết nối tới Proxy (${probe.error}).`
    });
  }));

  router.post('/manager/bot/:id/proxy', wrapAsync(async (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const p = (req.body?.proxy && typeof req.body.proxy === 'object') ? req.body.proxy : (req.body || {});
    const host = String(p.host || '').trim();
    const port = Number(p.port || 0);
    if (p.enabled === false || !host || !port) {
      await fleet.updateBotProxy(rec.id, null);
      return res.json({ ok: true, enabled: false, message: 'Đã gỡ Proxy cho Bot.' });
    }
    const existingUrl = fleet.getProxyUrl(rec);
    const existingMeta = existingUrl ? parseProxyUrlToObject(existingUrl) : null;
    const user = String(p.username || '').trim();
    let pass = String(p.password ?? '');
    if (!pass && existingMeta && user && user === existingMeta.username && existingMeta.password) {
      pass = existingMeta.password;
    }
    const proxyUrl = buildProxyUrlFromParts({
      protocol: 'socks5',
      host,
      port,
      username: user,
      password: pass
    });
    await fleet.updateBotProxy(rec.id, proxyUrl);
    return res.json({ ok: true, enabled: true, message: `Đã áp dụng Proxy ${host}:${port} cho Bot.` });
  }));

  router.post('/manager/bot/:id/chat', wrapAsync(async (req, res) => {
    const msg = req.body?.message ?? req.body?.text;
    const result = await fleet.sendChat(req.params.id, msg);
    return res.json({ ok: true, result });
  }));

  router.post('/manager/bot/:id/send', wrapAsync(async (req, res) => {
    const msg = req.body?.text ?? req.body?.message;
    const result = await fleet.sendChat(req.params.id, msg);
    return res.json({ ok: true, result });
  }));

  router.post('/manager/bot/:id/enter-server', wrapAsync(async (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    const rawSlot = req.body?.slot;
    const fallbackSlot = Number.isInteger(rec.settings?.joinSlot) ? rec.settings.joinSlot : 24;
    const parsedRaw = (rawSlot !== undefined && rawSlot !== null && String(rawSlot).trim() !== '') ? Number(rawSlot) : NaN;
    const slot = Number.isInteger(parsedRaw) && parsedRaw >= 0 && parsedRaw <= 53 ? parsedRaw : fallbackSlot;
    if (rec.session.bot?.currentWindow) {
      const result = await fleet.clickWindow(rec.id, { slot, mouseButton: 0 });
      return res.json({ ok: true, result, message: `Đã click ô #${slot} vào Server.` });
    }
    if (rec.session.bot && typeof rec.session.navigator?.triggerServerJoin === 'function') {
      rec.session.navigator.triggerServerJoin(rec.session.bot, 'manual_ui_button', slot);
      return res.json({ ok: true, message: `Đang mở Menu & điều hướng vào cụm (Slot ${slot})...` });
    }
    const fallbackCmd = String(rec.settings?.joinCommand || '').trim() || '/menu';
    await fleet.sendChat(rec.id, fallbackCmd);
    return res.json({ ok: true, message: `Đã gửi lệnh ${fallbackCmd}.` });
  }));

  router.post('/manager/bot/:id/inventory/move', wrapAsync(async (req, res) => {
    const out = await fleet.handleInventory(req.params.id, { action: 'move', ...(req.body || {}) });
    if (out && out.ok === false && out.status) return res.status(out.status).json(out);
    return res.json({ ...out, message: 'Đã di chuyển vật phẩm.' });
  }));

  router.post('/manager/bot/:id/inventory/equip', wrapAsync(async (req, res) => {
    const out = await fleet.handleInventory(req.params.id, { action: 'equip', ...(req.body || {}) });
    if (out && out.ok === false && out.status) return res.status(out.status).json(out);
    return res.json({ ...out, message: 'Đã trang bị vật phẩm.' });
  }));

  router.post('/manager/bot/:id/inventory/unequip', wrapAsync(async (req, res) => {
    const out = await fleet.handleInventory(req.params.id, { action: 'unequip', ...(req.body || {}) });
    if (out && out.ok === false && out.status) return res.status(out.status).json(out);
    return res.json({ ...out, message: 'Đã tháo trang bị.' });
  }));

  router.post('/manager/bot/:id/inventory/drop', wrapAsync(async (req, res) => {
    const out = await fleet.handleInventory(req.params.id, { action: 'drop', all: true, ...(req.body || {}) });
    if (out && out.ok === false && out.status) return res.status(out.status).json(out);
    return res.json({ ...out, message: 'Đã vứt vật phẩm.' });
  }));

  router.post('/manager/bot/:id/inventory/select', wrapAsync(async (req, res) => {
    const out = await fleet.handleInventory(req.params.id, { action: 'select', ...(req.body || {}) });
    return res.json(out);
  }));

  router.post('/manager/bot/:id/window/click', wrapAsync(async (req, res) => {
    const out = await fleet.clickWindow(req.params.id, req.body || {});
    if (out && out.ok === false) return res.status(409).json(out);
    return res.json(out);
  }));

  router.post('/manager/bot/:id/window/close', wrapAsync(async (req, res) => {
    const out = await fleet.closeWindow(req.params.id);
    return res.json({ ...out, message: 'Đã đóng cửa sổ GUI.' });
  }));

  router.get('/manager/bot/:id/logs', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json({ ok: true, logs: rec.eventLogs || [], revision: rec.logRev || 0 });
  });

  router.get('/manager/bot/:id/chat-logs', (req, res) => {
    const rec = resolveBotOr404(req, res);
    if (!rec) return;
    return res.json({ ok: true, logs: rec.chatLogs || [], revision: rec.chatLogRev || 0 });
  });

  router.post('/manager/bot/:id/logs/clear', wrapAsync(async (req, res) => {
    fleet.clearLogs(req.params.id, 'event');
    return res.json({ ok: true, message: 'Đã xóa Event Log.' });
  }));

  router.post('/manager/bot/:id/chat-logs/clear', wrapAsync(async (req, res) => {
    fleet.clearLogs(req.params.id, 'chat');
    return res.json({ ok: true, message: 'Đã xóa Chat Log.' });
  }));

  router.post('/manager/bot/:id/reset-customer', wrapAsync(async (req, res) => {
    const bot = await fleet.resetBot(req.params.id);
    return res.json({ ok: true, bot, message: 'Đã xóa sạch dữ liệu Bot.' });
  }));

  router.post('/manager/bot/:id/:action', wrapAsync(async (req, res) => {
    const action = String(req.params.action || '').trim().toLowerCase();
    const allowed = new Set([
      'start',
      'stop',
      'restart',
      'reconnect',
      'respawn',
      'look',
      'toss',
      'inventory',
      'status',
      'reset',
      'set-afk-mode'
    ]);
    if (!allowed.has(action)) {
      return res.status(404).json({ ok: false, error: `Lệnh '${action}' không tồn tại.` });
    }
    const result = await fleet.runBotAction(req.params.id, action, req.body || {});
    if (result && result.ok === false && result.status) {
      return res.status(result.status).json(result);
    }
    return res.json({
      ok: true,
      result,
      message: `Đã thực thi lệnh '${action}' thành công.`
    });
  }));

  if (logger?.info) {
    logger.info('local_api_router_initialized', {});
  }
  return router;
}

module.exports = { createLocalApiRouter };
