const STORAGE_KEY = 'heroes_dashboard_pro_v2';
const AVATAR_FALLBACK = 'data:image/svg+xml;utf8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#4F46E5"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="Inter,sans-serif" font-weight="700" font-size="26">HR</text></svg>'
);

const chartInstances = {};
let pendingConfirmCallback = null;
let lastDeletedSnapshot = null;
let draggedOrderId = null;
let shiftSeconds = 0;

const uiState = {
  currentPage: 'overview',
  dateRange: '30d',
  overviewFilterOpen: false,
  overviewSearch: '',
  overviewStatus: 'all',
  overviewArea: 'all',
  overviewSort: { key: 'orderNumber', dir: 'desc' },
  overviewPage: 1,
  overviewPageSize: 7,
  overviewSelected: new Set(),
  hiddenDonutAreas: new Set(),

  ordersViewMode: 'table', // 'table' | 'kanban'
  ordersSearch: '',
  ordersStatus: 'all',
  ordersArea: 'all',
  ordersSort: { key: 'dateIso', dir: 'desc' },
  ordersPage: 1,
  ordersPageSize: 8,
  ordersSelected: new Set(),

  activeMessageId: 'MSG-01',
  messagesSearch: '',
  typingConvId: null,

  statsTab: 'analytics', // 'analytics' | 'payouts'
  statsRange: '30d',
  zonesSearch: '',
  zonesSort: { key: 'target', dir: 'desc' },

  vehiclesSearch: '',
  vehiclesSort: { key: 'plate', dir: 'asc' },

  rulesSearch: '',
  rulesSort: { key: 'baseRate', dir: 'desc' },

  ticketsSearch: '',
  ticketsStatus: 'all',
  ticketsSort: { key: 'createdAt', dir: 'desc' },
  faqSearch: '',
  openFaqIndex: 0
};

let appState = loadState();

/* ================== CORE UTILITIES & PERSISTENCE ================== */
function cloneDeep(obj) { return JSON.parse(JSON.stringify(obj)); }

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneDeep(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.orders) || !parsed.profile) return cloneDeep(DEFAULT_STATE);
    return {
      ...cloneDeep(DEFAULT_STATE),
      ...parsed,
      profile: { ...cloneDeep(DEFAULT_STATE.profile), ...(parsed.profile || {}) },
      settings: { ...cloneDeep(DEFAULT_STATE.settings), ...(parsed.settings || {}) }
    };
  } catch (e) { return cloneDeep(DEFAULT_STATE); }
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(appState)); } catch (e) {}
  updateSidebarBadges();
  syncHeaderProfile();
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatCurrency(val) {
  const n = Number(val) || 0;
  return `$ ${Number.isInteger(n) ? n : n.toFixed(2).replace('.', ',')}`;
}

function formatCompactCurrency(val) {
  const n = Number(val) || 0;
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k $` : `${n.toFixed(0)} $`;
}

function computeFilteredOrdersByRange(range) {
  if (range === '7d') return appState.orders.filter(o => o.range === '7d');
  if (range === '30d') return appState.orders.filter(o => o.range === '7d' || o.range === '30d');
  return appState.orders;
}

function computeAreaStats(list) {
  const counts = { 'Central area': 0, 'South - Western area': 0, 'Eastern area': 0 };
  list.forEach(o => { counts[o.area] !== undefined ? counts[o.area]++ : counts['Central area']++; });
  const total = list.length || 1;
  const p1 = Math.round((counts['Central area'] / total) * 100);
  const p2 = Math.round((counts['South - Western area'] / total) * 100);
  const p3 = Math.max(0, 100 - p1 - p2);
  return [
    { name: 'Central area', count: counts['Central area'], pct: p1, color: '#4F46E5' },
    { name: 'South - Western area', count: counts['South - Western area'], pct: p2, color: '#818CF8' },
    { name: 'Eastern area', count: counts['Eastern area'], pct: p3, color: '#F59E0B' }
  ];
}

function computeKpis(range) {
  const list = computeFilteredOrdersByRange(range);
  const completedSum = list.filter(o => o.status === 'Completed').reduce((s, o) => s + Number(o.amount || 0), 0);
  const mult = range === '7d' ? 0.25 : range === '1y' ? 4.2 : 1;
  const totalOrders = Math.round(appState.profile.baseOrderOffset * mult) + list.length;
  const hours = Math.round(appState.profile.workHours * mult);
  const earned = Math.round((1280 * mult) + completedSum);
  return { totalOrders, hours, earned };
}

function computeWalletBalance() {
  const earned = computeKpis('30d').earned;
  const withdrawn = (appState.payouts || []).reduce((s, p) => s + Number(p.amount || 0), 0);
  return Math.max(0, earned - withdrawn);
}

function destroyAllCharts() {
  Object.keys(chartInstances).forEach(k => {
    try { if (chartInstances[k]) chartInstances[k].destroy(); } catch (e) {}
    delete chartInstances[k];
  });
}

function safeCreateChart(canvasId, config) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;
  if (chartInstances[canvasId]) { try { chartInstances[canvasId].destroy(); } catch (e) {} delete chartInstances[canvasId]; }
  const existing = Chart.getChart(canvas);
  if (existing) { try { existing.destroy(); } catch (e) {} }
  const inst = new Chart(canvas, config);
  chartInstances[canvasId] = inst;
  return inst;
}

function animateCountUp(elId, target, fmt) {
  const el = document.getElementById(elId);
  if (!el) return;
  const dur = 480, t0 = performance.now();
  function step(now) {
    const p = Math.min((now - t0) / dur, 1);
    el.textContent = fmt(Math.round(target * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step); else el.textContent = fmt(target);
  }
  requestAnimationFrame(step);
}

function showToast(message, type = 'success', allowUndo = false) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const styles = {
    success: 'bg-slate-900 dark:bg-brand-600 text-white border-brand-500/30',
    error: 'bg-rose-600 text-white border-rose-400/30',
    info: 'bg-brand-600 text-white border-brand-400/30',
    warning: 'bg-amber-500 text-white border-amber-300/30'
  };
  const toast = document.createElement('div');
  toast.className = `pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border text-[13px] font-medium modal-panel ${styles[type] || styles.success}`;
  toast.innerHTML = `
    <i data-lucide="${type === 'error' ? 'alert-circle' : type === 'info' ? 'info' : 'check-circle-2'}" class="w-4 h-4 shrink-0"></i>
    <span>${escapeHtml(message)}</span>
    ${allowUndo ? `<button onclick="undoLastDelete(this)" class="ml-1 px-2 py-0.5 rounded-md bg-white/20 hover:bg-white/30 text-xs font-bold underline">Undo</button>` : ''}
  `;
  container.appendChild(toast);
  if (window.lucide) lucide.createIcons({ nodes: [toast] });
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'all 0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, allowUndo ? 5000 : 3000);
}

function undoLastDelete(btn) {
  if (!lastDeletedSnapshot) return;
  appState.orders = lastDeletedSnapshot;
  lastDeletedSnapshot = null;
  saveState();
  renderCurrentPage();
  if (btn && btn.parentElement) btn.parentElement.remove();
  showToast('Pesanan yang dihapus berhasil dikembalikan', 'info');
}

/* ================== LIVE SHIFT TIMER & DISPATCH SIMULATOR ================== */
function syncShiftUI() {
  const dot = document.getElementById('shiftDot');
  const lbl = document.getElementById('shiftLabel');
  const avDot = document.getElementById('avatarOnlineDot');
  if (dot) dot.className = `w-2 h-2 rounded-full ${appState.shiftOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`;
  if (lbl) lbl.textContent = appState.shiftOnline ? 'Online' : 'Offline';
  if (avDot) avDot.className = `absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ${appState.shiftOnline ? 'bg-emerald-500' : 'bg-slate-400'} ring-2 ring-white dark:ring-obsidian-800`;
}

function toggleShiftStatus() {
  appState.shiftOnline = !appState.shiftOnline;
  syncShiftUI();
  saveState();
  showToast(appState.shiftOnline ? 'Shift Online — siap menerima order dispatch' : 'Shift Offline — timer dijeda', 'info');
}

function startShiftTimer() {
  setInterval(() => {
    if (!appState.shiftOnline) return;
    shiftSeconds++;
    const mins = String(Math.floor(shiftSeconds / 60)).padStart(2, '0');
    const secs = String(shiftSeconds % 60).padStart(2, '0');
    const el = document.getElementById('shiftTimerText');
    if (el) el.textContent = `${mins}:${secs}`;
  }, 1000);
}

function simulateIncomingOrder() {
  const pool = [
    { customer: 'Andi Wijaya', area: 'Central area', amount: 38.50, address: 'World Trade Center 3, Central', items: '3x Healthy Poke Bowl', avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80' },
    { customer: 'Maya Larasati', area: 'Eastern area', amount: 26.00, address: 'Pulomas Business Park, Eastern', items: '2x Artisan Ramen Set', avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=120&q=80' },
    { customer: 'Dimas Prasetyo', area: 'South - Western area', amount: 47.25, address: 'Senopati Suites, SW', items: '4x Gourmet Burger Box', avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=120&q=80' }
  ];
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const num = `#${12345680 + appState.orders.length}`;
  window.__pendingDispatch = { ...pick, orderNumber: num };

  openModal(`
    <div class="p-6">
      <div class="flex items-center justify-between mb-4">
        <span class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent-100 dark:bg-accent-500/20 text-accent-600 dark:text-accent-400 text-xs font-bold">
          <span class="w-2 h-2 rounded-full bg-accent-500 animate-ping"></span> Incoming Priority Dispatch
        </span>
        <button aria-label="Tutup dialog" onclick="closeModal()" class="p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-4 h-4"></i></button>
      </div>
      <div class="flex items-center gap-3.5 p-4 rounded-2xl bg-slate-50 dark:bg-obsidian-900 border border-slate-100 dark:border-slate-700">
        <img src="${escapeHtml(pick.avatar)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-12 h-12 rounded-full object-cover" />
        <div class="flex-1 min-w-0">
          <p class="font-bold text-sm text-slate-900 dark:text-white">${escapeHtml(pick.customer)} <span class="text-brand-600">${num}</span></p>
          <p class="text-xs text-slate-500 truncate">${escapeHtml(pick.address)}</p>
          <p class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(pick.items)} • ${escapeHtml(pick.area)}</p>
        </div>
        <div class="text-right">
          <p class="font-display font-bold text-lg text-brand-600 dark:text-brand-400">${formatCurrency(pick.amount)}</p>
          <p class="text-[10px] text-emerald-500 font-semibold">+ Surge Bonus</p>
        </div>
      </div>
      <div class="mt-5 grid grid-cols-2 gap-3">
        <button onclick="closeModal(); showToast('Order dilewati', 'warning');" class="py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700">Decline</button>
        <button onclick="acceptSimulatedOrder()" class="py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-sm">Accept & Add Order</button>
      </div>
    </div>
  `);
}

function acceptSimulatedOrder() {
  const p = window.__pendingDispatch;
  if (!p) return;
  const now = new Date();
  const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  appState.orders.unshift({
    id: 'ORD-' + Date.now(),
    orderNumber: p.orderNumber,
    customer: p.customer,
    avatar: p.avatar,
    area: p.area,
    status: 'Pending',
    dateDisplay: `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()} at ${timeStr}`,
    dateIso: now.toISOString().slice(0, 16),
    amount: p.amount,
    range: '7d',
    address: p.address,
    items: p.items,
    note: 'Diterima via Live Dispatch Simulator.'
  });
  appState.notifications.unshift({
    id: 'N-' + Date.now(),
    title: `Dispatch Accepted ${p.orderNumber}`,
    desc: `${p.customer} (${p.area}) — ${formatCurrency(p.amount)}`,
    time: 'Just now', read: false, type: 'success'
  });
  saveState();
  closeModal();
  renderCurrentPage();
  showToast(`Order ${p.orderNumber} diterima & grafik diperbarui!`);
}

/* ================== COMMAND PALETTE (CTRL+K) ================== */
function openCommandPalette() {
  closeAllDropdowns();
  openModal(`
    <div class="p-4 border-b border-slate-100 dark:border-slate-700 flex items-center gap-3">
      <i data-lucide="terminal" class="w-4 h-4 text-brand-600"></i>
      <input id="cmdInput" type="text" autofocus oninput="renderCommandList(this.value)" placeholder="Ketik perintah, menu, atau nomor order..." class="flex-1 bg-transparent text-sm focus:outline-none text-slate-900 dark:text-white" />
      <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-400">ESC</span>
    </div>
    <div id="cmdResults" class="max-h-80 overflow-y-auto p-2 space-y-1"></div>
  `);
  renderCommandList('');
  setTimeout(() => { const inp = document.getElementById('cmdInput'); if (inp) inp.focus(); }, 30);
}

function renderCommandList(query) {
  const box = document.getElementById('cmdResults');
  if (!box) return;
  const q = (query || '').trim().toLowerCase();
  const actions = [
    { label: 'Simulate Incoming Dispatch Order', icon: 'radio', run: () => { closeModal(); simulateIncomingOrder(); } },
    { label: 'Create New Delivery Order', icon: 'plus-circle', run: () => { closeModal(); openOrderModal(); } },
    { label: 'Open Kanban Dispatch Board', icon: 'kanban', run: () => { closeModal(); uiState.ordersViewMode = 'kanban'; navigateTo('orders'); } },
    { label: 'Open Payouts & Wallet', icon: 'wallet', run: () => { closeModal(); uiState.statsTab = 'payouts'; navigateTo('statistics'); } },
    { label: 'Toggle Dark / Light Mode', icon: 'moon', run: () => { closeModal(); toggleDarkMode(); } },
    { label: 'Export Orders CSV Report', icon: 'download', run: () => { closeModal(); downloadOrdersCsv(); } },
    { label: 'Go to Overview', icon: 'layout-grid', run: () => { closeModal(); navigateTo('overview'); } },
    { label: 'Go to Messages', icon: 'mail', run: () => { closeModal(); navigateTo('messages'); } },
    { label: 'Go to Settings', icon: 'settings', run: () => { closeModal(); navigateTo('settings'); } }
  ].filter(a => !q || a.label.toLowerCase().includes(q));

  const matchedOrders = q ? appState.orders.filter(o => o.orderNumber.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q)).slice(0, 4) : [];

  window.__cmdHandlers = [];
  let html = actions.map((a, idx) => {
    window.__cmdHandlers.push(a.run);
    return `
      <button onclick="window.__cmdHandlers[${idx}]()" class="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-brand-50 dark:hover:bg-brand-900/30 hover:text-brand-600 transition">
        <i data-lucide="${a.icon}" class="w-4 h-4 text-slate-400"></i>
        <span>${escapeHtml(a.label)}</span>
      </button>
    `;
  }).join('');

  if (matchedOrders.length) {
    html += `<p class="px-3 pt-2 text-[10px] font-bold uppercase text-slate-400">Orders</p>`;
    html += matchedOrders.map(o => {
      const i = window.__cmdHandlers.length;
      window.__cmdHandlers.push(() => { closeModal(); openOrderDetailDrawer(o.id); });
      return `
        <button onclick="window.__cmdHandlers[${i}]()" class="w-full px-3 py-2 rounded-xl flex items-center justify-between text-xs hover:bg-brand-50 dark:hover:bg-brand-900/30">
          <span class="font-semibold">${escapeHtml(o.orderNumber)} — ${escapeHtml(o.customer)}</span>
          <span class="text-brand-600 font-bold">${formatCurrency(o.amount)}</span>
        </button>
      `;
    }).join('');
  }
  box.innerHTML = html || `<p class="p-6 text-center text-xs text-slate-400">Tidak ada perintah cocok.</p>`;
  if (window.lucide) lucide.createIcons({ nodes: [box] });
}

/* ================== DARK MODE, SIDEBAR, NOTIFICATIONS, SEARCH ================== */
function applyDarkMode() {
  document.documentElement.classList.toggle('dark', !!appState.darkMode);
  const t = document.getElementById('darkModeToggle');
  if (t) t.setAttribute('aria-checked', String(!!appState.darkMode));
}

function toggleDarkMode() {
  appState.darkMode = !appState.darkMode;
  applyDarkMode();
  saveState();
  renderCurrentPage();
  showToast(appState.darkMode ? 'Obsidian Dark Mode aktif' : 'Clean Light Mode aktif', 'info');
}

function toggleMobileSidebar(show) {
  const s = document.getElementById('appSidebar'), b = document.getElementById('mobileBackdrop');
  if (!s || !b) return;
  s.classList.toggle('-translate-x-full', !show);
  b.classList.toggle('hidden', !show);
}

function updateSidebarBadges() {
  const ob = document.getElementById('sidebarOrdersBadge');
  const ub = document.getElementById('sidebarUnreadBadge');
  if (ob) ob.textContent = appState.orders.length;
  const unread = appState.messages.filter(m => m.unread).length;
  if (ub) { ub.textContent = unread; ub.classList.toggle('hidden', unread === 0); }
  renderNotifications();
}

function syncHeaderProfile() {
  const g = document.getElementById('headerGreeting');
  const av = document.getElementById('headerAvatarImg');
  const dn = document.getElementById('dropdownProfileName');
  const dr = document.getElementById('dropdownProfileRole');
  const bc = document.getElementById('headerBreadcrumb');
  if (av) av.src = appState.profile.avatar || AVATAR_FALLBACK;
  if (dn) dn.textContent = `${appState.profile.firstName} ${appState.profile.lastName}`;
  if (dr) dr.textContent = appState.profile.role;
  const titles = {
    overview: `Hello, ${appState.profile.firstName}!`, orders: 'Orders Management',
    messages: 'Dispatch Messages', statistics: 'Performance & Payouts',
    profile: 'Courier Profile', settings: 'System Settings', help: 'Help & Support'
  };
  if (g) g.textContent = titles[uiState.currentPage] || titles.overview;
  if (bc) {
    if (uiState.currentPage === 'overview') { bc.classList.add('hidden'); bc.classList.remove('flex'); }
    else {
      bc.classList.remove('hidden'); bc.classList.add('flex');
      bc.innerHTML = `<button onclick="navigateTo('overview')" class="hover:text-brand-600">Overview</button><span>/</span><span class="text-slate-600 dark:text-slate-300 font-medium capitalize">${escapeHtml(uiState.currentPage)}</span>`;
    }
  }
}

function toggleDropdown(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const hidden = el.classList.contains('hidden');
  closeAllDropdowns();
  if (hidden) el.classList.remove('hidden');
}

function closeAllDropdowns() {
  ['notifDropdown', 'profileDropdown', 'globalSearchResults', 'dateRangeDropdown'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
}

function renderNotifications() {
  const list = document.getElementById('notifList'), ct = document.getElementById('notifCountText'), dot = document.getElementById('notifDot');
  if (!list) return;
  const unread = appState.notifications.filter(n => !n.read).length;
  if (ct) ct.textContent = unread ? `${unread} unread alerts` : 'All caught up!';
  if (dot) dot.classList.toggle('hidden', unread === 0);
  list.innerHTML = appState.notifications.map(n => `
    <div onclick="markNotificationRead('${escapeHtml(n.id)}')" class="px-4 py-3 flex items-start gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700/40 ${n.read ? 'opacity-65' : 'bg-brand-50/40 dark:bg-brand-900/10'}">
      <span class="mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.read ? 'bg-slate-300' : n.type === 'danger' ? 'bg-rose-500' : n.type === 'info' ? 'bg-brand-500' : 'bg-emerald-500'}"></span>
      <div class="min-w-0 flex-1">
        <div class="flex justify-between gap-2"><p class="text-xs font-semibold truncate">${escapeHtml(n.title)}</p><span class="text-[10px] text-slate-400 shrink-0">${escapeHtml(n.time)}</span></div>
        <p class="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(n.desc)}</p>
      </div>
    </div>
  `).join('');
}

function markNotificationRead(id) { const n = appState.notifications.find(x => x.id === id); if (n && !n.read) { n.read = true; saveState(); } }
function markAllNotificationsRead() { appState.notifications.forEach(n => n.read = true); saveState(); showToast('Semua notifikasi ditandai dibaca'); }

function handleGlobalSearch(q) {
  const box = document.getElementById('globalSearchResults');
  if (!box) return;
  const term = (q || '').trim().toLowerCase();
  if (!term) { box.classList.add('hidden'); return; }
  const matches = appState.orders.filter(o => o.orderNumber.toLowerCase().includes(term) || o.customer.toLowerCase().includes(term) || o.area.toLowerCase().includes(term)).slice(0, 5);
  box.innerHTML = matches.length ? matches.map(o => `
    <button onclick="openOrderDetailDrawer('${escapeHtml(o.id)}'); clearGlobalSearch();" class="w-full px-4 py-2.5 text-left hover:bg-brand-50 dark:hover:bg-brand-900/30 flex justify-between items-center text-xs">
      <div><p class="font-semibold">${escapeHtml(o.orderNumber)} — ${escapeHtml(o.customer)}</p><p class="text-[11px] text-slate-400">${escapeHtml(o.area)} • ${escapeHtml(o.status)}</p></div>
      <span class="font-bold text-brand-600">${formatCurrency(o.amount)}</span>
    </button>
  `).join('') : `<div class="p-4 text-center text-xs text-slate-400">Tidak ditemukan hasil untuk "${escapeHtml(q)}"</div>`;
  box.classList.remove('hidden');
}

function clearGlobalSearch() {
  const i = document.getElementById('globalSearchInput'), b = document.getElementById('globalSearchResults');
  if (i) i.value = ''; if (b) b.classList.add('hidden');
}

/* ================== ROUTER & SHARED VISUALS ================== */
function navigateTo(page) {
  uiState.currentPage = page;
  document.querySelectorAll('[data-nav]').forEach(btn => btn.classList.toggle('active', btn.getAttribute('data-nav') === page));
  toggleMobileSidebar(false);
  closeAllDropdowns();
  syncHeaderProfile();
  renderCurrentPage();
  const m = document.getElementById('mainContent');
  if (m) m.scrollTop = 0;
}

function renderCurrentPage() {
  destroyAllCharts();
  const main = document.getElementById('mainContent');
  if (!main) return;
  const pages = {
    overview: renderOverviewPage, orders: renderOrdersPage, messages: renderMessagesPage,
    statistics: renderStatisticsPage, profile: renderProfilePage, settings: renderSettingsPage, help: renderHelpPage
  };
  (pages[uiState.currentPage] || renderOverviewPage)(main);
  if (window.lucide) lucide.createIcons();
}

function svgDeliveryIllustration() {
  return `<svg width="42" height="42" viewBox="0 0 44 44" fill="none" class="shrink-0"><rect x="4" y="20" width="15" height="14" rx="3" fill="#EEF2FF" stroke="#4F46E5" stroke-width="1.6"/><path d="M9 20V25H14V20" stroke="#4F46E5" stroke-width="1.5"/><circle cx="29" cy="14" r="5" fill="#E0E7FF" stroke="#4F46E5" stroke-width="1.6"/><path d="M24 11.5C24 9.5 26 8 29 8C32 8 34 9.5 34 11.5H24Z" fill="#4F46E5"/><path d="M20 34C20 27.5 23.5 23 29 23C34.5 23 38 27.5 38 34" fill="#EEF2FF" stroke="#4F46E5" stroke-width="1.6" stroke-linecap="round"/><circle cx="36" cy="21" r="3" fill="#F59E0B"/></svg>`;
}
function svgHoursIllustration() {
  return `<svg width="42" height="42" viewBox="0 0 44 44" fill="none" class="shrink-0"><rect x="7" y="10" width="26" height="24" rx="4" fill="#FFFBEB" stroke="#D97706" stroke-width="1.6"/><path d="M7 17H33" stroke="#D97706" stroke-width="1.6"/><path d="M14 7V12M26 7V12" stroke="#D97706" stroke-width="1.8" stroke-linecap="round"/><circle cx="31" cy="30" r="7.5" fill="#FFFFFF" stroke="#4F46E5" stroke-width="1.6"/><path d="M31 26.5V30L33.5 31.5" stroke="#4F46E5" stroke-width="1.6" stroke-linecap="round"/></svg>`;
}
function svgFundsIllustration() {
  return `<svg width="42" height="42" viewBox="0 0 44 44" fill="none" class="shrink-0"><path d="M18 11H28L25.5 16H20.5L18 11Z" fill="#E0E7FF" stroke="#4F46E5" stroke-width="1.6"/><path d="M14 29C14 21.5 17.5 16 23 16C28.5 16 32 21.5 32 29C32 33.5 28.5 36 23 36C17.5 36 14 33.5 14 29Z" fill="#EEF2FF" stroke="#4F46E5" stroke-width="1.6"/><text x="23" y="30" text-anchor="middle" fill="#4F46E5" font-family="Inter,sans-serif" font-weight="700" font-size="11">$</text><circle cx="11" cy="32" r="5" fill="#FEF3C7" stroke="#F59E0B" stroke-width="1.5"/><circle cx="35" cy="14" r="3" fill="#F59E0B"/></svg>`;
}

function renderStatusBadge(status, orderId = null) {
  const map = {
    Completed: { cls: 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10', icon: 'check' },
    Pending: { cls: 'text-amber-500 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10', icon: 'refresh-cw' },
    Failed: { cls: 'text-rose-500 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10', icon: 'x' }
  };
  const cfg = map[status] || map.Pending;
  const clk = orderId ? `onclick="event.stopPropagation(); cycleOrderStatus('${escapeHtml(orderId)}')" title="Klik ubah status cepat"` : '';
  return `<button ${clk} class="inline-flex items-center gap-1.5 px-2 py-1 -ml-2 rounded-lg text-[13px] font-medium transition ${cfg.cls}"><i data-lucide="${cfg.icon}" class="w-3.5 h-3.5"></i><span>${escapeHtml(status)}</span></button>`;
}

function getAmountColorClass(status) { return status === 'Failed' ? 'text-rose-500 dark:text-rose-400' : 'text-brand-600 dark:text-brand-400'; }

function sortArray(arr, sortObj) {
  const { key, dir } = sortObj;
  return [...arr].sort((a, b) => {
    let va = a[key], vb = b[key];
    if (typeof va === 'number' && typeof vb === 'number') return dir === 'asc' ? va - vb : vb - va;
    va = String(va ?? '').toLowerCase(); vb = String(vb ?? '').toLowerCase();
    return va < vb ? (dir === 'asc' ? -1 : 1) : va > vb ? (dir === 'asc' ? 1 : -1) : 0;
  });
}

function sortIconHtml(sortObj, colKey) {
  if (sortObj.key !== colKey) return `<i data-lucide="chevrons-up-down" class="w-3 h-3 text-slate-300 dark:text-slate-600 inline ml-1"></i>`;
  return `<i data-lucide="${sortObj.dir === 'asc' ? 'chevron-up' : 'chevron-down'}" class="w-3.5 h-3.5 text-brand-600 dark:text-brand-400 inline ml-1"></i>`;
}

/* ================== PAGE 1: OVERVIEW (1:1 VISUAL CLONE) ================== */
function renderOverviewPage(container) {
  const rangeLabels = { '7d': 'Last 7 days', '30d': 'Last 30 days', '1y': 'Last 1 year' };
  const kpis = computeKpis(uiState.dateRange);
  const rangeOrders = computeFilteredOrdersByRange(uiState.dateRange);
  const areaStats = computeAreaStats(rangeOrders);

  let filtered = rangeOrders.filter(o => {
    const q = uiState.overviewSearch.trim().toLowerCase();
    return (!q || o.orderNumber.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q) || o.area.toLowerCase().includes(q))
      && (uiState.overviewStatus === 'all' || o.status === uiState.overviewStatus)
      && (uiState.overviewArea === 'all' || o.area === uiState.overviewArea);
  });
  filtered = sortArray(filtered, uiState.overviewSort);

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / uiState.overviewPageSize));
  if (uiState.overviewPage > totalPages) uiState.overviewPage = totalPages;
  const startIdx = (uiState.overviewPage - 1) * uiState.overviewPageSize;
  const pageRows = filtered.slice(startIdx, startIdx + uiState.overviewPageSize);
  const allPageSelected = pageRows.length > 0 && pageRows.every(r => uiState.overviewSelected.has(r.id));

  container.innerHTML = `
    <!-- Toolbar Row (1:1 Layout Match) -->
    <div class="flex flex-wrap items-center justify-between gap-3 mb-5 animate-stagger">
      <div class="flex flex-wrap items-center gap-2.5">
        <button onclick="uiState.overviewFilterOpen=!uiState.overviewFilterOpen; renderCurrentPage();" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-obsidian-800 border ${uiState.overviewFilterOpen || uiState.overviewStatus !== 'all' || uiState.overviewArea !== 'all' ? 'border-brand-500 text-brand-600' : 'border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-200'} text-[13px] font-medium shadow-card hover:border-brand-300 transition">
          <i data-lucide="sliders-horizontal" class="w-4 h-4"></i><span>Filters</span>
        </button>

        <div class="relative">
          <button onclick="toggleDropdown('dateRangeDropdown')" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-obsidian-800 border border-slate-200/70 dark:border-slate-700 text-[13px] font-medium text-slate-700 dark:text-slate-200 shadow-card hover:border-brand-300 transition">
            <i data-lucide="calendar" class="w-4 h-4 text-brand-600 dark:text-brand-400"></i>
            <span>${rangeLabels[uiState.dateRange]}</span>
            <i data-lucide="chevron-down" class="w-3.5 h-3.5 text-slate-400"></i>
          </button>
          <div id="dateRangeDropdown" class="hidden absolute left-0 mt-2 w-44 bg-white dark:bg-obsidian-800 rounded-xl shadow-xl border border-slate-200/80 dark:border-slate-700 py-1.5 z-40 modal-panel">
            ${Object.entries(rangeLabels).map(([k, lbl]) => `
              <button onclick="uiState.dateRange='${k}'; uiState.overviewPage=1; closeAllDropdowns(); renderCurrentPage();" class="w-full text-left px-3.5 py-2 text-xs font-medium flex items-center justify-between ${uiState.dateRange === k ? 'text-brand-600 bg-brand-50/70 dark:bg-brand-900/30' : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/50'}">
                <span>${lbl}</span>${uiState.dateRange === k ? '<i data-lucide="check" class="w-3.5 h-3.5"></i>' : ''}
              </button>
            `).join('')}
          </div>
        </div>

        ${uiState.overviewArea !== 'all' ? `
          <span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 text-xs font-medium">
            Zone: ${escapeHtml(uiState.overviewArea)}
            <button aria-label="Hapus filter area" onclick="uiState.overviewArea='all'; renderCurrentPage();"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
          </span>
        ` : ''}
      </div>

      <div class="flex items-center gap-2.5">
        <button aria-label="Live Dispatch" onclick="simulateIncomingOrder()" class="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white dark:bg-obsidian-800 border border-slate-200/70 dark:border-slate-700 text-brand-600 dark:text-brand-400 text-[13px] font-semibold shadow-card hover:border-brand-400 transition">
          <i data-lucide="radio" class="w-4 h-4"></i><span class="hidden sm:inline">Live Dispatch</span>
        </button>
        <button onclick="openExportModal()" class="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-[13px] font-semibold shadow-sm transition">
          <i data-lucide="upload" class="w-4 h-4"></i><span>Export PDF</span>
        </button>
      </div>
    </div>

    ${uiState.overviewFilterOpen ? `
      <div class="mb-5 p-4 rounded-2xl bg-white dark:bg-obsidian-800 border border-slate-200/70 dark:border-slate-700 shadow-card flex flex-wrap items-center gap-3 modal-panel">
        <input type="text" value="${escapeHtml(uiState.overviewSearch)}" oninput="uiState.overviewSearch=this.value; uiState.overviewPage=1; renderCurrentPage();" placeholder="Filter order #, customer, area..." class="flex-1 min-w-[180px] px-3.5 py-2 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        <select onchange="uiState.overviewStatus=this.value; uiState.overviewPage=1; renderCurrentPage();" class="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">
          <option value="all" ${uiState.overviewStatus === 'all' ? 'selected' : ''}>All Statuses</option>
          <option value="Completed" ${uiState.overviewStatus === 'Completed' ? 'selected' : ''}>Completed</option>
          <option value="Pending" ${uiState.overviewStatus === 'Pending' ? 'selected' : ''}>Pending</option>
          <option value="Failed" ${uiState.overviewStatus === 'Failed' ? 'selected' : ''}>Failed</option>
        </select>
        <select onchange="uiState.overviewArea=this.value; uiState.overviewPage=1; renderCurrentPage();" class="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">
          <option value="all" ${uiState.overviewArea === 'all' ? 'selected' : ''}>All Areas</option>
          <option value="Central area" ${uiState.overviewArea === 'Central area' ? 'selected' : ''}>Central area</option>
          <option value="South - Western area" ${uiState.overviewArea === 'South - Western area' ? 'selected' : ''}>South - Western area</option>
          <option value="Eastern area" ${uiState.overviewArea === 'Eastern area' ? 'selected' : ''}>Eastern area</option>
        </select>
        <button onclick="resetOverviewFilters()" class="px-3 py-2 text-xs font-semibold text-slate-500 hover:text-brand-600">Reset</button>
      </div>
    ` : ''}

    <!-- 3 KPI CARDS -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-5 mb-5">
      <div class="kpi-card animate-stagger delay-1 bg-white dark:bg-obsidian-800 rounded-2xl p-5 shadow-card hover:shadow-cardHover border border-slate-100/90 dark:border-slate-700/70">
        <div class="flex items-start justify-between gap-3">
          <div><p class="text-[13px] font-medium text-slate-500 dark:text-slate-400">Monthly Delivery</p><p id="kpiOrdersVal" class="mt-2 font-display font-bold text-[26px] tracking-tight">${kpis.totalOrders} orders</p></div>
          ${svgDeliveryIllustration()}
        </div>
        <div class="mt-3 flex items-center gap-1.5 text-[11.5px] text-slate-400"><i data-lucide="trending-down" class="w-3.5 h-3.5 text-rose-500"></i><span>-10% vs past month</span></div>
      </div>

      <div class="kpi-card animate-stagger delay-2 bg-white dark:bg-obsidian-800 rounded-2xl p-5 shadow-card hover:shadow-cardHover border border-slate-100/90 dark:border-slate-700/70">
        <div class="flex items-start justify-between gap-3">
          <div><p class="text-[13px] font-medium text-slate-500 dark:text-slate-400">Monthly work hours</p><p id="kpiHoursVal" class="mt-2 font-display font-bold text-[26px] tracking-tight">${kpis.hours} hours</p></div>
          ${svgHoursIllustration()}
        </div>
        <div class="mt-3 flex items-center gap-1.5 text-[11.5px] text-slate-400"><i data-lucide="trending-up" class="w-3.5 h-3.5 text-brand-500"></i><span>+20% vs past month</span></div>
      </div>

      <div class="kpi-card animate-stagger delay-3 bg-white dark:bg-obsidian-800 rounded-2xl p-5 shadow-card hover:shadow-cardHover border border-slate-100/90 dark:border-slate-700/70">
        <div class="flex items-start justify-between gap-3">
          <div><p class="text-[13px] font-medium text-slate-500 dark:text-slate-400">Earned funds</p><p id="kpiFundsVal" class="mt-2 font-display font-bold text-[26px] tracking-tight">${formatCompactCurrency(kpis.earned)}</p></div>
          ${svgFundsIllustration()}
        </div>
        <div class="mt-3 flex items-center gap-1.5 text-[11.5px] text-slate-400"><i data-lucide="trending-up" class="w-3.5 h-3.5 text-emerald-500"></i><span>+5% vs past month</span></div>
      </div>
    </div>

    <!-- BOTTOM ASYMMETRIC GRID (Statistics 4 cols + Orders History 8 cols) -->
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div class="xl:col-span-4 animate-stagger delay-4 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100/90 dark:border-slate-700/70">
        <div class="flex items-center justify-between mb-5">
          <h2 class="font-display font-bold text-[19px]">Statistics</h2>
          <button onclick="navigateTo('statistics')" class="text-[12.5px] font-semibold text-brand-600 dark:text-brand-400 hover:underline inline-flex items-center gap-0.5">more <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i></button>
        </div>
        <div class="space-y-2.5 mb-6">
          ${areaStats.map(a => `
            <button onclick="toggleDonutLegend('${escapeHtml(a.name)}')" class="w-full flex items-center justify-between text-[13px] py-1 px-2 -mx-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700/40 ${uiState.hiddenDonutAreas.has(a.name) ? 'opacity-40 line-through' : ''} ${uiState.overviewArea === a.name ? 'bg-brand-50 dark:bg-brand-900/30 ring-1 ring-brand-500/30' : ''}">
              <span class="flex items-center gap-2.5 text-slate-600 dark:text-slate-300"><span class="w-2.5 h-2.5 rounded-full" style="background:${a.color}"></span>${escapeHtml(a.name)}</span>
              <span class="font-semibold">${a.pct}%</span>
            </button>
          `).join('')}
        </div>
        <div class="relative mx-auto w-full max-w-[235px] h-[235px]">
          <canvas id="overviewDonutChart"></canvas>
          <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span class="text-[12px] text-slate-400">Total orders</span>
            <span class="font-display font-bold text-[24px] mt-0.5">${kpis.totalOrders}</span>
          </div>
        </div>
        <p class="mt-4 text-center text-[11px] text-slate-400">Klik irisan grafik untuk cross-filter tabel</p>
      </div>

      <div class="xl:col-span-8 animate-stagger delay-5 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100/90 dark:border-slate-700/70">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div class="flex items-center gap-3">
            <h2 class="font-display font-bold text-[19px]">Orders history</h2>
            <button onclick="openOrderModal()" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-900/40 text-brand-600 dark:text-brand-300 hover:bg-brand-100 text-xs font-semibold">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i> Add
            </button>
          </div>
          <div class="flex items-center gap-3">
            <input type="text" value="${escapeHtml(uiState.overviewSearch)}" oninput="uiState.overviewSearch=this.value; uiState.overviewPage=1; renderCurrentPage();" placeholder="Quick search..." class="hidden sm:block w-40 focus:w-52 transition-all px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
            <button onclick="navigateTo('orders')" class="text-[12.5px] font-semibold text-brand-600 dark:text-brand-400 hover:underline inline-flex items-center gap-0.5">more <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>

        ${uiState.overviewSelected.size > 0 ? `
          <div class="mb-3 px-4 py-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-700/50 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="font-semibold text-brand-700 dark:text-brand-300">${uiState.overviewSelected.size} dipilih</span>
            <div class="flex gap-2">
              <button onclick="bulkUpdateOrderStatus('overview', 'Completed')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-medium">Set Completed</button>
              <button onclick="bulkDeleteOrders('overview')" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-medium">Hapus Terpilih</button>
            </div>
          </div>
        ` : ''}

        <div class="overflow-x-auto -mx-2 px-2">
          <table class="w-full min-w-[600px] text-left border-collapse">
            <thead>
              <tr class="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-700/70">
                <th class="py-3 px-2 w-8"><input aria-label="Pilih semua pesanan di halaman ini" type="checkbox" ${allPageSelected ? 'checked' : ''} onchange="toggleSelectAllOrders('overview', this.checked)" class="custom-cb" /></th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOverviewSort('orderNumber')">Order number ${sortIconHtml(uiState.overviewSort, 'orderNumber')}</th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOverviewSort('status')">Status ${sortIconHtml(uiState.overviewSort, 'status')}</th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOverviewSort('dateIso')">Date and Time ${sortIconHtml(uiState.overviewSort, 'dateIso')}</th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOverviewSort('amount')">Amount ${sortIconHtml(uiState.overviewSort, 'amount')}</th>
                <th class="py-3 px-2 text-right">Info</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100/80 dark:divide-slate-700/50 text-[13.5px]">
              ${pageRows.length === 0 ? `
                <tr><td colspan="6" class="py-12 text-center text-slate-400">
                  <p class="text-sm font-medium text-slate-600 dark:text-slate-300">Tidak ada pesanan yang cocok</p>
                  <button onclick="resetOverviewFilters()" class="mt-2 px-3.5 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold">Reset Filter</button>
                </td></tr>
              ` : pageRows.map((o, i) => `
                <tr onclick="openOrderDetailDrawer('${escapeHtml(o.id)}')" class="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-slate-700/35 transition ${i % 2 === 1 ? 'bg-slate-50/45 dark:bg-slate-800/30' : ''}">
                  <td class="py-3.5 px-2" onclick="event.stopPropagation()"><input aria-label="Pilih pesanan ${escapeHtml(o.id)}" type="checkbox" ${uiState.overviewSelected.has(o.id) ? 'checked' : ''} onchange="toggleSelectOrder('overview', '${escapeHtml(o.id)}', this.checked)" class="custom-cb" /></td>
                  <td class="py-3.5 px-2 font-semibold">${escapeHtml(o.orderNumber)}</td>
                  <td class="py-3.5 px-2">${renderStatusBadge(o.status, o.id)}</td>
                  <td class="py-3.5 px-2 text-[12.5px] text-slate-400">${escapeHtml(o.dateDisplay)}</td>
                  <td class="py-3.5 px-2 font-bold ${getAmountColorClass(o.status)}">${formatCurrency(o.amount)}</td>
                  <td class="py-3.5 px-2 text-right" onclick="event.stopPropagation()">
                    <div class="inline-flex items-center gap-1">
                      <button aria-label="Detail pesanan ${escapeHtml(o.id)}" onclick="openOrderDetailDrawer('${escapeHtml(o.id)}')" data-tooltip="Detail" class="has-tooltip p-1.5 rounded-lg text-slate-400 hover:text-brand-600"><i data-lucide="eye" class="w-4 h-4"></i></button>
                      <button aria-label="Edit pesanan ${escapeHtml(o.id)}" onclick="openOrderModal('${escapeHtml(o.id)}')" data-tooltip="Edit" class="has-tooltip p-1.5 rounded-lg text-slate-400 hover:text-amber-600"><i data-lucide="pencil" class="w-4 h-4"></i></button>
                      <button aria-label="Hapus pesanan ${escapeHtml(o.id)}" onclick="confirmDeleteOrder('${escapeHtml(o.id)}')" data-tooltip="Hapus" class="has-tooltip p-1.5 rounded-lg text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>Menampilkan ${totalItems ? startIdx + 1 : 0}–${Math.min(startIdx + uiState.overviewPageSize, totalItems)} dari ${totalItems} data</span>
          <div class="flex items-center gap-2">
            <select onchange="uiState.overviewPageSize=Number(this.value); uiState.overviewPage=1; renderCurrentPage();" class="px-2 py-1 rounded-lg bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700 text-xs">
              ${[5, 7, 10].map(n => `<option value="${n}" ${uiState.overviewPageSize === n ? 'selected' : ''}>${n}/hal</option>`).join('')}
            </select>
            <button ${uiState.overviewPage <= 1 ? 'disabled' : ''} onclick="uiState.overviewPage--; renderCurrentPage();" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Prev</button>
            <span class="font-semibold">${uiState.overviewPage}/${totalPages}</span>
            <button ${uiState.overviewPage >= totalPages ? 'disabled' : ''} onclick="uiState.overviewPage++; renderCurrentPage();" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  `;

  animateCountUp('kpiOrdersVal', kpis.totalOrders, v => `${v} orders`);
  animateCountUp('kpiHoursVal', kpis.hours, v => `${v} hours`);
  animateCountUp('kpiFundsVal', kpis.earned, v => formatCompactCurrency(v));
  renderDonutChart('overviewDonutChart', areaStats, true);
}

function renderDonutChart(canvasId, areaStats, crossFilter) {
  const vis = areaStats.filter(a => !uiState.hiddenDonutAreas.has(a.name));
  safeCreateChart(canvasId, {
    type: 'doughnut',
    data: {
      labels: vis.length ? vis.map(v => v.name) : ['Hidden'],
      datasets: [{ data: vis.length ? vis.map(v => Math.max(v.pct, 1)) : [100], backgroundColor: vis.length ? vis.map(v => v.color) : ['#E2E8F0'], borderWidth: 0, borderRadius: 18, spacing: 8, hoverOffset: 7 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '64%',
      plugins: {
        legend: { display: false },
        tooltip: { backgroundColor: '#0F172A', padding: 10, cornerRadius: 10, callbacks: { label: c => vis[c.dataIndex] ? ` ${vis[c.dataIndex].pct}% (${vis[c.dataIndex].count} orders)` : ' 0%' } }
      },
      onClick: (_, els) => {
        if (!crossFilter || !els.length || !vis.length) return;
        const picked = vis[els[0].index].name;
        uiState.overviewArea = uiState.overviewArea === picked ? 'all' : picked;
        uiState.overviewPage = 1;
        renderCurrentPage();
        showToast(uiState.overviewArea === 'all' ? 'Filter zona dibersihkan' : `Tabel difilter ke ${picked}`, 'info');
      }
    }
  });
}

function resetOverviewFilters() { uiState.overviewSearch = ''; uiState.overviewStatus = 'all'; uiState.overviewArea = 'all'; uiState.overviewPage = 1; renderCurrentPage(); }
function toggleOverviewSort(k) { uiState.overviewSort = uiState.overviewSort.key === k ? { key: k, dir: uiState.overviewSort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' }; renderCurrentPage(); }
function toggleDonutLegend(n) { uiState.hiddenDonutAreas.has(n) ? uiState.hiddenDonutAreas.delete(n) : uiState.hiddenDonutAreas.add(n); renderCurrentPage(); }

/* ================== PAGE 2: ORDERS (TABLE + KANBAN DRAG & DROP) ================== */
function renderOrdersPage(container) {
  const filtered = sortArray(appState.orders.filter(o => {
    const q = uiState.ordersSearch.trim().toLowerCase();
    return (!q || o.orderNumber.toLowerCase().includes(q) || o.customer.toLowerCase().includes(q) || o.address.toLowerCase().includes(q))
      && (uiState.ordersStatus === 'all' || o.status === uiState.ordersStatus)
      && (uiState.ordersArea === 'all' || o.area === uiState.ordersArea);
  }), uiState.ordersSort);

  const completedCount = appState.orders.filter(o => o.status === 'Completed').length;
  const pendingCount = appState.orders.filter(o => o.status === 'Pending').length;
  const failedCount = appState.orders.filter(o => o.status === 'Failed').length;
  const revenueTotal = appState.orders.filter(o => o.status === 'Completed').reduce((s, o) => s + Number(o.amount || 0), 0);

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / uiState.ordersPageSize));
  if (uiState.ordersPage > totalPages) uiState.ordersPage = totalPages;
  const startIdx = (uiState.ordersPage - 1) * uiState.ordersPageSize;
  const pageRows = filtered.slice(startIdx, startIdx + uiState.ordersPageSize);
  const allSelected = pageRows.length > 0 && pageRows.every(r => uiState.ordersSelected.has(r.id));

  container.innerHTML = `
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5 animate-stagger">
      <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-4 shadow-card border border-slate-100 dark:border-slate-700/70"><p class="text-xs text-slate-400">Total Orders</p><p class="mt-1 font-display font-bold text-2xl">${appState.orders.length}</p></div>
      <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-4 shadow-card border border-slate-100 dark:border-slate-700/70"><p class="text-xs text-slate-400">Completed</p><p class="mt-1 font-display font-bold text-2xl text-emerald-600">${completedCount}</p></div>
      <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-4 shadow-card border border-slate-100 dark:border-slate-700/70"><p class="text-xs text-slate-400">Pending / Failed</p><p class="mt-1 font-display font-bold text-2xl text-amber-500">${pendingCount} <span class="text-sm text-rose-500">/ ${failedCount}</span></p></div>
      <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-4 shadow-card border border-slate-100 dark:border-slate-700/70"><p class="text-xs text-slate-400">Verified Revenue</p><p class="mt-1 font-display font-bold text-2xl text-brand-600">${formatCurrency(revenueTotal)}</p></div>
    </div>

    <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-1">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div class="flex flex-wrap items-center gap-2.5 flex-1">
          <input type="text" value="${escapeHtml(uiState.ordersSearch)}" oninput="uiState.ordersSearch=this.value; uiState.ordersPage=1; renderCurrentPage();" placeholder="Cari order #, nama, alamat..." class="flex-1 min-w-[190px] max-w-xs px-3.5 py-2 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
          <select onchange="uiState.ordersArea=this.value; uiState.ordersPage=1; renderCurrentPage();" class="px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">
            <option value="all">Semua Zona</option>
            <option value="Central area" ${uiState.ordersArea === 'Central area' ? 'selected' : ''}>Central area</option>
            <option value="South - Western area" ${uiState.ordersArea === 'South - Western area' ? 'selected' : ''}>South - Western area</option>
            <option value="Eastern area" ${uiState.ordersArea === 'Eastern area' ? 'selected' : ''}>Eastern area</option>
          </select>
        </div>
        <div class="flex items-center gap-2">
          <div class="inline-flex rounded-xl bg-slate-100 dark:bg-obsidian-900 p-1">
            <button onclick="uiState.ordersViewMode='table'; renderCurrentPage();" class="px-3 py-1.5 rounded-lg text-xs font-semibold ${uiState.ordersViewMode === 'table' ? 'bg-white dark:bg-obsidian-800 text-brand-600 shadow-sm' : 'text-slate-500'}">Table</button>
            <button onclick="uiState.ordersViewMode='kanban'; renderCurrentPage();" class="px-3 py-1.5 rounded-lg text-xs font-semibold ${uiState.ordersViewMode === 'kanban' ? 'bg-white dark:bg-obsidian-800 text-brand-600 shadow-sm' : 'text-slate-500'}">Kanban</button>
          </div>
          <button onclick="openOrderModal()" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"><i data-lucide="plus" class="w-4 h-4"></i> New Order</button>
        </div>
      </div>

      ${uiState.ordersViewMode === 'kanban' ? `
        <p class="text-xs text-slate-400 mb-4">Seret kartu pesanan antar kolom status untuk memperbarui status & grafik secara real-time.</p>
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          ${['Pending', 'Completed', 'Failed'].map(st => {
            const colOrders = filtered.filter(o => o.status === st);
            const headColor = st === 'Completed' ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15' : st === 'Failed' ? 'text-rose-600 bg-rose-50 dark:bg-rose-500/15' : 'text-amber-600 bg-amber-50 dark:bg-amber-500/15';
            return `
              <div class="kanban-col rounded-2xl bg-slate-50 dark:bg-obsidian-900/70 p-3.5 border border-slate-100 dark:border-slate-700/70 min-h-[340px]" ondragover="onKanbanDragOver(event)" ondragleave="event.currentTarget.classList.remove('drag-over')" ondrop="onKanbanDrop(event, '${st}')">
                <div class="flex items-center justify-between mb-3">
                  <span class="px-2.5 py-1 rounded-lg text-xs font-bold ${headColor}">${st}</span>
                  <span class="text-xs font-bold text-slate-400">${colOrders.length}</span>
                </div>
                <div class="space-y-2.5">
                  ${colOrders.map(o => `
                    <div draggable="true" ondragstart="onKanbanDragStart(event, '${escapeHtml(o.id)}')" onclick="openOrderDetailDrawer('${escapeHtml(o.id)}')" class="p-3.5 rounded-xl bg-white dark:bg-obsidian-800 border border-slate-200/70 dark:border-slate-700 shadow-sm hover:border-brand-400 cursor-grab active:cursor-grabbing transition">
                      <div class="flex items-center justify-between mb-2">
                        <span class="font-bold text-xs text-brand-600 dark:text-brand-400">${escapeHtml(o.orderNumber)}</span>
                        <span class="font-bold text-xs ${getAmountColorClass(o.status)}">${formatCurrency(o.amount)}</span>
                      </div>
                      <div class="flex items-center gap-2 mb-2">
                        <img src="${escapeHtml(o.avatar || AVATAR_FALLBACK)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-6 h-6 rounded-full object-cover" />
                        <span class="text-xs font-semibold truncate">${escapeHtml(o.customer)}</span>
                      </div>
                      <p class="text-[11px] text-slate-400 truncate">${escapeHtml(o.area)} • ${escapeHtml(o.items)}</p>
                    </div>
                  `).join('') || `<p class="text-center text-xs text-slate-400 py-8">Tarik kartu ke sini</p>`}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        ${uiState.ordersSelected.size > 0 ? `
          <div class="mb-4 px-4 py-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 flex flex-wrap justify-between gap-2 text-xs">
            <span class="font-semibold text-brand-700 dark:text-brand-300">${uiState.ordersSelected.size} dipilih</span>
            <div class="flex gap-2">
              <button onclick="bulkUpdateOrderStatus('orders', 'Completed')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white">Set Completed</button>
              <button onclick="bulkDeleteOrders('orders')" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white">Hapus Masal</button>
            </div>
          </div>
        ` : ''}
        <div class="overflow-x-auto">
          <table class="w-full min-w-[740px] text-left border-collapse text-[13px]">
            <thead>
              <tr class="text-xs font-semibold text-slate-500 border-b border-slate-100 dark:border-slate-700">
                <th class="py-3 px-2 w-8"><input aria-label="Pilih semua pesanan di halaman ini" type="checkbox" ${allSelected ? 'checked' : ''} onchange="toggleSelectAllOrders('orders', this.checked)" class="custom-cb" /></th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOrdersPageSort('orderNumber')">Order # ${sortIconHtml(uiState.ordersSort, 'orderNumber')}</th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOrdersPageSort('customer')">Customer ${sortIconHtml(uiState.ordersSort, 'customer')}</th>
                <th class="py-3 px-2">Zone</th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOrdersPageSort('status')">Status ${sortIconHtml(uiState.ordersSort, 'status')}</th>
                <th class="py-3 px-2 cursor-pointer" onclick="toggleOrdersPageSort('amount')">Amount ${sortIconHtml(uiState.ordersSort, 'amount')}</th>
                <th class="py-3 px-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-700/50">
              ${pageRows.map(o => `
                <tr onclick="openOrderDetailDrawer('${escapeHtml(o.id)}')" class="cursor-pointer hover:bg-brand-50/40 dark:hover:bg-slate-700/35">
                  <td class="py-3 px-2" onclick="event.stopPropagation()"><input aria-label="Pilih pesanan ${escapeHtml(o.id)}" type="checkbox" ${uiState.ordersSelected.has(o.id) ? 'checked' : ''} onchange="toggleSelectOrder('orders', '${escapeHtml(o.id)}', this.checked)" class="custom-cb" /></td>
                  <td class="py-3 px-2 font-semibold">${escapeHtml(o.orderNumber)}</td>
                  <td class="py-3 px-2"><div class="flex items-center gap-2"><img src="${escapeHtml(o.avatar || AVATAR_FALLBACK)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-7 h-7 rounded-full object-cover" /><span>${escapeHtml(o.customer)}</span></div></td>
                  <td class="py-3 px-2 text-slate-500 text-xs">${escapeHtml(o.area)}</td>
                  <td class="py-3 px-2">${renderStatusBadge(o.status, o.id)}</td>
                  <td class="py-3 px-2 font-bold ${getAmountColorClass(o.status)}">${formatCurrency(o.amount)}</td>
                  <td class="py-3 px-2 text-right" onclick="event.stopPropagation()">
                    <button aria-label="Detail pesanan ${escapeHtml(o.id)}" onclick="openOrderDetailDrawer('${escapeHtml(o.id)}')" class="p-1.5 text-slate-400 hover:text-brand-600"><i data-lucide="eye" class="w-4 h-4"></i></button>
                    <button aria-label="Edit pesanan ${escapeHtml(o.id)}" onclick="openOrderModal('${escapeHtml(o.id)}')" class="p-1.5 text-slate-400 hover:text-amber-600"><i data-lucide="pencil" class="w-4 h-4"></i></button>
                    <button aria-label="Hapus pesanan ${escapeHtml(o.id)}" onclick="confirmDeleteOrder('${escapeHtml(o.id)}')" class="p-1.5 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
                  </td>
                </tr>
              `).join('') || `<tr><td colspan="7" class="py-10 text-center text-slate-400">Data order kosong</td></tr>`}
            </tbody>
          </table>
        </div>
        <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/60 flex justify-between items-center text-xs text-slate-500">
          <span>Menampilkan ${totalItems ? startIdx + 1 : 0}–${Math.min(startIdx + uiState.ordersPageSize, totalItems)} dari ${totalItems}</span>
          <div class="flex items-center gap-2">
            <button ${uiState.ordersPage <= 1 ? 'disabled' : ''} onclick="uiState.ordersPage--; renderCurrentPage();" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Prev</button>
            <span>${uiState.ordersPage}/${totalPages}</span>
            <button ${uiState.ordersPage >= totalPages ? 'disabled' : ''} onclick="uiState.ordersPage++; renderCurrentPage();" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40">Next</button>
          </div>
        </div>
      `}
    </div>
  `;
}

function onKanbanDragStart(e, id) { draggedOrderId = id; e.dataTransfer.effectAllowed = 'move'; }
function onKanbanDragOver(e) { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }
function onKanbanDrop(e, newStatus) {
  e.preventDefault();
  e.currentTarget.classList.remove('drag-over');
  if (!draggedOrderId) return;
  const o = appState.orders.find(x => x.id === draggedOrderId);
  draggedOrderId = null;
  if (!o || o.status === newStatus) return;
  o.status = newStatus;
  saveState();
  renderCurrentPage();
  showToast(`${o.orderNumber} dipindah ke ${newStatus}`);
}

function toggleOrdersPageSort(k) { uiState.ordersSort = uiState.ordersSort.key === k ? { key: k, dir: uiState.ordersSort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' }; renderCurrentPage(); }

/* ================== ORDER CRUD & TIMELINE DRAWER ================== */
function cycleOrderStatus(id) {
  const o = appState.orders.find(x => x.id === id);
  if (!o) return;
  o.status = { Pending: 'Completed', Completed: 'Failed', Failed: 'Pending' }[o.status] || 'Completed';
  saveState(); renderCurrentPage(); showToast(`Status ${o.orderNumber} → ${o.status}`);
}
function toggleSelectOrder(scope, id, checked) { const s = scope === 'overview' ? uiState.overviewSelected : uiState.ordersSelected; checked ? s.add(id) : s.delete(id); renderCurrentPage(); }
function toggleSelectAllOrders(scope, checked) {
  const s = scope === 'overview' ? uiState.overviewSelected : uiState.ordersSelected;
  const src = scope === 'overview' ? computeFilteredOrdersByRange(uiState.dateRange) : appState.orders;
  s.clear(); if (checked) src.forEach(o => s.add(o.id)); renderCurrentPage();
}
function bulkUpdateOrderStatus(scope, status) {
  const s = scope === 'overview' ? uiState.overviewSelected : uiState.ordersSelected;
  appState.orders.forEach(o => { if (s.has(o.id)) o.status = status; });
  const n = s.size; s.clear(); saveState(); renderCurrentPage(); showToast(`${n} order diubah ke ${status}`);
}
function bulkDeleteOrders(scope) {
  const s = scope === 'overview' ? uiState.overviewSelected : uiState.ordersSelected;
  openConfirmModal('Hapus Pesanan Terpilih?', `${s.size} pesanan akan dihapus.`, () => {
    lastDeletedSnapshot = cloneDeep(appState.orders);
    appState.orders = appState.orders.filter(o => !s.has(o.id));
    s.clear(); saveState(); renderCurrentPage(); showToast('Pesanan terpilih dihapus', 'success', true);
  });
}

function openOrderModal(editId = null) {
  const o = editId ? appState.orders.find(x => x.id === editId) : null;
  const nextNum = `#${12345680 + appState.orders.length}`;
  const av = o ? o.avatar : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=120&q=80';
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
      <h3 class="font-display font-bold text-base">${o ? 'Edit ' + escapeHtml(o.orderNumber) : 'New Delivery Order'}</h3>
      <button aria-label="Tutup dialog" onclick="closeModal()" class="p-1 text-slate-400 hover:text-slate-600"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <form onsubmit="saveOrderForm(event, '${o ? escapeHtml(o.id) : ''}')" class="p-6 space-y-3.5 text-xs">
      <div class="flex items-center gap-3">
        <img id="orderAvPrev" src="${escapeHtml(av)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-11 h-11 rounded-full object-cover" />
        <input id="fOrderAvatar" type="url" value="${escapeHtml(av)}" oninput="document.getElementById('orderAvPrev').src=this.value || AVATAR_FALLBACK" placeholder="Avatar URL" class="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="font-semibold block mb-1">Order # *</label><input id="fOrderNumber" required value="${escapeHtml(o ? o.orderNumber : nextNum)}" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
        <div><label class="font-semibold block mb-1">Customer *</label><input id="fOrderCustomer" required value="${escapeHtml(o ? o.customer : '')}" placeholder="Nama pelanggan" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div><label class="font-semibold block mb-1">Zone</label><select id="fOrderArea" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option value="Central area" ${o?.area === 'Central area' ? 'selected' : ''}>Central area</option><option value="South - Western area" ${o?.area === 'South - Western area' ? 'selected' : ''}>South - Western area</option><option value="Eastern area" ${o?.area === 'Eastern area' ? 'selected' : ''}>Eastern area</option></select></div>
        <div><label class="font-semibold block mb-1">Status</label><select id="fOrderStatus" class="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option value="Completed" ${o?.status === 'Completed' ? 'selected' : ''}>Completed</option><option value="Pending" ${!o || o?.status === 'Pending' ? 'selected' : ''}>Pending</option><option value="Failed" ${o?.status === 'Failed' ? 'selected' : ''}>Failed</option></select></div>
        <div><label class="font-semibold block mb-1">Amount ($) *</label><input id="fOrderAmount" type="number" step="0.01" min="0.5" required value="${o ? o.amount : 24.5}" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
      </div>
      <div><label class="font-semibold block mb-1">Drop-off Address *</label><input id="fOrderAddress" required value="${escapeHtml(o ? o.address : '')}" placeholder="Alamat tujuan" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
      <div><label class="font-semibold block mb-1">Items</label><input id="fOrderItems" value="${escapeHtml(o ? o.items : '1x Express Combo')}" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
      <div class="pt-2 flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold">Batal</button>
        <button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">${o ? 'Simpan' : 'Tambah Order'}</button>
      </div>
    </form>
  `);
}

function saveOrderForm(e, editId) {
  e.preventDefault();
  const num = document.getElementById('fOrderNumber').value.trim();
  const data = {
    orderNumber: num.startsWith('#') ? num : '#' + num,
    customer: document.getElementById('fOrderCustomer').value.trim(),
    area: document.getElementById('fOrderArea').value,
    status: document.getElementById('fOrderStatus').value,
    amount: parseFloat(document.getElementById('fOrderAmount').value) || 10,
    address: document.getElementById('fOrderAddress').value.trim(),
    items: document.getElementById('fOrderItems').value.trim() || '1x Express Parcel',
    avatar: document.getElementById('fOrderAvatar').value.trim() || AVATAR_FALLBACK
  };
  if (editId) {
    const i = appState.orders.findIndex(x => x.id === editId);
    if (i !== -1) appState.orders[i] = { ...appState.orders[i], ...data };
    showToast(`Order ${data.orderNumber} diperbarui`);
  } else {
    const now = new Date();
    appState.orders.unshift({
      id: 'ORD-' + Date.now(), ...data, range: '7d', note: 'Pesanan baru dibuat.',
      dateDisplay: `${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()} at ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`,
      dateIso: now.toISOString().slice(0, 16)
    });
    showToast(`Order ${data.orderNumber} ditambahkan`);
  }
  saveState(); closeModal(); renderCurrentPage();
}

function confirmDeleteOrder(id) {
  const o = appState.orders.find(x => x.id === id);
  if (!o) return;
  openConfirmModal(`Hapus ${o.orderNumber}?`, `Pesanan milik ${o.customer} akan dihapus. Anda masih bisa mengembalikannya via Undo.`, () => {
    lastDeletedSnapshot = cloneDeep(appState.orders);
    appState.orders = appState.orders.filter(x => x.id !== id);
    uiState.overviewSelected.delete(id); uiState.ordersSelected.delete(id);
    saveState(); closeDrawer(); renderCurrentPage();
    showToast(`Order ${o.orderNumber} dihapus`, 'success', true);
  });
}

function openOrderDetailDrawer(id) {
  const o = appState.orders.find(x => x.id === id);
  if (!o) return;
  const steps = [
    { label: 'Order Dispatched', done: true },
    { label: 'Picked Up from Merchant', done: true },
    { label: o.status === 'Failed' ? 'Delivery Attempt Failed' : 'Delivered to Customer', done: o.status !== 'Pending', fail: o.status === 'Failed' }
  ];
  openDrawer(`
    <div class="px-6 py-5 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
      <div><p class="text-[11px] font-bold uppercase text-brand-600">Order Tracking</p><h3 class="font-display font-bold text-lg">${escapeHtml(o.orderNumber)}</h3></div>
      <button aria-label="Tutup detail pesanan" onclick="closeDrawer()" class="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <div class="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
      <div class="flex items-center gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-obsidian-900">
        <img src="${escapeHtml(o.avatar || AVATAR_FALLBACK)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-12 h-12 rounded-full object-cover" />
        <div class="min-w-0"><p class="font-bold text-sm truncate">${escapeHtml(o.customer)}</p><p class="text-slate-400">${escapeHtml(o.area)}</p></div>
        <div class="ml-auto">${renderStatusBadge(o.status, o.id)}</div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-obsidian-900"><p class="text-slate-400">Amount</p><p class="font-display font-bold text-lg text-brand-600 mt-0.5">${formatCurrency(o.amount)}</p></div>
        <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-obsidian-900"><p class="text-slate-400">Timestamp</p><p class="font-semibold mt-1">${escapeHtml(o.dateDisplay)}</p></div>
      </div>

      <!-- Tracking Timeline -->
      <div class="p-4 rounded-xl border border-slate-100 dark:border-slate-700">
        <p class="font-bold mb-3">Delivery Timeline</p>
        <div class="space-y-3">
          ${steps.map(st => `
            <div class="flex items-center gap-3">
              <span class="w-5 h-5 rounded-full flex items-center justify-center ${st.fail ? 'bg-rose-500 text-white' : st.done ? 'bg-brand-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-400'}">
                <i data-lucide="${st.fail ? 'x' : 'check'}" class="w-3 h-3"></i>
              </span>
              <span class="${st.done ? 'font-semibold' : 'text-slate-400'}">${st.label}</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="p-4 rounded-xl border border-slate-100 dark:border-slate-700 space-y-1.5">
        <p class="text-slate-400">Address & Manifest</p>
        <p class="font-semibold">${escapeHtml(o.address)}</p>
        <p class="text-slate-500">${escapeHtml(o.items)}</p>
      </div>

      <div>
        <label class="block font-bold mb-1.5">Courier Note (Auto-Save)</label>
        <textarea id="drawerNoteInput" rows="2" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">${escapeHtml(o.note || '')}</textarea>
        <button onclick="saveOrderNote('${escapeHtml(o.id)}')" class="mt-2 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-brand-600 text-white font-semibold">Simpan Catatan</button>
      </div>
    </div>
    <div class="p-4 border-t border-slate-100 dark:border-slate-700 flex gap-2">
      <button onclick="printSingleReceipt('${escapeHtml(o.id)}')" class="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"><i data-lucide="printer" class="w-3.5 h-3.5"></i> Struk</button>
      <button onclick="closeDrawer(); openOrderModal('${escapeHtml(o.id)}')" class="flex-1 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold">Edit Order</button>
      <button onclick="confirmDeleteOrder('${escapeHtml(o.id)}')" class="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 text-xs font-semibold">Hapus</button>
    </div>
  `);
}

function saveOrderNote(id) {
  const o = appState.orders.find(x => x.id === id);
  const inp = document.getElementById('drawerNoteInput');
  if (o && inp) { o.note = inp.value.trim(); saveState(); showToast('Catatan kurir disimpan'); }
}

function printSingleReceipt(id) {
  const o = appState.orders.find(x => x.id === id);
  if (!o) return;
  const w = window.open('', '_blank', 'width=420,height=560');
  if (!w) { showToast('Izinkan popup browser untuk mencetak struk', 'warning'); return; }
  w.document.write(`<html><head><title>Receipt ${escapeHtml(o.orderNumber)}</title><style>body{font-family:sans-serif;padding:24px;color:#0f172a}h2{color:#4f46e5;margin:0}hr{border:0;border-top:1px dashed #cbd5e1;margin:14px 0}</style></head><body><h2>HEROES Express Receipt</h2><p>${escapeHtml(o.orderNumber)} • ${escapeHtml(o.dateDisplay)}</p><hr/><p><b>Customer:</b> ${escapeHtml(o.customer)}<br/><b>Zone:</b> ${escapeHtml(o.area)}<br/><b>Address:</b> ${escapeHtml(o.address)}<br/><b>Items:</b> ${escapeHtml(o.items)}</p><hr/><h3>Total: ${formatCurrency(o.amount)} (${escapeHtml(o.status)})</h3><p style="font-size:12px;color:#64748b">Courier: ${escapeHtml(appState.profile.firstName)} ${escapeHtml(appState.profile.lastName)}</p><script>window.print();<\/script></body></html>`);
  w.document.close();
}

/* ================== PAGE 3: MESSAGES (LIVE AUTO-REPLY) ================== */
function renderMessagesPage(container) {
  const msgs = appState.messages.filter(m => m.sender.toLowerCase().includes(uiState.messagesSearch.toLowerCase()));
  const active = appState.messages.find(m => m.id === uiState.activeMessageId) || appState.messages[0] || null;
  if (active) uiState.activeMessageId = active.id;

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 h-[calc(100vh-132px)] min-h-[500px] animate-stagger">
      <div class="lg:col-span-4 bg-white dark:bg-obsidian-800 rounded-2xl border border-slate-100 dark:border-slate-700/70 shadow-card flex flex-col overflow-hidden">
        <div class="p-4 border-b border-slate-100 dark:border-slate-700/70 space-y-2.5">
          <div class="flex justify-between items-center">
            <h2 class="font-display font-bold text-base">Inbox (${appState.messages.length})</h2>
            <button onclick="openNewMessageModal()" class="px-2.5 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold">+ New</button>
          </div>
          <input type="text" value="${escapeHtml(uiState.messagesSearch)}" oninput="uiState.messagesSearch=this.value; renderCurrentPage();" placeholder="Cari percakapan..." class="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        </div>
        <div class="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/60">
          ${msgs.map(m => `
            <div onclick="selectConversation('${escapeHtml(m.id)}')" class="p-4 flex items-start gap-3 cursor-pointer ${active?.id === m.id ? 'bg-brand-50/70 dark:bg-brand-900/25 border-l-4 border-brand-600' : 'hover:bg-slate-50 dark:hover:bg-slate-700/30'}">
              <img src="${escapeHtml(m.avatar || AVATAR_FALLBACK)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-10 h-10 rounded-full object-cover shrink-0" />
              <div class="min-w-0 flex-1">
                <div class="flex justify-between"><p class="text-xs font-bold truncate">${escapeHtml(m.sender)}</p><span class="text-[10px] text-slate-400">${escapeHtml(m.lastTime)}</span></div>
                <p class="text-[11px] text-brand-600 truncate">${escapeHtml(m.role)}</p>
                <p class="text-xs text-slate-400 truncate mt-0.5">${escapeHtml(m.thread[m.thread.length - 1]?.text || '')}</p>
              </div>
              ${m.unread ? '<span class="w-2.5 h-2.5 rounded-full bg-accent-500 mt-1"></span>' : ''}
            </div>
          `).join('')}
        </div>
      </div>

      <div class="lg:col-span-8 bg-white dark:bg-obsidian-800 rounded-2xl border border-slate-100 dark:border-slate-700/70 shadow-card flex flex-col overflow-hidden">
        ${!active ? `<div class="flex-1 flex items-center justify-center text-xs text-slate-400">Pilih percakapan</div>` : `
          <div class="px-5 py-4 border-b border-slate-100 dark:border-slate-700/70 flex justify-between items-center">
            <div class="flex items-center gap-3">
              <img src="${escapeHtml(active.avatar || AVATAR_FALLBACK)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-10 h-10 rounded-full object-cover" />
              <div><h3 class="text-sm font-bold">${escapeHtml(active.sender)}</h3><p class="text-xs text-slate-400">${escapeHtml(active.role)} • ${uiState.typingConvId === active.id ? '<span class="text-brand-600 font-semibold">sedang mengetik...</span>' : escapeHtml(active.status)}</p></div>
            </div>
            <button onclick="deleteConversation('${escapeHtml(active.id)}')" class="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </div>
          <div id="chatThreadBox" class="flex-1 overflow-y-auto p-5 space-y-3 bg-slate-50/50 dark:bg-obsidian-900/40">
            ${active.thread.map(msg => `
              <div class="flex ${msg.from === 'me' ? 'justify-end' : 'justify-start'}">
                <div class="max-w-[78%] rounded-2xl px-4 py-2.5 text-[13px] ${msg.from === 'me' ? 'bg-brand-600 text-white rounded-br-sm' : 'bg-white dark:bg-obsidian-800 border border-slate-100 dark:border-slate-700 rounded-bl-sm'}">
                  <p>${escapeHtml(msg.text)}</p>
                  <p class="text-[10px] mt-1 ${msg.from === 'me' ? 'text-brand-200 text-right' : 'text-slate-400'}">${escapeHtml(msg.time)}</p>
                </div>
              </div>
            `).join('')}
          </div>
          <form onsubmit="sendChatMessage(event, '${escapeHtml(active.id)}')" class="p-4 border-t border-slate-100 dark:border-slate-700/70 flex gap-2.5">
            <input id="chatMessageInput" type="text" placeholder="Ketik pesan (balasan otomatis aktif)..." class="flex-1 px-4 py-2.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
            <button type="submit" class="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold">Kirim</button>
          </form>
        `}
      </div>
    </div>
  `;
  const tb = document.getElementById('chatThreadBox');
  if (tb) tb.scrollTop = tb.scrollHeight;
}

function selectConversation(id) { uiState.activeMessageId = id; const m = appState.messages.find(x => x.id === id); if (m && m.unread) { m.unread = false; saveState(); } renderCurrentPage(); }
function sendChatMessage(e, convId) {
  e.preventDefault();
  const inp = document.getElementById('chatMessageInput');
  const text = inp ? inp.value.trim() : '';
  if (!text) return;
  const conv = appState.messages.find(x => x.id === convId);
  if (!conv) return;
  const nowTime = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  conv.thread.push({ from: 'me', text, time: nowTime });
  conv.lastTime = nowTime;
  uiState.typingConvId = convId;
  saveState(); renderCurrentPage();

  setTimeout(() => {
    const c = appState.messages.find(x => x.id === convId);
    if (!c) return;
    const replies = ['Siap, terima kasih infonya Mike!', 'Diterima dengan baik, hati-hati di jalan ya.', 'Noted! Tim dispatch sudah mencatat update Anda.'];
    const rt = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    c.thread.push({ from: 'them', text: replies[Math.floor(Math.random() * replies.length)], time: rt });
    c.lastTime = rt;
    uiState.typingConvId = null;
    saveState();
    if (uiState.currentPage === 'messages') renderCurrentPage();
  }, 1100);
}

function deleteConversation(id) {
  openConfirmModal('Hapus Percakapan?', 'Riwayat pesan ini akan dihapus permanen.', () => {
    appState.messages = appState.messages.filter(x => x.id !== id);
    uiState.activeMessageId = appState.messages[0]?.id || null;
    saveState(); renderCurrentPage(); showToast('Percakapan dihapus');
  });
}

function openNewMessageModal() {
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">New Conversation</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <form onsubmit="createConversation(event)" class="p-6 space-y-3 text-xs">
      <input id="fMsgSender" required placeholder="Nama penerima *" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      <input id="fMsgRole" placeholder="Peran / Order Ref" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      <textarea id="fMsgBody" rows="3" required placeholder="Pesan awal *" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"></textarea>
      <div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">Batal</button><button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">Kirim</button></div>
    </form>
  `);
}

function createConversation(e) {
  e.preventDefault();
  const id = 'MSG-' + Date.now();
  const t = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  appState.messages.unshift({
    id, sender: document.getElementById('fMsgSender').value.trim(),
    role: document.getElementById('fMsgRole').value.trim() || 'HEROES Contact',
    avatar: 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=120&q=80',
    unread: false, status: 'Online', lastTime: t,
    thread: [{ from: 'me', text: document.getElementById('fMsgBody').value.trim(), time: t }]
  });
  uiState.activeMessageId = id; saveState(); closeModal(); renderCurrentPage(); showToast('Pesan baru terkirim');
}

/* ================== PAGE 4: STATISTICS + PAYOUTS & WALLET ================== */
function renderStatisticsPage(container) {
  const areaStats = computeAreaStats(appState.orders);
  const balance = computeWalletBalance();
  const totalWithdrawn = (appState.payouts || []).reduce((s, p) => s + Number(p.amount || 0), 0);

  container.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-5 animate-stagger">
      <div class="inline-flex rounded-xl bg-white dark:bg-obsidian-800 p-1 border border-slate-200/70 dark:border-slate-700 shadow-card">
        <button onclick="uiState.statsTab='analytics'; renderCurrentPage();" class="px-4 py-1.5 rounded-lg text-xs font-semibold ${uiState.statsTab === 'analytics' ? 'bg-brand-600 text-white' : 'text-slate-500'}">Analytics & Zones</button>
        <button onclick="uiState.statsTab='payouts'; renderCurrentPage();" class="px-4 py-1.5 rounded-lg text-xs font-semibold ${uiState.statsTab === 'payouts' ? 'bg-brand-600 text-white' : 'text-slate-500'}">Payouts & Wallet</button>
      </div>
      ${uiState.statsTab === 'analytics' ? `
        <div class="flex items-center gap-2">
          <div class="inline-flex rounded-xl bg-white dark:bg-obsidian-800 p-1 border border-slate-200/70 dark:border-slate-700">
            ${[['7d', '7H'], ['30d', '30H'], ['1y', '1Th']].map(([k, l]) => `<button onclick="uiState.statsRange='${k}'; renderCurrentPage();" class="px-3 py-1 rounded-lg text-xs font-semibold ${uiState.statsRange === k ? 'bg-brand-50 dark:bg-brand-900/40 text-brand-600' : 'text-slate-400'}">${l}</button>`).join('')}
          </div>
          <button onclick="openZoneModal()" class="px-3.5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold">+ Add Zone</button>
        </div>
      ` : `
        <button onclick="openWithdrawModal()" class="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-sm">+ Request Payout</button>
      `}
    </div>

    ${uiState.statsTab === 'payouts' ? `
      <div class="grid grid-cols-1 md:grid-cols-3 gap-5 mb-5 animate-stagger delay-1">
        <div class="rounded-2xl p-5 bg-gradient-to-br from-brand-600 to-brand-700 text-white shadow-soft">
          <p class="text-xs text-brand-100">Available Wallet Balance</p>
          <p class="font-display font-bold text-3xl mt-2">${formatCurrency(balance)}</p>
          <p class="text-[11px] text-brand-200 mt-2">Sinkron real-time dengan order Completed</p>
        </div>
        <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-5 shadow-card border border-slate-100 dark:border-slate-700/70">
          <p class="text-xs text-slate-400">Total Withdrawn</p>
          <p class="font-display font-bold text-3xl mt-2 text-emerald-600">${formatCurrency(totalWithdrawn)}</p>
          <p class="text-[11px] text-slate-400 mt-2">${appState.payouts.length} pencairan selesai</p>
        </div>
        <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-5 shadow-card border border-slate-100 dark:border-slate-700/70">
          <p class="text-xs text-slate-400">Referral Bonus Earned</p>
          <p class="font-display font-bold text-3xl mt-2 text-amber-500">${formatCurrency(appState.profile.referralsCompleted * 50)}</p>
          <p class="text-[11px] text-slate-400 mt-2">${appState.profile.referralsCompleted} kurir bergabung</p>
        </div>
      </div>

      <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-2">
        <h2 class="font-display font-bold text-base mb-4">Payout & Withdrawal History</h2>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[540px] text-left text-xs">
            <thead><tr class="text-slate-500 border-b border-slate-100 dark:border-slate-700"><th class="py-2.5 px-2">ID</th><th class="py-2.5 px-2">Destination</th><th class="py-2.5 px-2">Date</th><th class="py-2.5 px-2">Note</th><th class="py-2.5 px-2">Amount</th><th class="py-2.5 px-2 text-right">Action</th></tr></thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
              ${appState.payouts.map(p => `
                <tr>
                  <td class="py-3 px-2 font-mono font-semibold text-brand-600">${escapeHtml(p.id)}</td>
                  <td class="py-3 px-2 font-semibold">${escapeHtml(p.method)}</td>
                  <td class="py-3 px-2 text-slate-400">${escapeHtml(p.date)}</td>
                  <td class="py-3 px-2 text-slate-500">${escapeHtml(p.note)}</td>
                  <td class="py-3 px-2 font-bold text-emerald-600">${formatCurrency(p.amount)}</td>
                  <td class="py-3 px-2 text-right"><button onclick="deletePayout('${escapeHtml(p.id)}')" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button></td>
                </tr>
              `).join('') || `<tr><td colspan="6" class="py-8 text-center text-slate-400">Belum ada penarikan</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    ` : `
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-5 mb-5">
        <div class="xl:col-span-8 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-1">
          <h2 class="font-display font-bold text-base mb-3">Revenue & Delivery Trend</h2>
          <div class="h-[250px]"><canvas id="statsAreaChart"></canvas></div>
        </div>
        <div class="xl:col-span-4 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-2">
          <h2 class="font-display font-bold text-base mb-4">Zone Share</h2>
          <div class="relative mx-auto w-[190px] h-[190px]"><canvas id="statsDonutChart"></canvas><div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span class="text-[11px] text-slate-400">Orders</span><span class="font-display font-bold text-xl">${appState.orders.length}</span></div></div>
        </div>
      </div>

      <div class="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div class="xl:col-span-5 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70">
          <h2 class="font-display font-bold text-base mb-3">Status Breakdown by Zone</h2>
          <div class="h-[240px]"><canvas id="statsBarChart"></canvas></div>
        </div>
        <div class="xl:col-span-7 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70">
          <div class="flex justify-between items-center mb-4">
            <h2 class="font-display font-bold text-base">Delivery Zone Quotas</h2>
            <input type="text" value="${escapeHtml(uiState.zonesSearch)}" oninput="uiState.zonesSearch=this.value; renderCurrentPage();" placeholder="Cari zona..." class="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
          </div>
          <div class="overflow-x-auto">
            <table class="w-full min-w-[480px] text-left text-xs">
              <thead><tr class="text-slate-500 border-b border-slate-100 dark:border-slate-700"><th class="py-2.5 px-2">Zone</th><th class="py-2.5 px-2">Hub</th><th class="py-2.5 px-2">Target</th><th class="py-2.5 px-2">SLA</th><th class="py-2.5 px-2">Status</th><th class="py-2.5 px-2 text-right">Actions</th></tr></thead>
              <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
                ${appState.zones.filter(z => z.name.toLowerCase().includes(uiState.zonesSearch.toLowerCase())).map(z => `
                  <tr>
                    <td class="py-3 px-2 font-semibold">${escapeHtml(z.name)}</td>
                    <td class="py-3 px-2 text-slate-500">${escapeHtml(z.hub)}</td>
                    <td class="py-3 px-2 font-bold text-brand-600">${z.target}/mo</td>
                    <td class="py-3 px-2 text-slate-400">${escapeHtml(z.avgTime)}</td>
                    <td class="py-3 px-2"><span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${z.status === 'Active' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}">${escapeHtml(z.status)}</span></td>
                    <td class="py-3 px-2 text-right">
                      <button onclick="openZoneModal('${escapeHtml(z.id)}')" class="p-1 text-slate-400 hover:text-amber-600"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                      <button onclick="deleteZone('${escapeHtml(z.id)}')" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `}
  `;

  if (uiState.statsTab === 'analytics') {
    const tick = appState.darkMode ? '#94A3B8' : '#64748B';
    const grid = appState.darkMode ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.2)';
    const lbls = { '7d': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], '30d': ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'], '1y': ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'] };
    const boost = appState.orders.length * 4;
    const revs = { '7d': [180, 240, 210, 295, 340, 310, 360 + boost], '30d': [410, 520, 485, 610 + boost], '1y': [1200, 1450, 1380, 1690, 1840, 2120 + boost] };
    const dels = { '7d': [24, 31, 28, 39, 44, 41, 48 + appState.orders.length], '30d': [190, 225, 210, 242 + appState.orders.length], '1y': [620, 740, 710, 820, 880, 940 + appState.orders.length] };

    const ac = document.getElementById('statsAreaChart');
    if (ac) {
      const g = ac.getContext('2d').createLinearGradient(0, 0, 0, 250);
      g.addColorStop(0, 'rgba(79,70,229,0.28)'); g.addColorStop(1, 'rgba(79,70,229,0)');
      safeCreateChart('statsAreaChart', {
        type: 'line',
        data: {
          labels: lbls[uiState.statsRange],
          datasets: [
            { label: 'Earned ($)', data: revs[uiState.statsRange], borderColor: '#4F46E5', backgroundColor: g, fill: true, tension: 0.42, borderWidth: 2.5 },
            { label: 'Orders', data: dels[uiState.statsRange], borderColor: '#F59E0B', borderDash: [5, 5], tension: 0.42, borderWidth: 2.5 }
          ]
        },
        options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { labels: { color: tick, usePointStyle: true } } }, scales: { x: { grid: { display: false }, ticks: { color: tick } }, y: { grid: { color: grid }, ticks: { color: tick } } } }
      });
    }
    renderDonutChart('statsDonutChart', areaStats, false);
    const zn = ['Central area', 'South - Western area', 'Eastern area'];
    const cb = st => zn.map(z => appState.orders.filter(o => o.area === z && o.status === st).length);
    safeCreateChart('statsBarChart', {
      type: 'bar',
      data: { labels: ['Central', 'South-West', 'Eastern'], datasets: [{ label: 'Completed', data: cb('Completed'), backgroundColor: '#4F46E5', borderRadius: 6 }, { label: 'Pending', data: cb('Pending'), backgroundColor: '#F59E0B', borderRadius: 6 }, { label: 'Failed', data: cb('Failed'), backgroundColor: '#F43F5E', borderRadius: 6 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: tick, usePointStyle: true } } }, scales: { x: { stacked: true, grid: { display: false }, ticks: { color: tick } }, y: { stacked: true, beginAtZero: true, grid: { color: grid }, ticks: { stepSize: 1, color: tick } } } }
    });
  }
}

function openWithdrawModal() {
  const bal = computeWalletBalance();
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">Request Payout</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <form onsubmit="saveWithdrawForm(event)" class="p-6 space-y-3.5 text-xs">
      <p class="text-slate-500">Saldo tersedia: <strong class="text-brand-600">${formatCurrency(bal)}</strong></p>
      <div><label class="font-semibold block mb-1">Metode Pencairan *</label><select id="fPayMethod" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option>BCA •••• 4821</option><option>Mandiri •••• 9912</option><option>GoPay •••• 7890</option></select></div>
      <div><label class="font-semibold block mb-1">Nominal ($) *</label><input id="fPayAmount" type="number" step="0.5" min="10" max="${Math.max(10, bal)}" required value="${Math.min(100, Math.floor(bal))}" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
      <div><label class="font-semibold block mb-1">Catatan</label><input id="fPayNote" value="Instant courier withdrawal" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" /></div>
      <div class="pt-2 flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">Batal</button><button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">Tarik Dana</button></div>
    </form>
  `);
}

function saveWithdrawForm(e) {
  e.preventDefault();
  const amount = Number(document.getElementById('fPayAmount').value) || 0;
  if (amount <= 0 || amount > computeWalletBalance()) { showToast('Nominal melebihi saldo tersedia', 'error'); return; }
  appState.payouts.unshift({ id: 'PY-' + (203 + appState.payouts.length), method: document.getElementById('fPayMethod').value, amount, date: new Date().toISOString().slice(0, 10), status: 'Settled', note: document.getElementById('fPayNote').value.trim() });
  saveState(); closeModal(); renderCurrentPage(); showToast(`Pencairan ${formatCurrency(amount)} diproses!`);
}

function deletePayout(id) {
  openConfirmModal('Hapus Riwayat Pencairan?', 'Saldo akan disesuaikan kembali.', () => {
    appState.payouts = appState.payouts.filter(p => p.id !== id);
    saveState(); renderCurrentPage(); showToast('Riwayat dihapus');
  });
}

function openZoneModal(editId = null) {
  const z = editId ? appState.zones.find(x => x.id === editId) : null;
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">${z ? 'Edit Zone' : 'Add Zone'}</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <form onsubmit="saveZoneForm(event, '${z ? escapeHtml(z.id) : ''}')" class="p-6 space-y-3 text-xs">
      <input id="fZoneName" required value="${escapeHtml(z ? z.name : '')}" placeholder="Nama Zona *" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      <div class="grid grid-cols-2 gap-3">
        <input id="fZoneHub" required value="${escapeHtml(z ? z.hub : '')}" placeholder="Hub Station *" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        <input id="fZoneTarget" type="number" min="10" required value="${z ? z.target : 250}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <input id="fZoneTime" value="${escapeHtml(z ? z.avgTime : '20 mins')}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        <select id="fZoneStatus" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option value="Active" ${z?.status === 'Active' ? 'selected' : ''}>Active</option><option value="Surge" ${z?.status === 'Surge' ? 'selected' : ''}>Surge</option></select>
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">Batal</button><button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">Simpan</button></div>
    </form>
  `);
}

function saveZoneForm(e, editId) {
  e.preventDefault();
  const d = { name: document.getElementById('fZoneName').value.trim(), hub: document.getElementById('fZoneHub').value.trim(), target: Number(document.getElementById('fZoneTarget').value) || 100, avgTime: document.getElementById('fZoneTime').value.trim(), status: document.getElementById('fZoneStatus').value };
  if (editId) { const i = appState.zones.findIndex(z => z.id === editId); if (i !== -1) appState.zones[i] = { ...appState.zones[i], ...d }; }
  else appState.zones.push({ id: 'ZN-' + Date.now(), ...d });
  saveState(); closeModal(); renderCurrentPage(); showToast('Zona disimpan');
}
function deleteZone(id) { openConfirmModal('Hapus Zona?', 'Target zona akan dihapus.', () => { appState.zones = appState.zones.filter(z => z.id !== id); saveState(); renderCurrentPage(); showToast('Zona dihapus'); }); }

/* ================== PAGE 5: PROFILE & FLEET CRUD ================== */
function renderProfilePage(container) {
  const p = appState.profile;
  const vehicles = appState.vehicles.filter(v => v.model.toLowerCase().includes(uiState.vehiclesSearch.toLowerCase()) || v.plate.toLowerCase().includes(uiState.vehiclesSearch.toLowerCase()));
  container.innerHTML = `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div class="xl:col-span-5 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger">
        <div class="flex items-center gap-4 pb-4 border-b border-slate-100 dark:border-slate-700">
          <img id="profilePreviewImg" src="${escapeHtml(p.avatar)}" onerror="this.onerror=null;this.src=AVATAR_FALLBACK;" class="w-16 h-16 rounded-2xl object-cover" />
          <div><h2 class="font-display font-bold text-lg">${escapeHtml(p.firstName)} ${escapeHtml(p.lastName)}</h2><p class="text-xs text-brand-600 font-medium">${escapeHtml(p.role)}</p></div>
        </div>
        <form onsubmit="saveProfileForm(event)" class="mt-4 space-y-3 text-xs">
          <div class="grid grid-cols-2 gap-3">
            <input id="pFirstName" required value="${escapeHtml(p.firstName)}" placeholder="First name" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
            <input id="pLastName" required value="${escapeHtml(p.lastName)}" placeholder="Last name" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
          </div>
          <input id="pAvatar" type="url" value="${escapeHtml(p.avatar)}" oninput="document.getElementById('profilePreviewImg').src=this.value||AVATAR_FALLBACK" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
          <div class="grid grid-cols-2 gap-3">
            <input id="pEmail" type="email" value="${escapeHtml(p.email)}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
            <input id="pHours" type="number" min="1" value="${p.workHours}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
          </div>
          <textarea id="pBio" rows="2" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">${escapeHtml(p.bio)}</textarea>
          <button type="submit" class="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-semibold">Update Profile</button>
        </form>
      </div>
      <div class="xl:col-span-7 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-1">
        <div class="flex flex-wrap justify-between items-center gap-2 mb-4">
          <h2 class="font-display font-bold text-base">Fleet & Equipment Registry</h2>
          <div class="flex gap-2">
            <input type="text" value="${escapeHtml(uiState.vehiclesSearch)}" oninput="uiState.vehiclesSearch=this.value; renderCurrentPage();" placeholder="Cari armada..." class="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
            <button onclick="openVehicleModal()" class="px-3 py-1.5 rounded-xl bg-brand-600 text-white text-xs font-semibold">+ Add</button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[500px] text-left text-xs">
            <thead><tr class="text-slate-500 border-b border-slate-100 dark:border-slate-700"><th class="py-2.5 px-2">Model</th><th class="py-2.5 px-2">Plate/ID</th><th class="py-2.5 px-2">Inspection</th><th class="py-2.5 px-2">Status</th><th class="py-2.5 px-2 text-right">Actions</th></tr></thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
              ${vehicles.map(v => `
                <tr>
                  <td class="py-3 px-2 font-semibold">${escapeHtml(v.model)}</td>
                  <td class="py-3 px-2 font-mono text-brand-600">${escapeHtml(v.plate)}</td>
                  <td class="py-3 px-2 text-slate-400">${escapeHtml(v.inspection)}</td>
                  <td class="py-3 px-2"><span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${v.status === 'Verified' ? 'bg-emerald-50 text-emerald-600' : 'bg-amber-50 text-amber-600'}">${escapeHtml(v.status)}</span></td>
                  <td class="py-3 px-2 text-right">
                    <button onclick="openVehicleModal('${escapeHtml(v.id)}')" class="p-1 text-slate-400 hover:text-amber-600"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="deleteVehicle('${escapeHtml(v.id)}')" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function saveProfileForm(e) {
  e.preventDefault();
  appState.profile.firstName = document.getElementById('pFirstName').value.trim() || 'Mike';
  appState.profile.lastName = document.getElementById('pLastName').value.trim();
  appState.profile.avatar = document.getElementById('pAvatar').value.trim() || AVATAR_FALLBACK;
  appState.profile.email = document.getElementById('pEmail').value.trim();
  appState.profile.workHours = Math.max(1, Number(document.getElementById('pHours').value) || 158);
  appState.profile.bio = document.getElementById('pBio').value.trim();
  saveState(); renderCurrentPage(); showToast('Profil diperbarui');
}

function openVehicleModal(editId = null) {
  const v = editId ? appState.vehicles.find(x => x.id === editId) : null;
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">${v ? 'Edit Fleet' : 'Add Fleet'}</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <form onsubmit="saveVehicleForm(event, '${v ? escapeHtml(v.id) : ''}')" class="p-6 space-y-3 text-xs">
      <input id="fVhModel" required value="${escapeHtml(v ? v.model : '')}" placeholder="Model kendaraan *" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      <div class="grid grid-cols-2 gap-3">
        <input id="fVhPlate" required value="${escapeHtml(v ? v.plate : '')}" placeholder="Plat / ID *" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        <input id="fVhDate" type="date" value="${escapeHtml(v ? v.inspection : '2027-06-01')}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      </div>
      <select id="fVhStatus" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option value="Verified" ${v?.status === 'Verified' ? 'selected' : ''}>Verified</option><option value="Pending Renewal" ${v?.status === 'Pending Renewal' ? 'selected' : ''}>Pending Renewal</option></select>
      <div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">Batal</button><button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">Simpan</button></div>
    </form>
  `);
}

function saveVehicleForm(e, editId) {
  e.preventDefault();
  const d = { model: document.getElementById('fVhModel').value.trim(), plate: document.getElementById('fVhPlate').value.trim(), type: 'Scooter', inspection: document.getElementById('fVhDate').value, status: document.getElementById('fVhStatus').value };
  if (editId) { const i = appState.vehicles.findIndex(x => x.id === editId); if (i !== -1) appState.vehicles[i] = { ...appState.vehicles[i], ...d }; }
  else appState.vehicles.push({ id: 'VH-' + Date.now(), ...d });
  saveState(); closeModal(); renderCurrentPage(); showToast('Armada disimpan');
}
function deleteVehicle(id) { openConfirmModal('Hapus Armada?', 'Armada akan dihapus dari daftar.', () => { appState.vehicles = appState.vehicles.filter(v => v.id !== id); saveState(); renderCurrentPage(); showToast('Armada dihapus'); }); }

/* ================== PAGE 6: SETTINGS + TARIFF CRUD + JSON BACKUP ================== */
function renderSettingsPage(container) {
  const s = appState.settings;
  const rules = appState.rateRules.filter(r => r.name.toLowerCase().includes(uiState.rulesSearch.toLowerCase()));
  container.innerHTML = `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div class="xl:col-span-5 space-y-5 animate-stagger">
        <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70">
          <h2 class="font-display font-bold text-base mb-4">App Preferences</h2>
          <div class="space-y-3.5 text-xs">
            ${[['emailAlerts', 'Email Dispatch Reports'], ['pushDispatch', 'Real-time Priority Push'], ['autoAcceptPriority', 'Auto-Accept VIP Orders'], ['soundEffects', 'Notification Sound Cue']].map(([k, lbl]) => `
              <div class="flex items-center justify-between">
                <span class="font-semibold">${lbl}</span>
                <button onclick="appState.settings.${k}=!appState.settings.${k}; saveState(); renderCurrentPage();" class="relative inline-flex h-5 w-10 items-center rounded-full ${s[k] ? 'bg-brand-600' : 'bg-slate-200 dark:bg-slate-700'}">
                  <span class="inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${s[k] ? 'translate-x-5' : 'translate-x-1'}"></span>
                </button>
              </div>
            `).join('')}
          </div>
        </div>
        <div class="bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 space-y-3">
          <h3 class="font-display font-bold text-sm">Backup, Restore & Reset</h3>
          <div class="flex flex-wrap gap-2">
            <button onclick="exportBackupJson()" class="px-3.5 py-2 rounded-xl bg-brand-50 dark:bg-brand-900/40 text-brand-600 dark:text-brand-300 text-xs font-semibold">Export JSON</button>
            <label class="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-xs font-semibold cursor-pointer">Import JSON<input type="file" accept=".json" onchange="importBackupJson(event)" class="hidden" /></label>
            <button onclick="openResetConfirmModal()" class="px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs font-semibold">Reset Default</button>
          </div>
        </div>
      </div>

      <div class="xl:col-span-7 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-1">
        <div class="flex flex-wrap justify-between items-center gap-2 mb-4">
          <h2 class="font-display font-bold text-base">Tariff & Bonus Rules</h2>
          <div class="flex gap-2">
            <input type="text" value="${escapeHtml(uiState.rulesSearch)}" oninput="uiState.rulesSearch=this.value; renderCurrentPage();" placeholder="Cari aturan..." class="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
            <button onclick="openRuleModal()" class="px-3 py-1.5 rounded-xl bg-brand-600 text-white text-xs font-semibold">+ Add Rule</button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[480px] text-left text-xs">
            <thead><tr class="text-slate-500 border-b border-slate-100 dark:border-slate-700"><th class="py-2.5 px-2">Rule</th><th class="py-2.5 px-2">Rate</th><th class="py-2.5 px-2">Surge</th><th class="py-2.5 px-2">Status</th><th class="py-2.5 px-2 text-right">Actions</th></tr></thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
              ${rules.map(r => `
                <tr>
                  <td class="py-3 px-2 font-semibold">${escapeHtml(r.name)}<p class="text-[11px] font-normal text-slate-400">${escapeHtml(r.category)}</p></td>
                  <td class="py-3 px-2 font-bold text-brand-600">${formatCurrency(r.baseRate)}</td>
                  <td class="py-3 px-2 font-semibold text-amber-600">${escapeHtml(r.surgeMultiplier)}</td>
                  <td class="py-3 px-2"><button onclick="toggleRuleStatus('${escapeHtml(r.id)}')" class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${r.status === 'Active' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'}">${escapeHtml(r.status)}</button></td>
                  <td class="py-3 px-2 text-right">
                    <button onclick="openRuleModal('${escapeHtml(r.id)}')" class="p-1 text-slate-400 hover:text-amber-600"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="deleteRule('${escapeHtml(r.id)}')" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function exportBackupJson() {
  const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
  const u = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = u; a.download = 'HEROES-Backup.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(u);
  showToast('Backup JSON berhasil diunduh');
}

function importBackupJson(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!Array.isArray(parsed.orders) || !parsed.profile) throw new Error('Invalid');
      appState = { ...cloneDeep(DEFAULT_STATE), ...parsed };
      applyDarkMode(); saveState(); renderCurrentPage();
      showToast('Data berhasil dipulihkan dari JSON');
    } catch (err) { showToast('Format file JSON tidak valid', 'error'); }
  };
  reader.readAsText(file);
}

function toggleRuleStatus(id) { const r = appState.rateRules.find(x => x.id === id); if (r) { r.status = r.status === 'Active' ? 'Paused' : 'Active'; saveState(); renderCurrentPage(); } }
function openRuleModal(editId = null) {
  const r = editId ? appState.rateRules.find(x => x.id === editId) : null;
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">${r ? 'Edit Rule' : 'Add Rule'}</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <form onsubmit="saveRuleForm(event, '${r ? escapeHtml(r.id) : ''}')" class="p-6 space-y-3 text-xs">
      <input id="fRuleName" required value="${escapeHtml(r ? r.name : '')}" placeholder="Nama aturan *" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      <div class="grid grid-cols-3 gap-2">
        <input id="fRuleCat" value="${escapeHtml(r ? r.category : 'Surge Rule')}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        <input id="fRuleRate" type="number" step="0.5" min="1" required value="${r ? r.baseRate : 10}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
        <input id="fRuleMult" value="${escapeHtml(r ? r.surgeMultiplier : '1.25x')}" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      </div>
      <div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">Batal</button><button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">Simpan</button></div>
    </form>
  `);
}
function saveRuleForm(e, editId) {
  e.preventDefault();
  const d = { name: document.getElementById('fRuleName').value.trim(), category: document.getElementById('fRuleCat').value.trim(), baseRate: Number(document.getElementById('fRuleRate').value) || 8, surgeMultiplier: document.getElementById('fRuleMult').value.trim(), status: 'Active' };
  if (editId) { const i = appState.rateRules.findIndex(x => x.id === editId); if (i !== -1) appState.rateRules[i] = { ...appState.rateRules[i], ...d }; }
  else appState.rateRules.push({ id: 'RL-' + Date.now(), ...d });
  saveState(); closeModal(); renderCurrentPage(); showToast('Aturan disimpan');
}
function deleteRule(id) { openConfirmModal('Hapus Aturan?', 'Aturan tarif akan dihapus.', () => { appState.rateRules = appState.rateRules.filter(r => r.id !== id); saveState(); renderCurrentPage(); showToast('Aturan dihapus'); }); }

/* ================== PAGE 7: HELP & SUPPORT TICKETS CRUD ================== */
function renderHelpPage(container) {
  const tickets = appState.tickets.filter(t => (!uiState.ticketsSearch || t.subject.toLowerCase().includes(uiState.ticketsSearch.toLowerCase())) && (uiState.ticketsStatus === 'all' || t.status === uiState.ticketsStatus));
  container.innerHTML = `
    <div class="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div class="xl:col-span-5 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger">
        <h2 class="font-display font-bold text-base mb-3">Quick Guides & FAQ</h2>
        <div class="space-y-2.5">
          ${FAQ_ITEMS.map((item, idx) => `
            <div class="rounded-xl border border-slate-100 dark:border-slate-700 overflow-hidden">
              <button onclick="uiState.openFaqIndex = uiState.openFaqIndex === ${idx} ? -1 : ${idx}; renderCurrentPage();" class="w-full px-4 py-3 text-left flex justify-between items-center gap-2 text-xs font-semibold">
                <span>${escapeHtml(item.q)}</span><i data-lucide="${uiState.openFaqIndex === idx ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-brand-600 shrink-0"></i>
              </button>
              ${uiState.openFaqIndex === idx ? `<div class="px-4 pb-3 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">${escapeHtml(item.a)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>
      <div class="xl:col-span-7 bg-white dark:bg-obsidian-800 rounded-2xl p-6 shadow-card border border-slate-100 dark:border-slate-700/70 animate-stagger delay-1">
        <div class="flex justify-between items-center mb-4">
          <h2 class="font-display font-bold text-base">Support Tickets</h2>
          <button onclick="openTicketModal()" class="px-3.5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold">+ New Ticket</button>
        </div>
        <div class="flex gap-2 mb-4">
          <input type="text" value="${escapeHtml(uiState.ticketsSearch)}" oninput="uiState.ticketsSearch=this.value; renderCurrentPage();" placeholder="Cari tiket..." class="flex-1 px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
          <select onchange="uiState.ticketsStatus=this.value; renderCurrentPage();" class="px-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">
            <option value="all">Semua</option><option value="Open" ${uiState.ticketsStatus === 'Open' ? 'selected' : ''}>Open</option><option value="In Progress" ${uiState.ticketsStatus === 'In Progress' ? 'selected' : ''}>In Progress</option><option value="Resolved" ${uiState.ticketsStatus === 'Resolved' ? 'selected' : ''}>Resolved</option>
          </select>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full min-w-[480px] text-left text-xs">
            <thead><tr class="text-slate-500 border-b border-slate-100 dark:border-slate-700"><th class="py-2.5 px-2">ID</th><th class="py-2.5 px-2">Subject</th><th class="py-2.5 px-2">Priority</th><th class="py-2.5 px-2">Status</th><th class="py-2.5 px-2 text-right">Actions</th></tr></thead>
            <tbody class="divide-y divide-slate-100 dark:divide-slate-700/60">
              ${tickets.map(t => `
                <tr>
                  <td class="py-3 px-2 font-mono font-semibold text-brand-600">${escapeHtml(t.id)}</td>
                  <td class="py-3 px-2 font-semibold">${escapeHtml(t.subject)}<p class="text-[11px] font-normal text-slate-400">${escapeHtml(t.category)} • ${escapeHtml(t.createdAt)}</p></td>
                  <td class="py-3 px-2"><span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${t.priority === 'High' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'}">${escapeHtml(t.priority)}</span></td>
                  <td class="py-3 px-2"><button onclick="cycleTicketStatus('${escapeHtml(t.id)}')" class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${t.status === 'Resolved' ? 'bg-emerald-50 text-emerald-600' : 'bg-brand-50 text-brand-600'}">${escapeHtml(t.status)}</button></td>
                  <td class="py-3 px-2 text-right">
                    <button onclick="openTicketModal('${escapeHtml(t.id)}')" class="p-1 text-slate-400 hover:text-amber-600"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
                    <button onclick="deleteTicket('${escapeHtml(t.id)}')" class="p-1 text-slate-400 hover:text-rose-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function cycleTicketStatus(id) { const t = appState.tickets.find(x => x.id === id); if (t) { t.status = { Open: 'In Progress', 'In Progress': 'Resolved', Resolved: 'Open' }[t.status] || 'Open'; saveState(); renderCurrentPage(); } }
function openTicketModal(editId = null) {
  const t = editId ? appState.tickets.find(x => x.id === editId) : null;
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">${t ? 'Edit Ticket' : 'New Ticket'}</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <form onsubmit="saveTicketForm(event, '${t ? escapeHtml(t.id) : ''}')" class="p-6 space-y-3 text-xs">
      <input id="fTkSubject" required value="${escapeHtml(t ? t.subject : '')}" placeholder="Ringkasan kendala *" class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700" />
      <div class="grid grid-cols-2 gap-3">
        <select id="fTkCat" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option value="Routing" ${t?.category === 'Routing' ? 'selected' : ''}>Routing</option><option value="Equipment" ${t?.category === 'Equipment' ? 'selected' : ''}>Equipment</option><option value="Billing" ${t?.category === 'Billing' ? 'selected' : ''}>Billing</option></select>
        <select id="fTkPrio" class="px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700"><option value="High" ${t?.priority === 'High' ? 'selected' : ''}>High</option><option value="Medium" ${!t || t?.priority === 'Medium' ? 'selected' : ''}>Medium</option><option value="Low" ${t?.priority === 'Low' ? 'selected' : ''}>Low</option></select>
      </div>
      <textarea id="fTkNotes" rows="3" placeholder="Detail..." class="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">${escapeHtml(t ? t.notes : '')}</textarea>
      <div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">Batal</button><button type="submit" class="px-5 py-2 rounded-xl bg-brand-600 text-white font-semibold">Simpan</button></div>
    </form>
  `);
}
function saveTicketForm(e, editId) {
  e.preventDefault();
  const d = { subject: document.getElementById('fTkSubject').value.trim(), category: document.getElementById('fTkCat').value, priority: document.getElementById('fTkPrio').value, notes: document.getElementById('fTkNotes').value.trim() };
  if (editId) { const i = appState.tickets.findIndex(x => x.id === editId); if (i !== -1) appState.tickets[i] = { ...appState.tickets[i], ...d }; }
  else appState.tickets.unshift({ id: 'TK-' + (104 + appState.tickets.length), status: 'Open', createdAt: new Date().toISOString().slice(0, 10), ...d });
  saveState(); closeModal(); renderCurrentPage(); showToast('Tiket disimpan');
}
function deleteTicket(id) { openConfirmModal('Hapus Tiket?', 'Tiket akan dihapus permanen.', () => { appState.tickets = appState.tickets.filter(t => t.id !== id); saveState(); renderCurrentPage(); showToast('Tiket dihapus'); }); }

/* ================== SPECIAL MODALS & CORE DIALOG CONTROLLERS ================== */
function openReferralModal() {
  const code = appState.profile.referralCode;
  openModal(`
    <div class="p-6 text-center">
      <div class="mx-auto w-14 h-14 rounded-2xl bg-brand-50 dark:bg-brand-900/40 text-brand-600 flex items-center justify-center mb-3"><i data-lucide="gift" class="w-7 h-7"></i></div>
      <h3 class="font-display font-bold text-lg">HEROES Referral Bonus ($50)</h3>
      <p class="text-xs text-slate-500 mt-1">Bagikan kode Anda ke rekan kurir baru untuk mendapatkan bonus instan.</p>
      <div class="mt-4 flex items-center gap-2 p-2 pl-4 rounded-xl bg-slate-50 dark:bg-obsidian-900 border border-slate-200 dark:border-slate-700">
        <span class="flex-1 text-left font-mono font-bold text-sm text-brand-600">${escapeHtml(code)}</span>
        <button onclick="copyReferralCode('${escapeHtml(code)}')" class="px-3.5 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold">Salin</button>
      </div>
      <button onclick="closeModal()" class="mt-4 w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">Tutup</button>
    </div>
  `);
}
function copyReferralCode(code) { if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {}); showToast(`Kode ${code} disalin!`); }

function openExportModal() {
  openModal(`
    <div class="px-6 py-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center"><h3 class="font-display font-bold text-base">Export HEROES Report</h3><button aria-label="Tutup dialog" onclick="closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button></div>
    <div class="p-6 grid grid-cols-2 gap-3 text-xs">
      <button onclick="downloadOrdersCsv()" class="py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-brand-500 font-semibold flex items-center justify-center gap-2"><i data-lucide="file-spreadsheet" class="w-4 h-4 text-emerald-600"></i> Export CSV</button>
      <button onclick="closeModal(); window.print();" class="py-3 px-4 rounded-xl bg-brand-600 text-white font-semibold flex items-center justify-center gap-2"><i data-lucide="printer" class="w-4 h-4"></i> Print / PDF</button>
    </div>
  `);
}

function downloadOrdersCsv() {
  const rows = [['Order #', 'Customer', 'Zone', 'Status', 'Date', 'Amount'], ...appState.orders.map(o => [o.orderNumber, o.customer, o.area, o.status, o.dateDisplay, o.amount])];
  const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const u = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = u; a.download = 'HEROES-Orders.csv'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(u);
  closeModal(); showToast('HEROES-Orders.csv diunduh');
}

function openResetConfirmModal() {
  openConfirmModal('Reset Data ke Default?', 'Semua data akan dikembalikan ke kondisi awal HEROES.', () => {
    appState = cloneDeep(DEFAULT_STATE);
    uiState.overviewSelected.clear(); uiState.ordersSelected.clear(); uiState.hiddenDonutAreas.clear(); uiState.overviewArea = 'all';
    applyDarkMode(); syncShiftUI(); saveState(); renderCurrentPage();
    showToast('Data dikembalikan ke default');
  });
}

function openModal(html) {
  const b = document.getElementById('modalBackdrop'), c = document.getElementById('modalContent');
  if (!b || !c) return;
  c.innerHTML = html; b.classList.remove('hidden');
  if (window.lucide) lucide.createIcons({ nodes: [c] });
}
function closeModal() { const b = document.getElementById('modalBackdrop'); if (b) b.classList.add('hidden'); pendingConfirmCallback = null; }
function handleBackdropClick(e) { if (e.target.id === 'modalBackdrop') closeModal(); }

function openConfirmModal(title, desc, onConfirm) {
  pendingConfirmCallback = onConfirm;
  openModal(`
    <div class="p-6">
      <div class="flex items-start gap-3">
        <div class="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0"><i data-lucide="alert-triangle" class="w-5 h-5"></i></div>
        <div><h3 class="font-display font-bold text-base">${escapeHtml(title)}</h3><p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${escapeHtml(desc)}</p></div>
      </div>
      <div class="mt-6 flex justify-end gap-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">Batal</button>
        <button onclick="executeConfirmAction()" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Ya, Lanjutkan</button>
      </div>
    </div>
  `);
}

function executeConfirmAction() { const cb = pendingConfirmCallback; closeModal(); if (typeof cb === 'function') cb(); }

function openDrawer(html) {
  const b = document.getElementById('drawerBackdrop'), c = document.getElementById('drawerContent');
  if (!b || !c) return;
  c.innerHTML = html; b.classList.remove('hidden');
  if (window.lucide) lucide.createIcons({ nodes: [c] });
}
function closeDrawer() { const b = document.getElementById('drawerBackdrop'); if (b) b.classList.add('hidden'); }
function handleDrawerBackdropClick(e) { if (e.target.id === 'drawerBackdrop') closeDrawer(); }

/* ================== GLOBAL EVENTS & BOOTSTRAP ================== */
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCommandPalette(); }
  if (e.key === 'Escape') { closeModal(); closeDrawer(); closeAllDropdowns(); toggleMobileSidebar(false); }
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.relative')) closeAllDropdowns();
});

document.addEventListener('DOMContentLoaded', () => {
  applyDarkMode();
  syncShiftUI();
  updateSidebarBadges();
  syncHeaderProfile();
  startShiftTimer();
  renderCurrentPage();
});
