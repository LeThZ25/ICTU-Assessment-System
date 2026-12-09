// ==============================================================
// 12. APPLICATION INITIALIZATION & DOM READY HOOKS
// ==============================================================
window.addEventListener('DOMContentLoaded', () => {
  renderGroupSubTabs('overview', 'dashboard');
  initializeLecturerLogin();
  const savedTheme = sessionStorage.getItem('ictu_theme') || 'ictu';
  applyTheme(savedTheme);
  loadSystemSettings();
});
