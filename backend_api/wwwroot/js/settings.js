// ==============================================================
// 4. SYSTEM SETTINGS & ACADEMIC CLEAN THEME ENGINE
// ==============================================================
    function applyTheme(theme) {
      sessionStorage.setItem('ictu_theme', 'ictu');
      let styleEl = document.getElementById('dynamicThemeStyles');
      if (styleEl) styleEl.remove();
    }

    function saveSystemSettings() {
      const name = document.getElementById('settingLecturerName')?.value;
      const dept = document.getElementById('settingLecturerDept')?.value;
      const subject = document.getElementById('settingLecturerSubject')?.value;
      const title = document.getElementById('settingLecturerTitle')?.value;
      const phone = document.getElementById('settingLecturerPhone')?.value;

      const settings = {
        maxViolations: document.getElementById('settingMaxViolations')?.value,
        blurTimeout: document.getElementById('settingBlurTimeout')?.value,
        lockKeyCombos: document.getElementById('settingLockKeyCombos')?.checked,
        blockExternalApps: document.getElementById('settingBlockExternalApps')?.checked,
        defaultDuration: document.getElementById('settingDefaultDuration')?.value,
        defaultAccessCode: document.getElementById('settingDefaultAccessCode')?.value,
        autoShuffle: document.getElementById('settingAutoShuffle')?.checked,
        studentChat: document.getElementById('settingStudentChat')?.checked,
        aiEndpoint: document.getElementById('settingAiEndpoint')?.value,
        aiModel: document.getElementById('settingAiModel')?.value,
        fallbackMatrix: document.getElementById('settingFallbackMatrix')?.checked,
        lecturerName: name,
        lecturerEmail: document.getElementById('settingLecturerEmail')?.value,
        lecturerDept: dept,
        lecturerSubject: subject,
        lecturerTitle: title,
        lecturerPhone: phone,
        fontSize: document.getElementById('settingFontSize')?.value,
        sidebarCompact: document.getElementById('settingSidebarCompact')?.checked,
        showSeconds: document.getElementById('settingShowSeconds')?.checked
      };

      sessionStorage.setItem('ictu_system_settings', JSON.stringify(settings));

      if (name) {
        currentUser.fullName = name;
        if (title) currentUser.title = title;
        sessionStorage.setItem('ictu_lecturer_session', JSON.stringify(currentUser));
        const sb = document.getElementById('sidebarUserName');
        const tb = document.getElementById('topBarUserName');
        if (sb) sb.innerText = name;
        if (tb) tb.innerText = name;
      }

      alert("Đã lưu cấu hình hệ thống và thông tin giảng viên.");
    }

    function loadSystemSettings() {
      try {
        const raw = sessionStorage.getItem('ictu_system_settings');
        if (!raw) return;
        const s = JSON.parse(raw);
        if (s.maxViolations && document.getElementById('settingMaxViolations')) document.getElementById('settingMaxViolations').value = s.maxViolations;
        if (s.blurTimeout && document.getElementById('settingBlurTimeout')) document.getElementById('settingBlurTimeout').value = s.blurTimeout;
        if (s.lockKeyCombos !== undefined && document.getElementById('settingLockKeyCombos')) document.getElementById('settingLockKeyCombos').checked = s.lockKeyCombos;
        if (s.blockExternalApps !== undefined && document.getElementById('settingBlockExternalApps')) document.getElementById('settingBlockExternalApps').checked = s.blockExternalApps;
        if (s.defaultDuration && document.getElementById('settingDefaultDuration')) document.getElementById('settingDefaultDuration').value = s.defaultDuration;
        if (s.defaultAccessCode && document.getElementById('settingDefaultAccessCode')) document.getElementById('settingDefaultAccessCode').value = s.defaultAccessCode;
        if (s.autoShuffle !== undefined && document.getElementById('settingAutoShuffle')) document.getElementById('settingAutoShuffle').checked = s.autoShuffle;
        if (s.studentChat !== undefined && document.getElementById('settingStudentChat')) document.getElementById('settingStudentChat').checked = s.studentChat;
        if (s.aiEndpoint && document.getElementById('settingAiEndpoint')) document.getElementById('settingAiEndpoint').value = s.aiEndpoint;
        if (s.aiModel && document.getElementById('settingAiModel')) document.getElementById('settingAiModel').value = s.aiModel;
        if (s.fallbackMatrix !== undefined && document.getElementById('settingFallbackMatrix')) document.getElementById('settingFallbackMatrix').checked = s.fallbackMatrix;
        if (s.lecturerName && document.getElementById('settingLecturerName')) document.getElementById('settingLecturerName').value = s.lecturerName;
        if (s.lecturerEmail && document.getElementById('settingLecturerEmail')) document.getElementById('settingLecturerEmail').value = s.lecturerEmail;
        if (s.lecturerDept && document.getElementById('settingLecturerDept')) document.getElementById('settingLecturerDept').value = s.lecturerDept;
        if (s.lecturerSubject && document.getElementById('settingLecturerSubject')) document.getElementById('settingLecturerSubject').value = s.lecturerSubject;
        if (s.lecturerTitle && document.getElementById('settingLecturerTitle')) document.getElementById('settingLecturerTitle').value = s.lecturerTitle;
        if (s.lecturerPhone && document.getElementById('settingLecturerPhone')) document.getElementById('settingLecturerPhone').value = s.lecturerPhone;
        if (s.fontSize && document.getElementById('settingFontSize')) {
          document.getElementById('settingFontSize').value = s.fontSize;
          applyFontSizePreference(s.fontSize);
        }
        if (s.sidebarCompact !== undefined && document.getElementById('settingSidebarCompact')) {
          document.getElementById('settingSidebarCompact').checked = s.sidebarCompact;
          toggleCompactSidebar(s.sidebarCompact);
        }
        if (s.showSeconds !== undefined && document.getElementById('settingShowSeconds')) {
          document.getElementById('settingShowSeconds').checked = s.showSeconds;
          toggleShowSeconds(s.showSeconds);
        }
      } catch (e) {
        console.warn("Could not load system settings:", e);
      }
    }

    async function testAiConnection() {
      const btn = document.getElementById('btnTestAiConn');
      const statusEl = document.getElementById('aiConnStatus');
      const endpoint = document.getElementById('settingAiEndpoint').value.trim();

      btn.disabled = true;
      btn.innerText = "Đang kiểm tra...";
      statusEl.innerHTML = `<span class="text-amber-700 font-medium inline-flex items-center gap-1.5">${uiIcon('spinner', 'ui-icon-xs ui-spin')} Đang kết nối tới ${escapeNotificationHtml(endpoint)}...</span>`;

      const startTime = Date.now();
      try {
        await fetch(endpoint, { method: "GET", mode: "no-cors" });
        const ping = Date.now() - startTime;
        statusEl.innerHTML = `<span class="text-emerald-700 font-semibold inline-flex items-center gap-1.5">${uiIcon('check-circle', 'ui-icon-xs')} Dịch vụ AI phản hồi (Độ trễ: ${ping}ms).</span>`;
      } catch (err) {
        statusEl.innerHTML = `<span class="text-slate-700 font-medium inline-flex items-center gap-1.5">${uiIcon('info', 'ui-icon-xs text-ictu')} Dịch vụ AI ngoại tuyến. Hệ thống LCMS vẫn hoạt động với mẫu câu hỏi cục bộ.</span>`;
      } finally {
        btn.disabled = false;
        btn.innerText = "Kiểm tra";
      }
    }
