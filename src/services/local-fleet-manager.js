'use strict';

const os = require('node:os');
const crypto = require('node:crypto');
const { MinecraftSession, createEmptyInventorySnapshot } = (() => {
  const mod = require('../game/minecraft-session');
  return {
    MinecraftSession: mod.MinecraftSession,
    createEmptyInventorySnapshot: () => ({
      items: [],
      slots: {},
      armor: {},
      offhand: null,
      totemCount: 0,
      goldenAppleCount: 0,
      foodCount: 0,
      revision: 0
    })
  };
})();
const WorkerRuntime = require('./worker-runtime');
const { parseSocksProxy } = require('../config/proxy');
const { parseFlexibleProxyLine, parseProxyUrlToObject } = require('./proxy-vault');

const MAX_EVENT_LOGS = 150;
const MAX_CHAT_LOGS = 150;
const MAX_POS_LOGS = 40;
const MAX_BATCH_CREATE = 500;
const EVENT_COALESCE_WINDOW_MS = 45000;
const REAL_BOT_START_STAGGER_MS = 350;
const VALID_ACTIONS = new Set([
  'start',
  'stop',
  'restart',
  'reconnect',
  'respawn',
  'reset',
  'status',
  'look',
  'toss',
  'inventory',
  'set-afk-mode'
]);
const COALESCED_EVENT_TYPES = new Set([
  'connection_error',
  'connecting',
  'window_open',
  'window_close',
  'window_click'
]);
const VALID_BOT_SCHEDULE_ACTIONS = new Set(['start', 'stop', 'restart', 'reconnect', 'command', 'chat']);

function normalizeId(raw) {
  return String(raw || '').trim().toLowerCase();
}

function normalizeJoinSlot(raw, fallback = 24) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 53) return fallback;
  return n;
}

function normalizeHhmm(raw) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw || '').trim());
  if (!m) return '';
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function sanitizeAutoChatSchedules(rawList = []) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const s of rawList.slice(0, 50)) {
    if (!s || typeof s !== 'object') continue;
    const mode = s.mode === 'fixed' ? 'fixed' : 'interval';
    const messages = Array.isArray(s.messages)
      ? s.messages.map((m) => String(m || '').trim().slice(0, 256)).filter(Boolean).slice(0, 20)
      : [];
    if (!messages.length) continue;
    const delaySec = Math.max(1, Math.min(60, Number(s.messageDelaySeconds) || 2));
    if (mode === 'fixed') {
      const times = [...new Set((Array.isArray(s.times) ? s.times : []).map(normalizeHhmm).filter(Boolean))].slice(0, 24);
      if (!times.length) continue;
      out.push({
        id: String(s.id || `ac_${out.length + 1}`).slice(0, 64),
        enabled: s.enabled !== false,
        mode: 'fixed',
        times,
        messages,
        messageDelaySeconds: delaySec
      });
    } else {
      out.push({
        id: String(s.id || `ac_${out.length + 1}`).slice(0, 64),
        enabled: s.enabled !== false,
        mode: 'interval',
        intervalSeconds: Math.max(5, Math.min(86400, Number(s.intervalSeconds) || 3600)),
        messages,
        messageDelaySeconds: delaySec
      });
    }
  }
  return out;
}

function sanitizeBotSchedules(rawList = []) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  for (const s of rawList.slice(0, 50)) {
    if (!s || typeof s !== 'object') continue;
    if (Array.isArray(s.items)) {
      const mode = s.mode === 'cycle' ? 'cycle' : 'fixed';
      const items = [];
      for (const item of s.items.slice(0, 24)) {
        if (!item || typeof item !== 'object') continue;
        const act = String(item.action || 'start').trim().toLowerCase();
        if (!VALID_BOT_SCHEDULE_ACTIONS.has(act)) continue;
        const cmd = (act === 'command' || act === 'chat')
          ? String(item.command || item.message || '').trim().slice(0, 256)
          : '';
        if ((act === 'command' || act === 'chat') && !cmd) continue;
        if (mode === 'cycle') {
          items.push({
            id: String(item.id || `bsi_${items.length + 1}`).slice(0, 64),
            action: act,
            afterMinutes: Math.max(1, Math.min(10080, Number(item.afterMinutes) || 120)),
            ...(cmd ? { command: cmd } : {})
          });
        } else {
          const t = normalizeHhmm(item.time);
          if (!t) continue;
          items.push({
            id: String(item.id || `bsi_${items.length + 1}`).slice(0, 64),
            action: act,
            time: t,
            ...(cmd ? { command: cmd } : {})
          });
        }
      }
      if (!items.length) continue;
      out.push({
        id: String(s.id || `bs_${out.length + 1}`).slice(0, 64),
        enabled: s.enabled !== false,
        mode,
        disableJitter: Boolean(s.disableJitter),
        items
      });
    } else if (s.time) {
      const t = normalizeHhmm(s.time);
      const act = String(s.action || 'start').trim().toLowerCase();
      if (!t || !VALID_BOT_SCHEDULE_ACTIONS.has(act)) continue;
      const cmd = (act === 'command' || act === 'chat')
        ? String(s.command || s.message || '').trim().slice(0, 256)
        : '';
      if ((act === 'command' || act === 'chat') && !cmd) continue;
      const days = Array.isArray(s.days)
        ? [...new Set(s.days.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))]
        : [0, 1, 2, 3, 4, 5, 6];
      out.push({
        id: String(s.id || `bs_${out.length + 1}`).slice(0, 64),
        enabled: s.enabled !== false,
        time: t,
        action: act,
        days: days.length ? days : [0, 1, 2, 3, 4, 5, 6],
        disableJitter: Boolean(s.disableJitter),
        ...(cmd ? { command: cmd } : {})
      });
    }
  }
  return out;
}

function normalizeTags(rawTags) {
  const arr = Array.isArray(rawTags)
    ? rawTags
    : String(rawTags || '').split(/[\s,]+/);
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const clean = String(item || '').trim().replace(/^#/, '').slice(0, 24);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 10) break;
  }
  return out;
}

function parseAccountImportLine(rawLine) {
  const trimmed = String(rawLine || '').trim();
  if (!trimmed || /^(?:#|\/\/|;)/.test(trimmed)) return null;

  let proxyUrl = '';
  let mainPart = trimmed;

  if (mainPart.includes('|')) {
    const pipeParts = mainPart.split('|').map((p) => p.trim());
    const lastPart = pipeParts[pipeParts.length - 1] || '';
    if (pipeParts.length >= 3 && /:\d{1,5}(?::|$)/.test(lastPart)) {
      const parsedProxy = parseFlexibleProxyLine(lastPart);
      if (!parsedProxy.skip) proxyUrl = parsedProxy.proxyUrl;
      mainPart = pipeParts.slice(0, -1).join(':');
    } else if (pipeParts.length >= 2 && pipeParts.length <= 3) {
      mainPart = pipeParts.join(':');
    }
  }

  const colonParts = mainPart.includes(':')
    ? mainPart.split(':')
    : mainPart.split(/\s+/);

  if (colonParts.length >= 4 && /^\d{1,5}$/.test(String(colonParts[3] || '').trim())) {
    const proxySpec = colonParts.slice(2).join(':');
    const parsedProxy = parseFlexibleProxyLine(proxySpec);
    if (!parsedProxy.skip) proxyUrl = parsedProxy.proxyUrl;
    return {
      username: String(colonParts[0] || '').trim().slice(0, 64),
      password: String(colonParts[1] ?? '').slice(0, 380),
      proxyUrl
    };
  }

  const username = String(colonParts[0] || '').trim().slice(0, 64);
  if (!username) return null;
  const password = colonParts.length >= 2 ? String(colonParts.slice(1).join(':') || '').slice(0, 380) : '';
  return { username, password, proxyUrl };
}

class LocalFleetManager {
  constructor({ store, webhookNotifier = null, config = {}, logger } = {}) {
    this.store = store;
    this.webhookNotifier = webhookNotifier;
    this.config = config || {};
    this.logger = logger;
    this.bots = new Map();
    this.globalStateRev = 1;
    this.pulseSubscribers = new Set();
    this._pulseId = 0;
    this._sampleTimer = null;
    this._historyTimer = null;
    this._lastCpuUsage = process.cpuUsage();
    this._lastCpuSampleAt = Date.now();
    this._lastProcessCpuPercent = 0;
    this._historyTickCount = 0;
  }

  getAutoResumeOnStartup() {
    return this.store.getSetting('autoResumeOnStartup', true) !== false;
  }

  setAutoResumeOnStartup(enabled) {
    const next = Boolean(enabled);
    this.store.setSetting('autoResumeOnStartup', next);
    this.store.flushNow();
    this._emitPulse('*', 'settings');
    return next;
  }

  _startBotsStaggered(records = [], action = 'start') {
    const list = Array.isArray(records) ? records : [];
    if (!list.length) return Promise.resolve([]);
    // Skip artificial stagger during fast unit tests that supply a mock factory
    if (this.config.createBot) {
      return Promise.allSettled(list.map((rec) => this.runBotAction(rec.id, action, {})));
    }
    return Promise.allSettled(list.map((rec, i) => {
      if (i === 0) return this.runBotAction(rec.id, action, {});
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          this.runBotAction(rec.id, action, {}).then(resolve, reject);
        }, i * REAL_BOT_START_STAGGER_MS);
        t.unref?.();
      });
    }));
  }

  initialize() {
    const st = this.store.getState();
    const order = Array.isArray(st.botOrder) ? st.botOrder : Object.keys(st.bots || {});
    for (const rawId of order) {
      const saved = st.bots[rawId];
      if (!saved) continue;
      this._hydrateBotRecord(saved);
    }
    this._startBackgroundTimers();

    const shouldAutoResume = this.config.autoResumeOnStartup !== undefined
      ? Boolean(this.config.autoResumeOnStartup)
      : this.getAutoResumeOnStartup();
    if (shouldAutoResume) {
      const toResume = this.listRaw().filter((rec) => rec.desiredRunning && Boolean(this.getCredentials(rec).username));
      if (toResume.length > 0) {
        setImmediate(() => {
          void this._startBotsStaggered(toResume, 'start').catch(() => {});
        });
      }
    }
  }

  _startBackgroundTimers() {
    if (!this._sampleTimer) {
      this._sampleTimer = setInterval(() => {
        const mem = process.memoryUsage();
        const totalRssMb = Math.round(mem.rss / (1024 * 1024));
        const totalHeapMb = Math.round(mem.heapUsed / (1024 * 1024));
        const now = Date.now();
        const elapsedUs = Math.max(1000, (now - this._lastCpuSampleAt) * 1000);
        const cpuDelta = process.cpuUsage(this._lastCpuUsage);
        this._lastCpuUsage = process.cpuUsage();
        this._lastCpuSampleAt = now;
        const coreCount = Math.max(1, os.cpus?.()?.length || 1);
        const procCpuPct = Math.min(100, Math.round((((cpuDelta.user + cpuDelta.system) / elapsedUs) * 100 / coreCount) * 10) / 10);
        this._lastProcessCpuPercent = Number.isFinite(procCpuPct) ? procCpuPct : 0;

        const running = [];
        for (const rec of this.bots.values()) {
          if (!rec.session.manualStop && rec.session.state !== 'stopped') {
            running.push(rec);
          }
        }
        const divisor = Math.max(1, running.length);
        const perBotRssMb = Math.max(1, Math.round(totalRssMb / divisor));
        const perBotHeapMb = Math.max(1, Math.round(totalHeapMb / divisor));
        for (const rec of this.bots.values()) {
          try { rec.session.sampleNetworkMetrics(); } catch (_) {}
          if (!rec.session.manualStop && rec.session.state !== 'stopped') {
            rec.session.updateResourceMetrics({
              cpuPercent: this._lastProcessCpuPercent,
              rssMb: perBotRssMb,
              heapUsedMb: perBotHeapMb
            });
          } else {
            rec.session.updateResourceMetrics({ cpuPercent: 0, rssMb: 0, heapUsedMb: 0 });
          }
        }
      }, 3000);
      this._sampleTimer.unref?.();
    }

    if (!this._historyTimer) {
      this._historyTimer = setInterval(() => {
        this._historyTickCount += 1;
        const shouldPrune = (this._historyTickCount % 3) === 0;
        for (const rec of this.bots.values()) {
          if (rec.session.manualStop || rec.session.state === 'stopped') continue;
          const st = rec.session.getStatus();
          if (typeof st.pingMs === 'number') {
            rec.pingHistory.push(st.pingMs);
            if (rec.pingHistory.length > 20) rec.pingHistory.shift();
          }
          if (typeof st.rssMb === 'number' && st.rssMb > 0) {
            rec.ramHistory.push(st.rssMb);
            if (rec.ramHistory.length > 20) rec.ramHistory.shift();
          }
          if (shouldPrune && rec.settings.ecoMode !== false && typeof rec.session.pruneMemory === 'function') {
            try { rec.session.pruneMemory(); } catch (_) {}
          }
        }
      }, 15000);
      this._historyTimer.unref?.();
    }
  }

  _buildSessionConfig(saved) {
    const rawHost = String(saved.settings?.serverHost || saved.serverHost || '').trim();
    let hosts = Array.isArray(this.config.mcHosts) && this.config.mcHosts.length
      ? [...this.config.mcHosts]
      : ['kingmc.vn', 'sgp.kingmc.vn'];
    let port = Number(saved.settings?.serverPort || this.config.mcPort || 25565) || 25565;
    if (rawHost) {
      const m = /^([^:\s]+):(\d{1,5})$/.exec(rawHost);
      if (m) {
        hosts = [m[1].toLowerCase()];
        const p = Number(m[2]);
        if (Number.isInteger(p) && p >= 1 && p <= 65535) port = p;
      } else {
        const list = rawHost.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
        if (list.length) hosts = list;
      }
    }

    const savedUser = String(saved.settings?.username || '').trim();
    const savedPass = String(saved.settings?.password ?? '');

    let proxyObj = null;
    const savedProxyUrl = String(saved.settings?.proxyUrl || '').trim();
    if (savedProxyUrl) {
      try {
        proxyObj = parseSocksProxy(savedProxyUrl, 'Proxy', { allowLocal: true });
      } catch (_) {}
    }

    return {
      workerId: saved.id,
      transport: 'local-direct',
      connectTimeoutMs: this.config.connectTimeoutMs || 40000,
      commandTimeoutMs: this.config.commandTimeoutMs || 20000,
      lifecycleTimeoutMs: this.config.lifecycleTimeoutMs || 90000,
      joinCommand: String(saved.settings?.joinCommand ?? this.config.joinCommand ?? '').trim(),
      joinDelayMs: Number(this.config.joinDelayMs) || 4000,
      joinSlot: normalizeJoinSlot(saved.settings?.joinSlot ?? this.config.joinSlot, 24),
      authEnabled: true,
      autoStart: false,
      maintenancePauseEnabled: saved.settings?.maintenancePauseEnabled !== false,
      getBotCount: () => this.bots.size,
      createBot: this.config.createBot,
      mc: {
        hosts,
        port,
        version: String(saved.settings?.mcVersion || this.config.mcVersion || '1.20.1'),
        viewDistance: String(this.config.viewDistance || 'tiny'),
        authType: 'offline',
        username: savedUser,
        password: savedPass,
        proxy: proxyObj
      },
      afk: {
        mode: 'still',
        minMs: 25000,
        maxMs: 45000
      }
    };
  }

  _hydrateBotRecord(saved) {
    const cfg = this._buildSessionConfig(saved);
    const session = new MinecraftSession(cfg, this.logger?.child?.({ botId: saved.id }) || this.logger);
    const joinSlot = normalizeJoinSlot(saved.settings?.joinSlot, 24);
    const joinCommand = String(saved.settings?.joinCommand || '').trim().slice(0, 120);
    const autoChatSchedules = sanitizeAutoChatSchedules(saved.settings?.autoChatSchedules || []);
    const botSchedules = sanitizeBotSchedules(saved.settings?.botSchedules || []);

    session.applyManagerSettings({
      ecoMode: saved.settings?.ecoMode !== false,
      autoTotem: saved.settings?.autoTotem !== false,
      antiHungry: saved.settings?.antiHungry !== false,
      autoReconnect: saved.settings?.autoReconnect !== false,
      antiAfkKick: saved.settings?.antiAfkKick !== false,
      maintenancePauseEnabled: saved.settings?.maintenancePauseEnabled !== false,
      spawnCommands: String(saved.settings?.spawnCommands || ''),
      joinSlot,
      joinCommand,
      autoChatSchedules,
      botSchedules
    });
    const runtime = new WorkerRuntime(session, cfg, this.logger, {
      refreshManagerConfig: async () => {}
    });

    const rec = {
      id: saved.id,
      workerId: saved.id,
      botNumber: Number(saved.botNumber || 1),
      name: String(saved.name || `Bot #${saved.id}`),
      alias: String(saved.alias || saved.name || `Bot #${saved.id}`),
      tags: Array.isArray(saved.tags) ? [...saved.tags] : [],
      desiredRunning: Boolean(saved.desiredRunning),
      settings: {
        ecoMode: saved.settings?.ecoMode !== false,
        autoTotem: saved.settings?.autoTotem !== false,
        antiHungry: saved.settings?.antiHungry !== false,
        autoReconnect: saved.settings?.autoReconnect !== false,
        antiAfkKick: saved.settings?.antiAfkKick !== false,
        maintenancePauseEnabled: saved.settings?.maintenancePauseEnabled !== false,
        spawnCommands: String(saved.settings?.spawnCommands || ''),
        joinSlot,
        joinCommand,
        serverHost: String(saved.settings?.serverHost || ''),
        serverPort: saved.settings?.serverPort || 25565,
        mcVersion: String(saved.settings?.mcVersion || '1.20.1'),
        autoChatSchedules,
        botSchedules,
        username: String(saved.settings?.username || '').trim(),
        password: String(saved.settings?.password ?? ''),
        proxyUrl: String(saved.settings?.proxyUrl || '').trim()
      },
      session,
      runtime,
      eventLogs: [],
      chatLogs: [],
      positionLogs: [],
      pingHistory: [],
      ramHistory: [],
      coalescedEvents: new Map(),
      lastPosKey: '',
      lastPos: null,
      lastDimension: '',
      stateRev: 1,
      logRev: 1,
      chatLogRev: 1,
      lastUpdatedAt: new Date().toISOString(),
      createdAt: saved.createdAt || new Date().toISOString()
    };

    this._wireBotEvents(rec);
    this.bots.set(rec.id, rec);
    return rec;
  }

  _wireBotEvents(rec) {
    rec.session.on('state', (status) => {
      rec.stateRev += 1;
      rec.lastUpdatedAt = new Date().toISOString();
      if (status?.position && Number.isFinite(Number(status.position.x)) && Number.isFinite(Number(status.position.z))) {
        const pos = {
          x: Math.round(Number(status.position.x)),
          y: Math.round(Number(status.position.y || 0)),
          z: Math.round(Number(status.position.z))
        };
        const dim = String(status.dimension || 'unknown');
        const dist = rec.lastPos
          ? Math.hypot(pos.x - rec.lastPos.x, pos.y - rec.lastPos.y, pos.z - rec.lastPos.z)
          : Infinity;
        if (rec.lastDimension !== dim || dist >= 5) {
          rec.positionLogs.unshift({
            id: `pos_${Date.now()}_${rec.positionLogs.length}`,
            changedAt: rec.lastUpdatedAt,
            fromPosition: rec.lastPos,
            toPosition: pos,
            fromDimension: rec.lastDimension || null,
            toDimension: dim,
            locationState: String(status.locationState || status.state || 'Unknown'),
            reason: rec.lastDimension && rec.lastDimension !== dim ? 'DIMENSION' : 'MOVE'
          });
          if (rec.positionLogs.length > MAX_POS_LOGS) rec.positionLogs.pop();
          rec.lastPos = pos;
          rec.lastDimension = dim;
        }
      }
      this._emitPulse(rec.id, 'state');
      if (this.webhookNotifier) {
        void this.webhookNotifier.onBotStatus(rec, status).catch(() => {});
      }
    });

    rec.session.on('event', (ev) => {
      const occurredAt = ev?.occurredAt || new Date().toISOString();
      const safeEv = {
        type: String(ev?.type || 'system'),
        level: String(ev?.level || (String(ev?.type || '').includes('error') ? 'error' : 'info')),
        message: String(ev?.message || ''),
        occurredAt,
        ...(ev?.source ? { source: ev.source } : {}),
        ...(ev?.username ? { username: ev.username } : {})
      };
      const isChat = safeEv.type === 'chat' || safeEv.type === 'whisper';
      if (isChat) {
        rec.chatLogs.push(safeEv);
        if (rec.chatLogs.length > MAX_CHAT_LOGS) rec.chatLogs.shift();
        rec.chatLogRev += 1;
      } else {
        if (safeEv.type === 'stopped' && ev?.reason === 'scheduled_stop' && rec.desiredRunning) {
          rec.desiredRunning = false;
          this._persistBotRecord(rec);
        } else if (safeEv.type === 'online' && !rec.desiredRunning && !rec.session.manualStop) {
          rec.desiredRunning = true;
          this._persistBotRecord(rec);
        }

        let coalesced = false;
        if (COALESCED_EVENT_TYPES.has(safeEv.type) && rec.eventLogs.length > 0) {
          const coalesceKey = `${safeEv.type}:${safeEv.source || ''}:${safeEv.message.slice(0, 80)}`;
          const nowMs = Date.now();
          const prevMeta = rec.coalescedEvents.get(coalesceKey);
          if (prevMeta && (nowMs - prevMeta.at) < EVENT_COALESCE_WINDOW_MS) {
            const idx = rec.eventLogs.lastIndexOf(prevMeta.entry);
            if (idx !== -1) {
              prevMeta.entry.occurredAt = occurredAt;
              prevMeta.entry.repeatCount = (Number(prevMeta.entry.repeatCount) || 1) + 1;
              prevMeta.at = nowMs;
              coalesced = true;
            }
          }
          if (!coalesced) {
            rec.coalescedEvents.set(coalesceKey, { at: nowMs, entry: safeEv });
            if (rec.coalescedEvents.size > 60) {
              const oldest = rec.coalescedEvents.keys().next().value;
              if (oldest !== undefined) rec.coalescedEvents.delete(oldest);
            }
          }
        }

        if (!coalesced) {
          rec.eventLogs.push(safeEv);
          if (rec.eventLogs.length > MAX_EVENT_LOGS) rec.eventLogs.shift();
        }
        rec.logRev += 1;
      }
      rec.stateRev += 1;
      rec.lastUpdatedAt = occurredAt;
      this._emitPulse(rec.id, isChat ? 'chat' : 'event');
      if (this.webhookNotifier) {
        void this.webhookNotifier.onBotEvent(rec, safeEv).catch(() => {});
      }
    });
  }

  _persistBotRecord(rec) {
    const st = this.store.getState();
    st.bots[rec.id] = {
      id: rec.id,
      botNumber: rec.botNumber,
      name: rec.name,
      alias: rec.alias,
      tags: [...rec.tags],
      desiredRunning: Boolean(rec.desiredRunning),
      settings: { ...rec.settings },
      createdAt: rec.createdAt
    };
    if (!st.botOrder.includes(rec.id)) {
      st.botOrder.push(rec.id);
    }
    this.store.scheduleSave();
  }

  _emitPulse(workerId = '*', reason = 'update') {
    this.globalStateRev += 1;
    this._pulseId += 1;
    const payload = {
      id: this._pulseId,
      rev: this.globalStateRev,
      workerId,
      workerIds: workerId === '*' ? [] : [String(workerId)],
      reason,
      at: Date.now()
    };
    for (const cb of this.pulseSubscribers) {
      try { cb(payload); } catch (_) {}
    }
  }

  subscribePulse(cb) {
    this.pulseSubscribers.add(cb);
    return () => this.pulseSubscribers.delete(cb);
  }

  listRaw() {
    const st = this.store.getState();
    const orderIdx = new Map((st.botOrder || []).map((id, i) => [String(id), i]));
    return [...this.bots.values()].sort((a, b) => {
      const ia = orderIdx.has(a.id) ? orderIdx.get(a.id) : Number.MAX_SAFE_INTEGER;
      const ib = orderIdx.has(b.id) ? orderIdx.get(b.id) : Number.MAX_SAFE_INTEGER;
      return ia - ib || a.botNumber - b.botNumber;
    });
  }

  find(botId) {
    const clean = normalizeId(botId);
    if (!clean) return null;
    if (this.bots.has(clean)) return this.bots.get(clean);
    for (const rec of this.bots.values()) {
      if (String(rec.botNumber) === String(botId).trim()) return rec;
    }
    return null;
  }

  getCredentials(rec) {
    const u = String(rec?.settings?.username || rec?.session?.username || '').trim();
    const p = rec?.settings?.password !== undefined
      ? String(rec.settings.password ?? '')
      : String(rec?.session?.password ?? '');
    return { username: u, password: p };
  }

  getProxyUrl(rec) {
    return String(rec?.settings?.proxyUrl || '').trim();
  }

  buildBotDto(rec, { compact = false } = {}) {
    const status = rec.session.getStatus();
    const creds = this.getCredentials(rec);
    const proxyUrl = this.getProxyUrl(rec);
    const proxyMeta = proxyUrl ? parseProxyUrlToObject(proxyUrl) : null;
    const isOnline = status.state === 'online' || status.state === 'afk' || Boolean(status.connected);
    const isDisconnectedInv = !isOnline && !['authenticating', 'entering'].includes(status.state);
    const invSnap = isDisconnectedInv ? createEmptyInventorySnapshot() : (status.inventory || createEmptyInventorySnapshot());
    const connIp = (proxyMeta?.host && proxyMeta?.port)
      ? `${proxyMeta.host}:${proxyMeta.port}`
      : (proxyMeta?.host || status.ip || status.hostIp || 'Direct (Local PC)');
    const ramTotalMb = Math.max(512, Math.round(os.totalmem() / (1024 * 1024)));
    const ramUsedMb = Math.max(0, ramTotalMb - Math.round(os.freemem() / (1024 * 1024)));
    const hostRamPercent = Math.min(100, Math.round((ramUsedMb / ramTotalMb) * 100));
    const rssMb = Number(status.rssMb || 0);

    const proxyDto = (proxyUrl && proxyMeta)
      ? {
          enabled: true,
          host: proxyMeta.host || '',
          port: Number(proxyMeta.port || 0),
          username: proxyMeta.username || '',
          password: proxyMeta.password || '',
          hasPassword: Boolean(proxyMeta.password)
        }
      : { enabled: false, host: '', port: 0, username: '', password: '', hasPassword: false };

    return {
      id: rec.id,
      workerId: rec.id,
      botNumber: rec.botNumber,
      name: rec.name,
      alias: rec.alias,
      label: rec.alias || rec.name || `Bot #${rec.id}`,
      username: creds.username || 'Chưa đặt',
      configured: Boolean(creds.username),
      available: true,
      enabled: true,
      platform: 'local',
      provider: 'local',
      ipAddress: connIp,
      host: connIp,
      proxyEnabled: Boolean(proxyUrl),
      proxyLabel: (proxyMeta?.host && proxyMeta?.port) ? `${proxyMeta.host}:${proxyMeta.port}` : '',
      serverHost: rec.settings.serverHost || status.server || 'kingmc.vn',
      serverPort: rec.settings.serverPort || rec.session.config?.mc?.port || 25565,
      mcVersion: rec.settings.mcVersion || rec.session.config?.mc?.version || '1.20.1',
      server: status.server || rec.settings.serverHost || 'kingmc.vn',
      status: status.state || 'stopped',
      state: status.state || 'stopped',
      online: isOnline,
      manuallyStopped: Boolean(status.manuallyStopped),
      lastKickReason: status.lastKickReason || '',
      lastError: status.lastError || '',
      dimension: status.dimension || 'unknown',
      locationState: status.locationState || status.locationKind || 'unknown',
      health: isDisconnectedInv ? null : (status.health ?? 20),
      food: isDisconnectedInv ? null : (status.food ?? 20),
      totemCount: isDisconnectedInv ? 0 : (status.totemCount ?? 0),
      goldenAppleCount: isDisconnectedInv ? 0 : (status.goldenAppleCount ?? 0),
      foodCount: isDisconnectedInv ? 0 : (status.foodCount ?? 0),
      pos: status.position || { x: 0, y: 0, z: 0 },
      position: status.position || { x: 0, y: 0, z: 0 },
      ping: isDisconnectedInv ? null : (status.pingMs ?? 0),
      tps: isDisconnectedInv ? null : (typeof status.tps === 'number' ? status.tps : null),
      serverTps: isDisconnectedInv ? null : (typeof status.tps === 'number' ? status.tps : null),
      uptime: isDisconnectedInv ? 0 : (status.uptimeSeconds ?? 0),
      uptimeSeconds: isDisconnectedInv ? 0 : (status.uptimeSeconds ?? 0),
      connectedAt: isDisconnectedInv ? null : status.connectedAt,
      reconnectAttempts: status.reconnectAttempts ?? 0,
      reconnectCount: status.reconnectCount ?? 0,
      lastSeen: rec.lastUpdatedAt,
      tags: [...rec.tags],
      ecoMode: rec.settings.ecoMode !== false,
      ramRss: rssMb,
      pingHistory: [...rec.pingHistory],
      ramHistory: [...rec.ramHistory],
      settings: {
        ecoMode: rec.settings.ecoMode !== false,
        autoTotem: rec.settings.autoTotem !== false,
        antiHungry: rec.settings.antiHungry !== false,
        autoReconnect: rec.settings.autoReconnect !== false,
        antiAfkKick: rec.settings.antiAfkKick !== false,
        maintenancePauseEnabled: rec.settings.maintenancePauseEnabled !== false,
        joinSlot: normalizeJoinSlot(rec.settings.joinSlot, 24),
        joinCommand: rec.settings.joinCommand || '',
        serverHost: rec.settings.serverHost || '',
        serverPort: rec.settings.serverPort || 25565,
        mcVersion: rec.settings.mcVersion || '1.20.1',
        proxy: proxyDto
      },
      inventory: compact ? [] : invSnap,
      currentWindow: (compact || isDisconnectedInv) ? null : (status.currentWindow || null),
      history: {
        ping: [...rec.pingHistory],
        ram: [...rec.ramHistory]
      },
      hostHardware: {
        ramUsedMb,
        ramTotalMb,
        ramPercent: hostRamPercent,
        cpuPercent: isDisconnectedInv ? 0 : (status.cpuPercent || 0),
        cpuCores: os.cpus?.()?.length || 4,
        botRssMb: rssMb,
        botHeapMb: Number(status.heapUsedMb || 0),
        netDownKb: isDisconnectedInv ? 0 : Math.round(((Number(status.bandwidthRxBps) || 0) / 1024) * 10) / 10,
        netUpKb: isDisconnectedInv ? 0 : Math.round(((Number(status.bandwidthTxBps) || 0) / 1024) * 10) / 10
      }
    };
  }

  getFleetPayload(reqSig = '') {
    const list = this.listRaw();
    const dtos = list.map((rec, idx) => ({
      ...this.buildBotDto(rec, { compact: true }),
      displayIndex: idx + 1
    }));
    const sigHash = crypto.createHash('sha1');
    for (let i = 0; i < dtos.length; i += 1) {
      const b = dtos[i];
      const rec = list[i];
      const uptimeMin = Math.floor(Number(b.uptime || 0) / 60);
      const pingBucket = Math.round(Number(b.ping || 0) / 25) * 25;
      sigHash.update(
        `${b.id}|${rec.stateRev}|${b.label}|${b.username}|${b.status}|${b.online ? 1 : 0}|` +
        `${b.manuallyStopped ? 1 : 0}|${b.lastKickReason}|${b.lastError}|${b.server}|` +
        `${b.dimension}|${b.locationState}|${b.health ?? ''}|${b.food ?? ''}|` +
        `${b.totemCount}|${b.goldenAppleCount}|${b.pos?.x ?? 0},${b.pos?.y ?? 0},${b.pos?.z ?? 0}|` +
        `${pingBucket}|${b.tps ?? ''}|${uptimeMin}|${b.reconnectAttempts}|${b.reconnectCount}|` +
        `${b.proxyEnabled ? 1 : 0}|${b.ipAddress}|${b.tags.join(',')}|${b.hostHardware.botRssMb}\n`
      );
    }
    const autoResumeOnStartup = this.getAutoResumeOnStartup();
    sigHash.update(`cfg:${autoResumeOnStartup ? 1 : 0}\n`);
    const sig = sigHash.digest('hex').slice(0, 16);
    const managerRamMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
    const hostRamTotalMb = Math.max(512, Math.round(os.totalmem() / (1024 * 1024)));
    const hostRamUsedMb = Math.max(0, hostRamTotalMb - Math.round(os.freemem() / (1024 * 1024)));
    const hostStats = {
      processRssMb: managerRamMb,
      hostRamUsedMb,
      hostRamTotalMb,
      hostRamPercent: Math.min(100, Math.round((hostRamUsedMb / hostRamTotalMb) * 100)),
      cpuPercent: this._lastProcessCpuPercent,
      cpuCores: os.cpus?.()?.length || 4
    };
    if (reqSig && reqSig === sig) {
      return { ok: true, unchanged: true, sig, managerRamMb, hostStats, autoResumeOnStartup };
    }
    return {
      ok: true,
      sig,
      bots: dtos,
      managerRamMb,
      hostStats,
      autoResumeOnStartup
    };
  }

  getSnapshotPayload(rec, reqRev = '') {
    const dto = this.buildBotDto(rec, { compact: false });
    const creds = this.getCredentials(rec);
    const inv = dto.inventory || createEmptyInventorySnapshot();
    const rev = `${rec.stateRev}:${rec.logRev}:${rec.chatLogRev}:${inv.revision || 0}:${dto.currentWindow?.revision || 0}`;
    if (reqRev && reqRev === rev) {
      return { ok: true, unchanged: true, rev };
    }
    const proxyUrl = this.getProxyUrl(rec);
    const parsedProxy = proxyUrl ? parseProxyUrlToObject(proxyUrl) : null;
    const proxySnapshot = parsedProxy
      ? {
          enabled: true,
          host: parsedProxy.host || '',
          port: Number(parsedProxy.port || 0),
          username: parsedProxy.username || '',
          password: parsedProxy.password || '',
          hasPassword: Boolean(parsedProxy.password)
        }
      : { enabled: false, host: '', port: 0, username: '', password: '', hasPassword: false };
    dto.mcUsername = creds.username;
    dto.mcPassword = creds.password;
    return {
      ok: true,
      rev,
      logRevision: rec.logRev,
      chatLogRevision: rec.chatLogRev,
      bot: dto,
      inventory: inv,
      settings: {
        ecoMode: rec.settings.ecoMode !== false,
        autoTotem: rec.settings.autoTotem !== false,
        antiHungry: rec.settings.antiHungry !== false,
        autoReconnect: rec.settings.autoReconnect !== false,
        antiAfkKick: rec.settings.antiAfkKick !== false,
        maintenancePauseEnabled: rec.settings.maintenancePauseEnabled !== false,
        spawnCommands: rec.settings.spawnCommands || '',
        joinSlot: normalizeJoinSlot(rec.settings.joinSlot, 24),
        joinCommand: rec.settings.joinCommand || '',
        serverHost: rec.settings.serverHost || '',
        serverPort: rec.settings.serverPort || 25565,
        mcVersion: rec.settings.mcVersion || '1.20.1',
        proxy: proxySnapshot,
        mcUsername: creds.username,
        mcPassword: creds.password
      },
      autoChatSchedules: [...(rec.settings.autoChatSchedules || [])],
      botSchedules: [...(rec.settings.botSchedules || [])]
    };
  }

  async createBots({ count = 1, label = '', tags = [], serverHost = '', accountsText = '', autoStart = false } = {}) {
    const cleanLabel = String(label || '').trim().slice(0, 64);
    const cleanTags = normalizeTags(tags);
    const cleanHost = String(serverHost || '').trim().slice(0, 120);
    const parsedAccounts = [];

    if (String(accountsText || '').trim()) {
      for (const rawLine of String(accountsText).split(/\r?\n/)) {
        const entry = parseAccountImportLine(rawLine);
        if (entry) parsedAccounts.push(entry);
        if (parsedAccounts.length >= MAX_BATCH_CREATE) break;
      }
      if (!parsedAccounts.length) {
        throw Object.assign(new Error('Danh sách tài khoản không hợp lệ hoặc trống.'), { status: 400 });
      }
    }

    const totalToCreate = parsedAccounts.length > 0
      ? parsedAccounts.length
      : Math.max(1, Math.min(MAX_BATCH_CREATE, Math.floor(Number(count) || 1)));

    const created = [];
    const createdRecords = [];
    for (let i = 0; i < totalToCreate; i += 1) {
      const botNumber = this.store.allocateBotNumber();
      const id = botNumber < 10 ? `0${botNumber}` : String(botNumber);
      const acct = parsedAccounts[i] || null;
      const botName = cleanLabel
        ? (totalToCreate > 1 ? `${cleanLabel} #${botNumber}` : cleanLabel)
        : (acct?.username ? `Bot ${acct.username}` : `Bot #${id}`);

      const settings = {
        ecoMode: true,
        autoTotem: true,
        antiHungry: true,
        autoReconnect: true,
        antiAfkKick: true,
        maintenancePauseEnabled: true,
        spawnCommands: '',
        joinSlot: normalizeJoinSlot(this.config.joinSlot, 24),
        joinCommand: String(this.config.joinCommand || '').trim(),
        serverHost: cleanHost,
        serverPort: this.config.mcPort || 25565,
        mcVersion: this.config.mcVersion || '1.20.1',
        autoChatSchedules: [],
        botSchedules: [],
        username: acct?.username ? String(acct.username).trim() : '',
        password: acct?.username ? String(acct.password || '') : '',
        proxyUrl: acct?.proxyUrl ? String(acct.proxyUrl).trim() : ''
      };

      const rec = this._hydrateBotRecord({
        id,
        botNumber,
        name: botName,
        alias: botName,
        tags: cleanTags,
        settings,
        createdAt: new Date().toISOString()
      });
      this._persistBotRecord(rec);
      createdRecords.push(rec);
      created.push(this.buildBotDto(rec, { compact: true }));
    }

    this.store.flushNow();

    let startedCount = 0;
    if (autoStart) {
      const toStart = createdRecords.filter((r) => Boolean(this.getCredentials(r).username));
      if (toStart.length > 0) {
        startedCount = toStart.length;
        for (const r of toStart) {
          r.desiredRunning = true;
          this._persistBotRecord(r);
        }
        this.store.flushNow();
        setImmediate(() => {
          void this._startBotsStaggered(toStart, 'start').catch(() => {});
        });
      }
    }

    this._emitPulse('*', 'bots_created');
    return {
      ok: true,
      created,
      count: created.length,
      startedCount,
      message: created.length === 1
        ? `Đã tạo thành công ${created[0].label} (ID: ${created[0].id})${startedCount ? ' & đang tự động kết nối!' : '.'}`
        : `Đã tạo thành công ${created.length} Bot mới${startedCount ? ` & đang kết nối ${startedCount} bot!` : '!'}`
    };
  }

  updateBotMeta(botId, { label, name, alias, tags, serverHost } = {}) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const nextLabel = label ?? alias ?? name;
    if (nextLabel !== undefined) {
      const clean = String(nextLabel || '').trim().slice(0, 64) || `Bot #${rec.id}`;
      rec.name = clean;
      rec.alias = clean;
    }
    if (tags !== undefined) {
      rec.tags = normalizeTags(tags);
    }
    if (serverHost !== undefined) {
      rec.settings.serverHost = String(serverHost || '').trim().slice(0, 120);
      rec.session.applyManagerSettings({ serverHost: rec.settings.serverHost });
    }
    rec.stateRev += 1;
    this._persistBotRecord(rec);
    this._emitPulse(rec.id, 'meta');
    return this.buildBotDto(rec, { compact: true });
  }

  reorderBots(botIds = []) {
    const st = this.store.getState();
    const nextOrder = [];
    const seen = new Set();
    for (const raw of (Array.isArray(botIds) ? botIds : [])) {
      const rec = this.find(raw);
      if (rec && !seen.has(rec.id)) {
        seen.add(rec.id);
        nextOrder.push(rec.id);
      }
    }
    for (const id of st.botOrder) {
      if (this.bots.has(id) && !seen.has(id)) {
        seen.add(id);
        nextOrder.push(id);
      }
    }
    st.botOrder = nextOrder;
    this.store.scheduleSave();
    this._emitPulse('*', 'reorder');
    return nextOrder;
  }

  async deleteBot(botId) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    try { rec.session.clearTimers(); } catch (_) {}
    if (rec.session.maintenanceTimer) {
      clearTimeout(rec.session.maintenanceTimer);
      rec.session.maintenanceTimer = null;
    }
    try { await rec.session.stop('manager_stop', { emitEvent: false }); } catch (_) {}
    this.bots.delete(rec.id);
    const st = this.store.getState();
    delete st.bots[rec.id];
    st.botOrder = st.botOrder.filter((id) => id !== rec.id);
    this.store.flushNow();
    this._emitPulse('*', 'bot_deleted');
    return true;
  }

  async updateCredentials(botId, { username, password = '' } = {}) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const cleanUser = String(username || '').trim().slice(0, 64);
    const cleanPass = String(password ?? '').slice(0, 380);
    if (!cleanUser) throw Object.assign(new Error('Tên nhân vật Minecraft không được để trống.'), { status: 400 });
    rec.settings.username = cleanUser;
    rec.settings.password = cleanPass;
    rec.session.applyManagerCredentials({ username: cleanUser, password: cleanPass });
    rec.stateRev += 1;
    this._persistBotRecord(rec);
    this.store.flushNow();
    this._emitPulse(rec.id, 'credentials');
    return { username: cleanUser };
  }

  updateSettings(botId, patch = {}) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const keys = ['ecoMode', 'autoTotem', 'antiHungry', 'autoReconnect', 'antiAfkKick', 'maintenancePauseEnabled'];
    for (const k of keys) {
      if (Object.hasOwn(patch, k) && patch[k] !== undefined) {
        rec.settings[k] = Boolean(patch[k]);
      }
    }
    if (Object.hasOwn(patch, 'spawnCommands')) {
      rec.settings.spawnCommands = String(patch.spawnCommands || '').slice(0, 1000);
    }
    if (Object.hasOwn(patch, 'joinSlot')) {
      rec.settings.joinSlot = normalizeJoinSlot(patch.joinSlot, rec.settings.joinSlot ?? 24);
    }
    if (Object.hasOwn(patch, 'joinCommand')) {
      rec.settings.joinCommand = String(patch.joinCommand || '').trim().slice(0, 120);
    }
    if (Object.hasOwn(patch, 'serverHost')) {
      rec.settings.serverHost = String(patch.serverHost || '').trim().slice(0, 120);
    }
    if (Object.hasOwn(patch, 'serverPort') && Number.isInteger(Number(patch.serverPort))) {
      const p = Number(patch.serverPort);
      if (p >= 1 && p <= 65535) rec.settings.serverPort = p;
    }
    if (Object.hasOwn(patch, 'mcVersion') && String(patch.mcVersion || '').trim()) {
      rec.settings.mcVersion = String(patch.mcVersion).trim().slice(0, 32);
    }
    rec.session.applyManagerSettings(rec.settings);
    rec.stateRev += 1;
    this._persistBotRecord(rec);
    this._emitPulse(rec.id, 'settings');
    return rec.settings;
  }

  updateAutoChat(botId, schedules = []) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    rec.settings.autoChatSchedules = sanitizeAutoChatSchedules(schedules);
    rec.session.applyManagerSettings({ autoChatSchedules: rec.settings.autoChatSchedules });
    rec.stateRev += 1;
    this._persistBotRecord(rec);
    this._emitPulse(rec.id, 'auto_chat');
    return rec.settings.autoChatSchedules;
  }

  updateBotSchedules(botId, schedules = []) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    rec.settings.botSchedules = sanitizeBotSchedules(schedules);
    rec.session.applyManagerSettings({ botSchedules: rec.settings.botSchedules });
    rec.stateRev += 1;
    this._persistBotRecord(rec);
    this._emitPulse(rec.id, 'bot_schedules');
    return rec.settings.botSchedules;
  }

  async updateBotProxy(botId, proxyUrl) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const clean = String(proxyUrl || '').trim();
    if (clean) {
      parseSocksProxy(clean, 'Proxy', { allowLocal: true });
      rec.settings.proxyUrl = clean;
    } else {
      rec.settings.proxyUrl = '';
    }
    rec.session.applyManagerSettings({ proxyUrl: clean });
    rec.stateRev += 1;
    this._persistBotRecord(rec);
    this.store.flushNow();
    this._emitPulse(rec.id, 'proxy');
    return { enabled: Boolean(clean) };
  }

  updateProxy(botId, proxyUrl) {
    return this.updateBotProxy(botId, proxyUrl);
  }

  async runBotAction(botId, action, payload = {}) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const act = String(action || '').trim().toLowerCase();
    if (!VALID_ACTIONS.has(act)) {
      throw Object.assign(new Error(`Hành động '${act}' không được hỗ trợ.`), { status: 400 });
    }
    if (act === 'reset') {
      return this.resetBot(rec.id);
    }
    const result = await rec.runtime.execute(act, payload);
    if (result && result.ok === false && result.status) {
      if (act === 'start' || act === 'restart') {
        rec.desiredRunning = false;
        this._persistBotRecord(rec);
      }
      throw Object.assign(new Error(result.detail || result.error || 'Thao tác thất bại.'), { status: result.status });
    }
    if (act === 'start' || act === 'restart') {
      rec.desiredRunning = true;
      this._persistBotRecord(rec);
      this.store.flushNow();
    } else if (act === 'stop') {
      rec.desiredRunning = false;
      this._persistBotRecord(rec);
      this.store.flushNow();
    }
    rec.stateRev += 1;
    this._emitPulse(rec.id, act);
    return result;
  }

  async resetBot(botId) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    await rec.runtime.execute('reset', {});
    rec.desiredRunning = false;
    rec.settings.username = '';
    rec.settings.password = '';
    rec.settings.proxyUrl = '';
    rec.settings.spawnCommands = '';
    rec.settings.joinSlot = 24;
    rec.settings.joinCommand = '';
    rec.settings.autoChatSchedules = [];
    rec.settings.botSchedules = [];
    rec.coalescedEvents?.clear();
    rec.eventLogs = [];
    rec.chatLogs = [];
    rec.positionLogs = [];
    rec.pingHistory = [];
    rec.ramHistory = [];
    rec.lastPos = null;
    rec.lastDimension = '';
    rec.stateRev += 1;
    rec.logRev += 1;
    rec.chatLogRev += 1;
    this._persistBotRecord(rec);
    this.store.flushNow();
    this._emitPulse(rec.id, 'reset');
    return this.buildBotDto(rec, { compact: true });
  }

  async sendChat(botId, text) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const msg = String(text || '').trim();
    if (!msg) throw Object.assign(new Error('Nội dung chat không được để trống.'), { status: 400 });
    return rec.runtime.execute('chat', { message: msg });
  }

  async handleInventory(botId, payload = {}) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const act = String(payload.action || 'list').toLowerCase();
    if (act === 'toss' && payload.revision === undefined) {
      const res = await rec.runtime.execute('toss', payload);
      rec.stateRev += 1;
      this._emitPulse(rec.id, 'inventory');
      return res;
    }
    const nextPayload = act === 'toss' ? { ...payload, action: 'drop' } : payload;
    const res = await rec.runtime.execute('inventory', nextPayload);
    rec.stateRev += 1;
    this._emitPulse(rec.id, 'inventory');
    return res;
  }

  async clickWindow(botId, payload = {}) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const res = await rec.runtime.execute('window_click', payload);
    rec.stateRev += 1;
    this._emitPulse(rec.id, 'window');
    return res;
  }

  async closeWindow(botId) {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    const res = await rec.runtime.execute('window_close', {});
    rec.stateRev += 1;
    this._emitPulse(rec.id, 'window');
    return res;
  }

  clearLogs(botId, kind = 'all') {
    const rec = this.find(botId);
    if (!rec) throw Object.assign(new Error('Không tìm thấy Bot.'), { status: 404 });
    if (kind === 'chat' || kind === 'all') {
      rec.chatLogs = [];
      rec.chatLogRev += 1;
    }
    if (kind === 'event' || kind === 'all') {
      rec.eventLogs = [];
      rec.logRev += 1;
    }
    rec.stateRev += 1;
    this._emitPulse(rec.id, 'logs_clear');
    return true;
  }

  async runAllAction(action, { tag = '' } = {}) {
    const act = String(action || '').trim().toLowerCase();
    if (!['start', 'stop', 'restart', 'reconnect'].includes(act)) {
      throw Object.assign(new Error('Hành động hàng loạt không hợp lệ.'), { status: 400 });
    }
    const cleanTag = String(tag || '').trim().toLowerCase().replace(/^#/, '');
    const list = this.listRaw().filter((rec) => !cleanTag || rec.tags.some((t) => t.toLowerCase() === cleanTag));

    const targets = [];
    for (const rec of list) {
      if (act === 'reconnect') {
        const st = rec.session.getStatus();
        const creds = this.getCredentials(rec);
        const busyStates = new Set(['online', 'afk', 'connecting', 'authenticating', 'entering']);
        if (st.manuallyStopped || !creds.username || busyStates.has(st.state) || st.connected) {
          continue;
        }
      }
      targets.push(rec);
    }

    if (!this.config.createBot && targets.length > 4 && (act === 'start' || act === 'restart' || act === 'reconnect')) {
      setImmediate(() => {
        for (let i = 0; i < targets.length; i += 1) {
          const targetRec = targets[i];
          const t = setTimeout(() => {
            void this.runBotAction(targetRec.id, act, {}).catch(() => {});
          }, i * REAL_BOT_START_STAGGER_MS);
          t.unref?.();
        }
      });
      return {
        ok: true,
        action: act,
        tag: cleanTag,
        total: list.length,
        succeeded: targets.length,
        failed: 0,
        queued: true,
        message: `Đang thực thi ${act} lần lượt cho ${targets.length}/${list.length} bot (giãn cách ${REAL_BOT_START_STAGGER_MS}ms/bot)${cleanTag ? ` (nhãn #${cleanTag})` : ''}.`
      };
    }

    const useStagger = !this.config.createBot && (act === 'start' || act === 'restart' || act === 'reconnect');
    const results = await Promise.allSettled(targets.map(async (rec, idx) => {
      if (useStagger && idx > 0) {
        await new Promise((resolve) => {
          const t = setTimeout(resolve, idx * REAL_BOT_START_STAGGER_MS);
          t.unref?.();
        });
      }
      await this.runBotAction(rec.id, act, {});
      return { id: rec.id, ok: true };
    }));
    const okCount = results.filter((r) => r.status === 'fulfilled' && !r.value?.skipped).length;
    const failedCount = results.filter((r) => r.status === 'rejected').length;
    return {
      ok: true,
      action: act,
      tag: cleanTag,
      total: list.length,
      succeeded: okCount,
      failed: failedCount,
      message: `Đã gửi lệnh ${act} tới ${okCount}/${list.length} bot${cleanTag ? ` (nhãn #${cleanTag})` : ''}${failedCount ? ` (${failedCount} bot chưa đủ thông tin hoặc lỗi)` : ''}.`
    };
  }

  applyBatchSettings({ targetTag = '', settings = {}, syncSpawnCommands = false, spawnCommands = '', syncSchedule = false, botSchedules = [] } = {}) {
    const cleanTag = normalizeId(targetTag);
    const list = this.listRaw();
    let affected = 0;
    for (const rec of list) {
      if (cleanTag && !rec.tags.some((t) => t.toLowerCase() === cleanTag)) continue;
      this.updateSettings(rec.id, {
        ...(settings || {}),
        ...(syncSpawnCommands ? { spawnCommands: String(spawnCommands || '') } : {})
      });
      if (syncSchedule) {
        this.updateBotSchedules(rec.id, botSchedules);
      }
      affected += 1;
    }
    this.store.flushNow();
    return { ok: true, affected };
  }

  async resetAllBots() {
    const list = this.listRaw();
    for (const rec of list) {
      await this.resetBot(rec.id);
    }
    return { ok: true, count: list.length };
  }

  getAllCredentials() {
    return this.listRaw().map((rec) => {
      const creds = this.getCredentials(rec);
      const st = rec.session.getStatus();
      return {
        id: rec.id,
        workerId: rec.id,
        botNumber: rec.botNumber,
        label: rec.alias || rec.name || `Bot #${rec.id}`,
        username: creds.username,
        password: creds.password,
        serverHost: rec.settings.serverHost || '',
        online: st.state === 'online' || st.state === 'afk' || Boolean(st.connected),
        status: st.state || 'stopped'
      };
    });
  }

  reloadFromStore() {
    for (const rec of this.bots.values()) {
      try { rec.session.clearTimers(); } catch (_) {}
      if (rec.session.maintenanceTimer) {
        clearTimeout(rec.session.maintenanceTimer);
        rec.session.maintenanceTimer = null;
      }
      try { void rec.session.stop('manager_stop', { emitEvent: false }); } catch (_) {}
    }
    this.bots.clear();
    const st = this.store.getState();
    const order = Array.isArray(st.botOrder) ? st.botOrder : Object.keys(st.bots || {});
    for (const id of order) {
      const saved = st.bots[id];
      if (saved) this._hydrateBotRecord(saved);
    }
    this._emitPulse('*', 'reload');
  }

  async shutdownAll() {
    if (this._sampleTimer) {
      clearInterval(this._sampleTimer);
      this._sampleTimer = null;
    }
    if (this._historyTimer) {
      clearInterval(this._historyTimer);
      this._historyTimer = null;
    }
    const list = [...this.bots.values()];
    await Promise.allSettled(list.map(async (rec) => {
      try { rec.session.clearTimers(); } catch (_) {}
      if (rec.session.maintenanceTimer) {
        clearTimeout(rec.session.maintenanceTimer);
        rec.session.maintenanceTimer = null;
      }
      try { await rec.session.stop('process_shutdown', { emitEvent: false }); } catch (_) {}
    }));
    try { this.store.flushNow(); } catch (_) {}
  }
}

module.exports = { LocalFleetManager, parseAccountImportLine, normalizeTags };
