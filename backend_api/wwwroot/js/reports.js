// ==============================================================
// 11. EXAM REPORTS, APPEALS & EXPORTS
// ==============================================================
    let reportRequestId = 0;
    async function loadReport(examId) {
      const requestId = ++reportRequestId;
      const targetExamId = Number(examId);
      currentExamId = Number.isSafeInteger(targetExamId) && targetExamId > 0 ? targetExamId : null;
      const reportSelect = document.getElementById('reportExamSelect');
      if (reportSelect) {
        const selectedValue = currentExamId ? String(currentExamId) : '';
        if (Array.from(reportSelect.options).some(option => option.value === selectedValue)) {
          reportSelect.value = selectedValue;
        }
      }
      if (typeof syncExamDependentControls === 'function') syncExamDependentControls();

      const box = document.getElementById('reportSummaryBox');
      const grid = document.getElementById('cloAchievementGrid');
      const body = document.getElementById('reportBody');
      document.getElementById('classAttendanceBanner')?.classList.add('hidden');
      currentReportSessions = [];
      box.replaceChildren();
      grid.replaceChildren();
      body.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-slate-500">${currentExamId ? 'Đang tải kết quả ca thi…' : 'Chọn ca thi để xem báo cáo.'}</td></tr>`;
      if (!currentExamId) return;

      try {
        const res = await fetch(`/api/lecturer/report/${currentExamId}`);
        if (!res.ok) throw new Error(`Không tải được báo cáo (HTTP ${res.status}).`);
        const data = await res.json();
        if (requestId !== reportRequestId) return;
        currentReportSessions = Array.isArray(data.sessions) ? data.sessions : [];

        const attCard = document.getElementById('classAttendanceBanner');
        if (data.courseClass) {
          attCard.classList.remove('hidden');
          document.getElementById('reportClassCode').innerText = `LỚP HỌC PHẦN: ${data.courseClass.classCode}`;
          document.getElementById('reportClassName').innerText = data.courseClass.className;
          document.getElementById('reportClassTeacher').innerText = `Giảng viên: ${data.courseClass.lecturerName || 'Chưa cập nhật'}`;
          document.getElementById('attTotal').innerText = data.courseClass.totalEnrolled;
          document.getElementById('attAttended').innerText = data.courseClass.attendedCount;
          document.getElementById('attRate').innerText = `${data.courseClass.attendanceRate}%`;
          document.getElementById('attAbsent').innerText = data.courseClass.absentCount;
        } else {
          attCard.classList.add('hidden');
        }

        box.innerHTML = `
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-ictu">
            <span class="text-xs text-slate-500 font-medium">Điểm trung bình</span>
            <h4 class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${data.averageScore == null ? 'Chờ chấm' : escapeSubmissionHtml(data.averageScore) + ' / 10'}</h4>
          </div>
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-emerald-600">
            <span class="text-xs text-slate-500 font-medium">Điểm cao nhất</span>
            <h4 class="text-xl font-bold text-emerald-700 mt-1 tabular-nums">${data.maxScore == null ? 'Chờ chấm' : escapeSubmissionHtml(data.maxScore) + ' / 10'}</h4>
          </div>
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-sky-600">
            <span class="text-xs text-slate-500 font-medium">Tổng bài nộp</span>
            <h4 class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${escapeSubmissionHtml(data.totalSubmissions)}</h4>
          </div>
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-rose-600">
            <span class="text-xs text-slate-500 font-medium">Cảnh báo vi phạm</span>
            <h4 class="text-xl font-bold text-rose-600 mt-1 tabular-nums">${escapeSubmissionHtml(data.totalCheatingAlerts)}</h4>
          </div>
        `;

        if (data.cloAchievement) {
          const clos = Object.values(data.cloAchievement);
          if (clos.length > 0) {
            grid.innerHTML = clos.map((c, i) => `
              <div class="bg-white p-3.5 rounded-lg border border-slate-200">
                <p class="text-xs text-slate-500 font-semibold">${escapeSubmissionHtml(c.cloCode || ('CLO ' + (i + 1)))}</p>
                <h5 class="text-lg font-bold ${c.passRate == null ? 'text-slate-500' : c.passRate >= 75 ? 'text-ictu' : 'text-amber-600'} mt-1 tabular-nums">${c.passRate == null ? 'Chờ chấm' : escapeSubmissionHtml(c.passRate) + '%'}</h5>
                <span class="text-[11px] ${c.passRate == null ? 'text-slate-500' : c.passRate >= 75 ? 'text-emerald-700' : 'text-amber-700'} font-medium">${c.passRate == null ? 'Chưa có điểm chính thức' : c.passRate >= 75 ? 'Đạt chuẩn' : 'Cần củng cố'}</span>
              </div>
            `).join("");
          }
        }

        if (!grid.hasChildNodes()) grid.textContent = 'Chưa có dữ liệu CLO cho ca thi này.';
        if (currentReportSessions.length === 0) {
          body.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-slate-400">Chưa có thí sinh nộp bài cho ca thi này.</td></tr>`;
          return;
        }

        body.innerHTML = currentReportSessions.map(s => {
          const sessionId = Number(s.id);
          const hasValidSessionId = Number.isSafeInteger(sessionId) && sessionId > 0;
          const actionDisabled = hasValidSessionId ? '' : 'disabled';
          return `
          <tr>
            <td class="font-mono font-bold text-ictu">${escapeSubmissionHtml(s.studentCode)}</td>
            <td class="font-medium text-slate-900">${escapeSubmissionHtml(s.studentName)}</td>
            <td class="font-bold text-emerald-700 tabular-nums">${s.gradingStatus === 'PendingReview' || s.score == null ? 'Chờ chấm' : escapeSubmissionHtml(s.score)}</td>
            <td>
              <span class="px-2 py-0.5 rounded text-xs font-semibold whitespace-nowrap ${s.cheatingCount > 0 ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-slate-100 text-slate-600'}">
                ${escapeSubmissionHtml(s.cheatingCount)} lần
              </span>
            </td>
            <td class="text-slate-600 max-w-md">${escapeSubmissionHtml(s.aiFeedback || (s.gradingStatus === 'PendingReview' ? 'Đang chờ giảng viên chấm' : 'Đã hoàn tất chấm điểm'))}</td>
            <td class="text-right">
              <div class="inline-flex items-center justify-end gap-1.5">
                <button type="button" ${actionDisabled} onclick="openReportSessionTimeline(${hasValidSessionId ? sessionId : 0})" class="ui-btn-sm ui-btn-danger-soft !px-2" aria-label="Xem dòng thời gian vi phạm của ${escapeSubmissionHtml(s.studentName)}" title="Xem nhật ký giám sát">
                  ${uiIcon('shield-alert', 'ui-icon-xs')}
                </button>
                <button type="button" ${actionDisabled} onclick="openSubmissionDetail(${hasValidSessionId ? sessionId : 0})" class="ui-btn-sm ui-btn-primary">
                  ${uiIcon('edit', 'ui-icon-xs')}
                  <span>Phúc khảo</span>
                </button>
              </div>
            </td>
          </tr>
        `;
        }).join("");
      } catch (e) {
        console.error(e);
        if (requestId !== reportRequestId) return;
        box.replaceChildren();
        grid.replaceChildren();
        currentReportSessions = [];
        body.innerHTML = `<tr><td colspan="6" class="py-6 text-center text-rose-700">${escapeSubmissionHtml(e.message || 'Không thể tải báo cáo.')}</td></tr>`;
      }
    }

    function openReportSessionTimeline(sessionId) {
      const session = currentReportSessions.find(item => Number(item.id) === Number(sessionId));
      openViolationsTimeline(sessionId, session?.studentName || '');
    }

    async function handleOverrideScore(sessionId) {
      openSubmissionDetail(sessionId);
    }

    function exportReportCsv() {
      if (!currentReportSessions || currentReportSessions.length === 0) return alert("Chưa có dữ liệu bài nộp để xuất bảng điểm!");
      const csvCell = value => {
        const text = String(value ?? '');
        const safeText = /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
        return `"${safeText.replace(/"/g, '""')}"`;
      };
      let csv = "Mã Sinh Viên,Họ Tên,Điểm Số,Số Lần Cảnh Báo,Đánh Giá Năng Lực\n";
      currentReportSessions.forEach(s => {
        csv += [s.studentCode, s.studentName,
          s.gradingStatus === 'PendingReview' || s.score == null ? 'Chờ chấm' : s.score,
          s.cheatingCount, s.aiFeedback].map(csvCell).join(',') + '\n';
      });
      const blob = new Blob(["\uFEFF" + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Bang_Diem_Chuan_Dau_Ra_ICTU_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    // ==========================================
    // SUBMISSION REVIEW & APPEALS
    // ==========================================
    let currentDetailSession = null;

    function escapeSubmissionHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[character]);
    }

    async function openSubmissionDetail(sessionId) {
      document.getElementById('modal-submission-detail').classList.remove('hidden');
      const container = document.getElementById('submAnswersContainer');
      container.innerHTML = `<p class="text-xs text-slate-400 py-8 text-center">Đang tải dữ liệu bài làm và phân tích chấm thi...</p>`;

      try {
        const res = await fetch(`/api/lecturer/submissions/${sessionId}/detail`);
        if (!res.ok) {
          alert("Không thể tải chi tiết bài làm.");
          closeSubmissionDetail();
          return;
        }
        const raw = await res.json();
        const s = raw.session || raw;
        currentDetailSession = {
          sessionId: s.id || s.sessionId,
          studentCode: s.studentCode,
          studentName: s.studentName,
          className: s.courseClassName || s.className || 'Chưa cập nhật',
          submittedAt: s.endTime || s.submittedAt,
          originalScore: s.originalScore,
          currentScore: s.officialScore !== undefined ? s.officialScore : (s.score !== undefined ? s.score : s.currentScore),
          gradingStatus: s.gradingStatus || 'AutoGraded',
          assignedQuestionCount: raw.assignedQuestionCount || (raw.answers || []).length,
          violationsCount: s.violationsCount || (raw.violations ? raw.violations.length : 0),
          overallFeedback: s.aiFeedback || s.overallFeedback,
          lecturerFeedback: s.lecturerFeedback,
          reviewedBy: s.reviewedBy,
          reviewedAt: s.reviewedAt,
          answers: (raw.answers || []).map(a => ({
            answerId: a.id || a.answerId,
            questionId: a.questionId,
            questionText: a.questionText,
            questionType: a.type || a.questionType,
            clo: a.cloCode || a.clo,
            maxScore: 10,
            studentAnswer: a.selectedOption || a.essayAnswer || a.codeAnswer,
            correctAnswer: a.correctOption || a.keyPoints,
            aiScore: a.type === 'mcq' ? a.score : a.aiSuggestedScore,
            gradingStatus: a.gradingStatus || 'AutoGraded',
            aiFeedback: a.aiFeedback,
            lecturerScore: a.lecturerScore,
            lecturerComment: a.lecturerComment
          }))
        };

        document.getElementById('submStudentHeading').innerText = `Thí sinh: ${currentDetailSession.studentCode} — ${currentDetailSession.studentName}`;
        document.getElementById('submClassName').innerText = currentDetailSession.className;
        document.getElementById('submSubmittedAt').innerText = currentDetailSession.submittedAt ? new Date(currentDetailSession.submittedAt).toLocaleTimeString('vi-VN') : '--:--';
        document.getElementById('submOriginalScore').innerText = currentDetailSession.gradingStatus === 'PendingReview'
          ? 'Chờ chấm' : `${currentDetailSession.originalScore ?? currentDetailSession.currentScore} / 10`;
        document.getElementById('submStatusBadge').innerText = currentDetailSession.gradingStatus === 'PendingReview' ? 'Chờ chấm' : 'Đã chấm';
        document.getElementById('submViolationsCount').innerText = `${currentDetailSession.violationsCount || 0} lần`;
        document.getElementById('submFinalScoreInput').value = currentDetailSession.currentScore ?? '';
        document.getElementById('submLecturerFeedback').value = currentDetailSession.lecturerFeedback || currentDetailSession.overallFeedback || '';

        const rev = document.getElementById('submReviewedInfo');
        if (currentDetailSession.reviewedBy) {
          rev.innerText = `Phúc khảo gần nhất bởi: ${currentDetailSession.reviewedBy} (${new Date(currentDetailSession.reviewedAt).toLocaleString('vi-VN')})`;
        } else {
          rev.innerText = currentDetailSession.gradingStatus === 'PendingReview'
            ? 'Bài thi đang chờ giảng viên chấm và xác nhận điểm.' : 'Chưa có giảng viên phúc khảo.';
        }

        renderSubmissionAnswers(currentDetailSession.answers || []);
        recalculateTotalAppealScore();
        await loadSubmissionHistory(sessionId);
      } catch (err) {
        console.error("openSubmissionDetail error:", err);
      }
    }

    function closeSubmissionDetail() {
      document.getElementById('modal-submission-detail').classList.add('hidden');
    }

    async function loadSubmissionHistory(sessionId) {
      const historyBox = document.getElementById('submAuditHistory');
      historyBox.textContent = 'Đang tải lịch sử...';
      try {
        const response = await fetch(`/api/lecturer/sessions/${sessionId}/history`);
        if (!response.ok) throw new Error('Không thể tải lịch sử điều chỉnh.');
        const entries = await response.json();
        historyBox.innerHTML = entries.length ? entries.map(item => {
          const before = JSON.parse(item.beforeJson || '{}');
          const after = JSON.parse(item.afterJson || '{}');
          const description = item.action === 'ReopenSession'
            ? `Đã lưu ${before.Answers?.length || 0} câu trả lời của lần thi trước, mở lại phiên thi.`
            : `Điểm ${before.Score ?? '--'} → ${after.Score ?? '--'}, trạng thái ${after.GradingStatus || '--'}.`;
          return `<div class="border-b border-slate-200 py-2 last:border-0">
            <div class="font-semibold text-slate-800">${escapeSubmissionHtml(item.actorEmail || 'Giảng viên')} · ${escapeSubmissionHtml(new Date(item.changedAtUtc).toLocaleString('vi-VN'))}</div>
            <div>${escapeSubmissionHtml(description)}</div>
            <details class="mt-1"><summary class="cursor-pointer text-ictu font-medium">Xem dữ liệu trước và sau</summary>
              <pre class="whitespace-pre-wrap break-all max-h-52 overflow-auto mt-1 p-2 bg-slate-50 border border-slate-200 rounded text-[11px]">Trước: ${escapeSubmissionHtml(JSON.stringify(before, null, 2))}\nSau: ${escapeSubmissionHtml(JSON.stringify(after, null, 2))}</pre>
            </details>
          </div>`;
        }).join('') : 'Chưa có lịch sử điều chỉnh.';
      } catch (error) {
        historyBox.textContent = error.message;
      }
    }

    function renderSubmissionAnswers(answers) {
      const container = document.getElementById('submAnswersContainer');
      if (answers.length === 0) {
        container.innerHTML = `<p class="text-xs text-slate-400 py-8 text-center">Không tìm thấy chi tiết từng câu trả lời.</p>`;
        return;
      }

      container.innerHTML = answers.map((a, idx) => `
        <div class="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div class="flex items-center justify-between pb-2 border-b border-slate-100">
            <div class="flex items-center gap-2">
              <span class="text-xs font-bold text-slate-900 uppercase">Câu ${idx + 1}</span>
              <span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-ictu font-mono">${escapeSubmissionHtml(a.clo || 'CLO1')}</span>
              <span class="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700 uppercase">${escapeSubmissionHtml(a.questionType || 'mcq')}</span>
            </div>
            <span class="text-xs text-slate-500">Thang điểm: <b class="text-slate-800">${a.maxScore}</b></span>
          </div>

          <p class="text-xs font-semibold text-slate-900 leading-relaxed">${escapeSubmissionHtml(a.questionText)}</p>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div class="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1.5">
              <span class="font-bold text-slate-700 block">Bài làm của sinh viên:</span>
              <pre class="font-mono text-slate-800 whitespace-pre-wrap text-xs bg-white p-2.5 rounded border border-slate-200 max-h-36 overflow-y-auto">${escapeSubmissionHtml(a.studentAnswer || '(Không có câu trả lời)')}</pre>
            </div>

            <div class="bg-emerald-50/50 p-3 rounded-lg border border-emerald-200 space-y-1">
              <span class="font-bold text-emerald-900 block">Đáp án chuẩn &amp; Gợi ý chấm:</span>
              <p class="text-emerald-900 text-xs whitespace-pre-wrap"><b>Tiêu chí:</b> ${escapeSubmissionHtml(a.correctAnswer || 'Chưa có barem')}</p>
              <p class="text-slate-700 text-xs"><b>Nhận xét tự động:</b> ${escapeSubmissionHtml(a.aiFeedback || 'Chưa có nhận xét')}</p>
              <div class="pt-1 text-xs font-bold text-emerald-800">${a.questionType === 'mcq' ? 'Điểm tự động: ' : 'Điểm AI gợi ý: '}${a.aiScore == null ? 'Chưa có' : escapeSubmissionHtml(a.aiScore) + ' / ' + a.maxScore}</div>
            </div>
          </div>

          <div class="bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col sm:flex-row items-end justify-between gap-3 text-xs">
            <div class="flex-1 w-full">
              <label for="qComment_${a.answerId}" class="block text-xs font-semibold text-slate-700 mb-1">Nhận xét của giảng viên cho câu này</label>
              <input type="text" id="qComment_${a.answerId}" value="${escapeSubmissionHtml(a.lecturerComment || '')}" placeholder="Nhập nhận xét hoặc căn cứ điều chỉnh điểm..." class="w-full">
            </div>
            <div class="w-full sm:w-40">
              <label for="qScore_${a.answerId}" class="block text-xs font-semibold text-slate-700 mb-1">Điểm giảng viên (0–10)</label>
              <input type="number" id="qScore_${a.answerId}" step="any" min="0" max="10" value="${a.lecturerScore != null ? a.lecturerScore : (a.gradingStatus === 'PendingReview' ? '' : a.aiScore)}" class="w-full font-bold text-ictu" oninput="recalculateTotalAppealScore()">
            </div>
          </div>
        </div>
      `).join("");
    }

    function recalculateTotalAppealScore() {
      if (!currentDetailSession || !currentDetailSession.answers) return;
      let total = 0;
      let valid = true;
      currentDetailSession.answers.forEach(a => {
        const inp = document.getElementById(`qScore_${a.answerId}`);
        if (inp) {
          const val = Number(inp.value);
          if (inp.value.trim() === '' || !Number.isFinite(val) || val < 0 || val > 10) valid = false;
          else total += val;
        }
      });
      document.getElementById('submFinalScoreInput').value = valid && currentDetailSession.assignedQuestionCount > 0
        ? Math.round(total / currentDetailSession.assignedQuestionCount * 10) / 10 : '';
    }

    async function saveDetailedAppeal() {
      if (!currentDetailSession) return;
      recalculateTotalAppealScore();
      const scoreInput = document.getElementById('submFinalScoreInput');
      const finalScore = Number(scoreInput.value);
      if (scoreInput.value === '' || !Number.isFinite(finalScore) || finalScore < 0 || finalScore > 10)
        return alert('Vui lòng chấm đầy đủ từng câu (0–10) để tính điểm chính thức.');
      const lecturerFeedback = document.getElementById('submLecturerFeedback').value.trim();

      const questionOverrides = [];
      if (currentDetailSession.answers) {
        currentDetailSession.answers.forEach(a => {
          const scoreEl = document.getElementById(`qScore_${a.answerId}`);
          const commEl = document.getElementById(`qComment_${a.answerId}`);
          if (scoreEl) {
            questionOverrides.push({
              answerId: a.answerId,
              score: Number(scoreEl.value),
              comment: commEl ? commEl.value : null
            });
          }
        });
      }

      try {
        const res = await fetch("/api/lecturer/override-score", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: currentDetailSession.sessionId,
            finalScore: finalScore,
            lecturerFeedback: lecturerFeedback,
            lecturerName: currentUser.fullName,
            questionOverrides: questionOverrides
          })
        });
        const data = await res.json();
        if (data.success) {
          alert("Lưu kết quả phúc khảo thành công!");
          closeSubmissionDetail();
          if (currentExamId) loadReport(currentExamId);
        } else {
          alert("Không thể lưu: " + data.message);
        }
      } catch (err) {
        alert("Lỗi: " + err.message);
      }
    }

    function csvExportFilename(header, fallback) {
      const extended = /(?:^|;)\s*filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
      const plain = /(?:^|;)\s*filename=(?:"([^"]+)"|([^;]+))/i.exec(header);
      let filename = (plain?.[1] || plain?.[2] || fallback).trim();
      if (extended) {
        try { filename = decodeURIComponent(extended.trim()); }
        catch { /* Keep the plain filename when filename* is malformed. */ }
      }
      const basename = filename.replace(/[\\/]/g, '_');
      return /\.csv$/i.test(basename) ? basename : fallback;
    }

    async function downloadExamReport(examId, endpoint, filenamePrefix) {
      const id = Number(examId);
      if (!Number.isSafeInteger(id) || id <= 0) {
        alert('Chọn ca thi trước khi xuất báo cáo.');
        return;
      }
      try {
        const response = await fetch(`/api/lecturer/${endpoint}/${id}`, {
          credentials: 'same-origin', cache: 'no-store'
        });
        if (!response.ok) throw new Error(`Máy chủ trả lỗi HTTP ${response.status}.`);
        if (!/^text\/csv\b/i.test(response.headers.get('Content-Type') || '')) {
          throw new Error('Máy chủ không trả về tệp CSV.');
        }

        const csv = await response.blob();
        const link = document.createElement('a');
        link.download = csvExportFilename(response.headers.get('Content-Disposition') || '', `${filenamePrefix}_${id}.csv`);
        const url = URL.createObjectURL(csv);
        link.href = url;
        try {
          document.body.append(link);
          link.click();
        } finally {
          link.remove();
          // Allow the browser to begin reading the blob before releasing it.
          setTimeout(() => URL.revokeObjectURL(url), 30_000);
        }
      } catch (error) {
        alert('Không thể tải báo cáo: ' + error.message);
      }
    }

    function exportExcelScores(examId) {
      return downloadExamReport(examId, 'export-scores', 'BangDiem');
    }

    function exportCloReport(examId) {
      return downloadExamReport(examId, 'export-clo-report', 'BaoCao_CLO');
    }
