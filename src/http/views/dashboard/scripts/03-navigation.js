// ============================================================================
// KBOT LOCAL EDITION — PAGE NAVIGATION & MODAL ACCESSIBILITY
// ============================================================================

let currentNavPage = 'dashboard';

function navigateTo(pageName, options = {}) {
  const allowed = ['dashboard', 'proxies', 'backup', 'detail'];
  if (!allowed.includes(pageName)) pageName = 'dashboard';
  currentNavPage = pageName;

  const pages = {
    dashboard: document.getElementById('homePage'),
    proxies: document.getElementById('proxyManagementPage'),
    backup: document.getElementById('backupPage'),
    detail: document.getElementById('detailPage')
  };

  const navPills = {
    dashboard: document.getElementById('navPillHome'),
    proxies: document.getElementById('navPillProxies'),
    backup: document.getElementById('navPillBackup')
  };

  Object.keys(pages).forEach(k => {
    if (pages[k]) pages[k].classList.add('hidden');
    if (navPills[k]) navPills[k].classList.remove('active');
  });

  if (pageName !== 'detail') {
    if (typeof selectedBotId !== 'undefined') selectedBotId = null;
    const url = new URL(window.location.href);
    url.searchParams.delete('bot');
    url.searchParams.delete('botUrl');
    if (['proxies', 'backup'].includes(pageName)) {
      url.searchParams.set('page', pageName);
    } else {
      url.searchParams.delete('page');
    }
    const nextUrl = url.pathname + url.search;
    const currentUrl = window.location.pathname + window.location.search;
    if (!options.skipHistory && nextUrl !== currentUrl) {
      if (options.replace) history.replaceState({ page: pageName }, '', nextUrl);
      else history.pushState({ page: pageName }, '', nextUrl);
    }
  }

  const targetPage = pages[pageName] || pages.dashboard;
  if (targetPage) targetPage.classList.remove('hidden');
  if (navPills[pageName]) navPills[pageName].classList.add('active');

  const sidebarActivePage = pageName === 'detail' ? 'dashboard' : pageName;
  document.querySelectorAll('[data-sidebar-page]').forEach(btn => {
    btn.classList.toggle('active', btn.getAttribute('data-sidebar-page') === sidebarActivePage);
  });

  if (pageName === 'dashboard' && typeof refreshHome === 'function') {
    void refreshHome();
  } else if (pageName === 'proxies' && typeof refreshAdminProxiesPage === 'function') {
    void refreshAdminProxiesPage();
  } else if (pageName === 'backup' && typeof refreshBackupList === 'function') {
    void refreshBackupList();
  }
}
window.navigateTo = navigateTo;

const MODAL_FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getVisibleFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(MODAL_FOCUSABLE_SELECTOR)).filter(el => {
    if (el.disabled || el.hidden || el.type === 'hidden') return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    if (typeof el.closest === 'function' && el.closest('.hidden, [hidden]')) return false;
    if (typeof window.getComputedStyle === 'function') {
      try {
        const cs = window.getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
      } catch (_) {}
    }
    if (typeof el.getClientRects === 'function') {
      try {
        if (el.getClientRects().length === 0) return false;
      } catch (_) {}
    }
    return true;
  });
}

function trapModalFocus(modalEl) {
  if (!modalEl) return;
  if (!modalEl.hasAttribute('role')) modalEl.setAttribute('role', 'dialog');
  if (!modalEl.hasAttribute('aria-modal')) modalEl.setAttribute('aria-modal', 'true');
  if (modalEl._hasModalFocusTrap) return;
  modalEl._hasModalFocusTrap = true;
  modalEl.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const focusable = getVisibleFocusableElements(modalEl);
    if (!focusable.length) { e.preventDefault(); modalEl.focus(); return; }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || document.activeElement === modalEl || !modalEl.contains(document.activeElement)) {
        e.preventDefault(); last.focus();
      }
    } else if (document.activeElement === last || !modalEl.contains(document.activeElement)) {
      e.preventDefault(); first.focus();
    }
  });
}

function openAccessibleModal(modalEl) {
  if (!modalEl) return;
  const stack = (document._kbotOpenModalStack = document._kbotOpenModalStack || []);
  const idx = stack.indexOf(modalEl);
  if (idx !== -1) stack.splice(idx, 1);
  stack.push(modalEl);
  modalEl._previousActiveElement = document.activeElement;
  modalEl.classList.remove('hidden');
  trapModalFocus(modalEl);
  setTimeout(() => {
    const focusable = getVisibleFocusableElements(modalEl);
    if (focusable.length > 0) {
      const primaryInput = focusable.find(el => ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && el.type !== 'hidden');
      (primaryInput || focusable[0]).focus();
    } else {
      if (!modalEl.hasAttribute('tabindex')) modalEl.setAttribute('tabindex', '-1');
      modalEl.focus();
    }
  }, 10);
}

function closeAccessibleModal(modalEl) {
  if (!modalEl) return;
  const stack = (document._kbotOpenModalStack = document._kbotOpenModalStack || []);
  const idx = stack.indexOf(modalEl);
  if (idx !== -1) stack.splice(idx, 1);
  modalEl.classList.add('hidden');
  if (modalEl._previousActiveElement && typeof modalEl._previousActiveElement.focus === 'function') {
    try { modalEl._previousActiveElement.focus(); } catch (_) {}
    modalEl._previousActiveElement = null;
  }
}

function setupAccessibleModals() {
  document.querySelectorAll('.modal').forEach(modal => {
    trapModalFocus(modal);
    if (typeof MutationObserver !== 'undefined' && !modal._hasModalObserver) {
      modal._hasModalObserver = true;
      let wasHidden = modal.classList.contains('hidden');
      const observer = new MutationObserver(() => {
        const isHidden = modal.classList.contains('hidden');
        const stack = (document._kbotOpenModalStack = document._kbotOpenModalStack || []);
        if (wasHidden && !isHidden) {
          const idx = stack.indexOf(modal);
          if (idx !== -1) stack.splice(idx, 1);
          stack.push(modal);
          modal._previousActiveElement = document.activeElement;
        } else if (!wasHidden && isHidden) {
          const idx = stack.indexOf(modal);
          if (idx !== -1) stack.splice(idx, 1);
          if (modal._previousActiveElement && typeof modal._previousActiveElement.focus === 'function') {
            try { modal._previousActiveElement.focus(); } catch (_) {}
            modal._previousActiveElement = null;
          }
        }
        wasHidden = isHidden;
      });
      observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
    }
  });
}

window.trapModalFocus = trapModalFocus;
window.openAccessibleModal = openAccessibleModal;
window.closeAccessibleModal = closeAccessibleModal;
window.setupAccessibleModals = setupAccessibleModals;

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupAccessibleModals);
  else setTimeout(setupAccessibleModals, 0);
}

window.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  const stack = Array.isArray(document._kbotOpenModalStack) ? document._kbotOpenModalStack : [];
  let modal = null;
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i] && !stack[i].classList.contains('hidden')) { modal = stack[i]; break; }
  }
  if (!modal) {
    const openModals = Array.from(document.querySelectorAll('.modal:not(.hidden)'));
    if (openModals.length > 0) modal = openModals[openModals.length - 1];
  }
  if (modal) {
    e.preventDefault();
    closeAccessibleModal(modal);
  }
});
