// ============================================================================
// KBOT LOCAL EDITION — CORE STATE, TELEMETRY HELPERS & BOT CARDS
// ============================================================================

let currentUser = window.__INITIAL_USER__ || {
  id: 'local-owner',
  username: 'Local Owner',
  role: 'admin',
  allowAccountChange: true
};

let bots = [];
let selectedBotId = null;
let detailBot = null;
let detailInventory = null;
let detailAutoChatSchedules = [];
let detailBotSchedules = [];
let detailSettingsDirty = false;
let detailAutoChatDirty = false;
let detailBotScheduleDirty = false;
let detailSettingsSaveInFlight = false;
let detailAutoChatSaveInFlight = false;
let detailBotScheduleSaveInFlight = false;
let detailLifecycleActionInFlight = false;
let detailAccountSaveInFlight = false;
let detailRefreshGeneration = 0;
let detailRequestInFlight = false;
let detailRefreshQueued = false;
let detailInventoryBusy = false;
let detailDragged = null;
let draggedBotId = null;
let lastHomeSig = '';
let lastEventRevision = -1;
let lastChatRevision = -1;
let lastPositionHistoryRevision = -1;
let lastPositionHistoryFetchedAt = 0;
let eventLoading = false;
let chatLoading = false;
let eventLoadingGen = 0;
let chatLoadingGen = 0;
let uptimeSyncAt = Date.now();
let routeResolving = false;
let allLifecycleActionInFlight = false;
let managerPollTimerId = null;

let _lastSyncState = 'connecting';
let _lastSyncCustomText = '';
let _lastSyncSuccessAt = 0;
let _fleetActionFeedback = null;
let _fleetActionClearTimer = null;
let _detailActionFeedback = null;
let _detailActionClearTimer = null;
const _botActionFeedbackMap = new Map();
const _botActionClearTimers = new Map();
const _detailSessionTrailMap = new Map();

function getWorkerLockInfo() {
  return { locked: false, reason: '', message: '' };
}
window.getWorkerLockInfo = getWorkerLockInfo;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

function announceGlobalStatus(text) {
  const el = document.getElementById('globalSrLiveRegion');
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = String(text || ''); }, 20);
}
window.announceGlobalStatus = announceGlobalStatus;

let _toastTimer = null;
function showToast(message, tone = 'info', durationMs = 3200) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = String(message || '');
  el.className = 'toast show' + (tone ? ' is-' + tone : '');
  announceGlobalStatus(message);
  if (_toastTimer) clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    el.className = 'toast';
  }, Math.max(1200, Number(durationMs) || 3200));
}
window.showToast = showToast;

async function copyToClipboard(text, label = 'Nội dung', btn = null) {
  const value = String(text ?? '');
  if (!value) return;
  let copied = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      copied = true;
    }
  } catch (_) {}
  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      ta.remove();
    } catch (_) {}
  }
  if (copied) {
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = '✓';
      setTimeout(() => { btn.textContent = prev; }, 1100);
    }
    showToast('Đã copy ' + label + ': ' + value, 'success', 2000);
  } else {
    showToast('Không thể copy tự động — vui lòng copy thủ công.', 'warning');
  }
}
window.copyToClipboard = copyToClipboard;

function formatHardwareMetric(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n >= 100 ? String(Math.round(n)) : (Math.round(n * 10) / 10).toString();
}
window.formatHardwareMetric = formatHardwareMetric;

function formatUptimeShort(secInput) {
  const sec = Math.max(0, Math.floor(Number(secInput || 0)));
  if (sec <= 0) return '0m';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return h + 'h ' + m + 'm';
  if (m > 0) return m + 'm ' + s + 's';
  return s + 's';
}

function formatRelativeAgeVi(iso) {
  if (!iso) return 'Chưa có';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Chưa có';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 5) return 'Vừa xong';
  if (diffSec < 60) return diffSec + ' giây trước';
  if (diffSec < 3600) return Math.floor(diffSec / 60) + ' phút trước';
  return Math.floor(diffSec / 3600) + ' giờ trước';
}
window.formatRelativeAgeVi = formatRelativeAgeVi;

function formatRelativeSyncAge(ms) {
  if (!ms) return 'Chưa đồng bộ';
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 3) return 'Vừa xong';
  if (sec < 60) return sec + 's trước';
  return Math.floor(sec / 60) + 'm trước';
}

function humanizeBotLocationVi(locState, dimension) {
  const st = String(locState || '').toLowerCase();
  const dim = String(dimension || '').toLowerCase();
  const cleanDim = (dim && dim !== 'unknown') ? dim : '';
  const dimName = cleanDim.includes('nether')
    ? 'Địa Ngục (Nether)'
    : (cleanDim.includes('end') ? 'The End' : (cleanDim ? 'Thế giới chính' : ''));
  if (st === 'login' || st === 'authenticating') return 'Sảnh Đăng Nhập';
  if (st === 'lobby' || st === 'entering') return 'Sảnh Lobby' + (dimName ? ' (' + dimName + ')' : '');
  if (st === 'other' || st === 'gameplay' || st === 'afk' || st === 'world' || st === 'online') {
    return 'Trong Cụm Game' + (dimName ? ' (' + dimName + ')' : '');
  }
  return dimName || 'Chưa vào game';
}
window.humanizeBotLocationVi = humanizeBotLocationVi;

function humanizeBotErrorForUser(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (lower.includes('econnrefused')) return 'Máy chủ hoặc Proxy từ chối kết nối (ECONNREFUSED).';
  if (lower.includes('etimedout') || lower.includes('timed out')) return 'Kết nối tới Server/Proxy bị quá thời gian (Timeout).';
  if (lower.includes('enotfound') || lower.includes('eai_again')) return 'Không tìm thấy địa chỉ Server/Proxy (Lỗi DNS).';
  if (lower.includes('econnreset') || lower.includes('socket closed')) return 'Kết nối mạng bị ngắt đột ngột bởi Server hoặc Proxy.';
  if (lower.includes('socks') && (lower.includes('auth') || lower.includes('reject') || lower.includes('fail'))) {
    return 'Lỗi xác thực hoặc kết nối Proxy SOCKS5 (kiểm tra IP/Port/User/Pass Proxy).';
  }
  if (lower.includes('already connected') || lower.includes('already logged in')) {
    return 'Tài khoản này hiện đang online ở phiên khác trên Server.';
  }
  if (lower.includes('connection throttled') || lower.includes('too fast') || lower.includes('wait before reconnecting')) {
    return 'Kết nối quá nhanh — Server đang giới hạn chống spam, bot sẽ tự thử lại.';
  }
  if (lower.includes('outdated client') || lower.includes('outdated server') || lower.includes('unsupported protocol')) {
    return 'Sai phiên bản Minecraft — hãy chỉnh đúng Phiên bản MC trong Cài đặt Bot.';
  }
  if (s.length > 140) return s.slice(0, 137) + '...';
  return s;
}
window.humanizeBotErrorForUser = humanizeBotErrorForUser;

function isBotIntentionallyStopped(bot) {
  if (!bot) return false;
  const st = String(bot.status || '').toLowerCase();
  return Boolean(bot.manuallyStopped || st === 'stopped');
}
window.isBotIntentionallyStopped = isBotIntentionallyStopped;

function isDetailBotOfflineOrStopped(bot) {
  if (!bot) return true;
  if (isBotIntentionallyStopped(bot)) return true;
  const st = String(bot.status || '').toLowerCase();
  return ['offline', 'kicked', 'error', 'banned', 'ip_limited'].includes(st);
}
window.isDetailBotOfflineOrStopped = isDetailBotOfflineOrStopped;

function isBotUnreachable(bot) {
  return Boolean(bot && bot.available === false);
}
window.isBotUnreachable = isBotUnreachable;

function statusMeta(status, available, manuallyStopped, bot) {
  const st = String(status || '').toLowerCase();
  if (manuallyStopped || st === 'stopped') return ['gray', 'ĐÃ DỪNG', 'stopped'];
  if (available === false) return ['red', 'MẤT KẾT NỐI', 'error'];
  if (st === 'afk') return ['green', 'ĐANG TREO AFK', 'afk'];
  if (st === 'online' || bot?.online) return ['green', 'TRONG GAME', 'online'];
  if (st === 'entering') return ['yellow', 'ĐANG VÀO CỤM', 'entering'];
  if (st === 'authenticating') return ['yellow', 'ĐANG ĐĂNG NHẬP', 'authenticating'];
  if (st === 'connecting' || st === 'waking') return ['yellow', 'ĐANG KẾT NỐI', 'connecting'];
  if (st === 'maintenance') return ['yellow', 'NGHỈ BẢO TRÌ', 'maintenance'];
  if (st === 'banned') return ['red', 'TÀI KHOẢN BỊ BAN', 'banned'];
  if (st === 'ip_limited') return ['yellow', 'GIỚI HẠN IP', 'ip_limited'];
  if (st === 'kicked') return ['red', 'BỊ KICK', 'kicked'];
  if (st === 'error') return ['red', 'LỖI KẾT NỐI', 'error'];
  return ['gray', 'NGOẠI TUYẾN', 'offline'];
}
window.statusMeta = statusMeta;

function updateLiveSyncIndicators(state, customText) {
  if (state !== undefined) {
    _lastSyncState = state;
    _lastSyncCustomText = customText || '';
    if (state === 'ok') _lastSyncSuccessAt = Date.now();
  }
  let dotClass = 'green';
  let pillExtra = '';
  let text = 'Trực tiếp';

  if (_lastSyncState === 'paused') {
    dotClass = 'yellow';
    text = 'Tạm dừng (tab ẩn)';
  } else if (_lastSyncState === 'syncing') {
    dotClass = 'blue';
    text = customText || 'Đang đồng bộ...';
  } else if (_lastSyncState === 'error') {
    dotClass = 'red';
    pillExtra = 'is-error';
    text = _lastSyncCustomText || 'Mất đồng bộ — đang thử lại';
  } else if (_lastSyncSuccessAt > 0) {
    dotClass = 'green';
    text = 'Trực tiếp • ' + formatRelativeSyncAge(_lastSyncSuccessAt);
  } else {
    dotClass = 'yellow';
    text = _lastSyncCustomText || 'Đang kết nối dữ liệu...';
  }

  if (typeof document === 'undefined') return;
  [['homeSyncStatusPill', 'homeSyncStatusDot', 'homeSyncStatusText'], ['detailSyncStatusPill', 'detailSyncStatusDot', 'detailSyncStatusText']].forEach(([pillId, dotId, txtId]) => {
    const pill = document.getElementById(pillId);
    const dot = document.getElementById(dotId);
    const txt = document.getElementById(txtId);
    if (pill) pill.className = 'live-sync-pill' + (pillExtra ? (' ' + pillExtra) : '');
    if (dot) dot.className = 'pulse-status-dot ' + dotClass;
    if (txt) txt.textContent = text;
  });
}
window.updateLiveSyncIndicators = updateLiveSyncIndicators;

function renderActionFeedbackBanner(containerId, feedbackObj, dismissFnName) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!feedbackObj || !feedbackObj.title) {
    el.className = 'action-feedback-banner hidden';
    el.innerHTML = '';
    return;
  }
  const tone = feedbackObj.busy ? 'is-busy' : ('is-' + (feedbackObj.tone || 'info'));
  const iconHtml = feedbackObj.busy
    ? '<progress class="loading-spinner" aria-label="Đang thực hiện"></progress>'
    : '<span class="pulse-status-dot ' + (feedbackObj.tone === 'success' ? 'green' : feedbackObj.tone === 'warning' ? 'yellow' : feedbackObj.tone === 'error' ? 'red' : 'blue') + '" aria-hidden="true"></span>';
  const dismissHtml = !feedbackObj.busy && dismissFnName
    ? '<button type="button" class="small" onclick="' + dismissFnName + '()" aria-label="Đóng thông báo">Đã hiểu</button>'
    : '';
  el.className = 'action-feedback-banner ' + tone;
  el.innerHTML =
    '<div class="action-feedback-main">' +
      iconHtml +
      '<div style="min-width:0;">' +
        '<div class="action-feedback-title">' + escapeHtml(feedbackObj.title) + '</div>' +
        (feedbackObj.detail ? ('<div class="action-feedback-sub">' + escapeHtml(feedbackObj.detail) + '</div>') : '') +
      '</div>' +
    '</div>' +
    (feedbackObj.actionHtml || '') +
    dismissHtml;
}

function setFleetActionFeedback(state) {
  if (_fleetActionClearTimer) { clearTimeout(_fleetActionClearTimer); _fleetActionClearTimer = null; }
  _fleetActionFeedback = state ? { ...state, updatedAt: Date.now() } : null;
  renderActionFeedbackBanner('fleetActionBanner', _fleetActionFeedback, 'clearFleetActionFeedback');
  if (state?.title) announceGlobalStatus(state.title + (state.detail ? '. ' + state.detail : ''));
  if (_fleetActionFeedback && !_fleetActionFeedback.busy && _fleetActionFeedback.tone === 'success') {
    _fleetActionClearTimer = setTimeout(() => {
      _fleetActionFeedback = null;
      renderActionFeedbackBanner('fleetActionBanner', null, 'clearFleetActionFeedback');
    }, 5000);
  }
}
function clearFleetActionFeedback() { setFleetActionFeedback(null); }
window.setFleetActionFeedback = setFleetActionFeedback;
window.clearFleetActionFeedback = clearFleetActionFeedback;

function setDetailActionFeedback(state) {
  if (_detailActionClearTimer) { clearTimeout(_detailActionClearTimer); _detailActionClearTimer = null; }
  _detailActionFeedback = state ? { ...state, updatedAt: Date.now() } : null;
  renderActionFeedbackBanner('detailActionBanner', _detailActionFeedback, 'clearDetailActionFeedback');
  if (state?.title) announceGlobalStatus(state.title + (state.detail ? '. ' + state.detail : ''));
  if (_detailActionFeedback && !_detailActionFeedback.busy && _detailActionFeedback.tone === 'success') {
    _detailActionClearTimer = setTimeout(() => {
      _detailActionFeedback = null;
      renderActionFeedbackBanner('detailActionBanner', null, 'clearDetailActionFeedback');
    }, 5000);
  }
}
function clearDetailActionFeedback() { setDetailActionFeedback(null); }
window.setDetailActionFeedback = setDetailActionFeedback;
window.clearDetailActionFeedback = clearDetailActionFeedback;

function setBotActionFeedback(botId, state) {
  const key = String(botId || '');
  if (!key) return;
  const oldTimer = _botActionClearTimers.get(key);
  if (oldTimer) { clearTimeout(oldTimer); _botActionClearTimers.delete(key); }
  if (!state) {
    _botActionFeedbackMap.delete(key);
  } else {
    const entry = { ...state, updatedAt: Date.now() };
    _botActionFeedbackMap.set(key, entry);
    if (!entry.busy && entry.tone === 'success') {
      const t = setTimeout(() => {
        _botActionFeedbackMap.delete(key);
        _botActionClearTimers.delete(key);
        if (typeof selectedBotId === 'undefined' || selectedBotId === null) {
          if (typeof filterBots === 'function') filterBots();
        }
      }, 4500);
      _botActionClearTimers.set(key, t);
    }
  }
  if (state?.title) announceGlobalStatus(state.title + (state.detail ? '. ' + state.detail : ''));
  if (typeof selectedBotId !== 'undefined' && String(selectedBotId) === key) {
    setDetailActionFeedback(state);
  }
}
window.setBotActionFeedback = setBotActionFeedback;

function summarizeBotProtections(bot) {
  const s = bot?.settings || {};
  const hasSettings = Boolean(bot && (bot.settings || bot.ecoMode !== undefined));
  return [
    { key: 'eco', label: 'Eco RAM', enabled: hasSettings ? (s.ecoMode !== false && bot?.ecoMode !== false) : true },
    { key: 'totem', label: 'Auto-Totem', enabled: s.autoTotem !== false },
    { key: 'eat', label: 'Auto-Eat', enabled: s.antiHungry !== false },
    { key: 'reconnect', label: 'Auto-Reconnect', enabled: s.autoReconnect !== false },
    { key: 'afk', label: 'Anti-AFK', enabled: s.antiAfkKick !== false }
  ];
}
window.summarizeBotProtections = summarizeBotProtections;

function describeBotOperationalStage(bot) {
  if (!bot) {
    return { stageIndex: 0, steps: [], headlineVi: 'Chưa có dữ liệu bot', hintVi: '', tone: 'warn', needsAccountSetup: false };
  }
  const uname = String(bot.username || '').trim();
  const needsAccountSetup = !uname || uname === 'Chưa đặt';
  const rawStatus = String(bot.status || '').toLowerCase();
  const locState = String(bot.locationState || bot.locationKind || '').toLowerCase();
  const isStopped = Boolean(isBotIntentionallyStopped(bot));
  const rawErr = String(bot.lastError || bot.error || '');
  const cleanErr = rawErr.length > 100 ? (rawErr.slice(0, 97) + '...') : rawErr;

  let stageIndex = 1;
  let tone = 'warn';
  let headlineVi = '';
  let hintVi = '';

  if (isStopped) {
    stageIndex = 1;
    tone = 'idle';
    headlineVi = needsAccountSetup
      ? 'Đang dừng • Chưa cài tài khoản Minecraft'
      : 'Đã dừng theo lệnh của bạn';
    hintVi = needsAccountSetup
      ? 'Nhập tên nhân vật và mật khẩu (/login) trong mục Tài khoản rồi bấm "Lưu & Chạy lại ngay".'
      : 'Bấm "▶ Bật Bot" để khởi động kết nối tới máy chủ Minecraft.';
  } else if (needsAccountSetup) {
    stageIndex = 1;
    tone = 'warn';
    headlineVi = 'Chưa cài tài khoản Minecraft để đăng nhập';
    hintVi = 'Nhập tên nhân vật và mật khẩu (/login) ở cột bên trái rồi bấm "Lưu & Chạy lại ngay".';
  } else if (rawStatus === 'online' || rawStatus === 'afk' || bot.online) {
    stageIndex = 4;
    tone = 'ok';
    headlineVi = locState === 'lobby'
      ? 'Đã vào Sảnh (Lobby) — đang chuẩn bị vào cụm chơi'
      : 'Đang treo AFK ổn định trong game';
    hintVi = locState === 'lobby'
      ? 'Nếu bot ở Sảnh quá lâu, bấm "Vào Server (Slot 24)" trong bảng Chat & Lệnh.'
      : 'Auto-Totem, Auto-Eat, Anti-AFK và Eco RAM đang hoạt động tự động.';
  } else if (rawStatus === 'authenticating' || rawStatus === 'entering') {
    stageIndex = 3;
    tone = 'warn';
    headlineVi = rawStatus === 'authenticating'
      ? 'Đang đăng nhập (/login) vào máy chủ...'
      : 'Đang mở Menu chọn cụm để vào khu vực AFK...';
    hintVi = 'Thường mất 5–15 giây. Bạn có thể theo dõi cửa sổ GUI trực tiếp ở cột bên phải.';
  } else if (rawStatus === 'waking' || rawStatus === 'connecting') {
    stageIndex = 2;
    tone = 'warn';
    headlineVi = 'Đang kết nối tới máy chủ Minecraft...';
    hintVi = 'Bot đang thiết lập phiên kết nối' + (bot.proxyEnabled ? ' qua SOCKS5 Proxy.' : ' trực tiếp từ PC.');
  } else if (rawStatus === 'banned') {
    stageIndex = 1;
    tone = 'error';
    headlineVi = 'Máy chủ từ chối: Tài khoản MC đang bị khóa (Ban)';
    hintVi = 'Hãy đổi tài khoản Minecraft khác rồi bấm "Bật" lại.';
  } else if (rawStatus === 'maintenance') {
    stageIndex = 1;
    tone = 'warn';
    headlineVi = 'Đang tạm nghỉ bảo trì KingMC (04:30–05:30)';
    hintVi = 'Bot sẽ tự kết nối lại sau 05:30, hoặc tắt "Nghỉ bảo trì" trong Cài đặt để chạy ngay.';
  } else if (rawStatus === 'ip_limited') {
    stageIndex = 1;
    tone = 'warn';
    headlineVi = 'Máy chủ báo giới hạn IP kết nối';
    hintVi = 'Gán thêm SOCKS5 Proxy trong Kho Proxy cho bot này rồi kết nối lại.';
  } else {
    stageIndex = 1;
    tone = 'error';
    headlineVi = cleanErr || 'Bot bị ngắt kết nối hoặc vừa bị kick khỏi server';
    hintVi = 'Kiểm tra Nhật ký sự kiện hoặc bấm Bật lại / Reconnect.';
  }

  const steps = [
    { key: 'local', label: 'Local Core', sub: 'Sẵn sàng' },
    { key: 'server', label: 'Kết nối Server', sub: stageIndex >= 2 ? (bot.server || bot.serverHost || 'kingmc.vn') : (needsAccountSetup ? 'Thiếu nick MC' : 'Chờ bật') },
    { key: 'auth', label: 'Đăng nhập & Menu', sub: stageIndex >= 3 ? (stageIndex >= 4 ? 'Đã hoàn tất' : 'Đang xử lý') : 'Chưa vào' },
    { key: 'afk', label: 'Treo AFK', sub: stageIndex >= 4 ? (locState === 'lobby' ? 'Tại Sảnh' : 'Hoạt động') : 'Chờ vào game' }
  ].map((step, idx) => {
    const stepNum = idx + 1;
    let state = 'idle';
    if (stageIndex >= stepNum && (stepNum < 4 || stageIndex === 4)) {
      if (stageIndex === stepNum && tone === 'warn') state = 'active';
      else state = 'done';
    } else if (tone === 'error' && stageIndex === idx) {
      state = 'error';
    }
    return { ...step, state, stepNum };
  });

  return { stageIndex, steps, headlineVi, hintVi, tone, needsAccountSetup };
}
window.describeBotOperationalStage = describeBotOperationalStage;

function syncFormDirtyBadges() {
  if (typeof document === 'undefined') return;
  const setBadge = (id, dirty, cleanLabel) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = 'panel-sync-badge ' + (dirty ? 'is-dirty' : 'is-saved');
    el.textContent = dirty ? '● Có thay đổi chưa lưu' : (cleanLabel || '✓ Đã đồng bộ');
  };
  setBadge('detailSettingsSyncBadge', Boolean(detailSettingsDirty), '✓ Đã đồng bộ');
  setBadge('detailAutoChatSyncBadge', Boolean(detailAutoChatDirty), '✓ Đã đồng bộ');
  setBadge('detailBotScheduleSyncBadge', Boolean(detailBotScheduleDirty), '✓ Đã đồng bộ');
  const uIn = document.getElementById('detailUsernameInput');
  const pIn = document.getElementById('detailPasswordInput');
  const accDirty = Boolean((uIn && uIn.getAttribute('data-dirty') === 'true') || (pIn && pIn.getAttribute('data-dirty') === 'true'));
  setBadge('detailAccountSyncBadge', accDirty, '✓ Đã lưu');
}
window.syncFormDirtyBadges = syncFormDirtyBadges;

function invalidateDetailReads() {
  detailRefreshGeneration++;
  return detailRefreshGeneration;
}

async function requestJson(url, options = {}) {
  const controller = new AbortController();
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Math.max(1000, Math.min(60000, Number(options.timeoutMs)))
    : 15000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { ...(options.headers || {}) };
  const requestOptions = { ...options, headers, cache: 'no-store', credentials: 'same-origin', signal: controller.signal };
  delete requestOptions.timeoutMs;
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData) && !(options.body instanceof URLSearchParams) && !(typeof Blob !== 'undefined' && options.body instanceof Blob)) {
    if (!headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
    requestOptions.body = JSON.stringify(options.body);
  } else if (typeof options.body === 'string' && !headers['Content-Type'] && !headers['content-type']) {
    const trimmedBody = options.body.trim();
    if ((trimmedBody.startsWith('{') && trimmedBody.endsWith('}')) || (trimmedBody.startsWith('[') && trimmedBody.endsWith(']'))) {
      headers['Content-Type'] = 'application/json';
    }
  }
  try {
    const response = await fetch(url, requestOptions);
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; }
    catch (_) { data = { raw: text }; }
    return { ok: response.ok, status: response.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: err && err.name === 'AbortError' ? 'Yêu cầu quá thời gian chờ.' : (err.message || 'Không thể kết nối KBOT Local Server.') } };
  } finally {
    clearTimeout(timer);
  }
}

function clampClientNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function setDetailSettingsDisabled(disabled) {
  document.querySelectorAll('#detailSettingEcoMode, #detailSettingAutoTotem, #detailSettingAntiHungry, #detailSettingAutoReconnect, #detailSettingAntiAfkKick, #detailSettingMaintenancePause, #detailSpawnCommands, #detailServerHostInput, #detailMcVersionInput, #detailSettingJoinSlot, #detailSettingJoinCommand, #saveDetailSettingsButton')
    .forEach(el => { el.disabled = Boolean(disabled); });
}

function markDetailSettingsDirty() {
  detailSettingsDirty = true;
  syncFormDirtyBadges();
}
window.markDetailSettingsDirty = markDetailSettingsDirty;

function setDetailAutoChatDisabled(disabled) {
  document.querySelectorAll('#detailAutoChatPanel button, #detailAutoChatPanel input, #detailAutoChatPanel select, #detailAutoChatPanel textarea')
    .forEach(el => { el.disabled = Boolean(disabled); });
}

function setDetailBotScheduleDisabled(disabled) {
  document.querySelectorAll('#detailBotSchedulePanel button, #detailBotSchedulePanel input, #detailBotSchedulePanel select, #detailBotSchedulePanel textarea')
    .forEach(el => { el.disabled = Boolean(disabled); });
}

document.addEventListener('click', event => {
  const copyIpBtn = event.target?.closest?.('.btn-copy-bot-ip');
  if (copyIpBtn && copyIpBtn.dataset.ip && copyIpBtn.dataset.ip !== '--') {
    event.stopPropagation();
    copyToClipboard(copyIpBtn.dataset.ip, 'IP Bot', copyIpBtn);
  }
});

document.addEventListener('input', event => {
  if (event.target?.closest?.('#detailAutoChatSchedules')) {
    detailAutoChatDirty = true;
    syncFormDirtyBadges();
    return;
  }
  if (event.target?.id === 'detailBotScheduleEnabled' || event.target?.closest?.('#detailBotSchedules')) {
    detailBotScheduleDirty = true;
    syncFormDirtyBadges();
    return;
  }
  if (['detailSettingEcoMode','detailSettingAutoTotem','detailSettingAntiHungry','detailSettingAutoReconnect','detailSettingAntiAfkKick','detailSettingMaintenancePause','detailSpawnCommands','detailServerHostInput','detailMcVersionInput','detailSettingJoinSlot','detailSettingJoinCommand'].includes(event.target?.id)) {
    detailSettingsDirty = true;
    syncFormDirtyBadges();
    return;
  }
  if (['detailUsernameInput','detailPasswordInput'].includes(event.target?.id)) {
    syncFormDirtyBadges();
  }
});

document.addEventListener('change', event => {
  if (['detailSettingEcoMode','detailSettingAutoTotem','detailSettingAntiHungry','detailSettingAutoReconnect','detailSettingAntiAfkKick','detailSettingMaintenancePause','detailServerHostInput','detailMcVersionInput','detailSettingJoinSlot','detailSettingJoinCommand'].includes(event.target?.id)) {
    detailSettingsDirty = true;
    syncFormDirtyBadges();
  } else if (event.target?.id === 'detailBotScheduleEnabled' || event.target?.closest?.('#detailBotSchedules')) {
    detailBotScheduleDirty = true;
    syncFormDirtyBadges();
  } else if (event.target?.closest?.('#detailAutoChatSchedules')) {
    detailAutoChatDirty = true;
    syncFormDirtyBadges();
  }
});

// Drag & drop bot cards to reorder
function onBotDragStart(event, botId) {
  draggedBotId = String(botId);
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', draggedBotId);
  event.currentTarget.classList.add('dragging');
}
function onBotDragOver(event) {
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  event.currentTarget.classList.add('dragover');
}
function onBotDragLeave(event) {
  event.currentTarget.classList.remove('dragover');
}
async function onBotDrop(event, targetId) {
  event.preventDefault();
  event.currentTarget.classList.remove('dragover');
  const sourceId = draggedBotId;
  draggedBotId = null;
  if (!sourceId || sourceId === String(targetId)) return;
  const fromIdx = bots.findIndex(b => String(b.workerId || b.id) === sourceId);
  const toIdx = bots.findIndex(b => String(b.workerId || b.id) === String(targetId));
  if (fromIdx === -1 || toIdx === -1) return;
  const [moved] = bots.splice(fromIdx, 1);
  bots.splice(toIdx, 0, moved);
  renderHome();
  try {
    await requestJson('/api/manager/bots/reorder', {
      method: 'POST',
      body: { botIds: bots.map(b => String(b.workerId || b.id)) }
    });
  } catch (_) {}
}
function onBotDragEnd(el) {
  if (el) el.classList.remove('dragging');
  draggedBotId = null;
  document.querySelectorAll('.bot-card.dragover').forEach(c => c.classList.remove('dragover'));
}
window.onBotDragStart = onBotDragStart;
window.onBotDragOver = onBotDragOver;
window.onBotDragLeave = onBotDragLeave;
window.onBotDrop = onBotDrop;
window.onBotDragEnd = onBotDragEnd;

function botCardHtml(b, idx = 0) {
  const id = String(b.workerId || b.id);
  const num = b.botNumber ?? (idx + 1);
  const idArg = escapeHtml(JSON.stringify(id));
  const label = String(b.label || ('Bot ' + num));
  const [dotColor, statusText] = statusMeta(b.status, b.available, !!b.manuallyStopped, b);
  const uname = String(b.username || '').trim();
  const hasAccount = Boolean(uname && uname !== 'Chưa đặt');
  const isOnline = Boolean(b.online || b.status === 'online' || b.status === 'afk');
  const isStopped = isBotIntentionallyStopped(b);

  const serverText = String(b.server || b.serverHost || 'kingmc.vn');
  const ipDisplay = b.ipAddress || (b.proxyEnabled ? 'Proxy SOCKS5' : '127.0.0.1');
  const pingVal = (b.ping !== null && b.ping !== undefined && Number.isFinite(Number(b.ping))) ? (Math.round(Number(b.ping)) + 'ms') : '--';
  const ramVal = Number(b.ramRss || b.hostHardware?.botRssMb || 0);
  const ramText = ramVal > 0 ? (formatHardwareMetric(ramVal) + ' MB') : '--';
  const pingSpark = typeof generateSparklineSvg === 'function' ? generateSparklineSvg(b.pingHistory, '#38bdf8', 42, 13) : '';
  const ramSpark = typeof generateSparklineSvg === 'function' ? generateSparklineSvg(b.ramHistory, '#a78bfa', 42, 13) : '';

  const tagsHtml = Array.isArray(b.tags) && b.tags.length
    ? b.tags.map(t => '<span class="bot-tag-chip" onclick="event.stopPropagation(); filterByTag(' + escapeHtml(JSON.stringify(String(t))) + ')">#' + escapeHtml(t) + '</span>').join('')
    : '';

  const prots = summarizeBotProtections(b).map(p => (
    '<span class="bot-prot-pill' + (p.enabled ? ' is-on' : '') + '">' + (p.enabled ? '✓' : '·') + ' ' + escapeHtml(p.label) + '</span>'
  )).join('');

  const feedback = _botActionFeedbackMap.get(id);
  const feedbackHtml = feedback && feedback.title
    ? ('<div class="bot-card-feedback ' + (feedback.busy ? 'is-busy' : ('is-' + (feedback.tone || 'info'))) + '">' + escapeHtml(feedback.title) + '</div>')
    : '';

  const deferredClass = idx >= 12 ? ' bot-card-deferred' : '';

  return '<article class="bot-card' + deferredClass + '" data-bot-id="' + escapeHtml(id) + '" draggable="true" ondragstart="onBotDragStart(event,' + idArg + ')" ondragover="onBotDragOver(event)" ondragleave="onBotDragLeave(event)" ondrop="onBotDrop(event,' + idArg + ')" ondragend="onBotDragEnd(this)" onclick="openBot(' + idArg + ')">' +
    '<div class="bot-card-head">' +
      '<div class="bot-card-title-row">' +
        '<span class="bot-num-badge">#' + escapeHtml(String(num)) + '</span>' +
        '<strong class="bot-card-label" title="' + escapeHtml(label) + '">' + escapeHtml(label) + '</strong>' +
      '</div>' +
      '<span class="status-pill"><span class="dot ' + dotColor + '"></span>' + escapeHtml(statusText) + '</span>' +
    '</div>' +

    '<div class="bot-card-sub-row">' +
      (hasAccount
        ? '<span class="bot-mc-name" title="Nhân vật Minecraft">👤 ' + escapeHtml(uname) + '</span>'
        : '<button type="button" class="small warning-btn" style="padding:2px 8px;font-size:11px;" onclick="openBotAndFocusAccount(event,' + idArg + ')">⚠ Cài nick MC</button>') +
      '<span class="bot-server-chip" title="Server Minecraft">' + escapeHtml(serverText) + '</span>' +
    '</div>' +

    '<div class="bot-card-ip-row">' +
      '<span class="bot-ip-label" title="IP kết nối tới Server Minecraft">' + (b.proxyEnabled ? '🌐 ' : '💻 ') + escapeHtml(ipDisplay) + '</span>' +
      (b.ipAddress ? '<button type="button" class="small btn-copy-bot-ip" data-ip="' + escapeHtml(b.ipAddress) + '" style="padding:1px 6px;font-size:10px;" title="Copy IP">Copy</button>' : '') +
      '<button type="button" class="small" style="padding:1px 6px;font-size:10px;margin-left:auto;" onclick="event.stopPropagation(); editBotTags(' + idArg + ')">+ Tag</button>' +
    '</div>' +

    (tagsHtml ? ('<div class="bot-tags-row">' + tagsHtml + '</div>') : '') +

    '<div class="bot-metrics-grid">' +
      '<div><span>Ping</span><strong>' + escapeHtml(pingVal) + pingSpark + '</strong></div>' +
      '<div><span>Totem / Táo</span><strong>' + escapeHtml(String(b.totemCount || 0)) + ' / ' + escapeHtml(String(b.goldenAppleCount || 0)) + '</strong></div>' +
      '<div><span>RAM</span><strong>' + escapeHtml(ramText) + ramSpark + '</strong></div>' +
      '<div><span>Uptime</span><strong>' + escapeHtml(isOnline ? formatUptimeShort(b.uptimeSeconds) : (isStopped ? 'Tắt' : '--')) + '</strong></div>' +
    '</div>' +

    '<div class="bot-prot-row">' + prots + '</div>' +
    feedbackHtml +

    (b.lastError && !isOnline && !isStopped
      ? '<div class="bot-card-err" title="' + escapeHtml(b.lastError) + '">' + escapeHtml(humanizeBotErrorForUser(b.lastError)) + '</div>'
      : '') +

    '<div class="bot-card-actions" onclick="event.stopPropagation()">' +
      (isOnline || (!isStopped && ['waking','connecting','authenticating','entering'].includes(String(b.status || '').toLowerCase()))
        ? '<button type="button" class="small danger" onclick="quickBotAction(event,' + idArg + ',\'stop\')">■ Dừng</button>'
        : '<button type="button" class="small primary" onclick="quickBotAction(event,' + idArg + ',\'start\')">▶ Bật</button>') +
      '<button type="button" class="small" onclick="quickBotAction(event,' + idArg + ',\'restart\')" title="Khởi động lại">⟳</button>' +
      '<button type="button" class="small" data-bot-id="' + escapeHtml(id) + '" data-bot-label="' + escapeHtml(label) + '" onclick="event.stopPropagation(); handleRenameClick(this)" title="Sửa tên & server">✏️</button>' +
      '<button type="button" class="small" onclick="openBot(' + idArg + ')">Chi tiết</button>' +
      '<button type="button" class="small danger" onclick="deleteBot(event,' + idArg + ')" title="Xóa bot">🗑</button>' +
    '</div>' +
  '</article>';
}
window.botCardHtml = botCardHtml;

function editBot(event, id) {
  if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
  const b = bots.find(item => String(item.workerId || item.id) === String(id));
  if (!b) return;
  document.getElementById('editBotId').value = String(b.workerId || b.id);
  document.getElementById('editBotLabel').value = String(b.label || '');
  document.getElementById('editBotTags').value = Array.isArray(b.tags) ? b.tags.join(', ') : '';
  document.getElementById('editBotServerHost').value = String(b.server || b.serverHost || 'kingmc.vn');
  const modal = document.getElementById('editBotModal');
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal?.classList.remove('hidden');
}
window.editBot = editBot;

function closeEditBotModal() {
  const modal = document.getElementById('editBotModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
window.closeEditBotModal = closeEditBotModal;

async function saveEditBotModal() {
  const id = String(document.getElementById('editBotId')?.value || '').trim();
  const label = String(document.getElementById('editBotLabel')?.value || '').trim();
  const rawTags = String(document.getElementById('editBotTags')?.value || '');
  const serverHost = String(document.getElementById('editBotServerHost')?.value || '').trim() || 'kingmc.vn';
  const tags = rawTags.split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
  if (!id) return;
  try {
    const res = await requestJson('/api/manager/bot/' + encodeURIComponent(id), {
      method: 'PATCH',
      body: { label, tags, serverHost }
    });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể lưu thông tin Bot.');
    closeEditBotModal();
    showToast('Đã cập nhật Bot!', 'success');
    lastHomeSig = '';
    await refreshHome();
    if (selectedBotId === id) {
      detailLastRevMap?.delete?.(id);
      await refreshDetail(true);
    }
  } catch (err) {
    showToast(err.message || 'Lỗi lưu Bot.', 'error');
  }
}
window.saveEditBotModal = saveEditBotModal;

async function openAdminModal() {
  const modal = document.getElementById('adminModal');
  const box = document.getElementById('adminBotInputs');
  if (!modal || !box) return;
  box.innerHTML = '<div style="padding:16px;color:var(--muted);">Đang tải danh sách tài khoản...</div>';
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal.classList.remove('hidden');

  try {
    const res = await requestJson('/api/manager/credentials');
    const list = Array.isArray(res.data?.bots) ? res.data.bots : (bots || []);
    if (!list.length) {
      box.innerHTML = '<div style="padding:16px;color:var(--muted);">Chưa có bot nào. Hãy bấm "+ Thêm Bot" để tạo bot trước.</div>';
      return;
    }
    box.innerHTML = list.map(b => {
      const id = String(b.workerId || b.id);
      const label = String(b.label || ('Bot #' + (b.botNumber || id)));
      return '<div class="admin-cred-row" data-bot-id="' + escapeHtml(id) + '" style="display:grid;grid-template-columns:130px 1fr 1fr 140px;gap:8px;align-items:center;padding:8px;border:1px solid var(--border);border-radius:8px;background:var(--surface-soft);">' +
        '<div style="font-size:12px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + escapeHtml(label) + '">#' + escapeHtml(String(b.botNumber || id)) + ' ' + escapeHtml(label) + '</div>' +
        '<input data-field="username" autocomplete="off" value="' + escapeHtml(b.username || '') + '" placeholder="Tên MC (Steve01)">' +
        '<input data-field="password" type="password" autocomplete="off" value="' + escapeHtml(b.password || '') + '" placeholder="Mật khẩu /login">' +
        '<input data-field="serverHost" autocomplete="off" value="' + escapeHtml(b.serverHost || 'kingmc.vn') + '" placeholder="kingmc.vn">' +
      '</div>';
    }).join('');
  } catch (err) {
    box.innerHTML = '<div style="padding:16px;color:var(--red);">Lỗi tải dữ liệu: ' + escapeHtml(err.message) + '</div>';
  }
}
window.openAdminModal = openAdminModal;

function closeAdminModal() {
  const modal = document.getElementById('adminModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
window.closeAdminModal = closeAdminModal;

async function saveAllCredentialsFromModal() {
  const box = document.getElementById('adminBotInputs');
  const btn = document.getElementById('saveAllCredsBtn');
  if (!box) return;
  const rows = [...box.querySelectorAll('.admin-cred-row')];
  const entries = rows.map(row => ({
    botId: row.getAttribute('data-bot-id'),
    username: String(row.querySelector('[data-field="username"]')?.value || '').trim(),
    password: String(row.querySelector('[data-field="password"]')?.value || ''),
    serverHost: String(row.querySelector('[data-field="serverHost"]')?.value || '').trim() || 'kingmc.vn'
  })).filter(e => e.botId);

  if (!entries.length) return;
  if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu...'; }
  try {
    const res = await requestJson('/api/manager/credentials/bulk', {
      method: 'POST',
      body: { entries },
      timeoutMs: 30000
    });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể lưu hàng loạt.');
    closeAdminModal();
    showToast(res.data?.message || ('Đã cập nhật tài khoản cho ' + entries.length + ' bot!'), 'success');
    lastHomeSig = '';
    await refreshHome();
  } catch (err) {
    showToast('Lỗi: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '💾 Lưu Tất Cả'; }
  }
}
window.saveAllCredentialsFromModal = saveAllCredentialsFromModal;

function updateDetailUptime() {
  if (typeof selectedBotId === 'undefined' || selectedBotId === null || !detailBot) return;
  const st = String(detailBot?.status || '').toLowerCase();
  if (!['online', 'afk'].includes(st)) return;
  let seconds = 0;
  const connectedMs = detailBot.connectedAt ? Date.parse(detailBot.connectedAt) : NaN;
  if (Number.isFinite(connectedMs) && connectedMs > 0) {
    seconds = Math.max(0, Math.floor((Date.now() - connectedMs) / 1000));
  } else {
    const base = Math.max(0, Math.floor(Number(detailBot.uptimeSeconds || 0)));
    const extra = Math.max(0, Math.floor((Date.now() - uptimeSyncAt) / 1000));
    seconds = base + extra;
  }
  seconds = Math.min(seconds, 3596399);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const el = document.getElementById('detailUptime');
  if (el) el.textContent = h + 'h ' + m + 'm ' + s + 's';
}
window.updateDetailUptime = updateDetailUptime;

function renameBotAlias(botId) {
  editBot(null, botId);
  setTimeout(() => {
    const input = document.getElementById('editBotLabel');
    if (input) {
      input.focus();
      input.select();
    }
  }, 80);
}
window.renameBotAlias = renameBotAlias;

function handleRenameClick(btn) {
  if (!btn) return;
  const botId = String(btn.getAttribute('data-bot-id') || '').trim();
  if (!botId) return;
  renameBotAlias(botId);
}
window.handleRenameClick = handleRenameClick;

function renameDetailBotAlias() {
  if (!selectedBotId) return;
  renameBotAlias(selectedBotId);
}
window.renameDetailBotAlias = renameDetailBotAlias;
