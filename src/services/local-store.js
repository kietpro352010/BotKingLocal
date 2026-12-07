'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_STATE = () => ({
  version: 1,
  nextBotNumber: 1,
  botOrder: [],
  bots: {},
  settings: {
    webhook: {
      enabled: false,
      discordUrl: '',
      telegramToken: '',
      telegramChatId: '',
      notifyOffline: true,
      notifyRecover: true,
      notifyLowTotem: true,
      notifyLowHealth: true,
      notifyDeath: true,
      offlineThresholdMinutes: 5
    }
  },
  proxies: []
});

function safeJsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}

class LocalStore {
  constructor({ dataDir, logger } = {}) {
    this.dataDir = path.resolve(dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data'));
    this.backupsDir = path.join(this.dataDir, 'backups');
    this.stateFile = path.join(this.dataDir, 'state.json');
    this.logger = logger;
    this.state = DEFAULT_STATE();
    this._saveTimer = null;
    this._dirty = false;
  }

  initialize() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });
    if (fs.existsSync(this.stateFile)) {
      try {
        const raw = fs.readFileSync(this.stateFile, 'utf8');
        const parsed = JSON.parse(raw);
        this.state = this._normalizeState(parsed);
      } catch (err) {
        this.logger?.warn?.('local_store_load_corrupt_reset', { error: err?.message });
        this.state = DEFAULT_STATE();
      }
    } else {
      this.state = DEFAULT_STATE();
      this.flushNow();
    }
    return this.state;
  }

  _normalizeState(raw) {
    const base = DEFAULT_STATE();
    if (!raw || typeof raw !== 'object') return base;
    const bots = (raw.bots && typeof raw.bots === 'object' && !Array.isArray(raw.bots)) ? safeJsonClone(raw.bots) : {};
    let maxNum = Number(raw.nextBotNumber) || 1;
    for (const bot of Object.values(bots)) {
      const n = Number(bot?.botNumber);
      if (Number.isInteger(n) && n >= maxNum) maxNum = n + 1;
    }
    const botOrder = Array.isArray(raw.botOrder)
      ? raw.botOrder.map(String).filter((id) => Object.hasOwn(bots, id))
      : Object.keys(bots);
    for (const id of Object.keys(bots)) {
      if (!botOrder.includes(id)) botOrder.push(id);
    }
    const settings = (raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings))
      ? { ...base.settings, ...safeJsonClone(raw.settings) }
      : base.settings;
    const proxies = Array.isArray(raw.proxies) ? safeJsonClone(raw.proxies) : [];
    return {
      version: 1,
      nextBotNumber: Math.max(1, maxNum),
      botOrder,
      bots,
      settings,
      proxies
    };
  }

  getState() {
    return this.state;
  }

  getSetting(key, fallback = null) {
    if (!key) return fallback;
    if (Object.hasOwn(this.state.settings, key)) {
      return safeJsonClone(this.state.settings[key]);
    }
    return fallback;
  }

  setSetting(key, value) {
    if (!key) return false;
    this.state.settings[String(key)] = value === undefined ? null : safeJsonClone(value);
    this.scheduleSave();
    return true;
  }

  allocateBotNumber() {
    const current = Math.max(1, Number(this.state.nextBotNumber) || 1);
    this.state.nextBotNumber = current + 1;
    this.scheduleSave();
    return current;
  }

  scheduleSave() {
    this._dirty = true;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flushNow();
    }, 300);
    this._saveTimer.unref?.();
  }

  flushNow() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    this._dirty = false;
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmpFile = `${this.stateFile}.tmp.${process.pid}`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmpFile, this.stateFile);
    return true;
  }

  listBackups() {
    fs.mkdirSync(this.backupsDir, { recursive: true });
    const files = fs.readdirSync(this.backupsDir, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith('.json'))
      .map((d) => {
        const full = path.join(this.backupsDir, d.name);
        const st = fs.statSync(full);
        return {
          filename: d.name,
          createdAt: new Date(st.mtimeMs).toISOString(),
          sizeBytes: st.size
        };
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return files;
  }

  createBackup(label = 'manual') {
    this.flushNow();
    fs.mkdirSync(this.backupsDir, { recursive: true });
    const safeTag = String(label || 'manual').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 24) || 'manual';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `kbot-local-${safeTag}-${stamp}.json`;
    const target = path.join(this.backupsDir, filename);
    const payload = this.exportFullSnapshot();
    const tmpFile = `${target}.tmp.${process.pid}`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpFile, target);

    const all = this.listBackups();
    for (const stale of all.slice(15)) {
      try {
        fs.unlinkSync(path.join(this.backupsDir, stale.filename));
      } catch (_) {}
    }
    return {
      filename,
      createdAt: new Date().toISOString(),
      sizeBytes: fs.statSync(target).size
    };
  }

  restoreBackup(filename) {
    const cleanName = path.basename(String(filename || '').trim());
    if (!cleanName || !cleanName.endsWith('.json')) {
      throw new Error('Tên file sao lưu không hợp lệ.');
    }
    const target = path.join(this.backupsDir, cleanName);
    if (!target.startsWith(`${path.resolve(this.backupsDir)}${path.sep}`) || !fs.existsSync(target)) {
      throw new Error('Không tìm thấy file sao lưu được chọn.');
    }
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    this.createBackup('pre-restore');
    this.importFullSnapshot(parsed);
    return true;
  }

  deleteBackup(filename) {
    const cleanName = path.basename(String(filename || '').trim());
    if (!cleanName || !cleanName.endsWith('.json')) return false;
    const target = path.join(this.backupsDir, cleanName);
    if (!target.startsWith(`${path.resolve(this.backupsDir)}${path.sep}`) || !fs.existsSync(target)) return false;
    fs.unlinkSync(target);
    return true;
  }

  exportFullSnapshot() {
    return {
      format: 'kbot-local-snapshot-v1',
      exportedAt: new Date().toISOString(),
      state: safeJsonClone(this.state)
    };
  }

  importFullSnapshot(raw) {
    const source = raw && typeof raw === 'object' && raw.state ? raw.state : raw;
    if (!source || typeof source !== 'object' || typeof source.bots !== 'object') {
      throw new Error('Dữ liệu sao lưu không đúng định dạng KBOT Local.');
    }
    this.state = this._normalizeState(source);
    this.flushNow();
    return this.state;
  }
}

module.exports = { LocalStore, DEFAULT_STATE };
