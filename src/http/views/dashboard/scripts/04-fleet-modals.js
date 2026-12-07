// ============================================================================
// KBOT LOCAL EDITION — FLEET LIST, FILTERS, BULK ACTIONS, ADD BOT & WEBHOOK
// ============================================================================

const _inFlightQuickActions = new Set();
async function quickBotAction(event, id, action) {
  if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
  const btn = event?.currentTarget || (event?.target && typeof event.target.closest === 'function' ? event.target.closest('button') : null);
  const actionKey = String(id) + ':' + String(action);
  if (_inFlightQuickActions.has(actionKey) || btn?.dataset?.inFlight === 'true') return;
  _inFlightQuickActions.add(actionKey);
  if (btn) { btn.dataset.inFlight = 'true'; btn.disabled = true; btn.classList.add('is-busy'); }

  try {
    const targetBot = bots.find(b => String(b.workerId || b.id) === String(id));
    if (action === 'start' && (!targetBot?.username || targetBot.username === 'Chưa đặt')) {
      showToast('⚠️ Bot chưa cài tài khoản Minecraft! Đang mở Chi tiết để cài đặt...', 'warning', 4000);
      openBotAndFocusAccount(null, id);
      return;
    }
    if (targetBot) {
      if (action === 'start') {
        targetBot.status = 'connecting';
        targetBot.manuallyStopped = false;
        targetBot.available = true;
      } else if (action === 'stop') {
        targetBot.status = 'stopped';
        targetBot.manuallyStopped = true;
        targetBot.currentWindow = null;
        targetBot.totemCount = 0;
        targetBot.goldenAppleCount = 0;
        if (String(selectedBotId) === String(id)) {
          detailInventory = { slots: {}, armor: {}, offhand: null, totemCount: 0, goldenAppleCount: 0, foodCount: 0, items: [], revision: 0 };
          if (detailBot) { detailBot.status = 'stopped'; detailBot.manuallyStopped = true; detailBot.currentWindow = null; }
          if (typeof renderDetailInventory === 'function') renderDetailInventory();
          if (typeof detailStatusHtml === 'function') detailStatusHtml();
        }
      }
      renderHome();
    }
    const labelsVi = { start: 'bật', stop: 'dừng', restart: 'khởi động lại', reconnect: 'kết nối lại' };
    const actionVi = labelsVi[action] || action;
    setBotActionFeedback(id, { busy: true, tone: 'info', title: 'Đang gửi lệnh ' + actionVi + '...', detail: 'Đang xử lý cục bộ' });

    const res = await requestJson('/api/manager/bot/' + encodeURIComponent(id) + '/' + encodeURIComponent(action), {
      method: 'POST',
      body: {}
    });
    if (res.ok) {
      setBotActionFeedback(id, { busy: false, tone: 'success', title: 'Đã thực thi lệnh ' + actionVi, detail: res.data?.message || 'Hoàn tất' });
      showToast(res.data?.message || ('Đã ' + actionVi + ' Bot #' + (targetBot?.botNumber || id) + '!'), 'success');
      lastHomeSig = '';
      void refreshHome();
      setTimeout(() => { if (!document.hidden) void refreshHome(); }, 1000);
    } else {
      const errText = res.data?.error || ('Lỗi khi ' + action + ' bot.');
      setBotActionFeedback(id, { busy: false, tone: 'error', title: 'Thao tác chưa hoàn tất', detail: errText });
      if (errText.includes('username') || errText.includes('chưa cài')) {
        showToast('⚠️ ' + errText, 'warning', 4000);
        openBotAndFocusAccount(null, id);
      } else {
        showToast(errText, 'error');
        lastHomeSig = '';
        void refreshHome();
      }
    }
  } finally {
    _inFlightQuickActions.delete(actionKey);
    if (btn) { delete btn.dataset.inFlight; btn.disabled = false; btn.classList.remove('is-busy'); }
  }
}
window.quickBotAction = quickBotAction;

let activeStatusFilter = 'all';
const MINECRAFT_ONLINE_STATES = new Set(['online', 'waking', 'connecting', 'authenticating', 'entering']);
const MINECRAFT_ACTIVE_STATES = new Set([...MINECRAFT_ONLINE_STATES, 'afk']);
function isMinecraftOffline(bot) {
  if (isBotIntentionallyStopped(bot)) return true;
  const status = String(bot?.status || '').toLowerCase();
  return !MINECRAFT_ACTIVE_STATES.has(status);
}

function setStatusFilter(filter) {
  activeStatusFilter = filter || 'all';
  ['all', 'online', 'connecting', 'offline'].forEach(k => {
    const el = document.getElementById('tab' + k.charAt(0).toUpperCase() + k.slice(1));
    if (el) el.classList.toggle('active', k === activeStatusFilter);
  });
  filterBots();
}
window.setStatusFilter = setStatusFilter;

function resetBotFilters() {
  const searchInput = document.getElementById('searchInput');
  if (searchInput) searchInput.value = '';
  activeTagFilter = '';
  updateTagPills();
  setStatusFilter('all');
}
window.resetBotFilters = resetBotFilters;

function resetFleetFilters() {
  const sortSel = document.getElementById('sortBotsSelect');
  if (sortSel && sortSel.value !== 'default') { sortSel.value = 'default'; currentSortMode = 'default'; }
  resetBotFilters();
}
window.resetFleetFilters = resetFleetFilters;

let soundAlertEnabled = localStorage.getItem('kingmc_mgr_sound') === '1';
let previousOfflineSet = new Set();
let _sharedAudioCtx = null;
function playAlertTone(type = 'warn') {
  if (!soundAlertEnabled) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!_sharedAudioCtx && AudioCtx) _sharedAudioCtx = new AudioCtx();
    if (!_sharedAudioCtx) return;
    if (_sharedAudioCtx.state === 'suspended') _sharedAudioCtx.resume().catch(() => {});
    const osc = _sharedAudioCtx.createOscillator();
    const gain = _sharedAudioCtx.createGain();
    osc.connect(gain); gain.connect(_sharedAudioCtx.destination);
    osc.type = type === 'danger' ? 'sawtooth' : 'sine';
    const now = _sharedAudioCtx.currentTime;
    osc.frequency.setValueAtTime(type === 'danger' ? 220 : 587.33, now);
    osc.frequency.exponentialRampToValueAtTime(type === 'danger' ? 110 : 880, now + 0.3);
    gain.gain.setValueAtTime(0.10, now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
    osc.start(now); osc.stop(now + 0.35);
  } catch (_) {}
}
function toggleSoundAlert() {
  soundAlertEnabled = !soundAlertEnabled;
  localStorage.setItem('kingmc_mgr_sound', soundAlertEnabled ? '1' : '0');
  updateSoundAlertButton();
  if (soundAlertEnabled) playAlertTone('info');
}
function updateSoundAlertButton() {
  const btn = document.getElementById('soundAlertBtn');
  if (!btn) return;
  btn.className = 'small sound-btn' + (soundAlertEnabled ? ' active' : '');
  btn.setAttribute('aria-pressed', soundAlertEnabled ? 'true' : 'false');
  btn.textContent = soundAlertEnabled ? 'Cảnh báo âm: BẬT' : 'Cảnh báo âm: TẮT';
}
window.toggleSoundAlert = toggleSoundAlert;

function exportBotList() {
  downloadLocalFullSnapshot();
}
window.exportBotList = exportBotList;

async function reconnectOfflineBots() {
  const offlineList = bots.filter(b => isMinecraftOffline(b) && !b.manuallyStopped);
  if (!offlineList.length) {
    showToast('Không có bot nào bị lỗi/mất kết nối.', 'info');
    return;
  }
  setFleetActionFeedback({ busy: true, tone: 'info', title: 'Đang kết nối lại ' + offlineList.length + ' bot bị ngắt...', detail: 'Đang khởi động lại kết nối tới server' });
  try {
    const res = await requestJson('/api/manager/all/reconnect', { method: 'POST', timeoutMs: 30000 });
    if (res.ok) {
      setFleetActionFeedback({ busy: false, tone: 'success', title: 'Đã gửi lệnh kết nối lại', detail: res.data?.message || 'Hoàn tất' });
      showToast(res.data?.message || 'Đã gửi lệnh kết nối lại!', 'success');
      lastHomeSig = '';
      await refreshHome();
      return;
    }
    throw new Error(res.data?.error || 'Reconnect thất bại.');
  } catch (err) {
    setFleetActionFeedback({ busy: false, tone: 'error', title: 'Lỗi reconnect', detail: err.message });
    showToast(err.message, 'error');
  }
}
window.reconnectOfflineBots = reconnectOfflineBots;

let currentSortMode = 'default';
function changeBotSort(mode) { currentSortMode = mode || 'default'; filterBots(); }
window.changeBotSort = changeBotSort;

let _localHostStats = null;
let _autoResumeOnStartup = true;

function updateHostStatsUi(stats = _localHostStats, autoResume = _autoResumeOnStartup) {
  const s = stats || _localHostStats || null;
  const firstHw = (bots[0] && bots[0].hostHardware)
    ? bots[0].hostHardware
    : ((typeof detailBot !== 'undefined' && detailBot?.hostHardware) ? detailBot.hostHardware : null);
  const ecoCount = bots.filter(b => b.settings?.ecoMode !== false && b.ecoMode !== false).length;
  const activeBots = bots.filter(b => !isBotIntentionallyStopped(b) && b.status !== 'offline');
  const procRamMb = Number(s?.processRssMb ?? firstHw?.botRssMb ?? 0);
  const ramUsedMb = Number(s?.hostRamUsedMb ?? firstHw?.ramUsedMb ?? 0);
  const ramTotalMb = Number(s?.hostRamTotalMb ?? firstHw?.ramTotalMb ?? 0);
  const ramPercent = Number(s?.hostRamPercent ?? firstHw?.ramPercent ?? 0);
  const cpuCores = Number(s?.cpuCores ?? firstHw?.cpuCores ?? 0);
  const avgBotRam = activeBots.length > 0 && procRamMb > 0 ? (procRamMb / activeBots.length) : 0;

  const totalRamEl = document.getElementById('fleetTotalRam');
  if (totalRamEl) {
    totalRamEl.textContent = ramTotalMb > 0
      ? (formatHardwareMetric(ramUsedMb) + ' / ' + formatHardwareMetric(ramTotalMb) + ' MB (' + formatHardwareMetric(ramPercent) + '%)')
      : (procRamMb > 0 ? formatHardwareMetric(procRamMb) + ' MB RSS' : '--');
  }
  const avgRamEl = document.getElementById('fleetAvgRam');
  if (avgRamEl) {
    avgRamEl.textContent = avgBotRam > 0
      ? (formatHardwareMetric(avgBotRam) + ' MB')
      : (procRamMb > 0 ? formatHardwareMetric(procRamMb) + ' MB (Node)' : '--');
  }
  const cpuEl = document.getElementById('fleetCpuSaved');
  if (cpuEl) {
    const hostCpuPct = (typeof s?.cpuPercent === 'number')
      ? s.cpuPercent
      : (typeof firstHw?.cpuPercent === 'number' ? firstHw.cpuPercent : null);
    cpuEl.textContent = hostCpuPct !== null
      ? (formatHardwareMetric(hostCpuPct) + '% (' + (cpuCores || 1) + ' cores)')
      : (cpuCores > 0 ? (cpuCores + ' cores (Local PC)') : (ecoCount > 0 ? '~80%' : '0%'));
  }
  const headerRam = document.getElementById('headerHostRamBadge');
  if (headerRam) {
    headerRam.textContent = procRamMb > 0 ? ('RAM: ' + formatHardwareMetric(procRamMb) + ' MB') : 'RAM: --';
  }
  const resumeBtn = document.getElementById('autoResumeBotsBtn');
  if (resumeBtn) {
    const on = autoResume !== false;
    resumeBtn.classList.toggle('active', on);
    resumeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    resumeBtn.textContent = on ? '🔄 Tự chạy lại: BẬT' : '🔄 Tự chạy lại: TẮT';
  }
}
window.updateHostStatsUi = updateHostStatsUi;

async function toggleAutoResumeOnStartup() {
  const next = !_autoResumeOnStartup;
  const btn = document.getElementById('autoResumeBotsBtn');
  if (btn) btn.disabled = true;
  try {
    const res = await requestJson('/api/manager/settings/local', {
      method: 'POST',
      body: { autoResumeOnStartup: next }
    });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể cập nhật cài đặt Tự chạy lại.');
    _autoResumeOnStartup = res.data?.autoResumeOnStartup !== false;
    updateHostStatsUi();
    showToast(res.data?.message || (_autoResumeOnStartup ? 'Đã BẬT Tự chạy lại bot khi mở ứng dụng.' : 'Đã TẮT Tự chạy lại bot khi mở ứng dụng.'), 'success');
    lastHomeSig = '';
  } catch (err) {
    showToast(err.message || 'Lỗi cập nhật Tự chạy lại.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
window.toggleAutoResumeOnStartup = toggleAutoResumeOnStartup;

async function exportBotLogs(event, botId) {
  if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
  const targetId = botId || selectedBotId;
  if (!targetId) {
    showToast('Chưa chọn bot để tải log.', 'warning');
    return;
  }
  try {
    let events = (typeof _rawDetailEventEntries !== 'undefined' && Array.isArray(_rawDetailEventEntries) && _rawDetailEventEntries.length)
      ? _rawDetailEventEntries : null;
    let chats = (typeof _rawDetailChatEntries !== 'undefined' && Array.isArray(_rawDetailChatEntries) && _rawDetailChatEntries.length)
      ? _rawDetailChatEntries : null;
    if (!events || !chats) {
      const [evRes, chRes] = await Promise.all([
        events ? Promise.resolve(null) : requestJson('/api/manager/bot/' + encodeURIComponent(String(targetId)) + '/logs'),
        chats ? Promise.resolve(null) : requestJson('/api/manager/bot/' + encodeURIComponent(String(targetId)) + '/chat-logs')
      ]);
      if (!events) events = Array.isArray(evRes?.data?.logs) ? evRes.data.logs : [];
      if (!chats) chats = Array.isArray(chRes?.data?.logs) ? chRes.data.logs : [];
    }
    const b = (detailBot && String(detailBot.id || detailBot.workerId) === String(targetId))
      ? detailBot
      : (bots.find(x => String(x.id || x.workerId) === String(targetId)) || {});
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const fmtEntry = entry => {
      if (typeof entry === 'string') return entry;
      if (!entry || typeof entry !== 'object') return String(entry || '');
      const rawTs = entry.occurredAt || entry.timestamp || entry.createdAt;
      const ts = rawTs ? `[${new Date(rawTs).toLocaleString('vi-VN')}] ` : '';
      const type = entry.type ? `[${String(entry.type).toUpperCase()}] ` : '';
      const rep = entry.repeatCount > 1 ? ` (×${entry.repeatCount})` : '';
      return ts + type + String(entry.message || entry.text || '') + rep;
    };
    const lines = [
      `=== KBOT LOCAL EDITION — LOG BOT #${b.botNumber || targetId} ===`,
      `Tên Bot: ${b.label || ('Bot #' + targetId)}`,
      `Nhân vật MC: ${b.username || 'Chưa đặt'}`,
      `Máy chủ: ${b.server || b.serverHost || 'kingmc.vn'} (${b.mcVersion || b.settings?.mcVersion || 'auto'})`,
      `Xuất lúc: ${now.toLocaleString('vi-VN')}`,
      '',
      `--- NHẬT KÝ SỰ KIỆN (${events.length} dòng) ---`,
      ...(events.length ? events.map(fmtEntry) : ['(Trống)']),
      '',
      `--- NHẬT KÝ CHAT IN-GAME (${chats.length} dòng) ---`,
      ...(chats.length ? chats.map(fmtEntry) : ['(Trống)']),
      ''
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = String(b.username || b.label || ('bot-' + targetId)).replace(/[^a-zA-Z0-9_-]+/g, '_');
    a.href = url;
    a.download = `kbot-logs-${safeName}-${stamp}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Đã xuất file log .txt thành công!', 'success');
  } catch (err) {
    showToast('Không thể xuất log: ' + (err.message || 'Lỗi không xác định'), 'error');
  }
}
window.exportBotLogs = exportBotLogs;

function updateKpis() {
  const total = bots.length;
  const online = bots.filter(b => b.status === 'online' || b.status === 'afk' || b.online).length;
  const connecting = bots.filter(b => ['waking', 'connecting', 'authenticating', 'entering'].includes(String(b.status || '').toLowerCase()) && !b.online).length;
  const offline = bots.filter(isMinecraftOffline).length;

  const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  setText('kpiTotal', total);
  setText('kpiOnline', online);
  setText('kpiConnecting', connecting);
  setText('kpiOffline', offline);
  setText('countAll', total);
  setText('countOnline', online);
  setText('countConnecting', connecting);
  setText('countOffline', offline);

  updateTagPills();

  const ecoCount = bots.filter(b => b.settings?.ecoMode !== false && b.ecoMode !== false).length;
  setText('fleetEcoCount', ecoCount);
  setText('fleetEcoTotal', total);
  updateHostStatsUi();

  const currentOfflineIds = new Set(bots.filter(b => isMinecraftOffline(b) && !b.manuallyStopped).map(b => b.id));
  if (previousOfflineSet.size > 0) {
    for (const id of currentOfflineIds) {
      if (!previousOfflineSet.has(id)) { playAlertTone('danger'); break; }
    }
  }
  previousOfflineSet = currentOfflineIds;
}

let activeTagFilter = '';
function filterByTag(tag) {
  const normalized = String(tag || '').trim().toLowerCase();
  activeTagFilter = activeTagFilter === normalized ? '' : normalized;
  updateTagPills();
  filterBots();
}
window.filterByTag = filterByTag;

function updateTagPills() {
  const container = document.getElementById('tagPillsContainer');
  if (!container) return;
  const tagMap = new Map();
  bots.forEach(b => {
    if (Array.isArray(b.tags)) {
      b.tags.forEach(t => {
        const clean = String(t || '').trim().replace(/^#/, '');
        if (!clean) return;
        const lower = clean.toLowerCase();
        if (!tagMap.has(lower)) tagMap.set(lower, { display: clean, count: 0 });
        tagMap.get(lower).count++;
      });
    }
  });
  let html = '<button type="button" class="tab-btn ' + (!activeTagFilter ? 'active' : '') + '" onclick="filterByTag(\'\')" style="padding:4px 10px;font-size:11.5px;border-radius:6px;">Tất cả (' + bots.length + ')</button>';
  Array.from(tagMap.values()).sort((a, b) => a.display.localeCompare(b.display)).forEach(t => {
    const isAct = activeTagFilter === t.display.toLowerCase();
    html += '<button type="button" class="tab-btn ' + (isAct ? 'active' : '') + '" data-tag="' + escapeHtml(t.display) + '" onclick="filterByTag(this.dataset.tag)" style="padding:4px 10px;font-size:11px;border-radius:6px;' + (isAct ? 'border-color:#ec4899;' : '') + '">#' + escapeHtml(t.display) + ' (' + t.count + ')</button>';
  });
  container.innerHTML = html;
}
window.updateTagPills = updateTagPills;

function editBotTags(id) {
  editBot(null, id);
  setTimeout(() => {
    const input = document.getElementById('editBotTags');
    if (input) { input.focus(); input.select(); }
  }, 80);
}
window.editBotTags = editBotTags;

function matchesSingleBotTerm(b, rawTerm) {
  const term = String(rawTerm || '').toLowerCase().trim();
  if (!term) return true;
  const rawId = String(b?.id ?? b?.workerId ?? '').toLowerCase();
  const botNumStr = b?.botNumber != null ? String(b.botNumber) : '';
  const idToken = term.replace(/^(?:bot\s*#?|id\s*:?\s*#?|#)\s*/i, '').trim();
  if (/^\d+$/.test(idToken)) {
    const queryNum = Number(idToken);
    if ([rawId, botNumStr].some(c => c && (c === idToken || (/^\d+$/.test(c) && Number(c) === queryNum)))) return true;
    if (idToken !== term) return false;
  } else if (idToken && [rawId, botNumStr].some(c => c.includes(idToken))) {
    return true;
  }
  return Boolean(
    (b?.label && String(b.label).toLowerCase().includes(term)) ||
    (b?.username && String(b.username).toLowerCase().includes(term)) ||
    (b?.ipAddress && String(b.ipAddress).toLowerCase().includes(term)) ||
    ((b?.server || b?.serverHost) && String(b.server || b.serverHost).toLowerCase().includes(term)) ||
    (Array.isArray(b?.tags) && b.tags.some(t => String(t).toLowerCase().includes(term))) ||
    (b?.status && String(b.status).toLowerCase().includes(term))
  );
}

function filterBots() {
  const query = String(document.getElementById('searchInput')?.value || '').toLowerCase().trim();
  const grid = document.getElementById('botGrid');
  if (!grid) return;
  const queryTerms = query ? (query.includes(',') ? query.split(',').map(s => s.trim()).filter(Boolean) : [query]) : null;
  const filtered = bots.filter(b => {
    const st = String(b.status || '').toLowerCase();
    if (activeStatusFilter === 'online' && !(st === 'online' || st === 'afk' || b.online)) return false;
    if (activeStatusFilter === 'connecting' && !(['waking', 'connecting', 'authenticating', 'entering'].includes(st) && !b.online)) return false;
    if (activeStatusFilter === 'offline' && !isMinecraftOffline(b)) return false;
    if (activeTagFilter) {
      if (!Array.isArray(b.tags) || !b.tags.some(t => String(t).toLowerCase().replace(/^#/, '') === activeTagFilter)) return false;
    }
    if (!queryTerms || !queryTerms.length) return true;
    return queryTerms.some(term => matchesSingleBotTerm(b, term));
  });

  if (currentSortMode === 'status') {
    const order = { afk: 1, online: 1, entering: 2, authenticating: 3, connecting: 4, waking: 5, offline: 6, stopped: 7, kicked: 8, error: 9 };
    filtered.sort((a, b) => (order[a.status] || 99) - (order[b.status] || 99));
  } else if (currentSortMode === 'uptime') {
    filtered.sort((a, b) => (b.uptimeSeconds || 0) - (a.uptimeSeconds || 0));
  } else if (currentSortMode === 'totem') {
    filtered.sort((a, b) => (b.totemCount || 0) - (a.totemCount || 0));
  } else if (currentSortMode === 'name') {
    filtered.sort((a, b) => String(a.label || '').localeCompare(String(b.label || '')));
  }

  if (!filtered.length) {
    if (bots.length === 0) {
      grid.innerHTML =
        '<div class="panel onboarding-empty-card" style="grid-column:1/-1;max-width:780px;margin:12px auto;padding:28px 24px;text-align:center;">' +
          '<div style="font-size:18px;font-weight:800;margin-bottom:6px;">Chào mừng đến KBOT Local Edition</div>' +
          '<div style="font-size:13px;color:var(--text-muted);margin-bottom:18px;">Chỉ 3 bước đơn giản để treo AFK không giới hạn trên PC của bạn:</div>' +
          '<div class="onboarding-steps-grid">' +
            '<div class="onboarding-step-box"><div class="onboarding-step-num">1</div><strong>Nhập tài khoản MC</strong><span>Dán danh sách <code>ten_nick:mat_khau</code> hoặc nạp file <code>.txt</code></span></div>' +
            '<div class="onboarding-step-box"><div class="onboarding-step-num">2</div><strong>Tự động vào Server</strong><span>Bot tự <code>/login</code>, mở <code>/menu</code> chọn cụm &amp; chạy lệnh mặc định</span></div>' +
            '<div class="onboarding-step-box"><div class="onboarding-step-num">3</div><strong>Treo AFK 24/7</strong><span>Auto-Totem, Auto-Eat, Eco RAM &amp; Tự chạy lại khi mở ứng dụng</span></div>' +
          '</div>' +
          '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:20px;">' +
            '<button type="button" class="primary" onclick="openAddBotModal()">＋ Thêm / Nhập Nick &amp; Chạy Ngay</button>' +
            '<button type="button" onclick="triggerImportLocalBackup()">📥 Khôi phục từ File Backup JSON</button>' +
          '</div>' +
        '</div>';
      return;
    }
    grid.innerHTML = '<div class="panel empty-filter-state" style="grid-column:1/-1;text-align:center;padding:42px 20px;">' +
      '<div style="font-size:15px;font-weight:700;margin-bottom:8px;">Danh sách trống</div>' +
      '<div style="font-size:13px;color:var(--text-muted);margin-bottom:16px;">Không có Bot nào khớp với bộ lọc hiện tại.</div>' +
      '<button type="button" class="small" onclick="resetBotFilters()">Xóa bộ lọc &amp; Hiện tất cả</button>' +
      '</div>';
    return;
  }
  if (draggedBotId !== null) return;
  reconcileBotCards(filtered);
}

function computeBotCardSig(b, idx) {
  const id = String(b.workerId || b.id);
  const stamp = _botActionFeedbackMap.get(id)?.updatedAt || 0;
  return JSON.stringify([
    idx >= 12 ? 1 : 0, b.status, b.online, b.manuallyStopped, b.label, b.username, b.botNumber,
    b.server, b.serverHost, b.ping !== null && b.ping !== undefined ? Math.round(Number(b.ping) / 10) : null,
    b.totemCount, b.goldenAppleCount, Math.floor(Number(b.uptimeSeconds || 0) / 60),
    b.ecoMode, b.settings, b.lastError, b.ipAddress, b.proxyEnabled, b.tags, stamp,
    Math.round(Number(b.ramRss || 0))
  ]);
}

function reconcileBotCards(filtered) {
  const grid = document.getElementById('botGrid');
  if (!grid || draggedBotId !== null) return;
  const currentMap = new Map();
  for (let i = grid.children.length - 1; i >= 0; i--) {
    const child = grid.children[i];
    if (!child.classList || !child.classList.contains('bot-card')) child.remove();
    else {
      const id = child.getAttribute('data-bot-id');
      if (id) currentMap.set(id, child);
    }
  }
  const nextIds = new Set(filtered.map(b => String(b.workerId || b.id)));
  for (const [id, card] of currentMap.entries()) { if (!nextIds.has(id)) card.remove(); }

  filtered.forEach((b, idx) => {
    const id = String(b.workerId || b.id);
    const existing = currentMap.get(id);
    const sig = computeBotCardSig(b, idx);
    if (existing) {
      if (existing.dataset.cardSig !== sig) {
        const temp = document.createElement('div');
        temp.innerHTML = botCardHtml(b, idx);
        const fresh = temp.firstElementChild;
        if (fresh) {
          existing.innerHTML = fresh.innerHTML;
          existing.className = fresh.className;
          existing.dataset.cardSig = sig;
        }
      }
      const refNode = grid.children[idx] || null;
      if (refNode !== existing) grid.insertBefore(existing, refNode);
    } else {
      const temp = document.createElement('div');
      temp.innerHTML = botCardHtml(b, idx);
      const fresh = temp.firstElementChild;
      if (fresh) {
        fresh.dataset.cardSig = sig;
        grid.insertBefore(fresh, grid.children[idx] || null);
      }
    }
  });
}

function renderFleetAttentionBar() {
  const bar = document.getElementById('fleetAttentionBar');
  if (!bar) return;
  if (!bots.length) { bar.className = 'fleet-attention-bar hidden'; bar.innerHTML = ''; return; }
  const unconfigured = bots.filter(b => !b.username || String(b.username).trim() === 'Chưa đặt');
  const recoverable = bots.filter(b => !b.manuallyStopped && isMinecraftOffline(b) && b.username && b.username !== 'Chưa đặt');
  if (!unconfigured.length && !recoverable.length) {
    bar.className = 'fleet-attention-bar hidden'; bar.innerHTML = ''; return;
  }
  const parts = [];
  if (unconfigured.length) parts.push(unconfigured.length + ' bot chưa cài tài khoản MC');
  if (recoverable.length) parts.push(recoverable.length + ' bot bị mất kết nối');
  const actions = [];
  if (unconfigured.length === 1) {
    actions.push('<button type="button" class="small primary" onclick="openBotAndFocusAccount(event,' + escapeHtml(JSON.stringify(String(unconfigured[0].id))) + ')">Cài nick Bot #' + escapeHtml(String(unconfigured[0].botNumber)) + '</button>');
  } else if (unconfigured.length > 1) {
    actions.push('<button type="button" class="small primary" onclick="openAdminModal()">Đổi nhanh nhiều nick</button>');
  }
  if (recoverable.length) {
    actions.push('<button type="button" class="small warning-btn" onclick="reconnectOfflineBots()">Reconnect ' + recoverable.length + ' bot</button>');
  }
  bar.className = 'fleet-attention-bar';
  bar.innerHTML = '<div><strong>Cần chú ý:</strong> ' + escapeHtml(parts.join(' • ')) + '</div><div class="fleet-attention-actions">' + actions.join('') + '</div>';
}

function openBotAndFocusAccount(event, id) {
  if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
  openBot(id);
  setTimeout(() => {
    const input = document.getElementById('detailUsernameInput');
    if (input) { input.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); input.focus?.(); }
  }, 150);
}
window.openBotAndFocusAccount = openBotAndFocusAccount;

async function manualRefreshNow() {
  updateLiveSyncIndicators('syncing', 'Đang làm mới...');
  if (selectedBotId !== null && typeof refreshDetail === 'function') {
    detailLastRevMap?.delete?.(selectedBotId);
    await refreshDetail(true);
  } else {
    lastHomeSig = '';
    await refreshHome();
  }
}
window.manualRefreshNow = manualRefreshNow;

function renderHome() {
  updateKpis();
  renderFleetAttentionBar();
  filterBots();
}
window.renderHome = renderHome;

let _homeRefreshInFlight = null;
async function refreshHome() {
  if (_homeRefreshInFlight) return _homeRefreshInFlight;
  _homeRefreshInFlight = (async () => {
    try {
      const qs = lastHomeSig ? ('?sig=' + encodeURIComponent(lastHomeSig)) : '';
      const res = await requestJson('/api/manager/bots' + qs);
      if (!res.ok) {
        updateLiveSyncIndicators('error', res.data?.error || 'Lỗi đồng bộ dữ liệu');
        return;
      }
      if (res.data?.hostStats) _localHostStats = res.data.hostStats;
      if (res.data?.autoResumeOnStartup !== undefined) {
        _autoResumeOnStartup = res.data.autoResumeOnStartup !== false;
      }
      if (res.data?.unchanged) {
        updateHostStatsUi();
        updateLiveSyncIndicators('ok');
        return;
      }
      if (Array.isArray(res.data?.bots)) {
        bots = res.data.bots;
        window.bots = bots;
        lastHomeSig = String(res.data.sig || '');
        renderHome();
      } else {
        updateHostStatsUi();
      }
      updateLiveSyncIndicators('ok');
    } catch (err) {
      updateLiveSyncIndicators('error', err.message);
    } finally {
      _homeRefreshInFlight = null;
    }
  })();
  return _homeRefreshInFlight;
}
window.refreshHome = refreshHome;

function openAddBotModal() {
  document.getElementById('addBotAccountsTextarea').value = '';
  document.getElementById('addBotCount').value = '1';
  document.getElementById('addBotLabelPrefix').value = '';
  document.getElementById('addBotTags').value = '';
  document.getElementById('addBotServerHost').value = 'kingmc.vn';
  const autoEl = document.getElementById('addBotAutoStart');
  if (autoEl) autoEl.checked = true;
  updateAddBotCounters();
  const modal = document.getElementById('addBotModal');
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal?.classList.remove('hidden');
}
window.openAddBotModal = openAddBotModal;

function closeAddBotModal() {
  const modal = document.getElementById('addBotModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
window.closeAddBotModal = closeAddBotModal;

function setAddBotQuickCount(val) {
  const el = document.getElementById('addBotCount');
  if (el) { el.value = String(val); updateAddBotCounters(); }
}
window.setAddBotQuickCount = setAddBotQuickCount;

function updateAddBotCounters() {
  const ta = document.getElementById('addBotAccountsTextarea');
  const lines = String(ta?.value || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  const badge = document.getElementById('addBotAccountsCounter');
  const cntInput = document.getElementById('addBotCount');
  if (cntInput) {
    cntInput.disabled = lines.length > 0;
    cntInput.style.opacity = lines.length > 0 ? '0.55' : '';
    cntInput.title = lines.length > 0 ? 'Số bot được tính tự động theo danh sách nick phía trên' : '';
  }
  if (badge) {
    badge.textContent = lines.length > 0
      ? ('Nhận diện ' + lines.length + ' tài khoản → Sẽ tạo ' + lines.length + ' bot')
      : ('Sẽ tạo ' + Math.max(1, Number(cntInput?.value || 1)) + ' bot mới');
  }
}
window.updateAddBotCounters = updateAddBotCounters;

async function handleAddBotAccountsFile(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  event.target.value = '';
  const text = await file.text();
  const ta = document.getElementById('addBotAccountsTextarea');
  if (ta) ta.value = text;
  updateAddBotCounters();
}
window.handleAddBotAccountsFile = handleAddBotAccountsFile;

async function addBotFromWeb() {
  const btn = document.getElementById('addBotSubmitBtn');
  const accountsText = String(document.getElementById('addBotAccountsTextarea')?.value || '').trim();
  const count = Math.max(1, Math.min(500, Number(document.getElementById('addBotCount')?.value || 1)));
  const label = String(document.getElementById('addBotLabelPrefix')?.value || '').trim();
  const rawTags = String(document.getElementById('addBotTags')?.value || '');
  const serverHost = String(document.getElementById('addBotServerHost')?.value || '').trim() || 'kingmc.vn';
  const tags = rawTags.split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
  const autoStart = Boolean(document.getElementById('addBotAutoStart')?.checked);

  if (btn) { btn.disabled = true; btn.textContent = 'Đang tạo...'; }
  try {
    const res = await requestJson('/api/manager/bots', {
      method: 'POST',
      body: { count, label, tags, serverHost, accountsText, autoStart },
      timeoutMs: 30000
    });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể tạo Bot.');
    closeAddBotModal();
    showToast('✅ ' + (res.data?.message || ('Đã tạo ' + (res.data?.count || count) + ' bot mới!')), 'success');
    lastHomeSig = '';
    await refreshHome();
  } catch (err) {
    showToast('❌ Lỗi tạo Bot: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Tạo Bot Ngay'; }
  }
}
window.addBotFromWeb = addBotFromWeb;

async function deleteBot(event, id) {
  if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
  const b = bots.find(x => String(x.workerId || x.id) === String(id));
  if (!confirm('Xóa vĩnh viễn ' + (b?.label || ('Bot #' + id)) + '?')) return;
  try {
    const res = await requestJson('/api/manager/bot/' + encodeURIComponent(id), { method: 'DELETE' });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể xóa Bot.');
    showToast('🗑 Đã xóa Bot.', 'success');
    if (String(selectedBotId) === String(id)) goHome();
    lastHomeSig = '';
    await refreshHome();
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.deleteBot = deleteBot;

function openBot(id) {
  const requestedId = String(id);
  const selected = bots.find(item => String(item.workerId || item.id) === requestedId)
    || bots.find(item => String(item.botNumber) === requestedId);
  selectedBotId = String(selected?.workerId || selected?.id || id);
  invalidateDetailReads();
  if (typeof cancelDetailSlotSelection === 'function') cancelDetailSlotSelection();
  ['detailChatLogs', 'detailEventLogs'].forEach(elId => {
    const el = document.getElementById(elId);
    if (el) el.innerHTML = '<div style="color:var(--muted);padding:8px;">Đang tải...</div>';
  });
  const dUser = document.getElementById('detailUsernameInput'); if (dUser) { dUser.value = ''; dUser.removeAttribute('data-dirty'); }
  const dPass = document.getElementById('detailPasswordInput'); if (dPass) { dPass.value = ''; dPass.removeAttribute('data-dirty'); }
  ['detailProxyHost', 'detailProxyPort', 'detailProxyUsername', 'detailProxyPassword'].forEach(pid => {
    const el = document.getElementById(pid);
    if (el) el.value = '';
  });
  const dProxyEn = document.getElementById('detailProxyEnabled'); if (dProxyEn) dProxyEn.checked = false;
  const url = new URL(window.location.href);
  url.searchParams.set('bot', String(selectedBotId));
  url.searchParams.delete('page');
  history.pushState({ bot: selectedBotId }, '', url);
  ['homePage', 'proxyManagementPage', 'backupPage'].forEach(pid => document.getElementById(pid)?.classList.add('hidden'));
  document.getElementById('detailPage')?.classList.remove('hidden');
  lastEventRevision = -1; lastChatRevision = -1; lastPositionHistoryRevision = -1; lastPositionHistoryFetchedAt = 0;
  detailInventory = null; detailSettingsDirty = false; detailAutoChatDirty = false; detailBotScheduleDirty = false;
  if (typeof resetDetailLogFilters === 'function') resetDetailLogFilters();
  clearDetailActionFeedback();
  syncFormDirtyBadges();
  if (typeof renderDetailRemoteGui === 'function') renderDetailRemoteGui(null);
  if (typeof initDetailChatInputHistory === 'function') setTimeout(initDetailChatInputHistory, 50);
  if (typeof refreshDetail === 'function') void refreshDetail(true);
}
window.openBot = openBot;

function goHome() {
  invalidateDetailReads();
  if (typeof cancelDetailSlotSelection === 'function') cancelDetailSlotSelection();
  selectedBotId = null;
  const url = new URL(window.location.href);
  url.searchParams.delete('bot'); url.searchParams.delete('page');
  history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : ''));
  ['detailPage', 'proxyManagementPage', 'backupPage'].forEach(pid => document.getElementById(pid)?.classList.add('hidden'));
  document.getElementById('homePage')?.classList.remove('hidden');
  renderHome();
  lastHomeSig = '';
  void refreshHome();
}
window.goHome = goHome;

async function resolveRouteFromUrl() {
  routeResolving = true;
  try {
    const url = new URL(window.location.href);
    const botIdParam = url.searchParams.get('bot') || url.searchParams.get('botId') || url.searchParams.get('id');
    if (botIdParam) {
      await refreshHome();
      const match = bots.find(b => String(b.workerId || b.id) === String(botIdParam) || String(b.botNumber) === String(botIdParam));
      if (match) { openBot(match.id); return true; }
      goHome();
      return false;
    }
    const pageParam = String(url.searchParams.get('page') || '').trim().toLowerCase();
    if (['proxies', 'backup'].includes(pageParam)) {
      navigateTo(pageParam, { skipHistory: true });
      return true;
    }
    navigateTo('dashboard', { skipHistory: true });
    return false;
  } finally {
    routeResolving = false;
  }
}

window.addEventListener('popstate', () => {
  detailSettingsDirty = false; detailAutoChatDirty = false; detailBotScheduleDirty = false;
  void resolveRouteFromUrl();
});

async function runAllAction(action) {
  if (allLifecycleActionInFlight) return;
  allLifecycleActionInFlight = true;
  const scopedTag = String(activeTagFilter || '').trim();
  const actionBase = action === 'start' ? 'Bật' : (action === 'stop' ? 'Dừng' : 'Khởi động lại');
  const actionVi = actionBase + (scopedTag ? (' nhóm #' + scopedTag) : ' toàn bộ bot');
  setFleetActionFeedback({ busy: true, tone: 'info', title: 'Đang thực hiện: ' + actionVi, detail: 'Đang điều phối lệnh tới các bot...' });
  const btns = ['allStartButton', 'allStopButton', 'allRestartButton'].map(id => document.getElementById(id)).filter(Boolean);
  btns.forEach(b => { b.disabled = true; });
  try {
    const res = await requestJson('/api/manager/all/' + encodeURIComponent(action), {
      method: 'POST',
      body: scopedTag ? { tag: scopedTag } : {},
      timeoutMs: 30000
    });
    if (!res.ok) throw new Error(res.data?.error || 'Thao tác thất bại.');
    setFleetActionFeedback({ busy: false, tone: 'success', title: actionVi + ': Hoàn tất', detail: res.data?.message || 'Đã cập nhật trạng thái toàn bộ bot.' });
    showToast(res.data?.message || 'Đã thực hiện xong!', 'success');
    lastHomeSig = '';
    await refreshHome();
  } catch (err) {
    setFleetActionFeedback({ busy: false, tone: 'error', title: 'Lỗi ' + actionVi, detail: err.message });
    showToast(err.message, 'error');
  } finally {
    allLifecycleActionInFlight = false;
    btns.forEach(b => { b.disabled = false; });
  }
}
window.runAllAction = runAllAction;

function openBatchSettingsModal() {
  const tagSelect = document.getElementById('batchTargetTag');
  if (tagSelect) {
    const existingTags = new Set();
    bots.forEach(b => Array.isArray(b.tags) && b.tags.forEach(t => {
      const clean = String(t || '').trim().toLowerCase().replace(/^#/, '');
      if (clean) existingTags.add(clean);
    }));
    let html = '<option value="">🌐 Toàn bộ bot trong danh sách (' + bots.length + ' bot)</option>';
    Array.from(existingTags).sort().forEach(tag => {
      const count = bots.filter(b => Array.isArray(b.tags) && b.tags.map(x => String(x).toLowerCase().replace(/^#/, '')).includes(tag)).length;
      html += '<option value="' + escapeHtml(tag) + '">#' + escapeHtml(tag) + ' (' + count + ' bot)</option>';
    });
    tagSelect.innerHTML = html;
    if (activeTagFilter) tagSelect.value = activeTagFilter;
  }
  const modal = document.getElementById('batchSettingsModal');
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal?.classList.remove('hidden');
}
window.openBatchSettingsModal = openBatchSettingsModal;

function closeBatchSettingsModal() {
  const modal = document.getElementById('batchSettingsModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
window.closeBatchSettingsModal = closeBatchSettingsModal;

function handleBatchScheduleModeChange() {
  const mode = document.getElementById('batchScheduleMode')?.value;
  document.getElementById('batchScheduleFixedFields').style.display = mode === 'fixed' ? 'grid' : 'none';
  document.getElementById('batchScheduleCycleFields').style.display = mode === 'cycle' ? 'grid' : 'none';
}
window.handleBatchScheduleModeChange = handleBatchScheduleModeChange;

async function submitBatchSettings() {
  const targetTag = document.getElementById('batchTargetTag')?.value || '';
  const settings = {
    ecoMode: !!document.getElementById('batchEcoMode')?.checked,
    autoTotem: !!document.getElementById('batchAutoTotem')?.checked,
    antiHungry: !!document.getElementById('batchAntiHungry')?.checked,
    autoReconnect: !!document.getElementById('batchAutoReconnect')?.checked,
    antiAfkKick: !!document.getElementById('batchAntiAfkKick')?.checked,
    maintenancePauseEnabled: document.getElementById('batchMaintenancePause')?.checked !== false
  };
  if (document.getElementById('batchSyncServerEnabled')?.checked) {
    settings.serverHost = String(document.getElementById('batchServerHost')?.value || '').trim() || 'kingmc.vn';
  }
  if (document.getElementById('batchSyncJoinSlotEnabled')?.checked) {
    settings.joinSlot = clampClientNumber(document.getElementById('batchJoinSlot')?.value, 24, 0, 53);
  }
  if (document.getElementById('batchSyncSpawnCommandsEnabled')?.checked) {
    settings.spawnCommands = String(document.getElementById('batchSpawnCommands')?.value || '').trim();
  }
  let botSchedules = null;
  if (document.getElementById('batchSyncScheduleEnabled')?.checked) {
    const enabled = !!document.getElementById('batchScheduleActive')?.checked;
    const mode = document.getElementById('batchScheduleMode')?.value === 'cycle' ? 'cycle' : 'fixed';
    const items = mode === 'fixed'
      ? [{ id: 'batch-stop', action: 'stop', time: String(document.getElementById('batchFixedStopTime')?.value || '04:30') }, { id: 'batch-start', action: 'start', time: String(document.getElementById('batchFixedStartTime')?.value || '05:30') }]
      : [{ id: 'batch-stop', action: 'stop', afterMinutes: clampClientNumber(document.getElementById('batchCycleStopMinutes')?.value, 120, 1, 43200) }, { id: 'batch-start', action: 'start', afterMinutes: clampClientNumber(document.getElementById('batchCycleStartMinutes')?.value, 300, 1, 43200) }];
    botSchedules = [{ id: 'batch-' + Date.now(), enabled, mode, items }];
  }
  try {
    const res = await requestJson('/api/manager/all/settings', {
      method: 'POST',
      body: { targetTag, settings, botSchedules },
      timeoutMs: 25000
    });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể đồng bộ.');
    closeBatchSettingsModal();
    showToast('✅ ' + (res.data?.message || 'Đã đồng bộ cài đặt hàng loạt!'), 'success');
    lastHomeSig = '';
    await refreshHome();
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.submitBatchSettings = submitBatchSettings;

async function openWebhookModal() {
  const modal = document.getElementById('webhookModal');
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal?.classList.remove('hidden');
  try {
    const res = await requestJson('/api/manager/webhook');
    const w = res.data?.webhook;
    if (res.ok && w) {
      document.getElementById('webhookEnabled').checked = !!w.enabled;
      document.getElementById('webhookDiscordUrl').value = w.discordUrl || '';
      document.getElementById('webhookTelegramToken').value = w.telegramToken || '';
      document.getElementById('webhookTelegramChatId').value = w.telegramChatId || '';
      document.getElementById('webhookNotifyOffline').checked = w.notifyOnOffline !== false;
      document.getElementById('webhookNotifyRecover').checked = w.notifyOnRecover !== false;
      document.getElementById('webhookNotifyLowTotem').checked = w.notifyOnLowTotem !== false;
      document.getElementById('webhookNotifyLowHealth').checked = w.notifyOnLowHealth !== false;
      document.getElementById('webhookNotifyDeath').checked = w.notifyOnDeath !== false;
      document.getElementById('webhookOfflineThreshold').value = w.offlineThresholdMinutes || 5;
    }
  } catch (_) {}
}
window.openWebhookModal = openWebhookModal;

function closeWebhookModal() {
  const modal = document.getElementById('webhookModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
window.closeWebhookModal = closeWebhookModal;

async function saveWebhookSettings() {
  const payload = {
    enabled: !!document.getElementById('webhookEnabled')?.checked,
    discordUrl: String(document.getElementById('webhookDiscordUrl')?.value || '').trim(),
    telegramToken: String(document.getElementById('webhookTelegramToken')?.value || '').trim(),
    telegramChatId: String(document.getElementById('webhookTelegramChatId')?.value || '').trim(),
    notifyOnOffline: !!document.getElementById('webhookNotifyOffline')?.checked,
    notifyOnRecover: !!document.getElementById('webhookNotifyRecover')?.checked,
    notifyOnLowTotem: !!document.getElementById('webhookNotifyLowTotem')?.checked,
    notifyOnLowHealth: !!document.getElementById('webhookNotifyLowHealth')?.checked,
    notifyOnDeath: !!document.getElementById('webhookNotifyDeath')?.checked,
    offlineThresholdMinutes: Number(document.getElementById('webhookOfflineThreshold')?.value || 5)
  };
  try {
    const res = await requestJson('/api/manager/webhook', { method: 'POST', body: payload });
    if (!res.ok) throw new Error(res.data?.error || 'Lỗi lưu cấu hình.');
    showToast('✅ Đã lưu cấu hình Webhook!', 'success');
    closeWebhookModal();
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.saveWebhookSettings = saveWebhookSettings;

async function testWebhookSettings() {
  try {
    showToast('Đang gửi thử thông báo Webhook...');
    const res = await requestJson('/api/manager/webhook/test', {
      method: 'POST',
      body: {
        discordUrl: String(document.getElementById('webhookDiscordUrl')?.value || '').trim(),
        telegramToken: String(document.getElementById('webhookTelegramToken')?.value || '').trim(),
        telegramChatId: String(document.getElementById('webhookTelegramChatId')?.value || '').trim()
      }
    });
    if (!res.ok) throw new Error(res.data?.error || 'Không gửi được test.');
    showToast('✅ ' + (res.data?.message || 'Gửi thử thành công!'), 'success');
  } catch (err) {
    showToast('❌ Lỗi test: ' + err.message, 'error');
  }
}
window.testWebhookSettings = testWebhookSettings;

function generateSparklineSvg(points, strokeColor = '#38bdf8', width = 44, height = 14) {
  const w = Number(width) || 44;
  const h = Number(height) || 14;
  const cleanColor = String(strokeColor || '#38bdf8').replace(/[^a-zA-Z0-9#(),. -]/g, '');
  const midY = Math.round((h / 2) * 10) / 10;
  const validPts = Array.isArray(points) ? points.filter(v => typeof v === 'number' && Number.isFinite(v) && v >= 0) : [];
  if (!validPts.length) {
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="display:inline-block;vertical-align:middle;margin-left:3px;opacity:0.35;"><line x1="0" y1="' + midY + '" x2="' + w + '" y2="' + midY + '" stroke="' + cleanColor + '" stroke-dasharray="2,2" stroke-width="1"/></svg>';
  }
  if (validPts.length === 1) {
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="display:inline-block;vertical-align:middle;margin-left:3px;opacity:0.85;"><line x1="0" y1="' + midY + '" x2="' + w + '" y2="' + midY + '" stroke="' + cleanColor + '" stroke-width="1.2"/><circle cx="' + Math.round(w / 2) + '" cy="' + midY + '" r="2" fill="' + cleanColor + '"/></svg>';
  }
  const min = Math.min(...validPts);
  const max = Math.max(...validPts);
  const range = min === max ? 1 : Math.max(1e-6, max - min);
  const step = w / Math.max(1, validPts.length - 1);
  const pts = validPts.map((v, i) => (Math.round(i * step * 10) / 10) + ',' + (min === max ? midY : Math.round((h - 2 - ((v - min) / range) * (h - 4)) * 10) / 10)).join(' ');
  return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" style="display:inline-block;vertical-align:middle;margin-left:3px;"><polyline fill="none" stroke="' + cleanColor + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/></svg>';
}
window.generateSparklineSvg = generateSparklineSvg;
