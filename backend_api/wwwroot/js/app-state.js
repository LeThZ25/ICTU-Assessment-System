// ==============================================================
// 1. GLOBAL APPLICATION STATE, SVG ICON ENGINE & UTILITIES
// ==============================================================
    let currentReportSessions = [];
    let currentClassesList = [];
    let selectedClassId = null;
    let currentExamId = null;
    let currentUser = { fullName: '', email: '', role: 'Lecturer' };

    /**
     * Renders a crisp inline SVG icon referencing #ictu-svg-sprite.
     * Works offline across all operating systems without external icon fonts.
     */
    function uiIcon(name, extraClass = '') {
      const cls = ['ui-icon', extraClass].filter(Boolean).join(' ');
      return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-${name}"></use></svg>`;
    }

    let isShowingSeconds = true;
    function updateLiveClock() {
      const now = new Date();
      const opts = isShowingSeconds ?
        { hour: '2-digit', minute: '2-digit', second: '2-digit' } :
        { hour: '2-digit', minute: '2-digit' };
      const clockEl = document.getElementById('liveClock');
      if (clockEl) {
        let time = clockEl.querySelector('time');
        if(!time){clockEl.replaceChildren(document.createElement('time'),document.createElement('small'));time=clockEl.querySelector('time')}
        time.textContent=now.toLocaleTimeString('vi-VN',opts);
        time.dateTime=now.toISOString();
        clockEl.querySelector('small').textContent=now.toLocaleDateString('vi-VN',{day:'2-digit',month:'long',year:'numeric'});
      }
    }
    function toggleShowSeconds(show) {
      isShowingSeconds = show;
      updateLiveClock();
    }
    setInterval(updateLiveClock, 1000);
    updateLiveClock();

    function handleLogout() {
      if (typeof logoutLecturer === 'function') logoutLecturer();
    }

    // ==============================================================
    // NOTIFICATION ENGINE (REAL-TIME, AUTO-CLEANUP 30 DAYS & FLOATING TOASTS)
    // ==============================================================
    let examNotifications = [];

    function escapeNotificationHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[ch]);
    }

    function loadNotifications() {
      try {
        const raw = sessionStorage.getItem('ictu_notifications');
        const saved = raw ? JSON.parse(raw) : [];
        examNotifications = Array.isArray(saved)
          ? saved.filter(item => item && typeof item === 'object') : [];
      } catch (e) {
        examNotifications = [];
      }

      cleanupOldNotifications(30);
      saveNotifications();
      renderNotifications();
    }

    function saveNotifications() {
      sessionStorage.setItem('ictu_notifications', JSON.stringify(examNotifications));
    }

    function cleanupOldNotifications(days = 30) {
      const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000);
      examNotifications = examNotifications.filter(n => n.timestamp >= cutoff);
    }

    function renderNotifications() {
      const listEl = document.getElementById('notificationList');
      const badgeEl = document.getElementById('notifBadge');
      if (!listEl) return;

      const unreadCount = examNotifications.filter(n => !n.read).length;
      const bell = document.getElementById('btnNotificationBell');
      bell.title = 'Thông báo khảo thí · ' + unreadCount + ' chưa đọc';
      bell.setAttribute('aria-label',bell.title);
      if (examNotifications.length === 0) {
        listEl.innerHTML = `
          <div class="py-8 px-4 text-center text-slate-400 space-y-2">
            <div class="inline-flex items-center justify-center w-9 h-9 rounded-full bg-slate-100 text-slate-400">
              ${uiIcon('bell-off', 'ui-icon-md')}
            </div>
            <p class="text-xs text-slate-500">Chưa có thông báo khảo thí mới.</p>
          </div>
        `;
        if (badgeEl) badgeEl.classList.add('hidden');
        return;
      }

      if (badgeEl) {
        if (unreadCount > 0) {
          badgeEl.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
          badgeEl.classList.remove('hidden');
        } else {
          badgeEl.classList.add('hidden');
        }
      }

      const now = Date.now();
      listEl.innerHTML = examNotifications.map(n => {
        const diffSec = Math.floor((now - n.timestamp) / 1000);
        let timeLabel = 'Vừa xong';
        if (diffSec >= 86400) timeLabel = `${Math.floor(diffSec / 86400)} ngày trước`;
        else if (diffSec >= 3600) timeLabel = `${Math.floor(diffSec / 3600)} giờ trước`;
        else if (diffSec >= 60) timeLabel = `${Math.floor(diffSec / 60)} phút trước`;

        const badgeClass = n.badgeClass || (
          n.type === 'submission' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
          n.type === 'violation' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
          n.type === 'appeal' ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-blue-50 text-blue-700 border border-blue-200'
        );

        return `
          <div class="p-3.5 hover:bg-slate-50 transition space-y-1.5 relative ${n.read ? 'opacity-75 bg-white' : 'bg-slate-50/70'}">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${escapeNotificationHtml(badgeClass)}">
                ${escapeNotificationHtml(n.badgeText || 'Khảo thí')}
              </span>
              <div class="flex items-center gap-2">
                <span class="text-[11px] text-slate-400 whitespace-nowrap">${timeLabel}</span>
                <button type="button" onclick="deleteNotification(${Number(n.id)})" aria-label="Xóa thông báo" class="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition" title="Xóa thông báo này">
                  ${uiIcon('close', 'ui-icon-xs')}
                </button>
              </div>
            </div>
            <p class="text-slate-800 font-semibold text-xs leading-snug">${escapeNotificationHtml(n.title)}</p>
            <p class="text-slate-600 text-xs leading-relaxed">${escapeNotificationHtml(n.message)}</p>
          </div>
        `;
      }).join("");
    }

    function addExamNotification(item) {
      item.id = Date.now() + Math.floor(Math.random() * 1000);
      item.timestamp = item.timestamp || Date.now();
      item.read = false;
      examNotifications.unshift(item);
      cleanupOldNotifications(30);
      saveNotifications();
      renderNotifications();
    }

    function deleteNotification(id) {
      examNotifications = examNotifications.filter(n => n.id != id);
      saveNotifications();
      renderNotifications();
    }

    function clearAllNotifications() {
      if (examNotifications.length === 0) return;
      examNotifications = [];
      saveNotifications();
      renderNotifications();
      showFloatingToast('Đã xóa toàn bộ thông báo khảo thí.', 'info');
    }

    function markAllNotificationsAsRead() {
      examNotifications.forEach(n => n.read = true);
      saveNotifications();
      renderNotifications();
    }

    function toggleNotificationDropdown() {
      const dd = document.getElementById('notificationDropdown');
      if (dd) {
        const closed = dd.classList.toggle('hidden');
        document.getElementById('btnNotificationBell')?.setAttribute('aria-expanded', String(!closed));
      }
    }

    let staffDecisionPending = false;
    async function confirmStaffAction(title, description, label, perform) {
      const dialog = document.getElementById('staffConfirm');
      if (staffDecisionPending || !dialog || dialog.open) return;
      const trigger = document.activeElement;
      staffDecisionPending = true;
      try {
        document.getElementById('staffConfirmTitle').textContent = title;
        document.getElementById('staffConfirmDescription').textContent = description;
        document.getElementById('staffAccept').textContent = label;
        dialog.returnValue = 'cancel';
        const accepted = await new Promise(resolve => {
          dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), {once:true});
          dialog.showModal();
        });
        if (trigger?.isConnected) trigger.focus({preventScroll:true});
        if (accepted) await perform();
      } finally {
        staffDecisionPending = false;
      }
    }

    function showFloatingToast(message, type = 'info', { region = 'floatingToastContainer', persistent = type === 'danger' } = {}) {
      let container = document.getElementById(region);
      const modal = document.querySelector('dialog[open]:not(#staffConfirm)') || document.getElementById([...lecturerDialogs.keys()].at(-1));
      if (modal && region === 'floatingToastContainer') {
        container = modal.querySelector('.staff-dialog-feedback');
        if (!container) {
          container = document.createElement('div');
          container.className = 'staff-dialog-feedback';
          container.setAttribute('role','status');
          (modal.open ? modal : modal.querySelector('.grade-scroll') || modal.firstElementChild || modal).prepend(container);
          if (modal.open) modal.addEventListener('close', () => container.remove(), {once:true});
        }
      }
      if (!container) return;
      if (persistent && [...container.children].some(item => item.dataset.message === message)) return;

      const toast = document.createElement('div');
      toast.className = 'pointer-events-auto p-3.5 rounded-lg shadow-lg border flex items-start gap-2.5 max-w-sm transition-all duration-200 transform translate-y-2 opacity-0 text-xs bg-white';

      let icon = `<span class="text-blue-600 mt-0.5">${uiIcon('info')}</span>`;
      let borderClass = 'border-blue-200';
      if (type === 'success') {
        icon = `<span class="text-emerald-600 mt-0.5">${uiIcon('check-circle')}</span>`;
        borderClass = 'border-emerald-200';
      } else if (type === 'danger') {
        icon = `<span class="text-rose-600 mt-0.5">${uiIcon('alert-triangle')}</span>`;
        borderClass = 'border-rose-200';
      }

      toast.className += ` ${borderClass}`;
      toast.innerHTML = `
        ${icon}
        <div class="flex-1 min-w-0 text-slate-800 leading-snug font-medium">
          ${escapeNotificationHtml(message)}
        </div>
        <button type="button" onclick="this.parentElement.remove()" aria-label="Đóng thông báo" class="p-0.5 text-slate-400 hover:text-slate-600">
          ${uiIcon('close', 'ui-icon-xs')}
        </button>
      `;

      if (persistent) toast.querySelector('button').textContent = 'Đóng';
      toast.dataset.toastType = type;
      if (persistent) toast.dataset.message = message;
      toast.setAttribute('role',type==='danger'?'alert':'status');
      if(container.closest('.lecturer-feedback')){
        const host=container.parentElement;
        const messages=[...host.querySelectorAll('[data-toast-type]')];
        if(messages.length>=3)(messages.find(el=>el.dataset.toastType!=='danger')||messages[0]).remove();
      }
      container.appendChild(toast);
      if(container.closest('.lecturer-feedback'))container.parentElement.scrollTop=container.parentElement.scrollHeight;
      setTimeout(() => {
        toast.classList.remove('translate-y-2', 'opacity-0');
      }, 20);

      if (persistent) return;
      setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-x-4');
        setTimeout(() => toast.remove(), 250);
      }, 4500);
    }

    document.addEventListener('click', (e) => {
      const btn = document.getElementById('btnNotificationBell');
      const dd = document.getElementById('notificationDropdown');
      if (btn && dd && !btn.contains(e.target) && !dd.contains(e.target)) {
        dd.classList.add('hidden');
        btn.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', event => {
      const panel = document.getElementById('notificationDropdown');
      if (event.key !== 'Escape' || !panel || panel.classList.contains('hidden')) return;
      toggleNotificationDropdown();
      document.getElementById('btnNotificationBell')?.focus();
    });

const lecturerDialogs=new Map();
function showLecturerDialog(id,close){
  const panel=document.getElementById(id);
  if(lecturerDialogs.has(id))return;
  const trigger=document.activeElement;
  panel.classList.remove('hidden');
  const trap=e=>{
    if(document.querySelector('dialog[open]')||[...lecturerDialogs.keys()].at(-1)!==id)return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return}
    if(e.key!=='Tab')return;
    const items=[...panel.querySelectorAll('button:enabled,select:enabled,textarea:enabled,input:enabled,summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);
    if(!panel.contains(document.activeElement)||document.activeElement===(e.shiftKey?items[0]:items.at(-1))){
      e.preventDefault();(e.shiftKey?items.at(-1):items[0])?.focus();
    }
  };
  lecturerDialogs.set(id,{trigger,trap});
  document.addEventListener('keydown',trap,true);
  panel.querySelector('button[aria-label]')?.focus();
}
function hideLecturerDialog(id){
  const state=lecturerDialogs.get(id);
  document.getElementById(id).classList.add('hidden');
  if(!state)return;
  document.removeEventListener('keydown',state.trap,true);
  lecturerDialogs.delete(id);
  document.getElementById(id).querySelector('.staff-dialog-feedback')?.remove();
  if(state.trigger?.isConnected)state.trigger.focus({preventScroll:true});
}
