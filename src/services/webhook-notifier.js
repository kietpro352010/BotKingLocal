'use strict';

function sanitizeDiscordWebhookUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    throw new Error('Webhook URL không hợp lệ.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Webhook URL phải dùng giao thức http:// hoặc https://.');
  }
  return s;
}

class WebhookNotifier {
  constructor({ store, logger, fetchImpl = global.fetch } = {}) {
    this.store = store;
    this.logger = logger;
    this.fetch = fetchImpl;
    this.lastSentByKey = new Map();
    this.offlineSince = new Map();
  }

  getRawConfig() {
    const saved = this.store?.getSetting?.('webhook', {}) || {};
    return {
      enabled: Boolean(saved.enabled),
      discordUrl: String(saved.discordUrl || ''),
      telegramToken: String(saved.telegramToken || ''),
      telegramChatId: String(saved.telegramChatId || ''),
      notifyOffline: saved.notifyOffline !== false,
      notifyRecover: saved.notifyRecover !== false,
      notifyLowTotem: saved.notifyLowTotem !== false,
      notifyLowHealth: saved.notifyLowHealth !== false,
      notifyDeath: saved.notifyDeath !== false,
      offlineThresholdMinutes: Math.max(1, Math.min(60, Number(saved.offlineThresholdMinutes) || 5))
    };
  }

  getConfig() {
    const cfg = this.getRawConfig();
    return {
      enabled: cfg.enabled,
      discordUrl: cfg.discordUrl,
      hasTelegramToken: Boolean(cfg.telegramToken),
      telegramToken: cfg.telegramToken,
      telegramChatId: cfg.telegramChatId,
      notifyOffline: cfg.notifyOffline,
      notifyRecover: cfg.notifyRecover,
      notifyLowTotem: cfg.notifyLowTotem,
      notifyLowHealth: cfg.notifyLowHealth,
      notifyDeath: cfg.notifyDeath,
      offlineThresholdMinutes: cfg.offlineThresholdMinutes
    };
  }

  getMaskedConfig() {
    return this.getConfig();
  }

  async dispatch(title, description, color = 0x38bdf8) {
    const cfg = this.getRawConfig();
    if (!cfg.enabled || typeof this.fetch !== 'function') return { sent: false };
    const jobs = [];
    if (cfg.discordUrl) {
      jobs.push(
        this.fetch(cfg.discordUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            embeds: [{
              title: String(title || 'KBOT Local Alert').slice(0, 200),
              description: String(description || '').slice(0, 1500),
              color,
              timestamp: new Date().toISOString()
            }]
          }),
          signal: AbortSignal.timeout(8000)
        })
      );
    }
    if (cfg.telegramToken && cfg.telegramChatId) {
      jobs.push(
        this.fetch(`https://api.telegram.org/bot${encodeURIComponent(cfg.telegramToken)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cfg.telegramChatId,
            text: `${title}\n${description}`
          }),
          signal: AbortSignal.timeout(8000)
        })
      );
    }
    if (!jobs.length) return { sent: false };
    const settled = await Promise.allSettled(jobs);
    const anyOk = settled.some((r) => r.status === 'fulfilled' && r.value?.ok);
    return { sent: anyOk };
  }

  _canSend(dedupeKey, cooldownMs = 5 * 60 * 1000) {
    const now = Date.now();
    const prev = this.lastSentByKey.get(dedupeKey) || 0;
    if (now - prev < cooldownMs) return false;
    this.lastSentByKey.set(dedupeKey, now);
    if (this.lastSentByKey.size > 500) {
      const oldest = this.lastSentByKey.keys().next().value;
      if (oldest !== undefined) this.lastSentByKey.delete(oldest);
    }
    return true;
  }

  async onBotStatus(botRec, status) {
    const cfg = this.getRawConfig();
    if (!cfg.enabled) return;
    const id = botRec.id;
    const label = botRec.alias || botRec.name || `Bot #${botRec.botNumber}`;
    const online = status?.state === 'online' || status?.state === 'afk' || Boolean(status?.connected);

    if (online) {
      if (this.offlineSince.has(id)) {
        const startedOffline = this.offlineSince.get(id);
        this.offlineSince.delete(id);
        if (cfg.notifyRecover && (Date.now() - startedOffline) >= cfg.offlineThresholdMinutes * 60000) {
          if (this._canSend(`recover:${id}`, 60000)) {
            await this.dispatch(`✅ ${label} đã trực tuyến lại`, `Nhân vật **${status.username || '?'}** đã kết nối ổn định.`, 0x22c55e).catch(() => {});
          }
        }
      }
      if (cfg.notifyLowTotem && typeof status.totemCount === 'number' && status.totemCount <= 1) {
        if (this._canSend(`low_totem:${id}`, 10 * 60000)) {
          await this.dispatch(`🪙 ${label} sắp hết Totem`, `Chỉ còn **${status.totemCount}** Totem trong túi đồ.`, 0xf59e0b).catch(() => {});
        }
      }
      if (cfg.notifyLowHealth && typeof status.health === 'number' && status.health > 0 && status.health <= 10) {
        if (this._canSend(`low_hp:${id}`, 3 * 60000)) {
          await this.dispatch(`🩸 ${label} máu thấp (${status.health}/20 HP)`, `Nhân vật **${status.username || '?'}** đang mất máu.`, 0xef4444).catch(() => {});
        }
      }
    } else if (!status?.manuallyStopped) {
      if (!this.offlineSince.has(id)) {
        this.offlineSince.set(id, Date.now());
      } else if (cfg.notifyOffline) {
        const elapsedMin = (Date.now() - this.offlineSince.get(id)) / 60000;
        if (elapsedMin >= cfg.offlineThresholdMinutes && this._canSend(`offline:${id}`, 15 * 60000)) {
          await this.dispatch(
            `🚨 ${label} đang Offline (${Math.floor(elapsedMin)} phút)`,
            `Trạng thái: **${status.state || 'offline'}**${status.lastKickReason ? ` — ${status.lastKickReason}` : ''}`,
            0xef4444
          ).catch(() => {});
        }
      }
    } else {
      this.offlineSince.delete(id);
    }
  }

  async onBotEvent(botRec, ev) {
    const cfg = this.getRawConfig();
    if (!cfg.enabled) return;
    const evType = String(ev?.type || '').toLowerCase();
    const label = botRec.alias || botRec.name || `Bot #${botRec.botNumber}`;

    if (cfg.notifyDeath && (evType === 'bot_death' || evType === 'death')) {
      if (this._canSend(`death:${botRec.id}`, 60000)) {
        await this.dispatch(`💀 ${label} vừa tử vong`, String(ev.message || 'Bot đã chết trong game.'), 0xef4444).catch(() => {});
      }
      return;
    }

    if (cfg.notifyOffline && (evType === 'banned' || evType === 'ip_limited')) {
      if (this._canSend(`restrict:${botRec.id}:${evType}`, 5 * 60000)) {
        const title = evType === 'ip_limited'
          ? `🌐 ${label} bị giới hạn IP trên Server`
          : `⛔ ${label} bị khóa tài khoản (Ban)`;
        await this.dispatch(title, String(ev.message || 'Server từ chối kết nối.'), 0xdc2626).catch(() => {});
      }
    }
  }
}

module.exports = { WebhookNotifier, sanitizeDiscordWebhookUrl };
