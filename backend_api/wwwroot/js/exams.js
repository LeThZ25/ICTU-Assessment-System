// ==============================================================
// 8. EXAM MANAGEMENT, 4 VARIANTS & QUICK PREVIEW KIOSK
// ==============================================================
    async function handleGenerateVariants(examId) {
      if (!confirm("Hệ thống sẽ tạo 4 biến thể đề thi (101, 102, 103, 104) với thứ tự câu hỏi và phương án A/B/C/D được hoán vị ngẫu nhiên. Bạn có muốn tiếp tục?")) return;
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/generate-variants`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ variantCount: 4 })
        });
        const data = await res.json();
        if (data.success) {
          alert(`Thành công: ${data.message}\nCác mã đề: ${data.variantExamCodes.join(", ")}`);
          loadExams();
        } else {
          alert("Lỗi tạo mã đề: " + data.message);
        }
      } catch (err) {
        alert("Lỗi kết nối: " + err.message);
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

    function examOtpRemaining(expiresAtUtc) {
      if (!expiresAtUtc) return 0;
      const remaining = Math.ceil((Date.parse(expiresAtUtc) - Date.now()) / 1000);
      return Number.isFinite(remaining) ? Math.max(0, remaining) : 0;
    }

    function updateExamOtpCountdowns() {
      document.querySelectorAll('[data-exam-otp-expires]').forEach(element => {
        const seconds = examOtpRemaining(element.dataset.examOtpExpires);
        element.textContent = seconds > 0
          ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
          : 'Đã hết hạn';
        element.classList.toggle('text-rose-700', seconds === 0);
      });
    }
    setInterval(updateExamOtpCountdowns, 1000);

    function selectedExamOtpMinutes(examId) {
      return Number(document.getElementById(`examOtpMinutes-${examId}`)?.value || 15);
    }

    async function changeExamOtp(examId, reissue = false) {
      const minutes = selectedExamOtpMinutes(examId);
      const action = reissue ? 'reissue-otp' : 'toggle-status';
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/${action}?otpMinutes=${minutes}`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok || data.success === false) throw new Error(data.message || `HTTP ${res.status}`);
        await loadExams();
        alert(data.accessCode && data.requiresOtp !== false
          ? `${data.message}\nOTP: ${data.accessCode}\nCó hiệu lực ${minutes} phút.`
          : data.message);
        return true;
      } catch (error) {
        alert(`Không thể cập nhật phòng thi: ${error.message}`);
        return false;
      }
    }

    async function reissueExamOtp(examId) {
      await changeExamOtp(examId, true);
    }

    function syncExamDependentControls() {
      const monitorId = document.getElementById('monitorExamSelect')?.value;
      const reportId = document.getElementById('reportExamSelect')?.value;
      document.querySelectorAll('[data-requires-exam]').forEach(button => { button.disabled = !monitorId; });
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
      try {
        const res = await fetch("/api/lecturer/exams");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const exams = await res.json();
        if (!Array.isArray(exams)) throw new Error('Danh sách ca thi không đúng định dạng.');
        allLoadedExams = exams;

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
      } catch (e) {
        console.error("Error loading exams:", e);
      }
    }

    function filterExamsView() {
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
          <div class="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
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
              <span class="px-2.5 py-0.5 rounded bg-blue-50 text-ictu border border-blue-200 text-xs font-semibold whitespace-nowrap tabular-nums">
                ${subjectExams.length} đề thi
              </span>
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
              <div class="p-4 bg-white border border-slate-200 hover:border-slate-300 rounded-lg space-y-3 transition">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="space-y-1 min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <h5 class="text-sm font-bold text-slate-900">${escapeNotificationHtml(e.title)}</h5>
                      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${e.isActive ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-600 border border-slate-200'}">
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
                      ${e.requiresOtp ? `
                        <span>OTP: <b class="font-mono text-ictu font-bold px-1.5 py-0.5 rounded bg-blue-50 border border-blue-200">${e.isActive && examOtpRemaining(e.otpExpiresAtUtc) > 0 ? escapeNotificationHtml(e.accessCode || '—') : 'Chưa có OTP hợp lệ'}</b></span>
                        ${e.isActive ? `<span>Còn lại: <b class="font-mono tabular-nums" data-exam-otp-expires="${escapeNotificationHtml(e.otpExpiresAtUtc || '')}">${examOtpRemaining(e.otpExpiresAtUtc) ? '...' : 'Đã hết hạn'}</b></span>` : ''}
                      ` : `<span>Mã phòng: <b class="font-mono text-ictu">${escapeNotificationHtml(e.accessCode || '—')}</b></span>`}
                      <span class="text-slate-300">·</span>
                      <span>Đã nộp: <b class="text-emerald-700 font-bold tabular-nums">${Number(e.totalSubmissions || 0)}</b> bài</span>
                    </div>
                  </div>
                </div>

                <!-- Clean, Uniform Single-Row Action Bar -->
                <div class="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-2">
                    ${e.requiresOtp ? `
                      <div class="toolbar-field">
                        <label for="examOtpMinutes-${Number(e.id)}">Hạn OTP:</label>
                        <select id="examOtpMinutes-${Number(e.id)}" aria-label="Thời hạn OTP ca thi ${Number(e.id)}" class="!min-h-[32px] !py-1 !text-xs">
                          <option value="5">5 phút</option>
                          <option value="10">10 phút</option>
                          <option value="15" selected>15 phút</option>
                        </select>
                      </div>
                    ` : ''}
                    <button type="button" onclick="toggleExamActive(${Number(e.id)})" class="ui-btn-sm ${e.isActive ? 'ui-btn-amber-soft' : 'ui-btn-success'}">
                      ${e.isActive ? uiIcon('lock', 'ui-icon-xs') + '<span>Đóng phòng</span>' : uiIcon('unlock', 'ui-icon-xs') + '<span>Mở bài thi</span>'}
                    </button>
                    ${e.requiresOtp && e.isActive ? `<button type="button" onclick="reissueExamOtp(${Number(e.id)})" class="ui-btn-sm ui-btn-blue-soft">Cấp lại OTP</button>` : ''}
                    <button type="button" onclick="extendExamTime(${Number(e.id)}, 10)" class="ui-btn-sm ui-btn-secondary" title="Cộng thêm 10 phút làm bài">+10 phút</button>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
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
    let previewTimerInterval = null;
    let previewRemainingSeconds = 20 * 60;

    async function openQuickExamPreview(examId) {
      document.getElementById('modal-exam-preview').classList.remove('hidden');
      await populatePreviewExamSelect(examId);
    }

    function closeQuickExamPreview() {
      document.getElementById('modal-exam-preview').classList.add('hidden');
      if (previewTimerInterval) clearInterval(previewTimerInterval);
    }

    async function populatePreviewExamSelect(preselectExamId) {
      try {
        const res = await fetch("/api/lecturer/exams");
        const exams = await res.json();
        const sel = document.getElementById('previewExamSelect');
        sel.replaceChildren(...exams.map(e => new Option(
          `${e.title} (${e.totalQuestions} câu · ${e.durationMinutes}p)`, String(e.id))));

        const targetId = preselectExamId || (exams.length > 0 ? exams[0].id : null);
        if (targetId) {
          sel.value = targetId;
          await loadPreviewExam(targetId);
        }
      } catch (err) {
        console.error(err);
      }
    }

    async function loadPreviewExam(examId) {
      if (!examId) return;
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/preview`);
        if (!res.ok) {
          alert("Không thể tải thông tin ca thi.");
          return;
        }
        previewExamData = await res.json();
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

        previewRemainingSeconds = (previewExamData.durationMinutes || 20) * 60;
        if (previewTimerInterval) clearInterval(previewTimerInterval);
        previewTimerInterval = setInterval(() => {
          if (previewRemainingSeconds > 0) previewRemainingSeconds--;
          const m = Math.floor(previewRemainingSeconds / 60).toString().padStart(2, '0');
          const s = (previewRemainingSeconds % 60).toString().padStart(2, '0');
          document.getElementById('previewTimerDisplay').innerText = `${m}:${s}`;
        }, 1000);

        renderPreviewBubbles();
        previewCurrentQuestionIndex = 0;
        renderPreviewQuestion(0);
      } catch (err) {
        console.error("loadPreviewExam error:", err);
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
      alert(`Phương án [${letter}]: ${isCorrect ? 'ĐÁP ÁN ĐÚNG theo cấu hình đề thi.' : 'Phương án chưa chính xác.'}`);
    }

    function testPreviewCodeRun() {
      const out = document.getElementById('previewCodeOutput');
      out.classList.remove('hidden');
      out.innerHTML = `<span class="text-emerald-700 font-semibold inline-flex items-center gap-1">${uiIcon('check-circle', 'ui-icon-xs')} Khung soạn thảo hoạt động bình thường.</span>`;
    }

    async function togglePreviewExamStatusFromModal() {
      if (!previewExamData) return;
      if (await changeExamOtp(previewExamData.examId)) {
        await loadPreviewExam(previewExamData.examId);
      }
    }

    async function extendExamTime(examId, minutes) {
      try {
        const res = await fetch(`/api/lecturer/exams/${examId}/extend-time`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ additionalMinutes: minutes })
        });
        const data = await res.json();
        alert(data.message);
        loadExams();
      } catch (err) {
        alert("Lỗi: " + err.message);
      }
    }

    async function toggleExamActive(examId) {
      await changeExamOtp(examId);
    }
