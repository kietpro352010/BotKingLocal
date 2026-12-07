// ============================================================================
// KBOT LOCAL EDITION — DETAIL INVENTORY, SETTINGS, SCHEDULES, PROXY & RESET
// ============================================================================

function updateEquipSlot(elId, item) {
  const el = document.getElementById(elId);
  if (!el) return;
  const normItem = typeof item === 'string' && item.trim() ? { name: item.trim(), count: 1 } : item;
  if (!normItem || typeof normItem !== 'object' || (!normItem.name && !normItem.displayName)) {
    el.innerHTML = '<span class="equip-text">-</span>';
    return;
  }
  const label = itemLabel(normItem);
  const rawName = String(normItem.name || normItem.displayName || '');
  const iconUrl = typeof getMinecraftItemIconUrl === 'function' ? getMinecraftItemIconUrl(rawName) : '';
  const imgHtml = iconUrl
    ? '<img class="equip-icon-img" src="' + escapeHtml(iconUrl) + '" alt="' + escapeHtml(label) + '" data-item-name="' + escapeHtml(rawName) + '" onerror="handleItemIconError(this, this.dataset.itemName)" loading="lazy">'
    : '';
  el.innerHTML = imgHtml + '<span class="equip-text">' + escapeHtml(label) + '</span>';
}

function renderDetailInventory() {
  const isOfflineBot = isDetailBotOfflineOrStopped(detailBot);
  if (!detailInventory && !isOfflineBot) return;
  const activeInv = isOfflineBot
    ? { slots: {}, armor: {}, offhand: null, totemCount: 0, goldenAppleCount: 0, foodCount: 0, selectedHotbar: -1, revision: detailInventory?.revision || 0 }
    : detailInventory;
  const dSlots = activeInv.slots || {};
  let usedCount = 0;
  for (let i = 9; i <= 44; i++) if (dSlots[i] || dSlots[String(i)]) usedCount++;
  const capPercent = Math.round((usedCount / 36) * 100);
  const capEl = document.getElementById('detailInventoryCapacity');
  if (capEl) {
    capEl.textContent = usedCount + '/36 ô (' + capPercent + '%)';
    capEl.className = 'capacity-badge' + (capPercent >= 90 ? ' danger' : capPercent >= 75 ? ' warning' : '');
  }
  const health = isOfflineBot ? 0 : Math.max(0, Math.min(20, Number(activeInv.health || 0)));
  const food = isOfflineBot ? 0 : Math.max(0, Math.min(20, Number(activeInv.food || 0)));
  document.getElementById('detailHealth').textContent = isOfflineBot ? '-- / 20' : (health.toFixed(1) + ' / 20');
  document.getElementById('detailFood').textContent = isOfflineBot ? '-- / 20' : (String(food) + ' / 20');
  document.getElementById('detailHealthBar').style.width = (isOfflineBot ? 0 : (health / 20 * 100)) + '%';
  document.getElementById('detailFoodBar').style.width = (isOfflineBot ? 0 : (food / 20 * 100)) + '%';
  document.getElementById('detailGolden').textContent = String(activeInv.goldenAppleCount || 0);
  document.getElementById('detailTotem').textContent = String(activeInv.totemCount || 0);
  const rawOffhand = (activeInv.slots && activeInv.slots['45']) || activeInv.offhand;
  const offSlotObj = typeof rawOffhand === 'string'
    ? (rawOffhand.trim() ? { name: rawOffhand.trim(), displayName: rawOffhand.trim(), count: 1, slot: 45 } : null)
    : ((rawOffhand && typeof rawOffhand === 'object') ? rawOffhand : null);
  document.getElementById('detailOffhand').textContent = isOfflineBot
    ? '-'
    : ((offSlotObj && (offSlotObj.name || offSlotObj.displayName)) ? itemLabel(offSlotObj) : 'Trống');
  document.getElementById('detailFoodCount').textContent = String(activeInv.foodCount || 0);
  document.getElementById('detailInventoryRevision').textContent = 'Đồng bộ túi đồ #' + String(activeInv.revision || 0) + (isOfflineBot ? ' • Bot đang tắt' : ' • Trực tiếp');

  const armor = activeInv.armor || {};
  updateEquipSlot('equipHead', armor.head);
  updateEquipSlot('equipTorso', armor.torso);
  updateEquipSlot('equipLegs', armor.legs);
  updateEquipSlot('equipFeet', armor.feet);
  updateEquipSlot('equipOffhand', isOfflineBot ? null : offSlotObj);

  const slots = activeInv.slots || {};
  const invBox = document.getElementById('detailInventory');
  invBox.innerHTML = '';
  for (let slot = 9; slot <= 35; slot++) invBox.appendChild(createDetailSlot(slots[String(slot)] || null, slot, false));
  const hotBox = document.getElementById('detailHotbar');
  hotBox.innerHTML = '';
  const selected = isOfflineBot ? -1 : Number(activeInv.selectedHotbar ?? activeInv.selectedSlot ?? 0);
  for (let slot = 36; slot <= 44; slot++) hotBox.appendChild(createDetailSlot(slots[String(slot)] || null, slot, slot - 36 === selected));
  if (isOfflineBot && typeof cancelDetailSlotSelection === 'function') cancelDetailSlotSelection();
  else if (typeof updateDetailTouchHint === 'function') updateDetailTouchHint();
}
window.renderDetailInventory = renderDetailInventory;

function allowDrop(event) { event.preventDefault(); try { event.dataTransfer.dropEffect = 'move'; } catch (_) {} event.currentTarget?.classList?.add('dragover'); }
function clearDragOver(event) { event.currentTarget?.classList?.remove('dragover'); }
function startEquipmentDrag(event, destination) {
  const map = { head: 5, torso: 6, legs: 7, feet: 8, 'off-hand': 45 };
  detailDragged = { type: 'slot', slot: map[destination], equipment: destination };
  try { event.dataTransfer.setData('text/plain', String(map[destination])); event.dataTransfer.effectAllowed = 'move'; } catch (_) {}
}
function dropDetailInventory(event, destinationSlot) {
  event.preventDefault(); clearDragOver(event);
  let source = detailDragged && detailDragged.slot;
  try { const v = event.dataTransfer.getData('text/plain'); if (v !== '') source = Number(v); } catch (_) {}
  detailDragged = null;
  if (!Number.isInteger(source) || source === destinationSlot) return;
  if (source >= 5 && source <= 8) return void unequipAndMove({ 5: 'head', 6: 'torso', 7: 'legs', 8: 'feet' }[source], destinationSlot);
  if (source === 45) return void unequipAndMove('off-hand', destinationSlot);
  void moveDetailItem(source, destinationSlot);
}
async function _moveDetailItemLocked(sourceSlot, destSlot) {
  let result = await detailPost('/inventory/move', { sourceSlot, destSlot, revision: detailInventory.revision });
  if (!result.ok && (result.status === 409 || String(result.data?.error || '').includes('revision_mismatch'))) {
    if (result.data?.inventory) { detailInventory = result.data.inventory; renderDetailInventory(); }
    else await refreshDetail(true);
    result = await detailPost('/inventory/move', { sourceSlot, destSlot, revision: detailInventory?.revision });
  }
  if (result.data?.inventory) { detailInventory = result.data.inventory; renderDetailInventory(); }
  if (!result.ok) { showToast(result.data?.error || 'Di chuyển thất bại.'); await refreshDetail(true); return false; }
  showToast(result.data?.message || 'Đã di chuyển item.');
  return true;
}
async function unequipAndMove(destination, slot) {
  if (detailInventoryBusy || !detailInventory) return;
  detailInventoryBusy = true;
  try {
    let result = await detailPost('/inventory/unequip', { destination, revision: detailInventory.revision });
    if (!result.ok && result.status === 409 && result.data?.inventory) {
      detailInventory = result.data.inventory; renderDetailInventory();
      result = await detailPost('/inventory/unequip', { destination, revision: detailInventory.revision });
    }
    if (!result.ok) { showToast(result.data?.error || 'Không thể tháo trang bị.'); await refreshDetail(true); return; }
    await refreshDetail(true);
    const targetSlot = result.data?.unequippedToSlot ?? result.data?.slot;
    if (Number.isInteger(targetSlot) && targetSlot !== slot) await _moveDetailItemLocked(targetSlot, slot);
  } finally { detailInventoryBusy = false; }
}
async function moveDetailItem(sourceSlot, destSlot) {
  if (detailInventoryBusy || !detailInventory) return;
  detailInventoryBusy = true;
  try { await _moveDetailItemLocked(sourceSlot, destSlot); } finally { detailInventoryBusy = false; }
}
async function dropDetailSlotDirect(sourceSlot) {
  const source = Number(sourceSlot);
  if (!Number.isInteger(source)) return;
  if (source >= 5 && source <= 8) return void unequipDetail({ 5: 'head', 6: 'torso', 7: 'legs', 8: 'feet' }[source]);
  if (source === 45) return void unequipDetail('off-hand');
  if (detailInventoryBusy || !detailInventory) return;
  detailInventoryBusy = true;
  try {
    let result = await detailPost('/inventory/drop', { sourceSlot: source, revision: detailInventory.revision });
    if (!result.ok && result.status === 409 && result.data?.inventory) {
      detailInventory = result.data.inventory; renderDetailInventory();
      result = await detailPost('/inventory/drop', { sourceSlot: source, revision: detailInventory.revision });
    }
    if (result.data?.inventory) { detailInventory = result.data.inventory; renderDetailInventory(); }
    showToast(result.data?.message || result.data?.error || 'Đã vứt item.');
  } finally { detailInventoryBusy = false; }
}
window.dropDetailSlotDirect = dropDetailSlotDirect;
async function dropDetailItemToWorld(event) {
  event.preventDefault(); clearDragOver(event);
  let source = detailDragged && detailDragged.slot;
  try { const v = event.dataTransfer.getData('text/plain'); if (v !== '') source = Number(v); } catch (_) {}
  detailDragged = null;
  if (Number.isInteger(source)) await dropDetailSlotDirect(source);
}
async function dropEquip(event, destination) {
  event.preventDefault(); clearDragOver(event);
  let source = detailDragged && detailDragged.slot;
  try { const v = event.dataTransfer.getData('text/plain'); if (v !== '') source = Number(v); } catch (_) {}
  detailDragged = null;
  if (!Number.isInteger(source) || (source === 45 && destination === 'off-hand') || (source >= 5 && source <= 8) || source === 45) return;
  await equipDetailItem(source, destination);
}
async function equipDetailItem(sourceSlot, destination) {
  if (detailInventoryBusy || !detailInventory) return;
  detailInventoryBusy = true;
  try {
    let result = await detailPost('/inventory/equip', { sourceSlot, destination, revision: detailInventory.revision });
    if (!result.ok && result.status === 409 && result.data?.inventory) {
      detailInventory = result.data.inventory; renderDetailInventory();
      result = await detailPost('/inventory/equip', { sourceSlot, destination, revision: detailInventory.revision });
    }
    if (result.data?.inventory) { detailInventory = result.data.inventory; renderDetailInventory(); }
    showToast(result.data?.message || result.data?.error || 'Đã trang bị item.');
  } finally { detailInventoryBusy = false; }
}
async function unequipDetail(destination) {
  if (detailInventoryBusy || !detailInventory) return;
  detailInventoryBusy = true;
  try {
    let result = await detailPost('/inventory/unequip', { destination, revision: detailInventory.revision });
    if (result.status === 409 && result.data?.inventory && typeof result.data.inventory.revision === 'number') {
      detailInventory = result.data.inventory;
      renderDetailInventory();
      result = await detailPost('/inventory/unequip', { destination, revision: detailInventory.revision });
    }
    if (result.data?.inventory) { detailInventory = result.data.inventory; renderDetailInventory(); }
    showToast(result.data?.message || result.data?.error || 'Đã tháo trang bị.');
  } finally { detailInventoryBusy = false; }
}
async function selectDetailHotbar(slot) {
  if (detailInventoryBusy) return;
  detailInventoryBusy = true;
  try {
    const result = await detailPost('/inventory/select', { slot });
    if (result.data?.inventory) { detailInventory = result.data.inventory; renderDetailInventory(); }
  } finally { detailInventoryBusy = false; }
}

function renderDetailSettings(data) {
  const s = data?.settings || data || {};
  const joinSlot = clampClientNumber(s.joinSlot ?? detailBot?.settings?.joinSlot, 24, 0, 53);
  const quickBtn = document.getElementById('btnQuickEnterServer');
  if (quickBtn) quickBtn.textContent = 'Vào Server (Slot ' + joinSlot + ')';
  if (detailSettingsDirty) return;
  const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = v; };
  setChk('detailSettingEcoMode', s.ecoMode !== false);
  setChk('detailSettingAutoTotem', s.autoTotem !== false);
  setChk('detailSettingAntiHungry', s.antiHungry !== false);
  setChk('detailSettingAutoReconnect', s.autoReconnect !== false);
  setChk('detailSettingAntiAfkKick', s.antiAfkKick !== false);
  setChk('detailSettingMaintenancePause', s.maintenancePauseEnabled !== false);
  const sp = document.getElementById('detailSpawnCommands');
  if (sp) sp.value = typeof s.spawnCommands === 'string' ? s.spawnCommands : '';
  const sh = document.getElementById('detailServerHostInput');
  if (sh && document.activeElement !== sh) sh.value = String(s.serverHost || detailBot?.serverHost || detailBot?.server || 'kingmc.vn');
  const mv = document.getElementById('detailMcVersionInput');
  if (mv && document.activeElement !== mv) mv.value = String(s.mcVersion || '1.20.1');
  const js = document.getElementById('detailSettingJoinSlot');
  if (js && document.activeElement !== js) js.value = String(joinSlot);
  const jc = document.getElementById('detailSettingJoinCommand');
  if (jc && document.activeElement !== jc) jc.value = String(s.joinCommand || '');
  setDetailSettingsDisabled(false);
  syncFormDirtyBadges();
}
window.renderDetailSettings = renderDetailSettings;

function renderDetailAutoChatSchedules(schedules) {
  detailAutoChatSchedules = Array.isArray(schedules) ? schedules : [];
  const box = document.getElementById('detailAutoChatSchedules');
  if (!box) return;
  if (!detailAutoChatSchedules.length) {
    box.innerHTML = '<div class="note">Chưa có lịch Auto Chat. Bấm “＋ Thêm” để tạo.</div>';
    return;
  }
  box.innerHTML = detailAutoChatSchedules.map((s, i) => {
    const fixed = s.mode === 'fixed';
    return '<div class="schedule-row" draggable="true" data-index="' + i + '" data-id="' + escapeHtml(String(s.id || Date.now() + '-' + i)) + '" ondragstart="dragDetailAutoChat(event,' + i + ')" ondragover="allowDetailAutoChatDrop(event)" ondrop="dropDetailAutoChat(event,' + i + ')" ondragend="endDetailScheduleDrag(this)">' +
      '<div class="schedule-row-top">' +
        '<div class="schedule-handle" title="Kéo để sắp xếp">⋮⋮</div>' +
        '<div class="schedule-row-title">Lịch #' + (i + 1) + '</div>' +
        '<label class="check-row" style="margin:0;padding:5px 7px;"><input data-field="enabled" type="checkbox"' + (s.enabled !== false ? ' checked' : '') + '> <span>Bật</span></label>' +
        '<button class="small danger" type="button" onclick="removeDetailAutoChatSchedule(' + i + ')">Xóa</button>' +
      '</div>' +
      '<div class="schedule-inline" style="margin-top:7px;">' +
        '<select data-field="mode" onchange="detailScheduleModeChanged(this)"><option value="interval"' + (!fixed ? ' selected' : '') + '>Lặp lại</option><option value="fixed"' + (fixed ? ' selected' : '') + '>Giờ cố định</option></select>' +
        (fixed
          ? '<input data-field="times" style="width:min(100%,280px);" value="' + escapeHtml((s.times || []).join(', ')) + '" placeholder="08:00, 12:00, 18:00">'
          : '<input data-field="intervalSeconds" class="minutes-input" type="number" min="10" max="604800" value="' + clampClientNumber(s.intervalSeconds, 3600, 10, 604800) + '">') +
        '<input data-field="messageDelaySeconds" class="minutes-input" type="number" min="0" max="3600" value="' + clampClientNumber(s.messageDelaySeconds, 2, 0, 3600) + '"><span class="schedule-meta">Delay tin (s)</span>' +
      '</div>' +
      '<div class="schedule-row-main"><label class="schedule-field"><span>Tin nhắn — mỗi dòng một tin</span><textarea data-field="messages" placeholder="Tin 1&#10;Tin 2">' + escapeHtml((s.messages || []).join('\n')) + '</textarea></label></div>' +
    '</div>';
  }).join('');
}
window.renderDetailAutoChatSchedules = renderDetailAutoChatSchedules;

function detailScheduleModeChanged(select) {
  const current = collectDetailAutoChatSchedules();
  const idx = Number(select?.closest('.schedule-row')?.dataset.index ?? -1);
  if (current[idx]) {
    if (current[idx].mode === 'fixed' && !current[idx].times.length) current[idx].times = ['08:00'];
    if (current[idx].mode === 'interval' && !Number.isFinite(Number(current[idx].intervalSeconds))) current[idx].intervalSeconds = 3600;
  }
  detailAutoChatDirty = true;
  renderDetailAutoChatSchedules(current);
}
function collectDetailAutoChatSchedules() {
  const box = document.getElementById('detailAutoChatSchedules');
  if (!box) return [];
  return [...box.querySelectorAll('.schedule-row')].map((row, i) => {
    const get = f => row.querySelector('[data-field="' + f + '"]');
    const mode = get('mode')?.value === 'fixed' ? 'fixed' : 'interval';
    return {
      id: row.dataset.id || detailAutoChatSchedules[i]?.id || (Date.now() + '-' + i),
      enabled: !!get('enabled')?.checked,
      mode,
      intervalSeconds: clampClientNumber(get('intervalSeconds')?.value, 3600, 10, 604800),
      times: String(get('times')?.value || '').split(/[,\n]+/).map(x => x.trim()).filter(Boolean),
      messages: String(get('messages')?.value || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean),
      messageDelaySeconds: clampClientNumber(get('messageDelaySeconds')?.value, 2, 0, 3600)
    };
  });
}
function addDetailAutoChatSchedule() {
  const data = collectDetailAutoChatSchedules();
  data.push({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), enabled: true, mode: 'interval', intervalSeconds: 3600, times: [], messages: [''], messageDelaySeconds: 2 });
  detailAutoChatDirty = true;
  renderDetailAutoChatSchedules(data);
}
function removeDetailAutoChatSchedule(i) { const d = collectDetailAutoChatSchedules(); d.splice(i, 1); detailAutoChatDirty = true; renderDetailAutoChatSchedules(d); }
let draggedDetailAutoChatIndex = null;
function dragDetailAutoChat(e, i) { draggedDetailAutoChatIndex = i; e.dataTransfer.effectAllowed = 'move'; }
function allowDetailAutoChatDrop(e) { e.preventDefault(); }
function dropDetailAutoChat(e, t) {
  e.preventDefault(); const from = draggedDetailAutoChatIndex; draggedDetailAutoChatIndex = null;
  if (!Number.isInteger(from) || from === t) return;
  const d = collectDetailAutoChatSchedules(); const [m] = d.splice(from, 1); d.splice(t, 0, m);
  detailAutoChatDirty = true; renderDetailAutoChatSchedules(d);
}
function endDetailScheduleDrag(el) { el?.classList?.remove('dragging'); draggedDetailAutoChatIndex = null; draggedDetailBotScheduleIndex = null; }

function detailDefaultFixedTime(i) { return i === 0 ? '04:30' : (i === 1 ? '05:30' : String((6 + (i - 2) * 3) % 24).padStart(2, '0') + ':00'); }
function normalizeDetailBotScheduleAction(item) { return item?.action === 'start' ? 'start' : (item?.action === 'command' ? 'command' : 'stop'); }
function normalizeDetailBotScheduler(schedules) {
  const raw = Array.isArray(schedules) ? schedules[0] : null;
  if (!raw) return { id: String(Date.now()), enabled: false, mode: 'fixed', items: [{ id: 'default-stop-0430', action: 'stop', time: '04:30' }, { id: 'default-start-0530', action: 'start', time: '05:30' }] };
  const mode = raw.mode === 'cycle' ? 'cycle' : 'fixed';
  const items = Array.isArray(raw.items) ? raw.items : [];
  return {
    id: String(raw.id || Date.now()),
    enabled: raw.enabled !== false,
    mode,
    items: items.map((item, i) => {
      const action = normalizeDetailBotScheduleAction(item);
      return mode === 'fixed'
        ? { id: String(item.id || Date.now() + '-' + i), action, time: String(item.time || detailDefaultFixedTime(i)), ...(action === 'command' ? { command: String(item.command || '') } : {}) }
        : { id: String(item.id || Date.now() + '-' + i), action, afterMinutes: clampClientNumber(item.afterMinutes, i === 0 ? 120 : 300, 1, 43200), ...(action === 'command' ? { command: String(item.command || '') } : {}) };
    })
  };
}
function renderDetailBotSchedules(schedules) {
  detailBotSchedules = Array.isArray(schedules) ? schedules : [];
  const box = document.getElementById('detailBotSchedules');
  if (!box) return;
  const s = normalizeDetailBotScheduler(detailBotSchedules);
  document.getElementById('detailBotScheduleMode').value = s.mode;
  document.getElementById('detailBotScheduleEnabled').checked = s.enabled !== false;
  const note = document.getElementById('detailBotScheduleModeNote');
  if (note) note.textContent = s.mode === 'cycle' ? 'Mỗi dòng kích hoạt sau khoảng thời gian tính từ dòng ngay phía trên.' : 'Mỗi dòng dùng giờ Việt Nam (GMT+7) lặp lại hằng ngày.';
  if (!s.items.length) { box.innerHTML = '<div class="note">Chưa có dòng hẹn giờ nào.</div>'; return; }
  box.innerHTML = s.items.map((item, i) => {
    const action = normalizeDetailBotScheduleAction(item);
    const title = action === 'start' ? 'Bật Bot' : (action === 'command' ? 'Chạy lệnh' : 'Tắt Bot');
    const timing = s.mode === 'fixed'
      ? '<input data-field="time" class="time-input" type="time" value="' + escapeHtml(item.time || '04:30') + '">'
      : '<input data-field="afterMinutes" class="minutes-input" type="number" min="1" max="43200" value="' + clampClientNumber(item.afterMinutes, 120, 1, 43200) + '">';
    const cmdInput = '<input data-field="command" class="command-input" style="flex:1 1 140px;display:' + (action === 'command' ? 'inline-block' : 'none') + ';" value="' + escapeHtml(item.command || '') + '" placeholder="/say Xin chao">';
    return '<div class="schedule-row" draggable="true" data-index="' + i + '" data-id="' + escapeHtml(item.id) + '" ondragstart="dragDetailBotSchedule(event,' + i + ')" ondragover="allowDetailBotScheduleDrop(event)" ondrop="dropDetailBotSchedule(event,' + i + ')" ondragend="endDetailScheduleDrag(this)">' +
      '<div class="schedule-row-top"><div class="schedule-handle">⋮⋮</div><div class="schedule-row-title">' + (i + 1) + '. ' + title + '</div><div class="schedule-inline"><select data-field="action" class="action-select" onchange="detailBotScheduleRowActionChanged(this)"><option value="stop"' + (action === 'stop' ? ' selected' : '') + '>Tắt</option><option value="start"' + (action === 'start' ? ' selected' : '') + '>Bật</option><option value="command"' + (action === 'command' ? ' selected' : '') + '>Lệnh</option></select>' + timing + cmdInput + '</div><button class="small danger" type="button" onclick="removeDetailBotSchedule(' + i + ')">Xóa</button></div>' +
    '</div>';
  }).join('');
}
window.renderDetailBotSchedules = renderDetailBotSchedules;
function detailBotScheduleRowActionChanged(select) {
  detailBotScheduleDirty = true;
  const row = select?.closest('.schedule-row');
  if (!row) return;
  const cmdInput = row.querySelector('[data-field="command"]');
  if (cmdInput) cmdInput.style.display = select.value === 'command' ? 'inline-block' : 'none';
}
function collectDetailBotSchedules() {
  const box = document.getElementById('detailBotSchedules');
  if (!box) return [];
  const mode = document.getElementById('detailBotScheduleMode')?.value === 'cycle' ? 'cycle' : 'fixed';
  const cur = normalizeDetailBotScheduler(detailBotSchedules);
  const items = [...box.querySelectorAll('.schedule-row')].map((row, i) => {
    const get = f => row.querySelector('[data-field="' + f + '"]');
    const action = normalizeDetailBotScheduleAction({ action: get('action')?.value });
    const item = mode === 'fixed'
      ? { id: row.dataset.id || cur.items[i]?.id || (Date.now() + '-' + i), action, time: String(get('time')?.value || '04:30').trim() }
      : { id: row.dataset.id || cur.items[i]?.id || (Date.now() + '-' + i), action, afterMinutes: clampClientNumber(get('afterMinutes')?.value, 120, 1, 43200) };
    if (action === 'command') item.command = String(get('command')?.value || '').trim();
    return item;
  });
  return items.length ? [{ id: cur.id || String(Date.now()), enabled: !!document.getElementById('detailBotScheduleEnabled')?.checked, mode, items }] : [];
}
function detailBotScheduleModeChanged(sel) {
  const s = normalizeDetailBotScheduler(collectDetailBotSchedules());
  const mode = sel?.value === 'cycle' ? 'cycle' : 'fixed';
  const items = s.items.map((item, i) => mode === 'fixed' ? { id: item.id, action: item.action, time: detailDefaultFixedTime(i), ...(item.command ? { command: item.command } : {}) } : { id: item.id, action: item.action, afterMinutes: i === 0 ? 120 : 300, ...(item.command ? { command: item.command } : {}) });
  detailBotScheduleDirty = true;
  renderDetailBotSchedules([{ id: s.id, enabled: !!document.getElementById('detailBotScheduleEnabled')?.checked, mode, items }]);
}
function addDetailBotSchedule() {
  const s = normalizeDetailBotScheduler(collectDetailBotSchedules());
  s.items.push(s.mode === 'fixed' ? { id: Date.now() + '-' + s.items.length, action: 'stop', time: detailDefaultFixedTime(s.items.length) } : { id: Date.now() + '-' + s.items.length, action: 'stop', afterMinutes: 120 });
  detailBotScheduleDirty = true; renderDetailBotSchedules([s]);
}
function removeDetailBotSchedule(i) { const s = normalizeDetailBotScheduler(collectDetailBotSchedules()); s.items.splice(i, 1); detailBotScheduleDirty = true; renderDetailBotSchedules(s.items.length ? [s] : []); }
let draggedDetailBotScheduleIndex = null;
function dragDetailBotSchedule(e, i) { draggedDetailBotScheduleIndex = i; }
function allowDetailBotScheduleDrop(e) { e.preventDefault(); }
function dropDetailBotSchedule(e, t) {
  e.preventDefault(); const from = draggedDetailBotScheduleIndex; draggedDetailBotScheduleIndex = null;
  if (!Number.isInteger(from) || from === t) return;
  const s = normalizeDetailBotScheduler(collectDetailBotSchedules()); const [m] = s.items.splice(from, 1); s.items.splice(t, 0, m);
  detailBotScheduleDirty = true; renderDetailBotSchedules([s]);
}

function normalizeScheduleHhmmUi(raw) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw || '').trim());
  if (!m) return '';
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

async function saveDetailSettings() {
  if (detailSettingsSaveInFlight) return;
  invalidateDetailReads();
  const body = {
    settings: {
      ecoMode: !!document.getElementById('detailSettingEcoMode')?.checked,
      autoTotem: !!document.getElementById('detailSettingAutoTotem')?.checked,
      antiHungry: !!document.getElementById('detailSettingAntiHungry')?.checked,
      autoReconnect: !!document.getElementById('detailSettingAutoReconnect')?.checked,
      antiAfkKick: !!document.getElementById('detailSettingAntiAfkKick')?.checked,
      maintenancePauseEnabled: document.getElementById('detailSettingMaintenancePause')?.checked !== false,
      spawnCommands: String(document.getElementById('detailSpawnCommands')?.value || ''),
      joinSlot: clampClientNumber(document.getElementById('detailSettingJoinSlot')?.value, 24, 0, 53),
      joinCommand: String(document.getElementById('detailSettingJoinCommand')?.value || '').trim(),
      serverHost: String(document.getElementById('detailServerHostInput')?.value || '').trim() || 'kingmc.vn',
      mcVersion: String(document.getElementById('detailMcVersionInput')?.value || '').trim() || '1.20.1'
    }
  };
  detailSettingsSaveInFlight = true; setDetailSettingsDisabled(true);
  try {
    const result = await detailPost('/settings', body);
    showToast(result.data?.message || result.data?.error || 'Đã lưu cài đặt!', result.ok ? 'success' : 'error');
    if (result.ok) {
      detailSettingsDirty = false;
      renderDetailSettings(result.data.settings || result.data);
      lastHomeSig = '';
      if (selectedBotId) detailLastRevMap.delete(selectedBotId);
      await refreshDetail(true);
    }
  } finally { detailSettingsSaveInFlight = false; setDetailSettingsDisabled(false); }
}

async function saveDetailAutoChat() {
  if (detailAutoChatSaveInFlight) return;
  const rawSchedules = collectDetailAutoChatSchedules();
  const schedules = [];
  for (let i = 0; i < rawSchedules.length; i++) {
    const s = rawSchedules[i];
    if (!Array.isArray(s.messages) || !s.messages.length) {
      showToast('Lịch Auto Chat #' + (i + 1) + ' cần ít nhất 1 nội dung tin nhắn.', 'warning');
      return;
    }
    if (s.mode === 'fixed') {
      const normalizedTimes = [];
      for (const t of (s.times || [])) {
        const nt = normalizeScheduleHhmmUi(t);
        if (!nt) {
          showToast('Lịch Auto Chat #' + (i + 1) + ' có khung giờ không hợp lệ: ' + t + ' (cần HH:mm).', 'warning');
          return;
        }
        if (!normalizedTimes.includes(nt)) normalizedTimes.push(nt);
      }
      if (!normalizedTimes.length) {
        showToast('Lịch Auto Chat #' + (i + 1) + ' cần ít nhất 1 khung giờ (ví dụ 08:00).', 'warning');
        return;
      }
      schedules.push({ ...s, times: normalizedTimes });
    } else {
      schedules.push(s);
    }
  }
  detailAutoChatSaveInFlight = true; setDetailAutoChatDisabled(true);
  try {
    const result = await detailPost('/auto-chat', { autoChatSchedules: schedules });
    showToast(result.data?.message || result.data?.error || 'Đã lưu Auto Chat!', result.ok ? 'success' : 'error');
    if (result.ok) { detailAutoChatDirty = false; detailAutoChatSchedules = result.data?.autoChatSchedules || schedules; renderDetailAutoChatSchedules(detailAutoChatSchedules); syncFormDirtyBadges(); }
  } finally { detailAutoChatSaveInFlight = false; setDetailAutoChatDisabled(false); }
}

async function saveDetailBotSchedules() {
  if (detailBotScheduleSaveInFlight) return;
  const rawSchedules = collectDetailBotSchedules();
  const schedules = [];
  for (const s of rawSchedules) {
    const cleanItems = [];
    for (let i = 0; i < (s.items || []).length; i++) {
      const item = { ...s.items[i] };
      if (item.action === 'command' && !String(item.command || '').trim()) {
        showToast('Dòng hẹn giờ #' + (i + 1) + ' (Chạy lệnh) chưa nhập lệnh Minecraft.', 'warning');
        return;
      }
      if (s.mode !== 'cycle') {
        const nt = normalizeScheduleHhmmUi(item.time);
        if (!nt) {
          showToast('Dòng hẹn giờ #' + (i + 1) + ' có giờ không hợp lệ (cần HH:mm).', 'warning');
          return;
        }
        item.time = nt;
      }
      cleanItems.push(item);
    }
    if (cleanItems.length) schedules.push({ ...s, items: cleanItems });
  }
  detailBotScheduleSaveInFlight = true; setDetailBotScheduleDisabled(true);
  try {
    const result = await detailPost('/bot-schedules', { botSchedules: schedules });
    showToast(result.data?.message || result.data?.error || 'Đã lưu Hẹn giờ!', result.ok ? 'success' : 'error');
    if (result.ok) { detailBotScheduleDirty = false; detailBotSchedules = result.data?.botSchedules || schedules; renderDetailBotSchedules(detailBotSchedules); syncFormDirtyBadges(); }
  } finally { detailBotScheduleSaveInFlight = false; setDetailBotScheduleDisabled(false); }
}

async function clearDetailLogs() {
  if (!confirm('Xóa Event Log của bot này?')) return;
  const result = await detailPost('/logs/clear', {});
  showToast(result.data?.message || 'Đã xóa Event Log.');
  if (result.ok) await loadDetailLogs(true);
}
async function clearDetailChat() {
  if (!confirm('Xóa Chat Log của bot này?')) return;
  const result = await detailPost('/chat-logs/clear', {});
  showToast(result.data?.message || 'Đã xóa Chat Log.');
  if (result.ok) await loadDetailChat(true);
}

async function detailPost(path, body) {
  if (selectedBotId === null) throw new Error('Chưa chọn bot.');
  return requestJson('/api/manager/bot/' + encodeURIComponent(String(selectedBotId)) + path, { method: 'POST', body: body || {} });
}
window.detailPost = detailPost;

async function detailAction(action) {
  if (!selectedBotId || detailLifecycleActionInFlight) return;
  if (action === 'start') {
    const uVal = String(document.getElementById('detailUsernameInput')?.value || detailBot?.username || '').trim();
    if (!uVal || uVal === 'Chưa đặt') {
      showToast('⚠️ Hãy nhập Tên nhân vật Minecraft trước khi bật Bot!', 'warning');
      document.getElementById('detailUsernameInput')?.focus();
      return;
    }
  }
  detailLifecycleActionInFlight = true;
  try {
    const res = await detailPost('/' + encodeURIComponent(action), {});
    showToast(res.data?.message || res.data?.error || 'Đã thực thi.', res.ok ? 'success' : 'error');
    detailLastRevMap.delete(selectedBotId);
    lastHomeSig = '';
    await refreshDetail(true);
  } finally {
    detailLifecycleActionInFlight = false;
  }
}
window.detailAction = detailAction;

async function saveDetailAccount(autoStart = true) {
  if (detailAccountSaveInFlight) return;
  const username = String(document.getElementById('detailUsernameInput')?.value || '').trim();
  const password = String(document.getElementById('detailPasswordInput')?.value || '');
  if (!username) { showToast('Vui lòng nhập Tên nhân vật Minecraft.', 'warning'); return; }
  const shouldStart = autoStart !== false;
  detailAccountSaveInFlight = true;
  try {
    const res = await detailPost('/credentials', { username, password, autoStart: shouldStart });
    if (res.ok) {
      document.getElementById('detailUsernameInput')?.removeAttribute('data-dirty');
      document.getElementById('detailPasswordInput')?.removeAttribute('data-dirty');
      syncFormDirtyBadges();
      showToast(
        res.data?.message || (shouldStart ? 'Đã lưu tài khoản & khởi động bot!' : 'Đã lưu tài khoản (chưa tự khởi động).'),
        'success'
      );
      detailLastRevMap.delete(selectedBotId);
      lastHomeSig = '';
      await refreshDetail(true);
    } else {
      showToast(res.data?.error || 'Không thể lưu tài khoản.', 'error');
    }
  } finally {
    detailAccountSaveInFlight = false;
  }
}
window.saveDetailAccount = saveDetailAccount;

function renderDetailProxy(proxy) {
  const p = proxy || detailBot?.settings?.proxy || {};
  const enabledEl = document.getElementById('detailProxyEnabled');
  const hostEl = document.getElementById('detailProxyHost');
  const portEl = document.getElementById('detailProxyPort');
  const userEl = document.getElementById('detailProxyUsername');
  const passEl = document.getElementById('detailProxyPassword');
  const badgeEl = document.getElementById('detailProxyBadge');
  if (enabledEl && document.activeElement !== enabledEl) enabledEl.checked = Boolean(p.enabled && p.host);
  if (hostEl && document.activeElement !== hostEl) hostEl.value = String(p.host || '');
  if (portEl && document.activeElement !== portEl) portEl.value = p.port ? String(p.port) : '';
  if (userEl && document.activeElement !== userEl) userEl.value = String(p.username || '');
  if (passEl && document.activeElement !== passEl) {
    passEl.value = String(p.password || '');
    passEl.placeholder = 'Mật khẩu proxy (nếu có)...';
  }
  if (badgeEl) {
    const active = Boolean(p.enabled && p.host);
    badgeEl.textContent = active ? ('BẬT • ' + p.host + (p.port ? (':' + p.port) : '')) : 'TẮT';
    badgeEl.style.borderColor = active ? 'rgba(16, 185, 129, 0.45)' : '';
    badgeEl.style.color = active ? '#6ee7b7' : '';
  }
}
window.renderDetailProxy = renderDetailProxy;
function loadFullSettingsForAdmin() { return Promise.resolve(); }
function syncDetailProxyLockState() {}
window.loadFullSettingsForAdmin = loadFullSettingsForAdmin;
window.syncDetailProxyLockState = syncDetailProxyLockState;

async function testDetailProxy() {
  const host = String(document.getElementById('detailProxyHost')?.value || '').trim();
  const port = Number(document.getElementById('detailProxyPort')?.value || 0);
  const username = String(document.getElementById('detailProxyUsername')?.value || '').trim();
  const password = String(document.getElementById('detailProxyPassword')?.value || '');
  const btn = document.getElementById('detailProxyTestBtn');
  const resEl = document.getElementById('detailProxyTestResult');
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    const msg = 'Vui lòng nhập Host/IP và Port Proxy hợp lệ (1–65535).';
    if (resEl) { resEl.textContent = '⚠️ ' + msg; resEl.style.color = '#fcd34d'; }
    showToast(msg, 'warning');
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang kiểm tra...'; }
  if (resEl) { resEl.textContent = 'Đang kiểm tra kết nối TCP tới ' + host + ':' + port + '...'; resEl.style.color = ''; }
  try {
    const res = await detailPost('/proxy/test', {
      proxy: { protocol: 'socks5', host, port, username, password }
    });
    const ok = Boolean(res.ok && res.data?.ok);
    const msg = res.data?.message || res.data?.error || (ok ? 'Kết nối Proxy thành công!' : 'Không thể kết nối Proxy.');
    if (resEl) {
      resEl.textContent = (ok ? '✅ ' : '❌ ') + msg;
      resEl.style.color = ok ? '#6ee7b7' : '#fca5a5';
    }
    showToast(msg, ok ? 'success' : 'error');
  } catch (err) {
    const msg = err.message || 'Lỗi kiểm tra Proxy.';
    if (resEl) { resEl.textContent = '❌ ' + msg; resEl.style.color = '#fca5a5'; }
    showToast(msg, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🧪 Kiểm tra kết nối'; }
  }
}
window.testDetailProxy = testDetailProxy;

async function saveDetailProxy() {
  const enabled = !!document.getElementById('detailProxyEnabled')?.checked;
  const host = String(document.getElementById('detailProxyHost')?.value || '').trim();
  const port = Number(document.getElementById('detailProxyPort')?.value || 0);
  const username = String(document.getElementById('detailProxyUsername')?.value || '').trim();
  const password = String(document.getElementById('detailProxyPassword')?.value || '');
  const res = await detailPost('/proxy', { proxy: { enabled, host, port, username, password } });
  showToast(res.data?.message || res.data?.error || 'Đã cập nhật Proxy.', res.ok ? 'success' : 'error');
  if (res.ok) { detailLastRevMap.delete(selectedBotId); await refreshDetail(true); }
}
async function clearDetailProxy() {
  const res = await detailPost('/proxy', { proxy: { enabled: false, host: '', port: 0, username: '', password: '' } });
  showToast(res.data?.message || 'Đã gỡ Proxy.', res.ok ? 'success' : 'error');
  if (res.ok) {
    const passEl = document.getElementById('detailProxyPassword');
    const resEl = document.getElementById('detailProxyTestResult');
    if (passEl) passEl.value = '';
    if (resEl) {
      resEl.textContent = 'Proxy chỉ định tuyến kết nối tới máy chủ Minecraft (hỗ trợ cả 127.0.0.1 / LAN / 4G Box).';
      resEl.style.color = '';
    }
    detailLastRevMap.delete(selectedBotId);
    await refreshDetail(true);
  }
}
window.saveDetailProxy = saveDetailProxy;
window.clearDetailProxy = clearDetailProxy;

const _detailChatHistory = [];
let _detailChatHistoryIdx = -1;
let _detailChatDraft = '';

function recordDetailChatHistory(cmd) {
  const clean = String(cmd || '').trim();
  if (!clean) return;
  if (_detailChatHistory[_detailChatHistory.length - 1] !== clean) {
    _detailChatHistory.push(clean);
    if (_detailChatHistory.length > 50) _detailChatHistory.shift();
  }
  _detailChatHistoryIdx = -1;
  _detailChatDraft = '';
}

function initDetailChatInputHistory() {
  const input = document.getElementById('detailChatInput');
  if (!input || input._kbotImeHooked) return;
  input._kbotImeHooked = true;
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229)) {
      e.preventDefault();
      return;
    }
    if (e.key === 'ArrowUp' && _detailChatHistory.length > 0) {
      e.preventDefault();
      if (_detailChatHistoryIdx === -1) {
        _detailChatDraft = input.value;
        _detailChatHistoryIdx = _detailChatHistory.length - 1;
      } else if (_detailChatHistoryIdx > 0) {
        _detailChatHistoryIdx -= 1;
      }
      input.value = _detailChatHistory[_detailChatHistoryIdx] || '';
      const len = input.value.length;
      if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
    } else if (e.key === 'ArrowDown' && _detailChatHistoryIdx !== -1) {
      e.preventDefault();
      if (_detailChatHistoryIdx < _detailChatHistory.length - 1) {
        _detailChatHistoryIdx += 1;
        input.value = _detailChatHistory[_detailChatHistoryIdx] || '';
      } else {
        _detailChatHistoryIdx = -1;
        input.value = _detailChatDraft || '';
      }
      const len = input.value.length;
      if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
    }
  });
}
window.initDetailChatInputHistory = initDetailChatInputHistory;

async function sendDetailChat(event) {
  if (event) event.preventDefault();
  const input = document.getElementById('detailChatInput');
  const message = String(input?.value || '').trim();
  if (!message) return;
  recordDetailChatHistory(message);
  const res = await detailPost('/chat', { message });
  if (res.ok) {
    if (input) input.value = '';
    await loadDetailChat(true);
  } else {
    showToast(res.data?.error || 'Không gửi được tin nhắn.', 'error');
  }
}
async function sendPresetChat(cmd) {
  recordDetailChatHistory(cmd);
  const res = await detailPost('/chat', { message: cmd });
  showToast(res.ok ? ('Đã gửi: ' + cmd) : (res.data?.error || 'Lỗi gửi lệnh.'), res.ok ? 'info' : 'error');
  if (res.ok) await loadDetailChat(true);
}
function quickDetailCommand(cmd) {
  const input = document.getElementById('detailChatInput');
  if (!input) return;
  const prefix = String(cmd || '').trim();
  input.value = prefix ? (prefix + ' ') : '';
  input.focus();
  const len = input.value.length;
  if (typeof input.setSelectionRange === 'function') input.setSelectionRange(len, len);
}
async function quickEnterServer() {
  if (typeof isDetailBotOfflineOrStopped === 'function' && isDetailBotOfflineOrStopped(detailBot)) {
    showToast('Bot chưa kết nối hoặc đang dừng.', 'warning');
    return;
  }
  const rawSlot = document.getElementById('detailSettingJoinSlot')?.value;
  const slot = clampClientNumber(
    (rawSlot !== undefined && String(rawSlot).trim() !== '') ? rawSlot : (detailBot?.settings?.joinSlot ?? 24),
    24,
    0,
    53
  );
  const res = await detailPost('/enter-server', { slot });
  showToast(res.data?.message || res.data?.error || ('Đã gửi lệnh vào Server (Slot ' + slot + ').'), res.ok ? 'success' : 'error');
  if (res.ok) {
    detailLastRevMap.delete(selectedBotId);
    setTimeout(() => refreshDetail(true), 450);
  }
}
async function quickAuthCommand(cmdPrefix) {
  const prefix = String(cmdPrefix || '/dn').trim();
  const pass = String(document.getElementById('detailPasswordInput')?.value || detailBot?.mcPassword || '').trim();
  const state = String(detailBot?.status || '').toLowerCase();
  const canSendNow = Boolean(detailBot?.online || state === 'authenticating' || state === 'entering' || state === 'afk');
  if (pass && canSendNow) {
    const res = await detailPost('/chat', { message: prefix + ' ' + pass });
    showToast(res.data?.message || res.data?.error || ('Đã gửi lệnh ' + prefix + ' *** tới Bot.'), res.ok ? 'success' : 'error');
    if (res.ok && typeof loadDetailChat === 'function') {
      setTimeout(() => loadDetailChat(true), 300);
    }
    return;
  }
  quickDetailCommand(prefix);
}
async function quickAntiAfkPulse() {
  if (typeof isDetailBotOfflineOrStopped === 'function' && isDetailBotOfflineOrStopped(detailBot)) {
    showToast('Bot chưa kết nối hoặc đang dừng.', 'warning');
    return;
  }
  const yaw = Number(((Math.random() - 0.5) * 1.2).toFixed(3));
  const pitch = Number(((Math.random() - 0.5) * 0.4).toFixed(3));
  const res = await detailPost('/look', { yaw, pitch });
  showToast(res.data?.message || res.data?.error || 'Đã xoay đầu / chống kick AFK.', res.ok ? 'success' : 'error');
}
async function quickEquipTotem() {
  if (typeof isDetailBotOfflineOrStopped === 'function' && isDetailBotOfflineOrStopped(detailBot)) {
    showToast('Bot chưa kết nối hoặc đang dừng.', 'warning');
    return;
  }
  const slots = detailInventory?.slots || {};
  const rawOff = slots['45'] || detailInventory?.offhand;
  const offName = typeof rawOff === 'string' ? rawOff : (rawOff?.name || '');
  if (offName && String(offName).toLowerCase().includes('totem')) {
    showToast('Tay phụ đã cầm Totem rồi!', 'info');
    return;
  }
  let totemSlot = null;
  for (let s = 36; s <= 44; s++) {
    const it = slots[String(s)];
    if (it && String(it.name || '').toLowerCase().includes('totem')) { totemSlot = s; break; }
  }
  if (totemSlot === null) {
    for (let s = 9; s <= 35; s++) {
      const it = slots[String(s)];
      if (it && String(it.name || '').toLowerCase().includes('totem')) { totemSlot = s; break; }
    }
  }
  if (totemSlot === null) {
    showToast('Không tìm thấy Totem of Undying trong túi đồ (ô 9–44).', 'warning');
    return;
  }
  await equipDetailItem(totemSlot, 'off-hand');
}
window.sendDetailChat = sendDetailChat;
window.sendPresetChat = sendPresetChat;
window.quickDetailCommand = quickDetailCommand;
window.quickEnterServer = quickEnterServer;
window.quickAuthCommand = quickAuthCommand;
window.quickAntiAfkPulse = quickAntiAfkPulse;
window.quickEquipTotem = quickEquipTotem;

function deleteSelectedDetailBot() {
  if (selectedBotId) void deleteBot(null, selectedBotId);
}
window.deleteSelectedDetailBot = deleteSelectedDetailBot;

function resetDetailLocalUiState(botId) {
  lastEventRevision = -1; lastChatRevision = -1;
  detailSettingsDirty = false; detailAutoChatDirty = false; detailBotScheduleDirty = false;
  if (botId) detailLastRevMap?.delete?.(botId);
}
window.resetDetailLocalUiState = resetDetailLocalUiState;

let _resetTargetBotId = null;
function openResetWorkerModal(botId = null) {
  _resetTargetBotId = botId || selectedBotId;
  const modal = document.getElementById('resetWorkerModal');
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal?.classList.remove('hidden');
}
function closeResetWorkerModal() {
  const modal = document.getElementById('resetWorkerModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
async function confirmResetWorkerDataOnly() {
  closeResetWorkerModal();
  if (_resetTargetBotId) await executeResetWorkerById(_resetTargetBotId, 'data');
}
window.openResetWorkerModal = openResetWorkerModal;
window.closeResetWorkerModal = closeResetWorkerModal;
window.confirmResetWorkerDataOnly = confirmResetWorkerDataOnly;

function openResetAllWorkersModal() {
  const inp = document.getElementById('resetAllConfirmInput');
  const btn = document.getElementById('resetAllConfirmBtn');
  if (inp) inp.value = '';
  if (btn) btn.disabled = true;
  const modal = document.getElementById('resetAllWorkersModal');
  if (typeof openAccessibleModal === 'function') openAccessibleModal(modal);
  else modal?.classList.remove('hidden');
}
function closeResetAllWorkersModal() {
  const modal = document.getElementById('resetAllWorkersModal');
  if (typeof closeAccessibleModal === 'function') closeAccessibleModal(modal);
  else modal?.classList.add('hidden');
}
function onResetAllConfirmInput(val) {
  const btn = document.getElementById('resetAllConfirmBtn');
  if (btn) btn.disabled = String(val || '').trim() !== 'RESET ALL';
}
async function executeResetAllWorkers() {
  const res = await requestJson('/api/manager/all/reset-workers', { method: 'POST', timeoutMs: 30000 });
  closeResetAllWorkersModal();
  showToast(res.data?.message || res.data?.error || 'Đã reset toàn bộ.', res.ok ? 'success' : 'error');
  lastHomeSig = '';
  await refreshHome();
}
window.openResetAllWorkersModal = openResetAllWorkersModal;
window.closeResetAllWorkersModal = closeResetAllWorkersModal;
window.onResetAllConfirmInput = onResetAllConfirmInput;
window.executeResetAllWorkers = executeResetAllWorkers;
