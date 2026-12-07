// ============================================================================
// KBOT LOCAL EDITION — PROXY VAULT CONTROLLER (UNLIMITED & LOCAL SOCKS5)
// ============================================================================

let _proxyVaultList = [];
let _proxyVaultBots = [];
let _proxyVaultFilter = 'all';
let _proxyVaultSelectedIds = new Set();
let _proxyAssignTargetId = null;
let _proxyAssignSelectedBots = new Set();
let _proxyEditTargetId = null;

function syncFleetCardsAfterProxyMutation() {
  try {
    if (typeof lastHomeSig !== 'undefined') lastHomeSig = '';
    if (typeof refreshHome === 'function') void refreshHome();
    if (typeof selectedBotId !== 'undefined' && selectedBotId !== null) {
      detailLastRevMap?.delete?.(selectedBotId);
      if (typeof refreshDetail === 'function') void refreshDetail(true);
    }
  } catch (_) {}
}

function parseClientProxyString(raw) {
  let clean = String(raw || '').trim().replace(/^['"`]+|['"`]+$/g, '');
  if (!clean) return { ok: false, error: 'Vui lòng dán chuỗi Proxy (ip:port:user:pass hoặc socks5://...)' };
  const schemeMatch = clean.match(/^socks5h?:\/\/(.+)$/i);
  if (schemeMatch) clean = schemeMatch[1];
  else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(clean)) return { ok: false, error: 'Chỉ hỗ trợ SOCKS5 Proxy.' };

  let host = '', port = '', username = '', password = '', matched = false;
  const atIdx = clean.lastIndexOf('@');
  if (atIdx !== -1) {
    const left = clean.slice(0, atIdx), right = clean.slice(atIdx + 1);
    const rightCols = right.split(':'), leftCols = left.split(':');
    if (rightCols.length === 2 && /^\d+$/.test(rightCols[1])) {
      host = rightCols[0]; port = rightCols[1];
      const uIdx = left.indexOf(':');
      username = uIdx === -1 ? left : left.slice(0, uIdx);
      password = uIdx === -1 ? '' : left.slice(uIdx + 1);
      matched = true;
    } else if (leftCols.length === 2 && /^\d+$/.test(leftCols[1])) {
      host = leftCols[0]; port = leftCols[1];
      const uIdx = right.indexOf(':');
      username = uIdx === -1 ? right : right.slice(0, uIdx);
      password = uIdx === -1 ? '' : right.slice(uIdx + 1);
      matched = true;
    }
  } else {
    const sep = ['|', ';', '\t', ','].find(s => clean.includes(s));
    const cols = sep ? clean.split(sep).map(x => x.trim()) : clean.split(':');
    if (cols.length >= 2 && /^\d{1,5}$/.test(String(cols[1]).trim())) {
      host = cols[0].trim(); port = cols[1].trim();
      username = (cols[2] || '').trim();
      password = sep ? (cols[3] || '') : cols.slice(3).join(':');
      matched = true;
    }
  }
  if (!matched || !host || !port) return { ok: false, error: 'Không nhận diện được định dạng Proxy hợp lệ.' };
  return { ok: true, host, port, username, password };
}

function updateProxyBatchPreview() {
  const ta = document.getElementById('proxyImportTextarea');
  const prev = document.getElementById('proxyParsedPreview');
  if (!prev) return;
  const lines = String(ta?.value || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  let valid = 0;
  for (const line of lines) { if (parseClientProxyString(line).ok) valid++; }
  prev.textContent = valid + ' / ' + lines.length + ' dòng hợp lệ';
}
window.updateProxyBatchPreview = updateProxyBatchPreview;

async function handleProxyFileSelect(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const badge = document.getElementById('proxyFileNameBadge');
  if (badge) badge.textContent = file.name;
  const text = await file.text();
  const ta = document.getElementById('proxyImportTextarea');
  if (ta) ta.value = text;
  updateProxyBatchPreview();
}
window.handleProxyFileSelect = handleProxyFileSelect;

function renderProxyVaultStats() {
  const total = _proxyVaultList.length;
  const assigned = _proxyVaultList.filter(p => Array.isArray(p.assignedBotIds) && p.assignedBotIds.length > 0).length;
  const healthy = _proxyVaultList.filter(p => p.lastTestOk === true).length;
  const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
  setText('proxyStatTotal', total);
  setText('proxyStatAssigned', assigned);
  setText('proxyStatUnassigned', total - assigned);
  setText('proxyStatHealthy', healthy);
}

async function refreshAdminProxiesPage() {
  try {
    const res = await requestJson('/api/admin/proxies');
    if (!res.ok) throw new Error(res.data?.error || 'Không thể tải Kho Proxy.');
    _proxyVaultList = Array.isArray(res.data?.proxies) ? res.data.proxies : [];
    _proxyVaultBots = Array.isArray(res.data?.bots) ? res.data.bots : [];
    renderProxyVaultStats();
    renderProxyVaultTable();
  } catch (err) {
    showToast('Lỗi tải Kho Proxy: ' + err.message, 'error');
  }
}
window.refreshAdminProxiesPage = refreshAdminProxiesPage;

async function submitImportProxiesToVault() {
  const ta = document.getElementById('proxyImportTextarea');
  const noteInput = document.getElementById('proxyImportNoteInput');
  const btn = document.getElementById('proxyImportSubmitBtn');
  const rawText = String(ta?.value || '').trim();
  const note = String(noteInput?.value || '').trim();
  if (!rawText) { showToast('Vui lòng dán danh sách Proxy hoặc chọn tệp.', 'warning'); return; }
  if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu...'; }
  try {
    const res = await requestJson('/api/admin/proxies/import', { method: 'POST', body: { rawText, note } });
    if (!res.ok || !res.data?.ok) throw new Error(res.data?.error || 'Không thể nhập Proxy.');
    showToast(res.data.message || 'Đã lưu Proxy vào kho!', 'success');
    if (ta) ta.value = ''; if (noteInput) noteInput.value = '';
    const fi = document.getElementById('proxyFileUploadInput'); if (fi) fi.value = '';
    const badge = document.getElementById('proxyFileNameBadge'); if (badge) badge.textContent = 'Chưa chọn tệp';
    updateProxyBatchPreview();
    _proxyVaultList = Array.isArray(res.data.proxies) ? res.data.proxies : _proxyVaultList;
    _proxyVaultBots = Array.isArray(res.data.bots) ? res.data.bots : _proxyVaultBots;
    renderProxyVaultStats(); renderProxyVaultTable(); syncFleetCardsAfterProxyMutation();
  } catch (err) {
    showToast('Lỗi nhập Proxy: ' + err.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Lưu vào Kho Proxy'; }
  }
}
window.submitImportProxiesToVault = submitImportProxiesToVault;

function setProxyVaultFilter(filter) {
  _proxyVaultFilter = String(filter || 'all');
  const map = { all: 'proxyFilterAll', assigned: 'proxyFilterAssigned', unassigned: 'proxyFilterUnassigned', error: 'proxyFilterError' };
  Object.keys(map).forEach(k => {
    const btn = document.getElementById(map[k]);
    if (btn) btn.classList.toggle('active', k === _proxyVaultFilter);
  });
  renderProxyVaultTable();
}
window.setProxyVaultFilter = setProxyVaultFilter;

function getFilteredProxyVaultList() {
  const q = String(document.getElementById('proxyVaultSearchInput')?.value || '').trim().toLowerCase();
  return _proxyVaultList.filter(p => {
    const assigned = Array.isArray(p.assignedBotIds) ? p.assignedBotIds : [];
    if (_proxyVaultFilter === 'assigned' && assigned.length === 0) return false;
    if (_proxyVaultFilter === 'unassigned' && assigned.length > 0) return false;
    if (_proxyVaultFilter === 'error' && p.lastTestOk !== false) return false;
    if (q && ![p.host, p.port, p.username, p.note, ...assigned].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
}

function toggleSelectProxyRow(id, checked) {
  if (checked) _proxyVaultSelectedIds.add(String(id));
  else _proxyVaultSelectedIds.delete(String(id));
  updateProxyBulkActionState();
}
function toggleSelectAllProxies(checked) {
  getFilteredProxyVaultList().forEach(p => { if (checked) _proxyVaultSelectedIds.add(p.id); else _proxyVaultSelectedIds.delete(p.id); });
  renderProxyVaultTable();
}
function updateProxyBulkActionState() {
  const delBtn = document.getElementById('proxyBulkDeleteBtn');
  if (delBtn) {
    delBtn.disabled = _proxyVaultSelectedIds.size === 0;
    delBtn.textContent = _proxyVaultSelectedIds.size ? ('Xóa đã chọn (' + _proxyVaultSelectedIds.size + ')') : 'Xóa đã chọn';
  }
}
window.toggleSelectProxyRow = toggleSelectProxyRow;
window.toggleSelectAllProxies = toggleSelectAllProxies;

function renderProxyVaultTable() {
  const tbody = document.getElementById('proxyVaultTableBody');
  if (!tbody) return;
  const list = getFilteredProxyVaultList();
  const selectAllEl = document.getElementById('proxySelectAllChk');
  if (selectAllEl) selectAllEl.checked = list.length > 0 && list.every(p => _proxyVaultSelectedIds.has(p.id));
  updateProxyBulkActionState();
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--muted);">Chưa có Proxy nào phù hợp.</td></tr>';
    return;
  }
  tbody.innerHTML = list.map(p => {
    const pidArg = escapeHtml(JSON.stringify(p.id));
    const isSel = _proxyVaultSelectedIds.has(p.id);
    const addr = p.host + ':' + p.port;
    const authBadge = p.username
      ? '<span class="proxy-auth-pill">User: ' + escapeHtml(p.username) + (p.hasPassword ? ' · ••••' : '') + '</span>'
      : '<span class="stats-muted-italic">Không user/pass</span>';
    let testHtml = '<span class="stats-muted-italic">Chưa test</span>';
    if (p.lastTestOk === true) testHtml = '<span class="stats-pill is-green">OK · ' + escapeHtml(String(p.lastLatencyMs || 0)) + ' ms</span>';
    else if (p.lastTestOk === false) testHtml = '<span class="stats-pill is-red">Lỗi TCP</span>';
    const assignedIds = Array.isArray(p.assignedBotIds) ? p.assignedBotIds : [];
    const botsHtml = assignedIds.length
      ? assignedIds.map(bid => '<span class="proxy-bot-chip">ID: ' + escapeHtml(bid) + '</span>').join(' ')
      : '<span class="stats-muted-italic">Chưa gán bot</span>';
    return '<tr>' +
      '<td><input type="checkbox" ' + (isSel ? 'checked' : '') + ' onchange="toggleSelectProxyRow(' + pidArg + ', this.checked)"></td>' +
      '<td><div style="font-family:var(--font-mono);font-weight:700;">' + escapeHtml(addr) + '</div><div>' + authBadge + '</div></td>' +
      '<td>' + (p.note ? escapeHtml(p.note) : '<span class="stats-muted-italic">—</span>') + '</td>' +
      '<td>' + testHtml + '</td>' +
      '<td>' + botsHtml + '</td>' +
      '<td style="text-align:right;white-space:nowrap;">' +
        '<button type="button" class="small primary" onclick="openProxyAssignModal(' + pidArg + ')">Gán Bot (' + assignedIds.length + ')</button> ' +
        '<button type="button" class="small" onclick="openEditVaultProxyModal(' + pidArg + ')">Sửa</button> ' +
        '<button type="button" class="small" onclick="testVaultProxy(' + pidArg + ')">Test</button> ' +
        '<button type="button" class="small danger" onclick="deleteVaultProxy(' + pidArg + ')">Xóa</button>' +
      '</td></tr>';
  }).join('');
}
window.renderProxyVaultTable = renderProxyVaultTable;

async function testVaultProxy(proxyId) {
  try {
    showToast('Đang kiểm tra kết nối Proxy...');
    const res = await requestJson('/api/admin/proxies/' + encodeURIComponent(proxyId) + '/test', { method: 'POST', body: {} });
    if (res.data?.proxy) {
      const idx = _proxyVaultList.findIndex(x => x.id === proxyId);
      if (idx !== -1) _proxyVaultList[idx] = res.data.proxy;
    }
    renderProxyVaultStats(); renderProxyVaultTable();
    showToast(res.data?.message || res.data?.error || 'Đã test xong.', res.ok && res.data?.ok ? 'success' : 'warning');
  } catch (err) { showToast('Lỗi test Proxy: ' + err.message, 'error'); }
}
async function testAllVaultProxies() {
  const btn = document.getElementById('proxyTestAllBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang kiểm tra...'; }
  try {
    for (const p of [..._proxyVaultList]) {
      await requestJson('/api/admin/proxies/' + encodeURIComponent(p.id) + '/test', { method: 'POST', body: {} }).catch(() => null);
    }
    await refreshAdminProxiesPage();
    showToast('Đã kiểm tra xong toàn bộ Proxy.', 'success');
  } finally { if (btn) { btn.disabled = false; btn.textContent = 'Kiểm tra tất cả'; } }
}
async function deleteVaultProxy(proxyId) {
  const res = await requestJson('/api/admin/proxies/' + encodeURIComponent(proxyId), { method: 'DELETE' });
  if (!res.ok) { showToast(res.data?.error || 'Không thể xóa Proxy.', 'error'); return; }
  _proxyVaultSelectedIds.delete(proxyId);
  _proxyVaultList = Array.isArray(res.data?.proxies) ? res.data.proxies : _proxyVaultList.filter(x => x.id !== proxyId);
  _proxyVaultBots = Array.isArray(res.data?.bots) ? res.data.bots : _proxyVaultBots;
  renderProxyVaultStats(); renderProxyVaultTable(); syncFleetCardsAfterProxyMutation();
  showToast('Đã xóa Proxy.', 'success');
}
async function bulkDeleteSelectedProxies() {
  const ids = [..._proxyVaultSelectedIds];
  if (!ids.length) return;
  const res = await requestJson('/api/admin/proxies/bulk-delete', { method: 'POST', body: { ids, clearBots: true } });
  if (!res.ok) { showToast(res.data?.error || 'Lỗi xóa hàng loạt.', 'error'); return; }
  _proxyVaultSelectedIds.clear();
  _proxyVaultList = Array.isArray(res.data?.proxies) ? res.data.proxies : [];
  _proxyVaultBots = Array.isArray(res.data?.bots) ? res.data.bots : _proxyVaultBots;
  renderProxyVaultStats(); renderProxyVaultTable(); syncFleetCardsAfterProxyMutation();
  showToast('Đã xóa các Proxy đã chọn.', 'success');
}
function exportVaultProxiesTxt(format = 'colon') {
  window.location.href = '/api/admin/proxies/export?format=' + encodeURIComponent(String(format));
}
window.testVaultProxy = testVaultProxy;
window.testAllVaultProxies = testAllVaultProxies;
window.deleteVaultProxy = deleteVaultProxy;
window.bulkDeleteSelectedProxies = bulkDeleteSelectedProxies;
window.exportVaultProxiesTxt = exportVaultProxiesTxt;

function openProxyAssignModal(proxyId) {
  const p = _proxyVaultList.find(x => x.id === String(proxyId));
  if (!p) return;
  _proxyAssignTargetId = p.id;
  _proxyAssignSelectedBots = new Set((p.assignedBotIds || []).map(String));
  document.getElementById('proxyAssignProxySummary').textContent = p.host + ':' + p.port + (p.username ? ' (' + p.username + ')' : '');
  document.getElementById('proxyBotSearchInput').value = '';
  renderProxyAssignBotsGrid();
  openAccessibleModal(document.getElementById('proxyAssignBotsModal'));
}
function closeProxyAssignModal() { closeAccessibleModal(document.getElementById('proxyAssignBotsModal')); _proxyAssignTargetId = null; }
function toggleProxyAssignBot(botId, checked) {
  if (checked) _proxyAssignSelectedBots.add(String(botId));
  else _proxyAssignSelectedBots.delete(String(botId));
  document.getElementById('proxyAssignSelectedCount').textContent = String(_proxyAssignSelectedBots.size);
}
function quickSelectProxyBots(mode) {
  if (mode === 'none') _proxyAssignSelectedBots.clear();
  else if (mode === 'all') _proxyVaultBots.forEach(b => _proxyAssignSelectedBots.add(String(b.workerId)));
  else if (mode === 'free') _proxyVaultBots.forEach(b => { if (!b.currentProxyLabel || String(b.currentProxyId) === String(_proxyAssignTargetId)) _proxyAssignSelectedBots.add(String(b.workerId)); });
  renderProxyAssignBotsGrid();
}
function renderProxyAssignBotsGrid() {
  const grid = document.getElementById('proxyAssignBotsGrid');
  document.getElementById('proxyAssignSelectedCount').textContent = String(_proxyAssignSelectedBots.size);
  if (!grid) return;
  const q = String(document.getElementById('proxyBotSearchInput')?.value || '').trim().toLowerCase();
  const filtered = _proxyVaultBots.filter(b => !q || String(b.workerId).toLowerCase().includes(q) || String(b.currentProxyLabel || '').toLowerCase().includes(q));
  if (!filtered.length) { grid.innerHTML = '<div style="color:var(--muted);padding:12px;">Không có Bot ID phù hợp.</div>'; return; }
  grid.innerHTML = filtered.map(b => {
    const wid = String(b.workerId);
    const checked = _proxyAssignSelectedBots.has(wid);
    const curOther = b.currentProxyLabel && String(b.currentProxyId) !== String(_proxyAssignTargetId);
    return '<label class="bot-check-item' + (curOther ? ' bot-occupied' : '') + '">' +
      '<input type="checkbox" ' + (checked ? 'checked' : '') + ' onchange="toggleProxyAssignBot(' + escapeHtml(JSON.stringify(wid)) + ', this.checked)">' +
      '<div style="min-width:0;"><strong style="font-family:var(--font-mono);font-size:12.5px;">ID: ' + escapeHtml(wid) + '</strong>' +
      (curOther ? '<div style="font-size:10px;color:var(--yellow);">Đang dùng: ' + escapeHtml(b.currentProxyLabel) + '</div>' : '<div style="font-size:10px;color:var(--muted);">' + (b.currentProxyLabel ? 'Đang gắn Proxy này' : 'Chưa có Proxy') + '</div>') +
      '</div></label>';
  }).join('');
}
async function saveProxyBotAssignments() {
  if (!_proxyAssignTargetId) return;
  const btn = document.getElementById('proxyAssignSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu...'; }
  try {
    const res = await requestJson('/api/admin/proxies/' + encodeURIComponent(_proxyAssignTargetId) + '/assign', {
      method: 'POST', body: { botIds: [..._proxyAssignSelectedBots], mode: 'set' }
    });
    if (!res.ok || !res.data?.ok) throw new Error(res.data?.error || 'Không thể gán Proxy.');
    _proxyVaultList = Array.isArray(res.data.proxies) ? res.data.proxies : _proxyVaultList;
    _proxyVaultBots = Array.isArray(res.data.bots) ? res.data.bots : _proxyVaultBots;
    renderProxyVaultStats(); renderProxyVaultTable(); syncFleetCardsAfterProxyMutation(); closeProxyAssignModal();
    showToast(res.data.message || 'Đã gán Proxy!', 'success');
  } catch (err) { showToast('Lỗi: ' + err.message, 'error'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Lưu gán Proxy'; } }
}
window.openProxyAssignModal = openProxyAssignModal;
window.closeProxyAssignModal = closeProxyAssignModal;
window.toggleProxyAssignBot = toggleProxyAssignBot;
window.quickSelectProxyBots = quickSelectProxyBots;
window.renderProxyAssignBotsGrid = renderProxyAssignBotsGrid;
window.saveProxyBotAssignments = saveProxyBotAssignments;

function openEditVaultProxyModal(proxyId) {
  const p = _proxyVaultList.find(x => x.id === String(proxyId));
  if (!p) return;
  _proxyEditTargetId = p.id;
  document.getElementById('proxyEditQuickPaste').value = '';
  document.getElementById('proxyEditHostInput').value = p.host || '';
  document.getElementById('proxyEditPortInput').value = p.port ? String(p.port) : '';
  document.getElementById('proxyEditUserInput').value = p.username || '';
  const pw = document.getElementById('proxyEditPassInput');
  pw.value = String(p.password || '');
  pw.placeholder = 'Mật khẩu proxy (tùy chọn)...';
  document.getElementById('proxyEditNoteInput').value = p.note || '';
  const assigned = Array.isArray(p.assignedBotIds) ? p.assignedBotIds : [];
  document.getElementById('proxyEditAssignedHint').textContent = assigned.length
    ? ('Khi lưu sẽ tự động đồng bộ cho ' + assigned.length + ' bot: ' + assigned.map(id => 'ID: ' + id).join(', '))
    : 'Chưa gán cho bot nào.';
  openAccessibleModal(document.getElementById('proxyEditModal'));
}
function closeEditVaultProxyModal() { closeAccessibleModal(document.getElementById('proxyEditModal')); _proxyEditTargetId = null; }
function applyEditVaultProxyQuickPaste() {
  const input = document.getElementById('proxyEditQuickPaste');
  const parsed = parseClientProxyString(input?.value || '');
  if (!parsed.ok) return void showToast(parsed.error, 'warning');
  document.getElementById('proxyEditHostInput').value = parsed.host;
  document.getElementById('proxyEditPortInput').value = parsed.port;
  document.getElementById('proxyEditUserInput').value = parsed.username;
  document.getElementById('proxyEditPassInput').value = parsed.password;
  if (input) input.value = '';
  showToast('Đã điền thông số Proxy.', 'success');
}
async function saveEditVaultProxy() {
  if (!_proxyEditTargetId) return;
  const host = String(document.getElementById('proxyEditHostInput')?.value || '').trim();
  const port = Number(document.getElementById('proxyEditPortInput')?.value || 0);
  const username = String(document.getElementById('proxyEditUserInput')?.value || '').trim();
  const password = String(document.getElementById('proxyEditPassInput')?.value || '');
  const note = String(document.getElementById('proxyEditNoteInput')?.value || '').trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) { showToast('Host/Port không hợp lệ.', 'warning'); return; }
  const res = await requestJson('/api/admin/proxies/' + encodeURIComponent(_proxyEditTargetId), {
    method: 'PATCH',
    body: { proxy: { protocol: 'socks5', host, port, username, password }, clearPassword: !username && !password, note }
  });
  if (!res.ok || !res.data?.ok) { showToast(res.data?.error || 'Không thể cập nhật.', 'error'); return; }
  _proxyVaultList = Array.isArray(res.data.proxies) ? res.data.proxies : _proxyVaultList;
  _proxyVaultBots = Array.isArray(res.data.bots) ? res.data.bots : _proxyVaultBots;
  renderProxyVaultStats(); renderProxyVaultTable(); closeEditVaultProxyModal(); syncFleetCardsAfterProxyMutation();
  showToast('Đã cập nhật Proxy!', 'success');
}
function applyDetailProxyQuickPaste() {
  const input = document.getElementById('detailProxyQuickPaste');
  const parsed = parseClientProxyString(input?.value || '');
  if (!parsed.ok) return void showToast(parsed.error, 'warning');
  document.getElementById('detailProxyEnabled').checked = true;
  document.getElementById('detailProxyHost').value = parsed.host;
  document.getElementById('detailProxyPort').value = parsed.port;
  document.getElementById('detailProxyUsername').value = parsed.username;
  document.getElementById('detailProxyPassword').value = parsed.password;
  if (input) input.value = '';
  showToast('Đã điền Proxy — nhấn Lưu Proxy để áp dụng.', 'success');
}
window.openEditVaultProxyModal = openEditVaultProxyModal;
window.closeEditVaultProxyModal = closeEditVaultProxyModal;
window.applyEditVaultProxyQuickPaste = applyEditVaultProxyQuickPaste;
window.saveEditVaultProxy = saveEditVaultProxy;
window.applyDetailProxyQuickPaste = applyDetailProxyQuickPaste;
