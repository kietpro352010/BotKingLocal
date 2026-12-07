'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const { parseSocksProxy, assertProxyHost } = require('../config/proxy');

const PROXY_VAULT_SETTING_KEY = 'admin_proxy_vault';
const MAX_VAULT_ENTRIES = 2000;

function parseValidPort(rawPort) {
  const s = String(rawPort ?? '').trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const num = Number(s);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : null;
}

function buildProxyUrlFromParts({ protocol = 'socks5', host = '', port = '', username = '', password = '' } = {}) {
  const proto = String(protocol || 'socks5').trim().toLowerCase().replace(/:$/, '') || 'socks5';
  if (proto !== 'socks5' && proto !== 'socks5h') {
    throw new Error('Bot Minecraft chỉ hỗ trợ giao thức SOCKS5 (socks5:// hoặc ip:port:user:pass).');
  }
  const cleanHost = String(host || '').trim().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!cleanHost || /[/?#@\s\u0000-\u001f\u007f]/.test(cleanHost) || (cleanHost.includes(':') && net.isIPv6(cleanHost) === 0)) {
    throw new Error('Host/IP Proxy không hợp lệ.');
  }
  const portNum = parseValidPort(port);
  if (!portNum) {
    throw new Error('Port Proxy phải là số nguyên từ 1 đến 65535.');
  }
  const user = String(username || '').trim();
  const pass = String(password || '');
  const authPart = user || pass
    ? `${encodeURIComponent(user)}${pass ? ':' + encodeURIComponent(pass) : ''}@`
    : '';
  const hostPart = cleanHost.includes(':') ? `[${cleanHost}]` : cleanHost;
  return `socks5://${authPart}${hostPart}:${portNum}`;
}

function parseProxyUrlToObject(proxyUrl) {
  const raw = String(proxyUrl || '').trim();
  if (!raw) {
    return { enabled: false, protocol: 'socks5', host: '', port: '', username: '', password: '', hasPassword: false };
  }
  try {
    const parsed = new URL(raw);
    const password = decodeURIComponent(parsed.password || '');
    return {
      enabled: true,
      protocol: parsed.protocol.replace(/:$/, '') || 'socks5',
      host: parsed.hostname.replace(/^\[|\]$/g, ''),
      port: Number(parsed.port) || '',
      username: decodeURIComponent(parsed.username || ''),
      password,
      hasPassword: Boolean(password)
    };
  } catch (_) {
    return { enabled: true, protocol: 'socks5', host: '', port: '', username: '', password: '', hasPassword: false };
  }
}

function extractInlineNote(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { body: '', note: '', skip: true };
  if (/^(?:#|\/\/|;)/.test(trimmed)) return { body: '', note: '', skip: true };

  let body = trimmed;
  let note = '';
  const commentMatch = trimmed.match(/^(.+?)\s+(?:#|\/\/)\s*(.+)$/);
  if (commentMatch) {
    body = commentMatch[1].trim();
    note = commentMatch[2].trim().slice(0, 120);
  }
  if (!body) return { body: '', note: '', skip: true };

  const lowerHeader = body.toLowerCase().replace(/[\s"']/g, '');
  if (/^(?:host|ip|address|server)[,;\t|](?:port|cổng)(?:[,;\t|].*)?$/.test(lowerHeader)) {
    return { body: '', note: '', skip: true };
  }
  return { body, note, skip: false };
}

function splitHostPortToken(token) {
  const t = String(token || '').trim();
  if (!t) return null;
  if (t.startsWith('[')) {
    const closeIdx = t.indexOf(']:');
    if (closeIdx === -1) return null;
    const h = t.slice(1, closeIdx);
    const p = parseValidPort(t.slice(closeIdx + 2));
    if (!h || !p || net.isIPv6(h) === 0) return null;
    return { host: h, port: p };
  }
  const idx = t.lastIndexOf(':');
  if (idx <= 0) return null;
  const h = t.slice(0, idx).trim();
  const p = parseValidPort(t.slice(idx + 1));
  if (!h || !p || h.includes(':')) return null;
  return { host: h, port: p };
}

function splitCredToken(token) {
  const s = String(token || '');
  const idx = s.indexOf(':');
  if (idx === -1) return { username: s.trim(), password: '' };
  return { username: s.slice(0, idx).trim(), password: s.slice(idx + 1) };
}

function parseColonTokens(body) {
  const s = String(body || '').trim();
  if (s.startsWith('[')) {
    const closeIdx = s.indexOf(']');
    if (closeIdx === -1) return null;
    const h = s.slice(1, closeIdx).trim();
    if (!h || net.isIPv6(h) === 0) return null;
    const rest = s.slice(closeIdx + 1);
    if (!rest.startsWith(':')) return null;
    const tailParts = rest.slice(1).split(':');
    const port = parseValidPort(tailParts[0]);
    if (!port) return null;
    return {
      host: h,
      port,
      username: (tailParts[1] || '').trim(),
      password: tailParts.slice(2).join(':')
    };
  }

  const parts = s.split(':');
  if (parts.length < 2) return null;
  const host = parts[0].trim();
  const port = parseValidPort(parts[1]);
  if (!host || !port) return null;
  return {
    host,
    port,
    username: (parts[2] || '').trim(),
    password: parts.slice(3).join(':')
  };
}

function parseFlexibleProxyLine(rawLine, defaultNote = '') {
  if (rawLine && typeof rawLine === 'object' && !Array.isArray(rawLine)) {
    const inlineNote = String(rawLine.note || rawLine.label || defaultNote || '').trim().slice(0, 120);
    if (typeof rawLine.url === 'string' || typeof rawLine.proxyUrl === 'string' || typeof rawLine.proxy === 'string') {
      const inner = parseFlexibleProxyLine(rawLine.url || rawLine.proxyUrl || rawLine.proxy, inlineNote);
      if (inner.skip) return inner;
      if (inlineNote) inner.note = inlineNote;
      return inner;
    }
    const protocol = String(rawLine.protocol || rawLine.type || 'socks5').trim().toLowerCase().replace(/:$/, '');
    const host = String(rawLine.host || rawLine.ip || rawLine.server || '').trim();
    const port = rawLine.port;
    const username = String(rawLine.username ?? rawLine.user ?? '').trim();
    const password = String(rawLine.password ?? rawLine.pass ?? '');
    const proxyUrl = buildProxyUrlFromParts({ protocol, host, port, username, password });
    const meta = parseProxyUrlToObject(proxyUrl);
    return { skip: false, proxyUrl, ...meta, note: inlineNote };
  }

  const extracted = extractInlineNote(rawLine);
  if (extracted.skip) return { skip: true };
  const body = extracted.body.replace(/^['"`]+|['"`]+$/g, '').trim();
  const note = extracted.note || String(defaultNote || '').trim().slice(0, 120);

  const schemeMatch = body.match(/^([a-z][a-z0-9+.-]*):\/\/(.*)$/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    const rest = schemeMatch[2].trim();
    if (!['socks5', 'socks5h'].includes(scheme)) {
      throw new Error('Bot Minecraft chỉ hỗ trợ giao thức SOCKS5 (socks5:// hoặc ip:port:user:pass).');
    }
    if (!rest.includes('@')) {
      const colonParsed = parseColonTokens(rest);
      if (colonParsed) {
        const proxyUrl = buildProxyUrlFromParts(colonParsed);
        return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
      }
    }
    const normalizedInput = `socks5://${rest}`;
    let parsedUrl;
    try {
      parsedUrl = new URL(normalizedInput);
    } catch {
      throw new Error('Định dạng URL SOCKS5 Proxy không hợp lệ.');
    }
    const proxyUrl = buildProxyUrlFromParts({
      protocol: 'socks5',
      host: parsedUrl.hostname,
      port: parsedUrl.port,
      username: decodeURIComponent(parsedUrl.username || ''),
      password: decodeURIComponent(parsedUrl.password || '')
    });
    return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
  }

  for (const sep of ['|', ';', '\t', ',']) {
    if (body.includes(sep)) {
      const cols = body.split(sep).map((c) => c.trim());
      if (cols.length >= 2) {
        if (cols[0].includes(':') && cols.length === 2 && !parseValidPort(cols[1])) {
          const leftHost = parseColonTokens(cols[0]);
          if (leftHost && !leftHost.username && cols[1].includes(':')) {
            const cred = splitCredToken(cols[1]);
            const proxyUrl = buildProxyUrlFromParts({ ...leftHost, ...cred });
            return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
          }
        }
        const proxyUrl = buildProxyUrlFromParts({
          host: cols[0],
          port: cols[1],
          username: cols[2] || '',
          password: cols[3] || ''
        });
        const extraNote = note || (cols[4] ? String(cols[4]).trim().slice(0, 120) : '');
        return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note: extraNote };
      }
    }
  }

  if (/\s+/.test(body)) {
    const wsCols = body.split(/\s+/).filter(Boolean);
    if (wsCols.length >= 2 && parseValidPort(wsCols[1])) {
      const proxyUrl = buildProxyUrlFromParts({
        host: wsCols[0],
        port: wsCols[1],
        username: wsCols[2] || '',
        password: wsCols[3] || ''
      });
      return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
    }
  }

  const atIdx = body.lastIndexOf('@');
  if (atIdx !== -1) {
    const left = body.slice(0, atIdx).trim();
    const right = body.slice(atIdx + 1).trim();
    const rightHp = splitHostPortToken(right);
    if (rightHp) {
      const cred = splitCredToken(left);
      const proxyUrl = buildProxyUrlFromParts({ ...rightHp, ...cred });
      return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
    }
    const leftHp = splitHostPortToken(left);
    if (leftHp) {
      const cred = splitCredToken(right);
      const proxyUrl = buildProxyUrlFromParts({ ...leftHp, ...cred });
      return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
    }
    throw new Error('Không phân tích được host:port trong chuỗi Proxy chứa ký tự @.');
  }

  const colonParsed = parseColonTokens(body);
  if (colonParsed) {
    const proxyUrl = buildProxyUrlFromParts(colonParsed);
    return { skip: false, proxyUrl, ...parseProxyUrlToObject(proxyUrl), note };
  }

  throw new Error('Định dạng Proxy không hợp lệ. Hỗ trợ: ip:port:user:pass, user:pass@ip:port, ip:port, socks5://...');
}

function parseProxyBatchInput(rawInput, defaultNote = '') {
  const valid = [];
  const invalid = [];

  if (Array.isArray(rawInput)) {
    rawInput.forEach((entry, idx) => {
      try {
        const res = parseFlexibleProxyLine(entry, defaultNote);
        if (!res.skip) valid.push({ lineNumber: idx + 1, ...res });
      } catch (err) {
        invalid.push({ lineNumber: idx + 1, raw: typeof entry === 'string' ? entry : JSON.stringify(entry), error: err.message });
      }
    });
    return { valid, invalid };
  }

  const text = String(rawInput ?? '').replace(/^\uFEFF/, '');
  const trimmed = text.trim();
  if (!trimmed) return { valid, invalid };

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const jsonVal = JSON.parse(trimmed);
      const arr = Array.isArray(jsonVal) ? jsonVal : (Array.isArray(jsonVal?.proxies) ? jsonVal.proxies : [jsonVal]);
      return parseProxyBatchInput(arr, defaultNote);
    } catch (_) {}
  }

  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    try {
      const res = parseFlexibleProxyLine(line, defaultNote);
      if (!res.skip) valid.push({ lineNumber: idx + 1, raw: line.trim(), ...res });
    } catch (err) {
      invalid.push({ lineNumber: idx + 1, raw: String(line || '').trim().slice(0, 120), error: err.message });
    }
  });
  return { valid, invalid };
}

function canonicalProxyKey(urlOrObj) {
  if (!urlOrObj) return '';
  if (typeof urlOrObj === 'string') {
    const obj = parseProxyUrlToObject(urlOrObj);
    if (!obj.enabled || !obj.host || !obj.port) return '';
    return `${obj.protocol}:${String(obj.host).toLowerCase()}:${obj.port}:${obj.username || ''}`;
  }
  if (!urlOrObj.host || !urlOrObj.port) return '';
  return `${urlOrObj.protocol || 'socks5'}:${String(urlOrObj.host).toLowerCase()}:${urlOrObj.port}:${urlOrObj.username || ''}`;
}

function canonicalFullProxyUrl(proxyUrl) {
  const s = String(proxyUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const proto = u.protocol === 'socks5h:' ? 'socks5:' : u.protocol;
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const port = Number(u.port);
    const user = decodeURIComponent(u.username || '');
    const pass = decodeURIComponent(u.password || '');
    return `${proto}//${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host.includes(':') ? `[${host}]` : host}:${port}`;
  } catch {
    return s;
  }
}

async function probeProxyTcpLatency(proxyUrl, timeoutMs = 3500) {
  let parsed;
  try {
    parsed = new URL(proxyUrl);
  } catch {
    return { ok: false, latencyMs: null, error: 'URL Proxy không hợp lệ.' };
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  const port = Number(parsed.port);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, latencyMs: null, error: 'Host hoặc port Proxy không hợp lệ.' };
  }

  let resolvedHost;
  try {
    resolvedHost = await assertProxyHost(host, 'Proxy', { allowLocal: true });
  } catch (err) {
    return { ok: false, latencyMs: null, error: err?.message || 'Địa chỉ Proxy không hợp lệ.' };
  }

  return new Promise((resolve) => {
    const startedAt = Date.now();
    let settled = false;
    const socket = net.createConnection({ host: resolvedHost, port });

    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch (_) {}
      resolve(result);
    };

    const timer = setTimeout(() => {
      done({ ok: false, latencyMs: null, error: `Kết nối quá thời gian chờ (${timeoutMs}ms)` });
    }, timeoutMs);
    timer.unref?.();

    socket.once('connect', () => {
      done({ ok: true, latencyMs: Math.max(1, Date.now() - startedAt), error: null });
    });
    socket.once('error', (err) => {
      done({ ok: false, latencyMs: null, error: err?.code || err?.message || 'connection_failed' });
    });
  });
}

function createProxyVaultService({ store, registry } = {}) {
  function resolveWorkerProxyUrl(worker) {
    if (!worker) return '';
    if (typeof worker.settings?.proxyUrl === 'string' && worker.settings.proxyUrl.trim()) {
      return worker.settings.proxyUrl.trim();
    }
    if (typeof worker.proxy === 'string' && worker.proxy.trim()) return worker.proxy.trim();
    return '';
  }

  function readVaultRecords() {
    const raw = store?.getSetting?.(PROXY_VAULT_SETTING_KEY, null);
    if (!raw) {
      const legacy = store?.getState?.()?.proxies;
      if (Array.isArray(legacy)) return legacy.filter((item) => item && typeof item === 'object' && item.id && item.host && item.port);
      return [];
    }
    const items = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
    return items.filter((item) => item && typeof item === 'object' && item.id && item.host && item.port);
  }

  function writeVaultRecords(records) {
    const clean = records.slice(0, MAX_VAULT_ENTRIES);
    store.setSetting(PROXY_VAULT_SETTING_KEY, {
      version: 1,
      updatedAt: new Date().toISOString(),
      items: clean
    });
    if (store.state && Array.isArray(store.state.proxies)) {
      store.state.proxies = clean;
    }
    return clean;
  }

  function resolveVaultUrl(record) {
    if (typeof record?.proxyUrl === 'string' && record.proxyUrl.trim()) {
      return record.proxyUrl.trim();
    }
    if (record?.host && record?.port) {
      return buildProxyUrlFromParts({
        protocol: record.protocol || 'socks5',
        host: record.host,
        port: record.port,
        username: record.username || '',
        password: record.password || ''
      });
    }
    return '';
  }

  function sanitizeProxyForAdmin(record, assignedBotIds = []) {
    const pass = record.password !== undefined
      ? String(record.password ?? '')
      : (parseProxyUrlToObject(resolveVaultUrl(record)).password || '');
    return {
      id: String(record.id),
      protocol: String(record.protocol || 'socks5'),
      host: String(record.host || ''),
      port: Number(record.port || 0),
      username: String(record.username || ''),
      password: pass,
      hasPassword: Boolean(pass || record.hasPassword),
      note: String(record.note || ''),
      assignedBotIds: [...assignedBotIds],
      lastTestedAt: record.lastTestedAt || null,
      lastTestOk: record.lastTestOk ?? null,
      lastLatencyMs: record.lastLatencyMs ?? null,
      createdAt: record.createdAt || null,
      updatedAt: record.updatedAt || null
    };
  }

  async function buildSnapshot() {
    const records = readVaultRecords();
    const workers = typeof registry?.listRaw === 'function' ? registry.listRaw() : [];

    const keyToRecordId = new Map();
    const assignedMap = new Map();
    for (const rec of records) {
      const recUrl = resolveVaultUrl(rec);
      assignedMap.set(rec.id, []);
      if (recUrl) keyToRecordId.set(canonicalFullProxyUrl(recUrl), rec.id);
      const looseKey = canonicalProxyKey(rec);
      if (looseKey && !keyToRecordId.has(looseKey)) keyToRecordId.set(looseKey, rec.id);
    }

    const botDtos = workers.map((w) => {
      const workerId = String(w.id || w.workerId);
      const wUrl = resolveWorkerProxyUrl(w);
      let currentProxyId = null;
      let currentProxyLabel = '';
      if (wUrl) {
        const exact = canonicalFullProxyUrl(wUrl);
        const loose = canonicalProxyKey(wUrl);
        currentProxyId = keyToRecordId.get(exact) || keyToRecordId.get(loose) || null;
        if (currentProxyId && assignedMap.has(currentProxyId)) {
          assignedMap.get(currentProxyId).push(workerId);
        }
        const meta = parseProxyUrlToObject(wUrl);
        if (meta.host && meta.port) {
          currentProxyLabel = `${meta.host}:${meta.port}`;
        }
      }
      const st = w.session?.getStatus?.() || {};
      return {
        id: workerId,
        workerId,
        botNumber: w.botNumber ?? null,
        status: String(st.state || 'stopped'),
        online: Boolean(st.connected || st.state === 'online' || st.state === 'afk'),
        enabled: true,
        currentProxyId,
        currentProxyLabel
      };
    });

    const proxies = records.map((rec) => sanitizeProxyForAdmin(rec, assignedMap.get(rec.id) || []));
    return { proxies, bots: botDtos, records };
  }

  async function importProxies({ rawText = '', proxy = null, note = '', assignBotIds = [] } = {}) {
    const batchSource = proxy !== null && proxy !== undefined && proxy !== '' ? proxy : rawText;
    const { valid, invalid } = parseProxyBatchInput(batchSource, note);
    const invalidLines = [...invalid];

    const validatedEntries = [];
    for (const item of valid) {
      try {
        parseSocksProxy(item.proxyUrl, 'Proxy', { allowLocal: true });
        validatedEntries.push(item);
      } catch (err) {
        invalidLines.push({ lineNumber: item.lineNumber, raw: item.raw || `${item.host}:${item.port}`, error: err.message });
      }
    }

    const records = readVaultRecords();
    const byKey = new Map();
    records.forEach((rec, idx) => byKey.set(canonicalProxyKey(rec), idx));

    let addedCount = 0;
    let updatedCount = 0;
    const touchedIds = [];
    const nowIso = new Date().toISOString();

    for (const item of validatedEntries) {
      const cKey = canonicalProxyKey(item);
      const existingIdx = byKey.get(cKey);
      if (existingIdx !== undefined) {
        const prev = records[existingIdx];
        records[existingIdx] = {
          ...prev,
          protocol: item.protocol || 'socks5',
          host: item.host,
          port: Number(item.port),
          username: item.username || '',
          password: item.password || '',
          hasPassword: Boolean(item.password),
          proxyUrl: item.proxyUrl,
          note: item.note || prev.note || '',
          updatedAt: nowIso
        };
        updatedCount += 1;
        touchedIds.push(prev.id);
      } else {
        const newRec = {
          id: `prx_${crypto.randomBytes(6).toString('hex')}`,
          protocol: item.protocol || 'socks5',
          host: item.host,
          port: Number(item.port),
          username: item.username || '',
          password: item.password || '',
          hasPassword: Boolean(item.password),
          proxyUrl: item.proxyUrl,
          note: item.note || '',
          lastTestedAt: null,
          lastTestOk: null,
          lastLatencyMs: null,
          createdAt: nowIso,
          updatedAt: nowIso
        };
        records.unshift(newRec);
        byKey.clear();
        records.forEach((r, idx) => byKey.set(canonicalProxyKey(r), idx));
        addedCount += 1;
        touchedIds.push(newRec.id);
      }
    }

    writeVaultRecords(records);

    const targetAssignBots = Array.isArray(assignBotIds)
      ? [...new Set(assignBotIds.map((x) => String(x || '').trim()).filter(Boolean))]
      : [];
    if (targetAssignBots.length > 0 && touchedIds.length === 1 && validatedEntries.length === 1) {
      await assignProxyToBots(touchedIds[0], targetAssignBots, { mode: 'add' });
    }

    const snap = await buildSnapshot();
    return {
      addedCount,
      updatedCount,
      touchedIds,
      invalidLines,
      proxies: snap.proxies,
      bots: snap.bots
    };
  }

  async function assignProxyToBots(proxyId, botIds = [], { mode = 'set' } = {}) {
    const cleanMode = ['set', 'add', 'remove'].includes(String(mode || '').toLowerCase())
      ? String(mode).toLowerCase()
      : 'set';
    const snap = await buildSnapshot();
    const rec = snap.records.find((r) => String(r.id) === String(proxyId));
    if (!rec) {
      throw Object.assign(new Error('Không tìm thấy Proxy trong kho lưu trữ.'), { status: 404 });
    }
    const proxyUrl = resolveVaultUrl(rec);
    if (!proxyUrl) {
      throw Object.assign(new Error('Proxy không hợp lệ hoặc thiếu URL.'), { status: 400 });
    }
    parseSocksProxy(proxyUrl, 'Proxy', { allowLocal: true });

    const validBotMap = new Map(snap.bots.map((b) => [String(b.workerId).toLowerCase(), String(b.workerId)]));
    const desiredIds = [];
    for (const rawId of (Array.isArray(botIds) ? botIds : [])) {
      const canonicalId = validBotMap.get(String(rawId || '').trim().toLowerCase());
      if (!canonicalId) {
        throw Object.assign(new Error(`Không tìm thấy Bot ID '${rawId}'.`), { status: 404 });
      }
      if (!desiredIds.includes(canonicalId)) desiredIds.push(canonicalId);
    }

    const currentProxyDto = snap.proxies.find((p) => p.id === rec.id);
    const currentlyAssigned = new Set((currentProxyDto?.assignedBotIds || []).map((id) => String(id)));

    const toApply = [];
    const toClear = [];
    if (cleanMode === 'remove') {
      desiredIds.forEach((id) => {
        if (currentlyAssigned.has(id)) toClear.push(id);
      });
    } else if (cleanMode === 'add') {
      desiredIds.forEach((id) => toApply.push(id));
    } else {
      const desiredSet = new Set(desiredIds);
      desiredIds.forEach((id) => toApply.push(id));
      currentlyAssigned.forEach((id) => {
        if (!desiredSet.has(id)) toClear.push(id);
      });
    }

    for (const botId of toApply) {
      await registry.updateBotProxy(botId, proxyUrl);
    }
    for (const botId of toClear) {
      await registry.updateBotProxy(botId, null);
    }

    const updated = await buildSnapshot();
    return {
      proxy: updated.proxies.find((p) => p.id === rec.id) || null,
      assignedBotIds: (updated.proxies.find((p) => p.id === rec.id)?.assignedBotIds) || [],
      appliedBotIds: toApply,
      clearedBotIds: toClear,
      proxies: updated.proxies,
      bots: updated.bots
    };
  }

  async function testProxyById(proxyId, { skipTcpProbe = false } = {}) {
    const records = readVaultRecords();
    const idx = records.findIndex((r) => String(r.id) === String(proxyId));
    if (idx === -1) {
      throw Object.assign(new Error('Không tìm thấy Proxy trong kho lưu trữ.'), { status: 404 });
    }
    const proxyUrl = resolveVaultUrl(records[idx]);
    if (!proxyUrl) {
      throw Object.assign(new Error('Proxy không hợp lệ hoặc thiếu URL.'), { status: 400 });
    }
    parseSocksProxy(proxyUrl, 'Proxy', { allowLocal: true });

    const probe = skipTcpProbe
      ? { ok: true, latencyMs: 0, error: null }
      : await probeProxyTcpLatency(proxyUrl, 3500);
    records[idx] = {
      ...records[idx],
      lastTestedAt: new Date().toISOString(),
      lastTestOk: Boolean(probe.ok),
      lastLatencyMs: probe.latencyMs ?? null
    };
    writeVaultRecords(records);

    const snap = await buildSnapshot();
    return {
      ok: Boolean(probe.ok),
      latencyMs: probe.latencyMs ?? null,
      error: probe.error || null,
      message: probe.ok
        ? (skipTcpProbe ? 'Cấu hình Proxy hợp lệ.' : `Kết nối Proxy thành công! Ping TCP: ${probe.latencyMs}ms.`)
        : `Không thể kết nối tới Proxy (${probe.error}).`,
      proxy: snap.proxies.find((p) => p.id === records[idx].id) || null
    };
  }

  async function updateProxyRecord(proxyId, { note, rawProxy, proxy, clearPassword = false } = {}) {
    const snap = await buildSnapshot();
    const idx = snap.records.findIndex((r) => String(r.id) === String(proxyId));
    if (idx === -1) {
      throw Object.assign(new Error('Không tìm thấy Proxy trong kho lưu trữ.'), { status: 404 });
    }
    const current = snap.records[idx];
    const currentAssigned = snap.proxies.find((p) => p.id === current.id)?.assignedBotIds || [];
    const currentUrl = resolveVaultUrl(current);
    let currentPass = '';
    if (currentUrl) {
      try {
        currentPass = decodeURIComponent(new URL(currentUrl).password || '');
      } catch (_) {}
    }

    const nextRec = { ...current, updatedAt: new Date().toISOString() };
    let newProxyUrl = null;

    if (proxy && typeof proxy === 'object' && !Array.isArray(proxy)) {
      const nextProto = String(proxy.protocol || current.protocol || 'socks5').trim().toLowerCase() || 'socks5';
      const nextHost = String(proxy.host !== undefined ? proxy.host : current.host).trim();
      const nextPort = (proxy.port !== undefined && proxy.port !== '') ? proxy.port : current.port;
      const nextUser = String(proxy.username !== undefined ? proxy.username : (current.username || '')).trim();
      let nextPass = proxy.password !== undefined ? String(proxy.password) : '';
      if (!nextPass && !clearPassword && current.hasPassword && nextUser && currentPass) {
        nextPass = currentPass;
      }
      newProxyUrl = buildProxyUrlFromParts({
        protocol: nextProto,
        host: nextHost,
        port: nextPort,
        username: nextUser,
        password: nextPass
      });
      parseSocksProxy(newProxyUrl, 'Proxy', { allowLocal: true });
      const meta = parseProxyUrlToObject(newProxyUrl);
      nextRec.protocol = meta.protocol || 'socks5';
      nextRec.host = meta.host;
      nextRec.port = Number(meta.port);
      nextRec.username = meta.username || '';
      nextRec.password = meta.password || '';
      nextRec.hasPassword = Boolean(meta.password);
      nextRec.proxyUrl = newProxyUrl;
    } else if (rawProxy !== undefined && String(rawProxy || '').trim() !== '') {
      const parsed = parseFlexibleProxyLine(rawProxy, current.note);
      if (parsed.skip) throw Object.assign(new Error('Chuỗi Proxy không được để trống.'), { status: 400 });
      let resolvedUrl = parsed.proxyUrl;
      let resolvedPass = parsed.password || '';
      if (!resolvedPass && !clearPassword && current.hasPassword && parsed.username && parsed.username === current.username && currentPass) {
        resolvedUrl = buildProxyUrlFromParts({
          protocol: parsed.protocol || 'socks5',
          host: parsed.host,
          port: parsed.port,
          username: parsed.username,
          password: currentPass
        });
        resolvedPass = currentPass;
      }
      parseSocksProxy(resolvedUrl, 'Proxy', { allowLocal: true });
      newProxyUrl = resolvedUrl;
      nextRec.protocol = parsed.protocol || 'socks5';
      nextRec.host = parsed.host;
      nextRec.port = Number(parsed.port);
      nextRec.username = parsed.username || '';
      nextRec.password = resolvedPass;
      nextRec.hasPassword = Boolean(resolvedPass);
      nextRec.proxyUrl = resolvedUrl;
    }

    const proxyEndpointChanged = Boolean(newProxyUrl && canonicalFullProxyUrl(newProxyUrl) !== canonicalFullProxyUrl(currentUrl));
    if (proxyEndpointChanged) {
      nextRec.lastTestedAt = null;
      nextRec.lastTestOk = null;
      nextRec.lastLatencyMs = null;
    }
    if (note !== undefined) {
      nextRec.note = String(note || '').trim().slice(0, 120);
    }

    snap.records[idx] = nextRec;
    writeVaultRecords(snap.records);

    const syncedBotIds = [];
    if (proxyEndpointChanged && currentAssigned.length) {
      for (const botId of currentAssigned) {
        await registry.updateBotProxy(botId, newProxyUrl);
        syncedBotIds.push(botId);
      }
    }
    const updated = await buildSnapshot();
    return {
      proxy: updated.proxies.find((p) => p.id === current.id) || null,
      proxies: updated.proxies,
      bots: updated.bots,
      syncedBotIds
    };
  }

  async function deleteProxies(proxyIds = [], { clearBots = true } = {}) {
    const idSet = new Set((Array.isArray(proxyIds) ? proxyIds : [proxyIds]).map((x) => String(x || '').trim()).filter(Boolean));
    if (!idSet.size) return { deletedCount: 0, clearedBotIds: [], proxies: (await buildSnapshot()).proxies };

    const snap = await buildSnapshot();
    const clearedBotIds = [];
    if (clearBots) {
      for (const p of snap.proxies) {
        if (idSet.has(p.id)) {
          for (const botId of p.assignedBotIds) {
            await registry.updateBotProxy(botId, null);
            clearedBotIds.push(botId);
          }
        }
      }
    }

    const remaining = snap.records.filter((r) => !idSet.has(String(r.id)));
    const deletedCount = snap.records.length - remaining.length;
    writeVaultRecords(remaining);
    const updated = await buildSnapshot();
    return { deletedCount, clearedBotIds, proxies: updated.proxies, bots: updated.bots };
  }

  async function exportProxiesText(format = 'url') {
    const records = readVaultRecords();
    const fmt = String(format || 'url').toLowerCase();
    const lines = [];
    for (const rec of records) {
      const url = resolveVaultUrl(rec);
      if (!url) continue;
      if (fmt === 'colon') {
        try {
          const u = new URL(url);
          const host = u.hostname.replace(/^\[|\]$/g, '');
          const port = u.port;
          const user = decodeURIComponent(u.username || '');
          const pass = decodeURIComponent(u.password || '');
          lines.push(user ? `${host}:${port}:${user}:${pass}` : `${host}:${port}`);
        } catch {
          lines.push(url);
        }
      } else {
        lines.push(url);
      }
    }
    return lines.join('\n');
  }

  return {
    listSnapshot: buildSnapshot,
    importProxies,
    assignProxyToBots,
    testProxyById,
    updateProxyRecord,
    deleteProxies,
    exportProxiesText
  };
}

module.exports = {
  PROXY_VAULT_SETTING_KEY,
  parseFlexibleProxyLine,
  parseProxyBatchInput,
  parseProxyUrlToObject,
  buildProxyUrlFromParts,
  canonicalProxyKey,
  canonicalFullProxyUrl,
  probeProxyTcpLatency,
  createProxyVaultService
};
