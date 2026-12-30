// ==============================================================
// 8. EXAM MANAGEMENT, 4 VARIANTS & QUICK PREVIEW KIOSK
// ==============================================================
    async function handleGenerateVariants(examId) {
      return confirmStaffAction('Tạo 4 mã đề cho đề #' + examId + '?',
        'Các mã 101, 102, 103 và 104 sẽ đảo thứ tự câu hỏi và phương án A/B/C/D.', 'Tạo mã đề',
        () => generateExamVariants(examId));
    }

    async function generateExamVariants(examId) {
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/generate-variants`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ variantCount: 4 })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          showFloatingToast('Đã tạo các mã đề hoán vị.', 'success');
          loadExams();
        } else {
          showFloatingToast('Không tạo được mã đề. Kiểm tra lại đề thi.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Mất kết nối khi tạo mã đề.', 'danger');
      }
    }

    function onExamClassChanged(classId) {
      if (!classId) return;
      const c = currentClassesList.find(x => x.id == classId);
      if (c) {
        document.getElementById('examSubjectSelect').value = c.subjectId;
        onStudioSubjectChanged(String(c.subjectId));
        document.getElementById('examClassSelect').value = String(classId);
        onStudioClassChanged(String(classId));
      }
    }

    async function handleCreateExam(e) {
      e.preventDefault();
      await publishStudioExamNow();
    }

    let allLoadedExams = [];

    let examListVersion = 0;
    const examOperations = new Map();

    function examAccessMarkup(e) {
      return e.requiresOtp ? `
        <span data-otp-card class="inline-flex flex-wrap items-center gap-2">
          ${e.isActive && examOtpRemaining(e.otpExpiresAtUtc) && /^\d{6}$/.test(e.accessCode) ? `
            <span data-otp-secret>OTP: <b class="font-mono text-ictu font-bold select-all">${e.accessCode}</b>
              <button type="button" data-copy-otp class="ui-btn-sm ui-btn-blue-soft" onclick="copyExamOtp(this)">Sao chép</button>
            </span>` : ''}
          ${e.isActive ? `<span><span>Còn lại: </span><b class="font-mono tabular-nums" data-exam-otp-expires="${escapeNotificationHtml(e.otpExpiresAtUtc || '')}">${examOtpRemaining(e.otpExpiresAtUtc) ? '...' : 'Đã hết hạn'}</b></span>` : ''}
        </span>
      ` : `<span>Mã phòng (cố định): <b class="font-mono text-ictu">${escapeNotificationHtml(e.accessCode || '—')}</b></span>`;
    }

    let deskFocusExamId = null;
    let deskFocusOwner = '';

    function renderDeskExams(active) {
      const desk = document.getElementById('deskExams');
      if (desk) {
        const owner = currentUser?.email || '';
        if (deskFocusOwner !== owner) { deskFocusOwner = owner; deskFocusExamId = null; }
        const first = active.find(e => String(e.id) === deskFocusExamId) || active[0];
        desk.setAttribute('aria-label', 'Ca thi đang mở: ' + active.length);
        deskFocusExamId = first ? String(first.id) : null;
        const meta = e => [e.courseClassCode || e.subjectName || 'Toàn học phần', e.examMode === 'monitoring' ? 'Monitoring' : 'Kiosk',
          e.totalQuestions == null ? null : Number(e.totalQuestions) + ' câu hỏi'].filter(Boolean).map(escapeNotificationHtml).join(' · ');
        const extra = active.filter(e => String(e.id) !== deskFocusExamId).slice(0,5);
        if (!first) {
          desk.innerHTML = `<li class="desk-hero"><div class="desk-hero-top"><span class="desk-hero-state"><span aria-hidden="true" class="desk-state-dot"></span>Chưa mở phòng</span></div><div class="desk-hero-title"><strong>Sẵn sàng cho ca thi tiếp theo</strong><small class="desk-hero-meta">Chưa có ca thi đang mở. Chọn bài đánh giá để mở phòng thi.</small></div><div class="desk-hero-action"><button type="button" onclick="switchTab('exams')">Quản lý ca thi <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-chevron-right"></use></svg></button></div><figure class="desk-blueprint"><img src="/images/ictu-dashboard-blueprint-alpha.png" alt="" width="1448" height="1086"></figure></li><li class="desk-queue"><header><h3>Ca thi khác đang mở</h3><span>0 ca</span></header><ul><li class="desk-queue-empty">Không có ca thi đang mở.</li></ul><button class="desk-all-exams" type="button" onclick="switchTab('exams')">Quản lý tất cả ca thi</button></li>`;
        } else {
          const countdown = first.requiresOtp
            ? '<div><span class="hero-timer-value" data-desk-otp-expires="' + escapeNotificationHtml(first.otpExpiresAtUtc || '') + '">…</span><span class="hero-timer-label">Hạn OTP còn lại</span></div>'
            : '<div><span class="hero-timer-value hero-timer-fixed">Mã phòng cố định</span><span class="hero-timer-label">Mã truy cập của ca thi</span></div>';
          desk.innerHTML = `<li class="desk-hero">
            <div class="desk-hero-top desk-hero-top-active"><span class="desk-hero-state desk-hero-state-live"><span aria-hidden="true" class="desk-state-dot"></span>Đang mở phòng</span>${active.length > 1 ? `<div class="desk-hero-picker"><span aria-hidden="true">Đổi ca thi <b>${active.findIndex(e=>String(e.id)===deskFocusExamId)+1}/${active.length}</b></span><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"></path></svg><select id="deskExamSelect" aria-label="Chọn ca thi đang mở">${active.map(e=>`<option value="${Number(e.id)}"${String(e.id) === deskFocusExamId ? ' selected' : ''}>${escapeNotificationHtml([e.courseClassCode || e.subjectName, e.title].filter(Boolean).join(' · '))}</option>`).join('')}</select></div>` : ''}</div>
            <div class="desk-hero-title desk-hero-title-active"><strong title="${escapeNotificationHtml(first.title)}">${escapeNotificationHtml(first.title)}</strong><small class="desk-hero-meta"><span>${meta(first)}</span></small></div>
            <div class="desk-hero-action"><div class="desk-hero-timer"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-calendar-check"></use></svg>${countdown}</div>
              <button type="button" onclick="openExamReport(${Number(first.id)})">Báo cáo ca thi</button></div>
          <figure class="desk-blueprint"><img src="/images/ictu-dashboard-blueprint-alpha.png" alt="" width="1448" height="1086"></figure></li><li class="desk-queue"><header><h3>Ca thi khác đang mở</h3><span>${Math.max(0,active.length-1)} ca</span></header>
            <ul>${extra.map(e=>`<li><div><strong>${escapeNotificationHtml(e.title)}</strong><small>${meta(e)}</small></div><button type="button" onclick="openExamReport(${Number(e.id)})" aria-label="Báo cáo ${escapeNotificationHtml(e.title)}"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-chevron-right"></use></svg></button></li>`).join('') || '<li class="desk-queue-empty">Không có ca thi khác đang mở.</li>'}</ul>
            <button class="desk-all-exams" type="button" onclick="switchTab('exams')">Quản lý tất cả ca thi <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-chevron-right"></use></svg></button>
          </li>`;
          const selector = desk.querySelector('#deskExamSelect');
          if (selector) selector.addEventListener('change', () => {
            const next = active.find(e => String(e.id) === selector.value);
            if (!next) return;
            deskFocusExamId = String(next.id);
            renderDeskExams(allLoadedExams.filter(e => e.isActive));
            updateExamOtpCountdowns();
            desk.querySelector('#deskExamSelect')?.focus({preventScroll:true});
          });
        }
      }
    }

    function renderOpenExams() {
      const section = document.getElementById('openExams');
      if (!section) return;
      const active = allLoadedExams.filter(e => e.isActive);
      renderDeskExams(active);
      const toggle = document.getElementById('toggleOpenExams');
      const expanded = active.length > 3 && toggle.getAttribute('aria-expanded') === 'true';
      section.hidden = !active.length;
      document.getElementById('openExamsTitle').textContent = `Ca thi đang mở (${active.length})`;
      toggle.hidden = active.length <= 3;
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? 'Thu gọn' : 'Xem tất cả';
      toggle.onclick = () => {
        toggle.setAttribute('aria-expanded', String(!expanded));
        renderOpenExams();
      };
      document.getElementById('openExamRows').innerHTML = (expanded ? active : active.slice(0, 3)).map(exam => {
        const group = [exam.courseClassCode, exam.courseClassName].filter(Boolean).join(' — ');
        return `<li data-exam-id="${Number(exam.id)}">
          <div>
            <strong>${escapeNotificationHtml(exam.title)}</strong>
            ${escapeNotificationHtml(group || 'Toàn học phần')} · ${exam.examMode === 'monitoring' ? 'Monitoring' : 'Kiosk'}
          </div>
          <div class="room-access">
          ${examAccessMarkup(exam)}
          ${exam.requiresOtp ? `<div class="room-renew">
            <label>Hạn OTP
              <select data-open-choice="${Number(exam.id)}" onchange="syncRoomDuration(this)">
                ${[5,10,15].map(n => `<option value="${n}" ${selectedExamOtpMinutes(exam.id) === n ? 'selected' : ''}>${n} phút</option>`).join('')}
              </select>
            </label>
            <button type="button" class="ui-btn-sm ui-btn-blue-soft" onclick="reissueExamOtp(${Number(exam.id)})">Cấp lại OTP</button>
          </div>` : ''}
          </div>
        </li>`;
      }).join('');
      updateExamOtpCountdowns();
    }

    function examOtpRemaining(expiresAtUtc) {
      if (!expiresAtUtc) return 0;
      // SQLite can serialize UTC timestamps without a zone suffix.
      const utc = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(expiresAtUtc) ? expiresAtUtc : expiresAtUtc + 'Z';
      const remaining = Math.ceil((Date.parse(utc) - Date.now()) / 1000);
      return Number.isFinite(remaining) ? Math.max(0, remaining) : 0;
    }

    function updateExamOtpCountdowns() {
      document.querySelectorAll('[data-desk-otp-expires]').forEach(element => {
        const seconds = examOtpRemaining(element.dataset.deskOtpExpires);
        element.textContent = seconds ? `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}` : 'Đã hết hạn';
        const label = element.nextElementSibling;
        if (label) label.textContent = seconds ? 'Hạn OTP còn lại' : 'Cần cấp lại OTP nếu cho vào phòng';
      });
      document.querySelectorAll('[data-exam-otp-expires]').forEach(element => {
        const seconds = examOtpRemaining(element.dataset.examOtpExpires);
        element.previousElementSibling.hidden = !seconds;
        if (!seconds) element.closest('[data-otp-card]')?.querySelector('[data-otp-secret]')?.remove();
        element.textContent = seconds > 0
          ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
          : 'OTP đã hết hạn';
        element.classList.toggle('text-rose-700', seconds === 0);
      });
    }
    setInterval(updateExamOtpCountdowns, 1000);

    function syncRoomDuration(select) {
      const id = Number(select.dataset.openChoice || select.dataset.otpChoice);
      examOtpChoices.set(id, Number(select.value));
      document.querySelectorAll(`[data-open-choice="${id}"],[data-otp-choice="${id}"]`)
        .forEach(field => field.value = select.value);
    }

    function selectedExamOtpMinutes(examId) {
      if (examOtpChoiceOwner !== currentUser?.email) return 15;
      return Number(document.getElementById(`examOtpMinutes-${examId}`)?.value || examOtpChoices.get(Number(examId)) || 15);
    }

    function examToast(message, error = false) {
      const region = document.getElementById('examToastRegion');
      if (!region) return;
      region.querySelectorAll('[data-toast-type=success]').forEach(t => t.remove());
      // Keep repeated actions from stacking over the exam controls.
      for (const toast of region.children) {
        if (toast.dataset.message === message && error) return;
      }
      showFloatingToast(message, error ? 'danger' : 'success', {
        region: region.id, persistent: error
      });
      region.lastElementChild.dataset.message = message;
    }

    async function copyExamOtp(button) {
      const card = button.closest('[data-otp-card]');
      const expires = card?.querySelector('[data-exam-otp-expires]')?.dataset.examOtpExpires;
      if (!button.isConnected || !examOtpRemaining(expires)) {
        updateExamOtpCountdowns();
        return;
      }
      try {
        await navigator.clipboard.writeText(card.querySelector('[data-otp-secret] b').textContent);
        examToast('Đã sao chép OTP');
      } catch {
        examToast('Không thể sao chép. Hãy chọn mã và sao chép thủ công.', true);
      }
    }

    // Serialize writes per exam. Independent rooms can still update concurrently.
    const unverifiedRooms = new Set();
    function changeExamOtp(examId, reissue = false) {
      const id = Number(examId);
      const minutes = selectedExamOtpMinutes(id);
      const previous = examOperations.get(id) || Promise.resolve();
      const operation = previous.then(() => applyExamOtp(id, reissue, minutes)).finally(() => {
        if (examOperations.get(id) === operation) examOperations.delete(id);
        syncMonitorToggle();
      });
      examOperations.set(id, operation);
      syncMonitorToggle();
      return operation;
    }

    function examOtpFailure(status) {
      const messages = {
        400: 'Không thể cập nhật (400). Hãy kiểm tra thời hạn OTP: 5, 10 hoặc 15 phút.',
        401: 'Không còn phiên đăng nhập (401). Hãy đăng nhập lại bằng tài khoản giảng viên.',
        403: 'Không có quyền cập nhật ca này (403). Hãy kiểm tra tài khoản phụ trách lớp.',
        404: 'Không tìm thấy ca thi (404). Hãy tải lại danh sách ca.',
        409: 'Không cập nhật được trạng thái ca thi (409). Hãy tải lại danh sách trước khi thử lại.',
        429: 'Không thể cập nhật do gửi quá nhiều yêu cầu (429). Hãy đợi rồi kiểm tra lại trạng thái ca.'
      };
      return messages[status] || (status >= 500
        ? 'Không xác nhận được trạng thái ca do lỗi máy chủ (' + status + '). Hãy kiểm tra lại danh sách trước khi bấm lại.'
        : 'Không thể cập nhật phòng thi' + (status && status !== 200 ? ' (' + status + ')' : '') + '.');
    }

    async function applyExamOtp(examId, reissue, minutes) {
      const action = reissue ? 'reissue-otp' : 'toggle-status';
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/${action}?otpMinutes=${minutes}`, { method: 'POST' });
        const data = await res.json().catch(() => null);
        if (!res.ok || data?.success !== true || (!reissue && typeof data.isActive !== 'boolean')) {
          const uncertain = res.status >= 500 || (res.ok && data?.success !== false);
          if (uncertain || (!reissue && res.status === 403)) {
            unverifiedRooms.add(examId);
            await loadExams();
          }
          examToast(uncertain && res.ok
            ? 'Không xác nhận được trạng thái ca. Hãy kiểm tra danh sách trước khi bấm lại.'
            : examOtpFailure(res.status), true);
          return false;
        }
        const exam = allLoadedExams.find(e => Number(e.id) === examId);
        ++examListVersion; // Discard GET responses started before this write completed.
        const loading = document.getElementById('examLoadStatus');
        if (loading?.getAttribute('aria-busy') === 'true') loading.hidden = true;
        if (exam) {
          unverifiedRooms.delete(examId);
          exam.isActive = reissue || data.isActive;
          exam.accessCode = data.accessCode;
          exam.otpExpiresAtUtc = data.otpExpiresAtUtc;
          renderOpenExams();
          filterExamsView();
        } else {
          await loadExams();
        }
        examToast(reissue ? 'Đã cấp lại OTP' : data.isActive ? 'Đã mở bài thi' : 'Đã đóng phòng');
        return true;
      } catch {
        // A lost response does not prove the server failed to toggle. Refresh, never retry POST automatically.
        unverifiedRooms.add(examId);
        await loadExams();
        examToast('Không xác nhận được thao tác do lỗi kết nối. Hãy kiểm tra trạng thái ca trước khi bấm lại.', true);
        return false;
      }
    }

    async function reissueExamOtp(examId) {
      await changeExamOtp(examId, true);
    }

    function syncMonitorToggle() {
      const button = document.getElementById('monitorToggle');
      if (!button) return;
      const id = Number(document.getElementById('monitorExamSelect').value);
      const active = allLoadedExams.find(e => Number(e.id) === id)?.isActive;
      const pending = examOperations.has(id);
      const known = id && !unverifiedRooms.has(id) && typeof active === 'boolean';
      const badge = document.getElementById('monitorRoomBadge');
      const select = document.getElementById('monitorExamSelect');
      select.previousElementSibling.textContent = id ? select.selectedOptions[0].text : 'Chọn ca thi';
      badge.hidden = !id;
      badge.dataset.locked = String(Boolean(known && !active && !pending));
      badge.textContent = pending ? 'Đang cập nhật' : !known ? 'Chưa xác minh' : active ? 'Đang mở' : 'Đã khóa';
      button.disabled = pending || !known;
      const icon = button.querySelector('svg');
      icon.style.display = known && !pending ? '' : 'none';
      icon.querySelector('use').setAttribute('href', active ? '#ic-lock' : '#ic-unlock');
      button.querySelector('span').textContent = pending ? 'Đang xử lý…'
        : !id ? 'Chọn ca thi' : !known ? 'Chưa xác minh'
        : active ? 'Khóa phòng' : 'Mở phòng';
    }

    function syncExamDependentControls() {
      syncMonitorToggle();
      const monitorId = document.getElementById('monitorExamSelect')?.value;
      const reportId = document.getElementById('reportExamSelect')?.value;
      document.querySelectorAll('[data-requires-exam]:not(#monitorToggle)').forEach(button => { button.disabled = !monitorId; });
      document.querySelectorAll('[data-requires-report]').forEach(button => { button.disabled = !reportId; });
    }

    function openExamReport(examId) {
      const reportSelect = document.getElementById('reportExamSelect');
      if (reportSelect) reportSelect.value = String(examId);
      currentExamId = Number(examId);
      syncExamDependentControls();
      switchTab('reports');
    }

    async function loadExams() {
      const version = ++examListVersion;
      const status = document.getElementById('examLoadStatus');
      if (status) {
        status.hidden = false;
        status.setAttribute('aria-busy', 'true');
        status.textContent = 'Đang tải danh sách ca thi…';
      }
      try {
        const res = await fetch("/api/lecturer/exams");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const exams = await res.json();
        if (!Array.isArray(exams)) throw new Error('Danh sách ca thi không đúng định dạng.');
        if (version !== examListVersion) return;
        allLoadedExams = exams;
        unverifiedRooms.clear();
        renderOpenExams();

        const monSelect = document.getElementById('monitorExamSelect');
        if (monSelect) {
          const selected = monSelect.value;
          monSelect.replaceChildren(new Option('-- Chọn ca thi --', ''),
            ...allLoadedExams.map(e => new Option(e.title || `Ca thi #${e.id}`, String(e.id))));
          monSelect.value = allLoadedExams.some(e => String(e.id) === selected) ? selected : '';
        }

        const reportSelect = document.getElementById('reportExamSelect');
        if (reportSelect) {
          const selected = reportSelect.value || (currentExamId ? String(currentExamId) : '');
          reportSelect.replaceChildren(new Option('-- Chọn ca thi --', ''),
            ...allLoadedExams.map(e => new Option(e.title || `Ca thi #${e.id}`, String(e.id))));
          reportSelect.value = allLoadedExams.some(e => String(e.id) === selected) ? selected : '';
          if (!reportSelect.value) currentExamId = null;
        }
        syncExamDependentControls();

        const filterSub = document.getElementById('examFilterSubject');
        const filterCls = document.getElementById('examFilterClass');

        if (filterSub) {
          const subjects = {};
          allLoadedExams.forEach(e => {
            if (e.subjectId) subjects[e.subjectId] = e.subjectName || `Học phần #${e.subjectId}`;
          });
          const currentVal = filterSub.value;
          filterSub.replaceChildren(new Option('Tất cả học phần', 'all'),
            ...Object.keys(subjects).map(sid => new Option(subjects[sid], sid)));
          if (subjects[currentVal]) filterSub.value = currentVal;
        }

        if (filterCls) {
          const classes = {};
          allLoadedExams.forEach(e => {
            if (e.courseClassCode) classes[e.courseClassCode] = `${e.courseClassCode} — ${e.courseClassName || ''}`;
          });
          const currentVal = filterCls.value;
          filterCls.replaceChildren(new Option('Tất cả lớp học phần', 'all'),
            ...Object.keys(classes).map(cc => new Option(classes[cc], cc)));
          if (classes[currentVal]) filterCls.value = currentVal;
        }

        filterExamsView();
        if (status) status.hidden = true;
      } catch (e) {
        if (version !== examListVersion) return;
        const desk = document.getElementById('deskExams');
        if (desk) desk.innerHTML = '<li class="desk-empty">Không tải được danh sách ca thi. Mở Quản lý đề &amp; ca thi để thử lại.</li>';
        if (status) {
          status.setAttribute('aria-busy','false');
          status.hidden = false;
          status.textContent = 'Không tải được ca thi. Dữ liệu hiện có có thể đã cũ. Chọn Làm mới để thử lại.';
          if (!allLoadedExams.length) document.getElementById('examsListContainer')?.replaceChildren();
        }
      }
    }

    const examOtpChoices = new Map();
    let examOtpChoiceOwner;
    function resetExamOtpChoices() { examOtpChoices.clear(); examOtpChoiceOwner = undefined; }
    function filterExamsView() {
      const sameOwner = examOtpChoiceOwner === currentUser?.email;
      if (!sameOwner) examOtpChoices.clear();
      examOtpChoiceOwner = currentUser?.email;
      if (sameOwner) document.querySelectorAll('[data-otp-choice]').forEach(el => examOtpChoices.set(Number(el.dataset.otpChoice), Number(el.value)));
      const container = document.getElementById('examsListContainer');
      if (!container) return;

      const subFilter = document.getElementById('examFilterSubject')?.value || 'all';
      const clsFilter = document.getElementById('examFilterClass')?.value || 'all';
      const searchTxt = (document.getElementById('examSearchInput')?.value || '').trim().toLowerCase();

      const filtered = allLoadedExams.filter(e => {
        if (subFilter !== 'all' && String(e.subjectId) !== subFilter) return false;
        if (clsFilter !== 'all' && (e.courseClassCode || '') !== clsFilter) return false;
        if (searchTxt) {
          const matchTitle = (e.title || '').toLowerCase().includes(searchTxt);
          const matchCode = (e.accessCode || '').toLowerCase().includes(searchTxt);
          const matchSubject = (e.subjectName || '').toLowerCase().includes(searchTxt);
          const matchClass = (e.courseClassCode || '').toLowerCase().includes(searchTxt);
          if (!matchTitle && !matchCode && !matchSubject && !matchClass) return false;
        }
        return true;
      });

      let totalSub = 0;
      allLoadedExams.forEach(e => { totalSub += (e.totalSubmissions || 0); });
      const statSubEl = document.getElementById('statSubmissions');
      if (statSubEl) statSubEl.innerText = totalSub;

      if (filtered.length === 0) {
        container.innerHTML = `
          <div class="py-10 text-center bg-slate-50 rounded-lg border border-dashed border-slate-300 space-y-2">
            <div class="inline-flex items-center justify-center w-10 h-10 rounded-full bg-white border border-slate-200 text-slate-400">
              ${uiIcon('folder', 'ui-icon-md')}
            </div>
            <p class="text-xs font-semibold text-slate-700">Không tìm thấy ca thi nào phù hợp với điều kiện lọc.</p>
            <button type="button" onclick="document.getElementById('examFilterSubject').value='all'; document.getElementById('examFilterClass').value='all'; document.getElementById('examSearchInput').value=''; filterExamsView();" class="ui-btn-sm ui-btn-secondary">
              Đặt lại bộ lọc
            </button>
          </div>
        `;
        return;
      }

      const groupsBySubject = {};
      filtered.forEach(e => {
        const subKey = e.subjectName || "Học phần chung";
        if (!groupsBySubject[subKey]) groupsBySubject[subKey] = [];
        groupsBySubject[subKey].push(e);
      });

      let html = '';
      for (const [subjectName, subjectExams] of Object.entries(groupsBySubject)) {
        const groupsByClass = {};
        subjectExams.forEach(e => {
          const classKey = e.courseClassCode ? `Lớp ${e.courseClassCode}${e.courseClassName ? ' — ' + e.courseClassName : ''}` : "Đề thi dùng chung toàn học phần";
          if (!groupsByClass[classKey]) groupsByClass[classKey] = [];
          groupsByClass[classKey].push(e);
        });

        html += `
          <div class="exam-subject">
            <div class="bg-white px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                <span class="w-8 h-8 rounded-md bg-blue-50 text-ictu border border-blue-200 grid place-items-center shrink-0">
                  ${uiIcon('book-open', 'ui-icon-xs')}
                </span>
                <div class="min-w-0">
                  <h4 class="text-sm font-bold text-slate-900 truncate">${escapeNotificationHtml(subjectName)}</h4>
                  <p class="text-[11px] text-slate-500">Mã học phần: <b class="font-mono text-slate-700">${escapeNotificationHtml(subjectExams[0]?.subjectCode || '—')}</b></p>
                </div>
              </div>
              <span class="exam-total-count"><strong>${subjectExams.length}</strong><span>đề thi</span></span>
            </div>

            <div class="p-4 space-y-4">
        `;

        for (const [className, classExams] of Object.entries(groupsByClass)) {
          html += `
            <div class="space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
                  ${uiIcon('users', 'text-slate-500 ui-icon-xs')}
                  <span>${escapeNotificationHtml(className)}</span>
                </span>
                <span class="text-xs text-slate-500 font-medium tabular-nums">${classExams.length} ca thi</span>
              </div>

              <div class="space-y-2.5">
          `;

          classExams.forEach(e => {
            html += `
              <div data-exam-id="${Number(e.id)}" class="exam-line">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="space-y-1 min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <h5 class="text-sm font-bold text-slate-900">${escapeNotificationHtml(e.title)}</h5>
                      <span class="exam-room-state ${e.isActive ? 'is-open' : 'is-closed'}">
                        ${e.isActive ? uiIcon('unlock', 'ui-icon-xs') + '<span>Đang mở phòng</span>' : uiIcon('lock', 'ui-icon-xs') + '<span>Đã đóng</span>'}
                      </span>
                    </div>

                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>Thời lượng: <b class="text-slate-800">${Number(e.durationMinutes)} phút</b></span>
                      <span class="text-slate-300">·</span>
                      <span>Chế độ: <b class="text-slate-800">${e.examMode === 'monitoring' ? 'Monitoring' : 'Kiosk'}</b></span>
                      <span class="text-slate-300">·</span>
                      <span>Số câu: <b class="text-slate-800">${Number(e.totalQuestions)}</b></span>
                      <span class="text-slate-300">·</span>
                      ${examAccessMarkup(e)}
                      <span class="text-slate-300">·</span>
                      <span>Đã nộp: <b class="tabular-nums">${e.totalSubmissions == null ? 'Chưa có dữ liệu' : Number(e.totalSubmissions) + ' bài'}</b></span>
                    </div>
                  </div>
                </div>

                <!-- Clean, Uniform Single-Row Action Bar -->
                <div class="exam-actions pt-2.5 border-t border-slate-100">
                  <div class="exam-room-actions" role="group" aria-label="Điều hành ca thi ${Number(e.id)}">
                    <span class="exam-action-label">Điều hành</span>
                    ${e.requiresOtp ? `
                      <div class="toolbar-field">
                        <label for="examOtpMinutes-${Number(e.id)}">Hạn OTP:</label>
                        <select data-otp-choice="${Number(e.id)}" onchange="syncRoomDuration(this)" id="examOtpMinutes-${Number(e.id)}" aria-label="Thời hạn OTP ca thi ${Number(e.id)}" class="exam-otp-duration">
                          <option value="5" ${(examOtpChoices.get(Number(e.id)) || 15) === 5 ? "selected" : ""}>5 phút</option>
                          <option value="10" ${(examOtpChoices.get(Number(e.id)) || 15) === 10 ? "selected" : ""}>10 phút</option>
                          <option value="15" ${(examOtpChoices.get(Number(e.id)) || 15) === 15 ? "selected" : ""}>15 phút</option>
                        </select>
                      </div>
                    ` : ''}
                    <button type="button" onclick="toggleExamActive(${Number(e.id)})" class="ui-btn-sm ${e.isActive ? 'ui-btn-amber-soft' : 'ui-btn-success'}">
                      ${e.isActive ? uiIcon('lock', 'ui-icon-xs') + '<span>Đóng phòng</span>' : uiIcon('unlock', 'ui-icon-xs') + '<span>Mở bài thi</span>'}
                    </button>
                    ${e.requiresOtp && e.isActive ? `<button type="button" onclick="reissueExamOtp(${Number(e.id)})" class="ui-btn-sm ui-btn-blue-soft">Cấp lại OTP</button>` : ''}
                    <button type="button" onclick="extendExamTime(${Number(e.id)}, 10)" class="ui-btn-sm ui-btn-secondary" title="Cộng thêm 10 phút làm bài">+10 phút</button>
                  </div>

                  <div class="exam-review-actions" role="group" aria-label="Kết quả ca thi ${Number(e.id)}">
                    <span class="exam-action-label">Kết quả</span>
                    <button type="button" onclick="openQuickExamPreview(${Number(e.id)})" class="ui-btn-sm ui-btn-secondary">
                      ${uiIcon('eye', 'ui-icon-xs')}
                      <span>Xem thử</span>
                    </button>
                    <button type="button" onclick="exportExcelScores(${Number(e.id)})" class="ui-btn-sm ui-btn-secondary" title="Tải bảng điểm CSV">
                      ${uiIcon('download', 'ui-icon-xs')}
                      <span>CSV</span>
                    </button>
                    <button type="button" onclick="openExamReport(${Number(e.id)})" class="ui-btn-sm ui-btn-primary">
                      ${uiIcon('bar-chart', 'ui-icon-xs')}
                      <span>Báo cáo</span>
                    </button>
                  </div>
                </div>
              </div>
            `;
          });

          html += `
              </div>
            </div>
          `;
        }

        html += `
            </div>
          </div>
        `;
      }

      container.innerHTML = html;
      updateExamOtpCountdowns();
    }

    // ==========================================
    // QUICK EXAM PREVIEW
    // ==========================================
    let previewExamData = null;
    let previewCurrentQuestionIndex = 0;
    let previewVersion=0;


    function previewState(message) {
      previewExamData=null;
      const action=document.getElementById('btnTogglePreviewExam');
      action.disabled=true;
      action.textContent='Điều khiển phòng';
      action.className='ui-btn ui-btn-secondary';
      document.getElementById('previewExamTitle').textContent=message;
      document.getElementById('previewTimerDisplay').textContent='Xem thử';
      for(const id of ['previewSubjectName','previewDuration','previewTotalQuestions','previewExamStatusBadge'])
        document.getElementById(id).textContent='—';
      for(const id of ['previewQuestionContainer','previewNavBubbles'])
        document.getElementById(id).replaceChildren();
    }

    async function openQuickExamPreview(examId) {
      showLecturerDialog('modal-exam-preview',closeQuickExamPreview);
      document.getElementById('previewExamSelect').replaceChildren();
      previewState('Đang tải danh sách đề…');
      await populatePreviewExamSelect(examId);
    }

    function closeQuickExamPreview() {
      ++previewVersion;
      previewExamData=null;
      hideLecturerDialog('modal-exam-preview');
    }

    async function populatePreviewExamSelect(preselectExamId) {
      const version=++previewVersion;
      try {
        const res = await fetch("/api/lecturer/exams");
        const exams = await res.json();
        if(version!==previewVersion)return;
        const sel = document.getElementById('previewExamSelect');
        sel.replaceChildren(...exams.map(e => new Option(
          `${e.title} (${e.totalQuestions} câu · ${e.durationMinutes}p)`, String(e.id))));

        const targetId = preselectExamId || (exams.length > 0 ? exams[0].id : null);
        if (targetId && exams.some(e=>Number(e.id)===Number(targetId))) {
          sel.value = targetId;
          await loadPreviewExam(targetId);
        } else previewState(exams.length?'Đề không còn trong danh sách.':'Chưa có đề thi.');
      } catch (err) {
        if(version===previewVersion)previewState('Không tải được danh sách đề.');
      }
    }

    async function loadPreviewExam(examId) {
      const version=++previewVersion;
      previewState(examId?'Đang tải đề…':'Chọn đề thi');
      if (!examId) return;
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/preview`);
        if(version!==previewVersion)return;
        if (!res.ok) {
          previewState('Không thể tải thông tin ca thi.');
          return;
        }
        const data=await res.json();
        if(version!==previewVersion)return;
        if(Number(data.examId)!==Number(examId))return previewState('Không xác nhận được đề thi.');
        previewExamData=data;
        document.getElementById('btnTogglePreviewExam').disabled=false;
        document.getElementById('previewExamTitle').innerText = previewExamData.title;
        document.getElementById('previewSubjectName').innerText = previewExamData.subjectName || 'Chưa phân loại';
        document.getElementById('previewTotalQuestions').innerText = previewExamData.totalQuestions;
        document.getElementById('previewDuration').innerText = previewExamData.durationMinutes;

        const badge = document.getElementById('previewExamStatusBadge');
        const toggleBtn = document.getElementById('btnTogglePreviewExam');
        if (previewExamData.isActive) {
          badge.className = "text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200";
          badge.innerText = "Đang mở cho sinh viên";
          toggleBtn.innerHTML = `${uiIcon('lock', 'ui-icon-xs')} <span>Đóng ca thi</span>`;
          toggleBtn.className = "ui-btn ui-btn-amber-soft";
        } else {
          badge.className = "text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200";
          badge.innerText = "Đang khóa";
          toggleBtn.innerHTML = `${uiIcon('unlock', 'ui-icon-xs')} <span>Duyệt &amp; Mở phòng thi</span>`;
          toggleBtn.className = "ui-btn ui-btn-success";
        }

        document.getElementById('previewTimerDisplay').textContent='Xem thử · '+previewExamData.durationMinutes+' phút';

        renderPreviewBubbles();
        previewCurrentQuestionIndex = 0;
        renderPreviewQuestion(0);
      } catch (err) {
        if(version===previewVersion)previewState('Không tải được đề thi.');
      }
    }

    function renderPreviewBubbles() {
      const container = document.getElementById('previewNavBubbles');
      if (!previewExamData || !previewExamData.questions) return;
      container.innerHTML = previewExamData.questions.map((_, idx) => `
        <button type="button" onclick="renderPreviewQuestion(${idx})" id="previewBubble_${idx}" class="w-8 h-8 rounded-md text-xs font-bold border transition shrink-0 ${idx === 0 ? 'bg-ictu text-white border-ictu' : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-ictu'}">
          ${idx + 1}
        </button>
      `).join("");
    }

    function renderPreviewQuestion(index) {
      if (!previewExamData || !previewExamData.questions || !previewExamData.questions[index]) return;
      previewCurrentQuestionIndex = index;

      previewExamData.questions.forEach((_, idx) => {
        const b = document.getElementById(`previewBubble_${idx}`);
        if (b) {
          b.className = idx === index
            ? "w-8 h-8 rounded-md text-xs font-bold border transition shrink-0 bg-ictu text-white border-ictu"
            : "w-8 h-8 rounded-md text-xs font-bold border transition shrink-0 bg-slate-50 text-slate-700 border-slate-200 hover:border-ictu";
        }
      });

      const q = previewExamData.questions[index];
      const container = document.getElementById('previewQuestionContainer');

      let typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-ictu border border-blue-200">Trắc nghiệm</span>`;
      if (q.questionType === 'code') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">Lập trình</span>`;
      if (q.questionType === 'essay') typeBadge = `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">Tự luận</span>`;

      const diffBadge = `<span class="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700">${escapeNotificationHtml(q.difficulty || 'Nhận biết')}</span>`;
      const cloBadge = `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-800 font-mono">${escapeNotificationHtml(q.clo || 'CLO1')}</span>`;

      let interactiveBodyHtml = "";

      if (q.questionType === 'mcq' && q.options) {
        interactiveBodyHtml = `
          <div class="space-y-2 mt-3">
            ${q.options.map((opt) => {
              const letter = opt.substring(0, 1);
              const isCorrect = q.correctAnswer && (q.correctAnswer.trim().toUpperCase() === letter.toUpperCase() || q.correctAnswer.trim() === opt.trim());
              return `
                <div class="p-3 border rounded-lg flex items-center justify-between gap-2 text-xs font-medium cursor-pointer transition ${isCorrect ? 'border-emerald-300 bg-emerald-50/60' : 'border-slate-200 hover:border-slate-300 bg-white'}" onclick="highlightPreviewChoice('${escapeNotificationHtml(letter)}', ${Boolean(isCorrect)})">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <span class="w-6 h-6 rounded-full flex items-center justify-center font-bold shrink-0 ${isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-700'}">${escapeNotificationHtml(letter)}</span>
                    <span class="text-slate-800">${escapeNotificationHtml(opt)}</span>
                  </div>
                  ${isCorrect ? `<span class="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0">${uiIcon('check-circle', 'ui-icon-xs')} Đáp án đúng</span>` : ''}
                </div>
              `;
            }).join("")}
          </div>
          ${q.explanation ? `
            <div class="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700">
              <strong class="block text-slate-900 mb-0.5">Giải thích đáp án:</strong>
              <p>${escapeNotificationHtml(q.explanation)}</p>
            </div>
          ` : ''}
        `;
      } else if (q.questionType === 'code') {
        interactiveBodyHtml = `
          <div class="mt-3 space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-slate-700">Khung soạn thảo mã nguồn của thí sinh:</span>
              <button type="button" onclick="testPreviewCodeRun()" class="ui-btn-sm ui-btn-primary">
                ${uiIcon('play', 'ui-icon-xs')}
                <span>Kiểm tra khung code</span>
              </button>
            </div>
            <textarea id="previewCodeEditor" rows="7" class="w-full font-mono text-xs p-3 !bg-slate-900 !text-emerald-300 !border-slate-800 rounded-lg" spellcheck="false">${escapeNotificationHtml(q.codeStarter || '-- Khung mã nguồn sinh viên')}</textarea>
            <div id="previewCodeOutput" class="hidden p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-xs text-slate-800"></div>
          </div>
        `;
      } else {
        interactiveBodyHtml = `
          <div class="mt-3 space-y-2.5">
            <span class="block text-xs font-semibold text-slate-700">Khung trả lời tự luận của sinh viên:</span>
            <textarea rows="4" class="w-full text-xs p-3 border border-slate-300 rounded-lg bg-slate-50" placeholder="Sinh viên nhập bài làm tự luận tại đây..."></textarea>
            ${q.rubric ? `
              <div class="p-3 bg-blue-50/60 border border-blue-200 rounded-lg text-xs text-slate-800">
                <strong class="block text-ictu mb-0.5">Tiêu chí chấm điểm (Rubric):</strong>
                <p class="whitespace-pre-wrap">${escapeNotificationHtml(q.rubric)}</p>
              </div>
            ` : ''}
          </div>
        `;
      }

      container.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-bold text-slate-900 uppercase">Câu ${index + 1} / ${previewExamData.questions.length}</span>
            ${typeBadge}
            ${cloBadge}
            ${diffBadge}
          </div>
          <span class="text-xs font-bold text-ictu font-mono">${q.maxScore || 2.5} điểm</span>
        </div>

        <div class="bg-slate-50 p-4 rounded-lg border border-slate-200">
          <p class="text-sm font-semibold text-slate-900 leading-relaxed whitespace-pre-line">${escapeNotificationHtml(q.questionText)}</p>
        </div>

        ${interactiveBodyHtml}
      `;
    }

    function navigatePreviewQuestion(delta) {
      if (!previewExamData || !previewExamData.questions) return;
      const nextIdx = previewCurrentQuestionIndex + delta;
      if (nextIdx >= 0 && nextIdx < previewExamData.questions.length) {
        renderPreviewQuestion(nextIdx);
      }
    }

    function highlightPreviewChoice(letter, isCorrect) {
      showFloatingToast(isCorrect ? 'Phương án đã chọn chính xác.' : 'Phương án chưa chính xác.');
    }

    function testPreviewCodeRun() {
      const out = document.getElementById('previewCodeOutput');
      out.classList.remove('hidden');
      out.innerHTML = `<span class="text-emerald-700 font-semibold inline-flex items-center gap-1">${uiIcon('check-circle', 'ui-icon-xs')} Khung soạn thảo hoạt động bình thường.</span>`;
    }

    async function togglePreviewExamStatusFromModal() {
      const exam=previewExamData,version=previewVersion;
      if(!exam || examOperations.has(Number(exam.examId)))return;
      const label=exam.isActive?'Đóng phòng thi':'Mở phòng thi';
      await confirmStaffAction(label+' thật?',exam.title+' · Thao tác thay đổi quyền vào phòng của sinh viên.',label,async()=>{
        if(version!==previewVersion||exam!==previewExamData||examOperations.has(Number(exam.examId)))return;
        document.getElementById('btnTogglePreviewExam').disabled=true;
        await changeExamOtp(exam.examId);
        if(version===previewVersion)await loadPreviewExam(exam.examId);
      });
    }

    async function extendExamTime(examId, minutes) {
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/extend-time`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ additionalMinutes: minutes })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error();
        showFloatingToast('Đã gia hạn thời gian làm bài.', 'success');
        loadExams();
      } catch (err) {
        showFloatingToast('Không xác nhận được gia hạn. Kiểm tra ca thi trước khi thử lại.', 'danger');
      }
    }

    async function toggleExamActive(examId) {
      await changeExamOtp(examId);
    }
