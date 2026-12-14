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
        title: 'Lớp học & Tài liệu',
        items: [
          { id: 'classes', label: 'Lớp học phần' },
          { id: 'documents', label: 'Đề cương & Bài giảng' }
        ]
      },
      assessments: {
        title: 'Đề thi & Ngân hàng',
        items: [
          { id: 'exam-creator', label: 'Soạn bài đánh giá' },
          { id: 'question-bank', label: 'Ngân hàng câu hỏi' },
          { id: 'exams', label: 'Quản lý đề & Ca thi' }
        ]
      },
      monitoring: {
        title: 'Giám sát & Chấm bài',
        items: [
          { id: 'monitoring', label: 'Giám sát phòng thi' }
        ]
      },
      reports: {
        title: 'Báo cáo & Hệ thống',
        items: [
          { id: 'reports', label: 'Báo cáo & Phúc khảo' },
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
        return `<button type="button" role="tab" aria-selected="${isSelected}" class="academic-subtab-btn" onclick="switchTab('${item.id}')">${item.label}</button>`;
      }).join('');
    }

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
      renderGroupSubTabs(groupKey, tabId);

      const wasMobileNavigationOpen = document.body.classList.contains('nav-open');
      if (typeof closeLecturerNavigation === 'function') closeLecturerNavigation({ restoreFocus: false });
      if (wasMobileNavigationOpen) document.getElementById('lecturerMain')?.focus();

      const headings = {
        'dashboard': 'Tổng quan hoạt động giảng dạy',
        'schedule': 'Sổ tiến độ bài tập về nhà & Điều kiện dự thi',
        'classes': 'Quản lý Lớp học phần & Danh sách sinh viên',
        'exam-creator': 'Biên soạn Bài đánh giá & Câu hỏi',
        'question-bank': 'Ngân hàng câu hỏi theo Học phần & Lớp',
        'exams': 'Quản lý Đề thi & Điều hành Ca thi',
        'monitoring': 'Giám sát phòng thi trực tiếp & Chấm bài Code',
        'documents': 'Đề cương học phần & Xuất bản bài giảng',
        'reports': 'Báo cáo kết quả, Phổ điểm CLO & Phúc khảo',
        'settings': 'Cài đặt tài khoản & Tham số khảo thí',
        'help': 'Hướng dẫn vận hành hệ thống LCMS'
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
      sb.querySelectorAll('.side-nav-btn').forEach(btn => {
        const label = btn.querySelector('span');
        if (!label) return;
        label.classList.toggle('hidden', isCompact);
        if (isCompact) {
          btn.setAttribute('aria-label', label.textContent.trim());
          btn.title = label.textContent.trim();
        } else {
          btn.removeAttribute('aria-label');
          btn.removeAttribute('title');
        }
      });
      sb.classList.toggle('w-20', isCompact);
      sb.classList.toggle('w-64', !isCompact);
      const brand = sb.querySelector('.leading-tight');
      if (brand) brand.classList.toggle('hidden', isCompact);
      const profile = sb.querySelector('#sidebarUserName')?.parentElement;
      if (profile) profile.classList.toggle('hidden', isCompact);
    }

    function applyFontSizePreference(sizeClass) {
      const box = document.getElementById('previewSampleText');
      if (box) {
        box.classList.remove('text-sm', 'text-base', 'text-lg');
        box.classList.add(sizeClass);
      }
    }
