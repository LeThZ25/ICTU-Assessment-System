// Accessible mobile navigation for the lecturer workspace.
(() => {
  const sidebar = document.getElementById('mainSidebar');
  const openButton = document.getElementById('sidebarOpen');
  const closeButton = document.getElementById('sidebarClose');
  const backdrop = document.getElementById('sidebarBackdrop');
  const workspace = document.querySelector('.portal-workspace');
  const mobile = window.matchMedia('(max-width: 1023px)');
  if (!sidebar || !openButton || !closeButton || !backdrop || !workspace) return;

  const focusableSelector = 'button:not([disabled]):not([hidden]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function updateNavigationState() {
    const open = document.body.classList.contains('nav-open') && mobile.matches;
    openButton.setAttribute('aria-expanded', String(open));
    sidebar.setAttribute('aria-hidden', String(mobile.matches && !open));
    sidebar.inert = mobile.matches && !open;
    workspace.inert = open;
    sidebar.toggleAttribute('aria-modal', open);
    if (open) {
      sidebar.setAttribute('role', 'dialog');
      sidebar.setAttribute('aria-label', 'Điều hướng giảng viên');
    } else {
      sidebar.removeAttribute('role');
      sidebar.setAttribute('aria-label', 'Điều hướng giảng viên');
    }
    document.body.style.overflow = open ? 'hidden' : '';
  }

  window.closeLecturerNavigation = function closeLecturerNavigation({ restoreFocus = true } = {}) {
    const wasOpen = document.body.classList.contains('nav-open');
    document.body.classList.remove('nav-open');
    updateNavigationState();
    if (wasOpen && mobile.matches && restoreFocus) openButton.focus();
  };

  openButton.addEventListener('click', () => {
    document.body.classList.add('nav-open');
    updateNavigationState();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (document.body.classList.contains('nav-open') && mobile.matches) closeButton.focus();
      });
    });
  });
  closeButton.addEventListener('click', window.closeLecturerNavigation);
  backdrop.addEventListener('click', window.closeLecturerNavigation);

  sidebar.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab' || !document.body.classList.contains('nav-open') || !mobile.matches) return;
    const focusable = Array.from(sidebar.querySelectorAll(focusableSelector)).filter(el => !el.closest('[hidden]') && el.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      last.focus();
      event.preventDefault();
    } else if (!event.shiftKey && document.activeElement === last) {
      first.focus();
      event.preventDefault();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('nav-open')) window.closeLecturerNavigation();
  });
  mobile.addEventListener('change', () => {
    document.body.classList.remove('nav-open');
    updateNavigationState();
  });
  updateNavigationState();
})();
