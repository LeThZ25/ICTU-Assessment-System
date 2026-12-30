// ==============================================================
// 2. TAB NAVIGATION & 5-GROUP CONTEXTUAL SUB-TAB ENGINE
// ==============================================================
    const LECTURER_NAV_GROUPS = {
      overview: {
        title: 'Tổng quan & Tiến độ',
        items: [
          { id: 'dashboard', label: 'Tổng quan' },
          { id: 'schedule', label: 'Sổ tiến độ & Dự thi' }
        ]
      },
      classes: {
        title: 'Lớp & học liệu',
        items: [
          { id: 'classes', label: 'Lớp học phần' },
          { id: 'documents', label: 'Học liệu & Bài giảng' }
        ]
      },
      assessments: {
        title: 'Soạn & giao bài',
        items: [
          { id: 'exam-creator', label: 'Soạn bài đánh giá' },
          { id: 'question-bank', label: 'Ngân hàng câu hỏi' },
          { id: 'exams', label: 'Quản lý đề & Ca thi' }
        ]
      },
      monitoring: {
        title: 'Điều hành ca thi',
        items: [
          { id: 'monitoring', label: 'Giám sát phòng thi' }
        ]
      },
      reports: {
        title: 'Kết quả & hệ thống',
        items: [
          { id: 'reports', label: 'Chấm bài & kết quả' },
          { id: 'settings', label: 'Cài đặt hệ thống' },
          { id: 'help', label: 'Hướng dẫn vận hành' }
        ]
      }
    };

    function getGroupForTab(tabId) {
      for (const [groupKey, group] of Object.entries(LECTURER_NAV_GROUPS)) {
        if (group.items.some(item => item.id === tabId)) return groupKey;
      }
      return 'overview';
    }

    let workspaceMenuGroup = 'overview';
    let workspacePanelOpen = false;
    const workspaceDesktop = window.matchMedia('(min-width: 1280px)');

    function syncWorkspaceMenu(groupKey, expanded) {
      workspaceMenuGroup = LECTURER_NAV_GROUPS[groupKey] ? groupKey : 'overview';
      workspacePanelOpen = expanded;
      document.body.classList.remove('workspace-panel-collapsed');
      document.querySelectorAll('[data-workspace-menu]').forEach(menu => {
        menu.classList.add('workspace-group-visible');
      });
      document.querySelectorAll('[data-rail-group]').forEach(button => {
        button.setAttribute('aria-expanded', String(expanded && button.dataset.railGroup === workspaceMenuGroup));
      });
      const toggle = document.getElementById('workspacePanelToggle');
      if (toggle) {
        toggle.setAttribute('aria-expanded', String(expanded));
        const label = expanded ? 'Thu gọn menu chức năng' : 'Mở menu chức năng';
        toggle.setAttribute('aria-label', label);
        toggle.title = label;
        toggle.querySelector('use')?.setAttribute('href', expanded ? '#ic-chevron-left' : '#ic-chevron-right');
      }
    }

    function openWorkspaceGroup(groupKey) {
      if (!LECTURER_NAV_GROUPS[groupKey]) return;
      if (!workspaceDesktop.matches) {
        switchTab(LECTURER_NAV_GROUPS[groupKey].items[0].id);
        return;
      }
      const nextOpen = !(workspacePanelOpen && workspaceMenuGroup === groupKey);
      syncWorkspaceMenu(groupKey, nextOpen);
      if (nextOpen) requestAnimationFrame(() => {
        document.querySelector('[data-workspace-menu].workspace-group-visible button')?.focus({preventScroll:true});
      });
    }

    function toggleWorkspacePanel() {
      syncWorkspaceMenu(workspaceMenuGroup, !workspacePanelOpen);
    }

    document.getElementById('mainSidebar')?.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !workspaceDesktop.matches || !workspacePanelOpen) return;
      event.preventDefault();
      event.stopPropagation();
      syncWorkspaceMenu(workspaceMenuGroup, false);
      document.querySelector(`[data-rail-group="${workspaceMenuGroup}"]`)?.focus();
    });
    syncWorkspaceMenu('overview', false);

    function renderGroupSubTabs(groupKey, activeTabId) {
      const container = document.getElementById('groupSubTabs');
      const breadcrumb = document.getElementById('currentGroupBreadcrumb');
      const group = LECTURER_NAV_GROUPS[groupKey] || LECTURER_NAV_GROUPS.overview;
      if (breadcrumb) breadcrumb.textContent = group.title;
      if (!container) return;

      if (group.items.length <= 1) {
        container.classList.add('hidden');
        container.innerHTML = '';
        return;
      }

      container.classList.remove('hidden');
      container.innerHTML = group.items.map(item => {
        const isSelected = item.id === activeTabId;
        return `<button type="button" role="tab" tabindex="${isSelected ? 0 : -1}" aria-controls="tab-${item.id}" aria-selected="${isSelected}" class="academic-subtab-btn" onclick="switchTab('${item.id}')">${item.label}</button>`;
      }).join('');
    }

    document.getElementById('groupSubTabs')?.addEventListener('keydown', event => {
      const tabs = Array.from(event.currentTarget.querySelectorAll('[role=tab]'));
      const index = tabs.indexOf(event.target);
      if (index < 0) return;
      const next = {ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
        Home: 0, End: tabs.length - 1}[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      tabs[next].click();
    });

    function switchTab(tabId) {
      const activeSection = document.getElementById(`tab-${tabId}`);
      if (!activeSection) return;

      document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
      document.querySelectorAll('#sidebarNav .side-nav-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.removeAttribute('aria-current');
      });

      activeSection.classList.remove('hidden');

      const clickedBtn = Array.from(document.querySelectorAll('#sidebarNav .side-nav-btn'))
        .find(b => b.getAttribute('onclick') === `switchTab('${tabId}')`);
      if (clickedBtn) {
        clickedBtn.classList.add('active');
        clickedBtn.setAttribute('aria-current', 'page');
      }

      const groupKey = getGroupForTab(tabId);
      document.querySelectorAll('[data-rail-group]').forEach(button => {
        if (button.dataset.railGroup === groupKey) button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
      const selectedFromDesktopMenu = workspaceDesktop.matches && clickedBtn?.contains(document.activeElement);
      syncWorkspaceMenu(groupKey, selectedFromDesktopMenu ? false : workspacePanelOpen);
      if (selectedFromDesktopMenu) document.getElementById('lecturerMain')?.focus({preventScroll:true});
      const inSubtabs = document.getElementById('groupSubTabs')?.contains(document.activeElement);
      renderGroupSubTabs(groupKey, tabId);
      if (inSubtabs) document.querySelector('#groupSubTabs [aria-selected=true]')?.focus();

      const wasMobileNavigationOpen = document.body.classList.contains('nav-open');
      if (typeof closeLecturerNavigation === 'function') closeLecturerNavigation({ restoreFocus: false });
      if (wasMobileNavigationOpen) document.getElementById('lecturerMain')?.focus({preventScroll:true});
      window.scrollTo(0,0);

      const headings = {
        'dashboard': 'Tổng quan giảng dạy',
        'schedule': 'Sổ tiến độ & Dự thi',
        'classes': 'Lớp học phần',
        'exam-creator': 'Soạn bài đánh giá',
        'question-bank': 'Ngân hàng câu hỏi',
        'exams': 'Đề và ca thi',
        'monitoring': 'Giám sát phòng thi',
        'documents': 'Học liệu & Bài giảng',
        'reports': 'Chấm bài & kết quả',
        'settings': 'Cài đặt',
        'help': 'Hướng dẫn'
      };
      const headingEl = document.getElementById('currentPageHeading');
      if (headings[tabId] && headingEl) headingEl.innerText = headings[tabId];

      if (tabId === 'schedule') loadSchedule();
      if (tabId === 'classes') loadClasses();
      if (tabId === 'exam-creator') onManualSubjectChanged(document.getElementById('manSubjectSelect')?.value);
      if (tabId === 'question-bank') loadGroupedQuestionBank();
      if (tabId === 'exams') loadExams();
      if (tabId === 'monitoring') loadLcmsRoomSessions();
      if (tabId === 'documents') loadLcmsDocumentsTab();
      if (tabId === 'reports') loadReport(document.getElementById('reportExamSelect')?.value || currentExamId);
      if (tabId === 'settings') loadSystemSettings();
    }

    function switchCreatorSubTab(type) {
      const manual = document.getElementById('creatorSubTabManual');
      const auto = document.getElementById('creatorSubTabAuto');
      const pkg = document.getElementById('creatorSubTabPackage');
      if (manual) manual.classList.toggle('hidden', type !== 'manual');
      if (auto) auto.classList.toggle('hidden', type !== 'auto');
      if (pkg) pkg.classList.toggle('hidden', type !== 'package');
    }

    function onQuestionTypeChanged(type) {
      document.getElementById('manMcqFields')?.classList.toggle('hidden', type !== 'mcq');
      document.getElementById('manCodeFields')?.classList.toggle('hidden', type !== 'code');
      document.getElementById('manEssayFields')?.classList.toggle('hidden', type !== 'essay');
    }

    // ==============================================================
    // SETTINGS SUB-TABS & COMPACT SIDEBAR ENGINE
    // ==============================================================
    function switchSettingsSubTab(subTabName) {
      const tabs = ['account', 'appearance', 'policy', 'advanced'];
      const tabMap = {
        'account': 'setSubTabAccount',
        'appearance': 'setSubTabAppearance',
        'policy': 'setSubTabExamPolicy',
        'advanced': 'setSubTabAdvanced'
      };
      const btnMap = {
        'account': 'setTabBtnAccount',
        'appearance': 'setTabBtnAppearance',
        'policy': 'setTabBtnPolicy',
        'advanced': 'setTabBtnAdvanced'
      };

      tabs.forEach(t => {
        const el = document.getElementById(tabMap[t]);
        const btn = document.getElementById(btnMap[t]);
        if (el) el.classList.toggle('hidden', t !== subTabName);
        if (btn) {
          const active = t === subTabName;
          btn.setAttribute('aria-pressed', String(active));
          btn.className = active
            ? "px-4 py-2.5 font-bold border-b-2 border-ictu text-ictu transition inline-flex items-center gap-1.5 whitespace-nowrap"
            : "px-4 py-2.5 font-medium border-b-2 border-transparent text-slate-500 hover:text-ictu transition inline-flex items-center gap-1.5 whitespace-nowrap";
        }
      });
    }

    function toggleCompactSidebar(isCompact) {
      const sb = document.getElementById('mainSidebar');
      if (!sb) return;
      const hideLabels=isCompact && window.matchMedia('(min-width:1024px)').matches;
      sb.querySelectorAll('.side-nav-btn').forEach(btn => {
        const label = btn.querySelector('span');
        if (!label) return;
        label.classList.toggle('hidden', hideLabels);
        if (isCompact) {
          btn.setAttribute('aria-label', label.textContent.trim());
          btn.title = label.textContent.trim();
        } else {
          btn.removeAttribute('aria-label');
          btn.removeAttribute('title');
        }
      });
      const toggle = document.getElementById('compactMenu');
      toggle.title = isCompact ? 'Mở rộng menu' : 'Thu gọn menu';
      toggle.setAttribute('aria-label',toggle.title);
      toggle.setAttribute('aria-expanded',String(!isCompact));
      sb.classList.toggle('w-20', isCompact);
      sb.classList.toggle('w-64', !isCompact);
      const brand = sb.querySelector('.leading-tight');
      if (brand) brand.classList.toggle('hidden', hideLabels);
      const profile = sb.querySelector('#sidebarUserName')?.parentElement;
      if (profile) profile.classList.toggle('hidden', hideLabels);
    }

    function applyFontSizePreference(sizeClass) {
      const box = document.getElementById('previewSampleText');
      if (box) {
        box.classList.remove('text-sm', 'text-base', 'text-lg');
        box.classList.add(sizeClass);
      }
    }

window.matchMedia('(min-width:1024px)').addEventListener('change',()=>{
 toggleCompactSidebar(document.getElementById('settingSidebarCompact')?.checked===true);
});
