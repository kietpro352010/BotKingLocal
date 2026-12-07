// ============================================================================
// KBOT LOCAL EDITION — SSE STREAM, COMMAND PALETTE (CTRL+K) & AUTO BOOT
// ============================================================================

let _managerSseSource = null;
let _managerSseConnected = false;
let _managerSseReconnecting = false;
let _managerSseRetryCount = 0;
let _managerSseReconnectTimer = null;
let _managerSsePulseDebounceTimer = null;
let _managerSsePendingWildcard = false;
const _managerSsePendingWorkerIds = new Set();
let _managerSseLastRev = 0;

function isManagerSseOpen() {
  return Boolean(_managerSseSource && _managerSseConnected && (_managerSseSource.readyState === 1 || _managerSseSource.readyState === undefined));
}
window.isManagerSseOpen = isManagerSseOpen;

function scheduleManagerSsePulseFlush() {
  if (_managerSsePulseDebounceTimer) return;
  _managerSsePulseDebounceTimer = setTimeout(async () => {
    _managerSsePulseDebounceTimer = null;
    if (document.hidden) return;
    const wildcard = _managerSsePendingWildcard;
    const ids = new Set(_managerSsePendingWorkerIds);
    _managerSsePendingWildcard = false;
    _managerSsePendingWorkerIds.clear();
    if (selectedBotId === null) {
      await refreshHome();
    } else if (wildcard || ids.has(String(selectedBotId))) {
      await refreshDetail(false);
    }
  }, 150);
}

function closeManagerSseStream(resetRetry = true) {
  if (_managerSseReconnectTimer) { clearTimeout(_managerSseReconnectTimer); _managerSseReconnectTimer = null; }
  if (_managerSsePulseDebounceTimer) { clearTimeout(_managerSsePulseDebounceTimer); _managerSsePulseDebounceTimer = null; }
  _managerSsePendingWorkerIds.clear();
  _managerSsePendingWildcard = false;
  _managerSseConnected = false;
  if (resetRetry) { _managerSseRetryCount = 0; _managerSseReconnecting = false; }
  if (_managerSseSource) {
    const src = _managerSseSource;
    _managerSseSource = null;
    try { src.close(); } catch (_) {}
  }
}

function connectManagerSseStream() {
  if (typeof EventSource === 'undefined' || document.hidden || navigator.onLine === false) return;
  if (_managerSseSource && _managerSseSource.readyState !== 2) return;
  closeManagerSseStream(false);
  const sseUrl = _managerSseLastRev > 0 ? ('/api/manager/stream?lastRev=' + _managerSseLastRev) : '/api/manager/stream';
  let es = null;
  try { es = new EventSource(sseUrl); } catch (_) { return; }
  _managerSseSource = es;

  const markOk = () => {
    if (_managerSseSource !== es) return;
    _managerSseConnected = true;
    _managerSseReconnecting = false;
    _managerSseRetryCount = 0;
    updateLiveSyncIndicators('ok');
    scheduleNextManagerPoll();
  };
  es.onopen = markOk;
  es.addEventListener('connected', ev => {
    if (_managerSseSource !== es) return;
    markOk();
    try {
      const d = JSON.parse(ev.data || '{}');
      if (d.rev > 0) _managerSseLastRev = d.rev;
    } catch (_) {}
  });
  es.addEventListener('fleet_pulse', ev => {
    if (_managerSseSource !== es) return;
    try {
      const p = JSON.parse(ev.data || '{}');
      if (p.rev > 0) _managerSseLastRev = p.rev;
      if (Array.isArray(p.workerIds) && p.workerIds.length) p.workerIds.forEach(id => _managerSsePendingWorkerIds.add(String(id)));
      else _managerSsePendingWildcard = true;
    } catch (_) { _managerSsePendingWildcard = true; }
    scheduleManagerSsePulseFlush();
  });
  es.onerror = () => {
    if (_managerSseSource !== es) return;
    closeManagerSseStream(false);
    if (!document.hidden && navigator.onLine !== false) {
      _managerSseReconnecting = true;
      updateLiveSyncIndicators('syncing', 'Đang kết nối lại luồng trực tiếp...');
      const delayMs = Math.min(20000, 1200 * Math.pow(2, Math.min(4, _managerSseRetryCount++)));
      _managerSseReconnectTimer = setTimeout(() => { _managerSseReconnectTimer = null; connectManagerSseStream(); }, delayMs);
    }
    scheduleNextManagerPoll();
  };
}

// ---- Command Palette (Ctrl+K / /) ----
let _cmdPaletteQuery = '';
let _cmdPaletteActiveIndex = 0;
let _cmdPaletteFilteredItems = [];
let _cmdPaletteReturnFocusEl = null;

function isCommandPaletteOpen() {
  const modal = document.getElementById('commandPaletteModal');
  return Boolean(modal && !modal.classList.contains('hidden'));
}

function buildCommandPaletteItems() {
  const items = [];
  bots.forEach(b => {
    const id = String(b.workerId || b.id);
    const num = b.botNumber || id;
    const uname = String(b.username || '').trim();
    const [dotColor, statusText] = statusMeta(b.status, b.available, !!b.manuallyStopped, b);
    items.push({
      id: 'bot:' + id,
      group: 'bots',
      numBadge: '#' + num,
      title: b.label || ('Bot #' + num),
      subtitle: (uname || 'Chưa cài nick MC') + ' • ' + (b.server || b.serverHost || 'kingmc.vn') + ' • ' + statusText,
      metaText: 'Mở chi tiết',
      dotColor,
      searchBlob: [id, num, b.label, uname, b.serverHost, b.ipAddress, ...(b.tags || [])].join(' ').toLowerCase(),
      run: () => openBot(id)
    });
  });

  items.push(
    { id: 'cmd:add-bot', group: 'commands', title: 'Thêm / Nhập danh sách Bot mới', subtitle: 'Tạo không giới hạn bot hoặc nhập user:pass[:proxy]', metaText: 'Tạo Bot', searchBlob: 'them nhap tao bot moi unlimited', run: () => openAddBotModal() },
    { id: 'cmd:start-all', group: 'commands', title: 'Bật toàn bộ Bot', subtitle: 'Khởi động tất cả bot hiện có', metaText: 'Lệnh chung', searchBlob: 'bat tat ca start all', run: () => void runAllAction('start') },
    { id: 'cmd:stop-all', group: 'commands', title: 'Dừng toàn bộ Bot', subtitle: 'Tạm dừng tất cả bot an toàn', metaText: 'Lệnh chung', searchBlob: 'dung tat ca stop all', run: () => void runAllAction('stop') },
    { id: 'cmd:proxies', group: 'commands', title: 'Mở Kho Proxy SOCKS5 Local', subtitle: 'Nhập .txt, kiểm tra độ trễ TCP và gán cho nhiều bot', metaText: 'Trang Proxy', searchBlob: 'kho proxy socks5 txt gan bot', run: () => navigateTo('proxies') },
    { id: 'cmd:backup', group: 'commands', title: 'Sao lưu & Khôi phục JSON', subtitle: 'Tạo snapshot hoặc tải tệp JSON cấu hình', metaText: 'Backup', searchBlob: 'sao luu backup snapshot json restore', run: () => navigateTo('backup') },
    { id: 'cmd:batch', group: 'commands', title: 'Đồng bộ Cài đặt hàng loạt', subtitle: 'Chỉnh Eco/Totem/Server/Spawn Commands/Hẹn giờ theo tag', metaText: 'Đồng bộ', searchBlob: 'dong bo cai dat batch settings server', run: () => openBatchSettingsModal() },
    { id: 'cmd:theme', group: 'commands', title: 'Đổi Giao Diện (Cosmic Theme)', subtitle: 'Chuyển giữa Galaxy, Ocean Abyss, Violet Dusk, Moonlight', metaText: 'Giao diện', searchBlob: 'doi giao dien theme mau sang toi', run: () => cycleDashboardCosmicMode() }
  );
  return items;
}

function normalizeSearchVi(str) {
  return String(str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
}

function renderCommandPaletteResults() {
  const listEl = document.getElementById('commandPaletteList');
  const countEl = document.getElementById('commandPaletteCount');
  const inputEl = document.getElementById('commandPaletteInput');
  if (!listEl) return;
  const allItems = buildCommandPaletteItems();
  const qNorm = normalizeSearchVi(_cmdPaletteQuery);
  const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
  _cmdPaletteFilteredItems = !tokens.length
    ? allItems
    : allItems.filter(item => tokens.every(tok => normalizeSearchVi(item.searchBlob + ' ' + item.title + ' ' + item.subtitle).includes(tok)));
  if (countEl) countEl.textContent = _cmdPaletteFilteredItems.length + ' mục';
  if (_cmdPaletteActiveIndex >= _cmdPaletteFilteredItems.length) _cmdPaletteActiveIndex = 0;
  if (_cmdPaletteActiveIndex < 0) _cmdPaletteActiveIndex = Math.max(0, _cmdPaletteFilteredItems.length - 1);
  if (!_cmdPaletteFilteredItems.length) {
    listEl.innerHTML = '<div class="cmd-palette-empty">Không tìm thấy mục nào khớp <strong>' + escapeHtml(_cmdPaletteQuery) + '</strong>.</div>';
    return;
  }
  const groupTitles = { bots: 'Danh sách Bot', commands: 'Lệnh nhanh KBOT Local' };
  let lastGroup = '';
  listEl.innerHTML = _cmdPaletteFilteredItems.map((item, idx) => {
    let head = '';
    if (item.group !== lastGroup) {
      lastGroup = item.group;
      head = '<div class="cmd-palette-group-label">' + escapeHtml(groupTitles[item.group] || 'Mục') + '</div>';
    }
    const isActive = idx === _cmdPaletteActiveIndex;
    if (isActive && inputEl) inputEl.setAttribute('aria-activedescendant', 'cmdPaletteOpt_' + idx);
    return head + '<button type="button" id="cmdPaletteOpt_' + idx + '" role="option" aria-selected="' + isActive + '" class="cmd-palette-item' + (isActive ? ' is-active' : '') + '" onclick="executeCommandPaletteItem(' + idx + ')">' +
      '<span class="cmd-palette-item-main">' +
        (item.dotColor ? '<span class="pulse-status-dot ' + escapeHtml(item.dotColor) + '"></span>' : '⚡') +
        '<span class="cmd-palette-item-text">' +
          '<span class="cmd-palette-item-title">' + (item.numBadge ? '<span class="cmd-palette-bot-num">' + escapeHtml(item.numBadge) + '</span>' : '') + escapeHtml(item.title) + '</span>' +
          '<span class="cmd-palette-item-sub">' + escapeHtml(item.subtitle) + '</span>' +
        '</span>' +
      '</span><span class="cmd-palette-item-meta">' + escapeHtml(item.metaText) + '</span></button>';
  }).join('');
}

function moveCommandPaletteSelection(delta) {
  const len = _cmdPaletteFilteredItems.length;
  if (!len) return;
  _cmdPaletteActiveIndex = (_cmdPaletteActiveIndex + delta + len) % len;
  renderCommandPaletteResults();
  document.getElementById('cmdPaletteOpt_' + _cmdPaletteActiveIndex)?.scrollIntoView?.({ block: 'nearest' });
}
function executeCommandPaletteItem(index) {
  const idx = index !== undefined ? Number(index) : _cmdPaletteActiveIndex;
  const item = _cmdPaletteFilteredItems[idx];
  if (!item || typeof item.run !== 'function') return;
  closeCommandPalette({ restoreFocus: false });
  item.run();
}
function onCommandPaletteInput(value) { _cmdPaletteQuery = String(value || ''); _cmdPaletteActiveIndex = 0; renderCommandPaletteResults(); }
function openCommandPalette(initialQuery = '') {
  const modal = document.getElementById('commandPaletteModal');
  if (!modal) return;
  if (!isCommandPaletteOpen()) _cmdPaletteReturnFocusEl = document.activeElement;
  _cmdPaletteQuery = typeof initialQuery === 'string' ? initialQuery : '';
  _cmdPaletteActiveIndex = 0;
  modal.classList.remove('hidden');
  trapModalFocus(modal);
  const input = document.getElementById('commandPaletteInput');
  if (input) { input.value = _cmdPaletteQuery; input.focus?.(); input.select?.(); }
  renderCommandPaletteResults();
}
function closeCommandPalette(options = {}) {
  const modal = document.getElementById('commandPaletteModal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  _cmdPaletteQuery = ''; _cmdPaletteFilteredItems = [];
  if (options.restoreFocus !== false && _cmdPaletteReturnFocusEl?.focus) {
    try { _cmdPaletteReturnFocusEl.focus(); } catch (_) {}
  }
}
window.executeCommandPaletteItem = executeCommandPaletteItem;
window.onCommandPaletteInput = onCommandPaletteInput;
window.openCommandPalette = openCommandPalette;
window.closeCommandPalette = closeCommandPalette;

window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || '').toLowerCase() === 'k') {
    e.preventDefault();
    if (isCommandPaletteOpen()) closeCommandPalette();
    else openCommandPalette();
    return;
  }
  if (isCommandPaletteOpen()) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { e.preventDefault(); closeCommandPalette(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); moveCommandPaletteSelection(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveCommandPaletteSelection(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); executeCommandPaletteItem(_cmdPaletteActiveIndex); }
    return;
  }
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const tag = String(e.target?.tagName || '').toUpperCase();
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || e.target?.isContentEditable) return;
    if (document.querySelector('.modal:not(.hidden)')) return;
    e.preventDefault();
    openCommandPalette();
  }
});

// ---- Adaptive Polling & Auto Boot (Zero Login) ----
var lastUserActivityAt = Date.now();
window.__kbotLastActivityAt = lastUserActivityAt;
['mousemove', 'keydown', 'touchstart', 'scroll'].forEach(evt => {
  window.addEventListener(evt, () => {
    const wasIdleLong = (Date.now() - lastUserActivityAt) > 90000;
    lastUserActivityAt = Date.now();
    window.__kbotLastActivityAt = lastUserActivityAt;
    if (wasIdleLong && typeof window.__kbotRefreshAppCosmicEngine === 'function') window.__kbotRefreshAppCosmicEngine();
  }, { passive: true });
});

function scheduleNextManagerPoll() {
  if (managerPollTimerId) { clearTimeout(managerPollTimerId); managerPollTimerId = null; }
  if (!document.hidden) connectManagerSseStream();
  const sseAlive = isManagerSseOpen();
  const hasActiveGui = selectedBotId !== null && detailBot && Boolean(detailBot.currentWindow);
  const delay = document.hidden
    ? 30000
    : (sseAlive ? (hasActiveGui ? 8000 : (selectedBotId !== null ? 10000 : 18000)) : (hasActiveGui ? 3500 : (selectedBotId !== null ? 5000 : 7000)));
  managerPollTimerId = setTimeout(async () => {
    managerPollTimerId = null;
    if (document.hidden) return;
    try {
      if (!routeResolving) {
        if (selectedBotId === null) {
          if (currentNavPage === 'dashboard') await refreshHome();
        } else {
          await refreshDetail(false);
        }
      }
    } finally {
      if (!document.hidden) scheduleNextManagerPoll();
    }
  }, delay);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    closeManagerSseStream(true);
    updateLiveSyncIndicators('paused');
    if (managerPollTimerId) { clearTimeout(managerPollTimerId); managerPollTimerId = null; }
    return;
  }
  updateLiveSyncIndicators('syncing', 'Đang đồng bộ lại...');
  lastUserActivityAt = Date.now();
  window.__kbotLastActivityAt = lastUserActivityAt;
  connectManagerSseStream();
  if (selectedBotId === null) void refreshHome();
  else void refreshDetail(false);
  scheduleNextManagerPoll();
});

window.addEventListener('offline', () => {
  closeManagerSseStream(true);
  document.getElementById('networkOfflineBanner')?.classList.remove('hidden');
});
window.addEventListener('online', () => {
  document.getElementById('networkOfflineBanner')?.classList.add('hidden');
  connectManagerSseStream();
  if (selectedBotId === null) void refreshHome();
  else void refreshDetail(true);
  scheduleNextManagerPoll();
});

setInterval(() => {
  if (!document.hidden) {
    if (typeof updateDetailUptime === 'function') updateDetailUptime();
    updateLiveSyncIndicators();
  }
}, 1000);

(async function bootLocalDashboard() {
  updateSoundAlertButton();
  initDetailChatInputHistory();
  const routed = await resolveRouteFromUrl();
  if (!routed) await refreshHome();
  connectManagerSseStream();
  scheduleNextManagerPoll();
})();
