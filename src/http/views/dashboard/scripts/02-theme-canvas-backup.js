// ============================================================================
// KBOT LOCAL EDITION — COSMIC THEMES, CANVAS ENGINE & LOCAL JSON BACKUPS
// ============================================================================

const kbotReducedMotionQuery = typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)')
  : { matches: false };

let _cachedDashboardTheme = null;
let _cachedBgEffectsDisabled = null;

function isDashboardBgEffectsDisabled() {
  if (_cachedBgEffectsDisabled !== null) return _cachedBgEffectsDisabled;
  try {
    _cachedBgEffectsDisabled = localStorage.getItem('kbot_bg_effects_off') === '1';
  } catch (_) {
    _cachedBgEffectsDisabled = false;
  }
  return _cachedBgEffectsDisabled;
}

function toggleDashboardBgEffects() {
  const nextDisabled = !isDashboardBgEffectsDisabled();
  _cachedBgEffectsDisabled = nextDisabled;
  try { localStorage.setItem('kbot_bg_effects_off', nextDisabled ? '1' : '0'); } catch (_) {}
  document.body.classList.toggle('cosmic-mode-off', nextDisabled);
  const btn = document.getElementById('bgEffectsToggleBtn');
  if (btn) {
    const lbl = btn.querySelector('.sidebar-nav-label');
    if (lbl) lbl.textContent = nextDisabled ? 'Bật hiệu ứng nền' : 'Tắt hiệu ứng nền';
    btn.setAttribute('aria-pressed', nextDisabled ? 'true' : 'false');
  }
  if (typeof window.__kbotRefreshAppCosmicEngine === 'function') {
    window.__kbotRefreshAppCosmicEngine();
  }
  if (typeof showToast === 'function') {
    showToast(nextDisabled ? 'Đã tắt hiệu ứng nền để tiết kiệm pin và GPU.' : 'Đã bật lại hiệu ứng nền.', 'info');
  }
}
window.toggleDashboardBgEffects = toggleDashboardBgEffects;

function normalizeDashboardTheme(mode) {
  const m = String(mode || '').trim();
  const map = {
    'deep-galaxy': 'deep-galaxy', galaxy: 'deep-galaxy', vivid: 'deep-galaxy',
    'ocean-abyss': 'ocean-abyss', ocean: 'ocean-abyss', blue: 'ocean-abyss',
    'violet-dusk': 'violet-dusk', sunset: 'violet-dusk', subtle: 'violet-dusk', off: 'violet-dusk',
    moonlight: 'moonlight', morning: 'moonlight', light: 'moonlight'
  };
  return map[m] || 'deep-galaxy';
}

function getSavedDashboardTheme() {
  if (_cachedDashboardTheme) return _cachedDashboardTheme;
  try {
    _cachedDashboardTheme = normalizeDashboardTheme(
      localStorage.getItem('kbot_theme') ||
      localStorage.getItem('kbot_dashboard_theme') ||
      localStorage.getItem('kbot_cosmic_mode') ||
      'deep-galaxy'
    );
    return _cachedDashboardTheme;
  } catch (_) {
    _cachedDashboardTheme = 'deep-galaxy';
    return _cachedDashboardTheme;
  }
}

function applyDashboardCosmicMode(mode) {
  const theme = normalizeDashboardTheme(mode);
  _cachedDashboardTheme = theme;
  try {
    localStorage.setItem('kbot_theme', theme);
    localStorage.setItem('kbot_dashboard_theme', theme);
    localStorage.setItem('kbot_cosmic_mode', theme);
  } catch (_) {}

  if (document.documentElement) {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme === 'moonlight' ? 'light' : 'dark';
  }

  document.body.classList.remove(
    'theme-galaxy', 'theme-sunset', 'theme-morning', 'theme-off',
    'theme-deep-galaxy', 'theme-ocean-abyss', 'theme-violet-dusk', 'theme-moonlight',
    'cosmic-mode-vivid', 'cosmic-mode-subtle'
  );
  document.body.classList.add('theme-' + theme);

  const bgOff = isDashboardBgEffectsDisabled();
  document.body.classList.toggle('cosmic-mode-off', bgOff);
  const bgBtn = document.getElementById('bgEffectsToggleBtn');
  if (bgBtn) {
    const lbl = bgBtn.querySelector('.sidebar-nav-label');
    if (lbl) lbl.textContent = bgOff ? 'Bật hiệu ứng nền' : 'Tắt hiệu ứng nền';
    bgBtn.setAttribute('aria-pressed', bgOff ? 'true' : 'false');
  }

  document.querySelectorAll('[data-theme-choice]').forEach(el => {
    const active = el.getAttribute('data-theme-choice') === theme;
    el.classList.toggle('active', active);
    el.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const btn = document.getElementById('cosmicModeToggleBtn');
  if (btn) {
    const labels = {
      'deep-galaxy': ['Deep Galaxy', 'Theme: Deep Galaxy — Bấm để đổi sang Ocean Abyss'],
      'ocean-abyss': ['Ocean Abyss', 'Theme: Ocean Abyss — Bấm để đổi sang Violet Dusk'],
      'violet-dusk': ['Violet Dusk', 'Theme: Violet Dusk — Bấm để đổi sang Moonlight'],
      moonlight: ['Moonlight', 'Theme: Moonlight — Bấm để đổi sang Deep Galaxy']
    };
    const [text, title] = labels[theme] || labels['deep-galaxy'];
    btn.textContent = text;
    btn.title = title;
  }

  if (typeof window.__kbotRefreshAppCosmicEngine === 'function') {
    window.__kbotRefreshAppCosmicEngine();
  }
}

function cycleDashboardCosmicMode() {
  const current = getSavedDashboardTheme();
  const order = ['deep-galaxy', 'ocean-abyss', 'violet-dusk', 'moonlight'];
  const idx = order.indexOf(current);
  const next = idx >= 0 ? order[(idx + 1) % order.length] : 'ocean-abyss';
  applyDashboardCosmicMode(next);
  if (typeof showToast === 'function') {
    const toastMap = {
      'deep-galaxy': 'Đã chuyển sang Deep Galaxy (Tối tiêu chuẩn)',
      'ocean-abyss': 'Đã chuyển sang Ocean Abyss (Xanh biển sâu)',
      'violet-dusk': 'Đã chuyển sang Violet Dusk (Tím trầm dịu mắt)',
      moonlight: 'Đã chuyển sang Moonlight (Giao diện sáng)'
    };
    showToast(toastMap[next] || 'Đã chuyển đổi giao diện', 'info');
  }
}
window.cycleDashboardCosmicMode = cycleDashboardCosmicMode;
window.applyDashboardCosmicMode = applyDashboardCosmicMode;

function toggleSidebarCollapse() {
  const collapsed = document.body.classList.toggle('sidebar-collapsed');
  try { localStorage.setItem('kbot_sidebar_collapsed', collapsed ? '1' : '0'); } catch (_) {}
}
window.toggleSidebarCollapse = toggleSidebarCollapse;

function toggleMobileSidebar() {
  const sidebar = document.getElementById('appSidebar');
  const backdrop = document.getElementById('appSidebarBackdrop');
  if (!sidebar) return;
  const open = sidebar.classList.toggle('is-open');
  if (backdrop) backdrop.classList.toggle('hidden', !open);
}
window.toggleMobileSidebar = toggleMobileSidebar;

function closeMobileSidebar() {
  const sidebar = document.getElementById('appSidebar');
  const backdrop = document.getElementById('appSidebarBackdrop');
  if (sidebar) sidebar.classList.remove('is-open');
  if (backdrop) backdrop.classList.add('hidden');
}
window.closeMobileSidebar = closeMobileSidebar;

try {
  if (localStorage.getItem('kbot_sidebar_collapsed') === '1' && window.innerWidth > 1024) {
    document.body.classList.add('sidebar-collapsed');
  }
} catch (_) {}

(function initAppGalaxyEngine() {
  const savedTheme = getSavedDashboardTheme();
  setTimeout(() => applyDashboardCosmicMode(savedTheme), 10);

  const canvas = document.getElementById('appStarfieldCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0;
  let rafId = null;
  let fpsTimerId = null;
  let isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (window.innerWidth <= 768);

  const stars = [];
  const starCount = isMobile ? 28 : 48;
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: Math.random() * 1920,
      y: Math.random() * 1080,
      z: Math.random() * 1.2 + 0.4,
      r: Math.random() * 0.8 + 0.4,
      a: Math.random() * 0.45 + 0.15,
      da: (Math.random() * 0.005 + 0.002) * (Math.random() < 0.5 ? 1 : -1),
      seed: Math.random() * 100
    });
  }

  function resize() {
    const prevW = w;
    const prevH = h;
    w = canvas.width = window.innerWidth;
    h = canvas.height = window.innerHeight;
    isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (window.innerWidth <= 768);
    if ((prevW === 0 || prevH === 0 || rafId === null) && w > 0 && h > 0) startCosmicLoop();
  }
  window.addEventListener('resize', resize, { passive: true });
  resize();

  if (!window.__kbotLastActivityAt) window.__kbotLastActivityAt = Date.now();

  function shouldRunCosmicLoop() {
    const isOff = isDashboardBgEffectsDisabled() || document.body.classList.contains('cosmic-mode-off');
    if (document.hidden || isOff || kbotReducedMotionQuery.matches) return false;
    if (document.querySelector('.modal:not(.hidden)')) return false;
    const lastAct = Number(window.__kbotLastActivityAt || 0);
    if (lastAct > 0 && (Date.now() - lastAct > 90000)) return false;
    return true;
  }

  function stopCosmicLoop() {
    if (fpsTimerId !== null) { clearTimeout(fpsTimerId); fpsTimerId = null; }
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    if (ctx) ctx.clearRect(0, 0, w, h);
  }

  function scheduleNextCosmicFrame() {
    if (fpsTimerId !== null || rafId !== null) return;
    fpsTimerId = setTimeout(() => {
      fpsTimerId = null;
      if (!shouldRunCosmicLoop()) { stopCosmicLoop(); return; }
      rafId = requestAnimationFrame(render);
    }, 50);
  }

  function startCosmicLoop() {
    if (!shouldRunCosmicLoop()) { stopCosmicLoop(); return; }
    if (rafId === null && fpsTimerId === null) rafId = requestAnimationFrame(render);
  }
  window.__kbotRefreshAppCosmicEngine = startCosmicLoop;

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCosmicLoop();
    else startCosmicLoop();
  });

  const onRM = (ev) => {
    if (ev.matches) stopCosmicLoop();
    else { applyDashboardCosmicMode(getSavedDashboardTheme()); startCosmicLoop(); }
  };
  if (typeof kbotReducedMotionQuery.addEventListener === 'function') kbotReducedMotionQuery.addEventListener('change', onRM);

  let lastTime = 0;
  const frameInterval = 1000 / 20;

  function render(timestamp) {
    rafId = null;
    if (!shouldRunCosmicLoop()) { stopCosmicLoop(); return; }
    if (!w || !h) return;
    const dt = timestamp && lastTime ? Math.min((timestamp - lastTime) / 16.667, 3.0) : 1;
    if (timestamp && (timestamp - lastTime < frameInterval)) { scheduleNextCosmicFrame(); return; }
    lastTime = timestamp || Date.now();
    ctx.clearRect(0, 0, w, h);

    const curTheme = getSavedDashboardTheme();
    let dotRgb = '203, 213, 225';
    let lineRgba = 'rgba(148, 163, 184, 0.06)';
    let alphaScale = 0.6;
    if (curTheme === 'ocean-abyss') { dotRgb = '125, 211, 252'; lineRgba = 'rgba(56, 189, 248, 0.07)'; alphaScale = 0.65; }
    else if (curTheme === 'violet-dusk') { dotRgb = '196, 181, 253'; lineRgba = 'rgba(167, 139, 250, 0.05)'; alphaScale = 0.5; }
    else if (curTheme === 'moonlight') { dotRgb = '79, 70, 229'; lineRgba = 'rgba(79, 70, 229, 0.045)'; alphaScale = 0.35; }

    const maxDist = isMobile ? 65 : 90;
    const maxDistSq = maxDist * maxDist;
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = lineRgba;
    ctx.beginPath();
    const connectLimit = Math.min(stars.length, isMobile ? 16 : 24);
    for (let c1 = 0; c1 < connectLimit; c1++) {
      const s1 = stars[c1];
      for (let c2 = c1 + 1; c2 < connectLimit; c2++) {
        const s2 = stars[c2];
        const dx = s1.x - s2.x;
        const dy = s1.y - s2.y;
        if (dx * dx + dy * dy < maxDistSq) {
          ctx.moveTo(s1.x | 0, s1.y | 0);
          ctx.lineTo(s2.x | 0, s2.y | 0);
        }
      }
    }
    ctx.stroke();

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      s.y -= 0.14 * s.z * dt;
      s.x += Math.sin(s.seed + s.y * 0.008) * 0.14 * dt;
      s.a += s.da * dt;
      if (s.a > 0.65 || s.a < 0.12) s.da = -s.da;
      if (s.y < -12) { s.y = h + 12; s.x = Math.random() * w; }
      if (s.x < -12) s.x = w + 10;
      else if (s.x > w + 12) s.x = -10;
      s._b = s.a < 0.28 ? 0 : (s.a < 0.46 ? 1 : 2);
    }

    const bucketAlphas = [0.20, 0.38, 0.56];
    for (let b = 0; b < 3; b++) {
      let hasStar = false;
      ctx.beginPath();
      for (let j = 0; j < stars.length; j++) {
        const st = stars[j];
        if (st._b !== b) continue;
        const sr = Math.max(0.9, st.r * st.z * 0.75);
        const sx = st.x | 0;
        const sy = st.y | 0;
        ctx.moveTo(sx + sr, sy);
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        hasStar = true;
      }
      if (hasStar) {
        ctx.fillStyle = 'rgba(' + dotRgb + ', ' + (bucketAlphas[b] * alphaScale).toFixed(2) + ')';
        ctx.fill();
      }
    }
    scheduleNextCosmicFrame();
  }
  startCosmicLoop();
})();

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    if (btn) { btn.textContent = 'Ẩn'; btn.setAttribute('aria-pressed', 'true'); }
  } else {
    input.type = 'password';
    if (btn) { btn.textContent = 'Hiện'; btn.setAttribute('aria-pressed', 'false'); }
  }
}
window.togglePasswordVisibility = togglePasswordVisibility;

// ---- Local Snapshot Backup & Restore ----
async function refreshBackupList() {
  const tbody = document.getElementById('backupTableBody');
  if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:24px;color:var(--muted);">Đang tải danh sách bản sao lưu...</td></tr>';
  try {
    const res = await requestJson('/api/manager/backups');
    if (!res.ok) throw new Error(res.data?.error || 'Không thể tải danh sách backup.');
    const backups = Array.isArray(res.data?.backups) ? res.data.backups : [];
    const countEl = document.getElementById('backupTotalCount');
    if (countEl) countEl.textContent = 'Tổng cộng: ' + backups.length + ' bản sao lưu gần nhất (tối đa 15)';

    if (!backups.length) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:24px;color:var(--muted);">Chưa có bản sao lưu nào. Bấm "Tạo Snapshot Ngay" để lưu dự phòng.</td></tr>';
      return;
    }

    if (tbody) {
      tbody.innerHTML = backups.map(b => {
        const timeStr = b.createdAt ? new Date(b.createdAt).toLocaleTimeString('vi-VN', { hour12: false }) + ' ' + new Date(b.createdAt).toLocaleDateString('vi-VN') : '-';
        const sizeKb = b.sizeBytes ? (b.sizeBytes / 1024).toFixed(1) + ' KB' : '-';
        return '<tr>' +
          '<td style="font-weight:600;font-family:var(--font-mono);font-size:11.5px;color:var(--text-primary);">' + escapeHtml(b.filename) + '</td>' +
          '<td style="color:var(--text-muted);font-size:11.5px;">' + escapeHtml(timeStr) + '</td>' +
          '<td style="color:var(--text-muted);font-size:11.5px;">' + escapeHtml(sizeKb) + '</td>' +
          '<td style="text-align:right;white-space:nowrap;">' +
            '<span style="color:var(--green);font-size:10.5px;font-weight:700;background:rgba(34,197,94,0.15);padding:2px 8px;border-radius:999px;">✓ Local</span> ' +
            '<button type="button" class="small btn-restore-backup" data-filename="' + escapeHtml(b.filename) + '" style="margin-left:6px;padding:2px 8px;">↩ Khôi phục</button>' +
            '<button type="button" class="small danger btn-delete-backup" data-filename="' + escapeHtml(b.filename) + '" style="margin-left:6px;padding:2px 8px;">🗑 Xóa</button>' +
          '</td>' +
        '</tr>';
      }).join('');
      if (!tbody._delegationInit) {
        tbody._delegationInit = true;
        tbody.addEventListener('click', e => {
          const restoreBtn = e.target.closest('button.btn-restore-backup');
          if (restoreBtn) {
            const fn = restoreBtn.getAttribute('data-filename');
            if (fn) void restoreBackupFile(fn);
            return;
          }
          const delBtn = e.target.closest('button.btn-delete-backup');
          if (delBtn) {
            const fn = delBtn.getAttribute('data-filename');
            if (fn) void deleteBackupFile(fn);
          }
        });
      }
    }
  } catch (err) {
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--red);padding:20px;">Lỗi: ' + escapeHtml(err.message) + '</td></tr>';
  }
}
window.refreshBackupList = refreshBackupList;

async function triggerCreateBackup() {
  try {
    showToast('Đang tạo bản sao lưu cục bộ...');
    const res = await requestJson('/api/manager/backups/create', { method: 'POST' });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể tạo backup.');
    showToast('✅ ' + (res.data?.message || 'Đã tạo snapshot thành công!'), 'success');
    await refreshBackupList();
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.triggerCreateBackup = triggerCreateBackup;

async function deleteBackupFile(filename) {
  if (!filename || !confirm('Xóa vĩnh viễn bản sao lưu "' + filename + '"?')) return;
  try {
    const res = await requestJson('/api/manager/backups/' + encodeURIComponent(filename), { method: 'DELETE' });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể xóa backup.');
    showToast('✅ Đã xóa bản sao lưu.', 'success');
    await refreshBackupList();
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.deleteBackupFile = deleteBackupFile;

async function restoreBackupFile(filename) {
  if (!filename || !confirm('Khôi phục snapshot "' + filename + '"? Các bot đang chạy sẽ được đồng bộ theo bản sao lưu này.')) return;
  try {
    showToast('Đang khôi phục snapshot...');
    const res = await requestJson('/api/manager/backups/' + encodeURIComponent(filename) + '/restore', {
      method: 'POST',
      body: { allowEmpty: true },
      timeoutMs: 30000
    });
    if (!res.ok) throw new Error(res.data?.error || 'Khôi phục thất bại.');
    showToast('✅ ' + (res.data?.message || 'Đã khôi phục thành công!'), 'success');
    lastHomeSig = '';
    await Promise.all([refreshBackupList(), refreshHome()]);
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.restoreBackupFile = restoreBackupFile;

function downloadLocalFullSnapshot() {
  window.location.href = '/api/manager/backups/export-json';
  showToast('Đang tải file JSON Backup đầy đủ...', 'info');
}
window.downloadLocalFullSnapshot = downloadLocalFullSnapshot;

function triggerImportLocalBackup() {
  document.getElementById('importLocalBackupInput')?.click();
}
window.triggerImportLocalBackup = triggerImportLocalBackup;

async function handleImportLocalBackupFile(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  event.target.value = '';
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await requestJson('/api/manager/backups/import-json', {
      method: 'POST',
      body: { snapshot: parsed },
      timeoutMs: 30000
    });
    if (!res.ok) throw new Error(res.data?.error || 'File backup JSON không hợp lệ.');
    showToast('✅ ' + (res.data?.message || 'Đã nhập & khôi phục dữ liệu từ file JSON!'), 'success');
    lastHomeSig = '';
    await Promise.all([refreshBackupList(), refreshHome()]);
  } catch (err) {
    showToast('❌ Lỗi nhập JSON: ' + err.message, 'error');
  }
}
window.handleImportLocalBackupFile = handleImportLocalBackupFile;

async function openLocalDataFolder() {
  try {
    const res = await requestJson('/api/manager/open-data-folder', { method: 'POST', body: {} });
    if (!res.ok) throw new Error(res.data?.error || 'Không thể mở thư mục dữ liệu.');
    showToast('📂 ' + (res.data?.message || 'Đã mở thư mục dữ liệu data/ trên máy tính!'), 'success');
  } catch (err) {
    showToast('❌ Lỗi: ' + err.message, 'error');
  }
}
window.openLocalDataFolder = openLocalDataFolder;
