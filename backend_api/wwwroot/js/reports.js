// ==============================================================
// 11. EXAM REPORTS, APPEALS & EXPORTS
// ==============================================================
    let reportRequestId = 0;
    function setReportState(message, isError = false) {
      const state = document.getElementById('reportState');
      state.textContent = message;
      state.hidden = !message;
      state.classList.toggle('report-state-error', isError);
      document.getElementById('reportTableContainer').classList.toggle('hidden', !!message);
    }
    async function loadReport(examId) {
      if(detailTarget!=null)closeSubmissionDetail();
      const requestId = ++reportRequestId;
      const queue=document.getElementById('pendingGrade');
      queue.hidden=true;
      queue.onclick=null;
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
      grid.textContent = currentExamId ? 'Đang tải thống kê CLO…' : 'Chọn ca thi để xem thống kê CLO.';
      grid.removeAttribute('tabindex');
      document.getElementById('reportGradingState').textContent = '';
      body.replaceChildren();
      setReportState(currentExamId ? 'Đang tải kết quả ca thi…' : 'Chọn ca thi để xem báo cáo.');
      if (!currentExamId) return;

      try {
        const res = await fetch(`/api/lecturer/report/${currentExamId}`);
        if (!res.ok) throw new Error(`Không tải được báo cáo (HTTP ${res.status}).`);
        const data = await res.json();
        if (requestId !== reportRequestId) return;
        if(!data || !Array.isArray(data.sessions) || data.sessions.some(s=>!s||!Number.isSafeInteger(Number(s.id))))throw new Error('Dữ liệu báo cáo không hợp lệ.');
        currentReportSessions = data.sessions;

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
            <span class="text-xs text-slate-500 font-medium">Điểm trung bình chính thức</span>
            <h4 class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${data.averageScore == null ? 'Chờ chấm' : escapeSubmissionHtml(data.averageScore) + ' / 10'}</h4>
          </div>
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-emerald-600">
            <span class="text-xs text-slate-500 font-medium">Điểm cao nhất chính thức</span>
            <h4 class="text-xl font-bold text-emerald-700 mt-1 tabular-nums">${data.maxScore == null ? 'Chờ chấm' : escapeSubmissionHtml(data.maxScore) + ' / 10'}</h4>
          </div>
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-sky-600">
            <span class="text-xs text-slate-500 font-medium">Tổng bài nộp</span>
            <h4 class="text-xl font-bold text-slate-900 mt-1 tabular-nums">${staffCharts.count(data.totalSubmissions) ? data.totalSubmissions : "—"}</h4>
          </div>
          <div class="bg-slate-50 p-4 rounded-lg border border-slate-200 border-l-4 border-l-rose-600">
            <span class="text-xs text-slate-500 font-medium">Cảnh báo vi phạm</span>
            <h4 class="text-xl font-bold text-rose-600 mt-1 tabular-nums">${escapeSubmissionHtml(data.totalCheatingAlerts)}</h4>
          </div>
        `;

        box.querySelectorAll(':scope>div').forEach((card,index)=>{
          const mark=document.createElement('span');mark.className='report-metric-icon';mark.setAttribute('aria-hidden','true');
          mark.innerHTML=uiIcon(['bar-chart','check-circle','file-text','shield-alert'][index],'ui-icon');
          card.prepend(mark);
        });
        const clos = Object.values(data.cloAchievement || {}).map(c => ({...c,...staffCharts.cloStatus(c,data.gradedSubmissions)})).sort((a,b) => String(a.cloCode).localeCompare(String(b.cloCode),'vi',{numeric:true}));
        staffCharts.report(document.getElementById('reportGradingState'),data,clos);
        if (clos.length) {
          grid.tabIndex = 0;
          grid.innerHTML = `<table class="report-clo-table">
            <caption class="sr-only">Kết quả từng CLO theo điểm chính thức của ca thi được chọn</caption>
            <thead><tr><th scope="col">CLO</th><th scope="col">Số câu</th><th scope="col">Điểm TB / 10</th><th scope="col">Tỷ lệ đạt</th><th scope="col">Đánh giá</th></tr></thead>
            <tbody>${clos.map(c => `<tr>
              <th scope="row">${escapeSubmissionHtml(c.cloCode)}</th>
              <td>${escapeSubmissionHtml(c.questionCount)}</td>
              <td>${c.averageScore == null ? c.label : escapeSubmissionHtml(c.averageScore)}</td>
              <td>${c.passRate == null ? "—" : c.passRate + "%"}</td>
              <td>${c.label}</td>
            </tr>`).join('')}</tbody></table><p class="report-clo-scroll-hint">Cuộn ngang để xem đủ thông tin CLO.</p>`;
        } else grid.textContent = 'Ca thi này chưa có câu hỏi gắn CLO để thống kê.';
        if (currentReportSessions.length === 0) {
          setReportState('Chưa có thí sinh nộp bài cho ca thi này.');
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
            <td class="text-slate-600 max-w-md"><strong class="report-grade-status">${s.gradingStatus === 'PendingReview' || s.score == null ? 'Chờ chấm; chưa có điểm chính thức' : 'Đã có điểm chính thức'}</strong>${escapeSubmissionHtml(s.aiFeedback || (s.gradingStatus === 'PendingReview' ? 'Đang chờ giảng viên chấm' : 'Đã hoàn tất chấm điểm'))}</td>
            <td class="text-right">
              <div class="inline-flex items-center justify-end gap-1.5">
                <button type="button" ${actionDisabled} onclick="openReportSessionTimeline(${hasValidSessionId ? sessionId : 0})" class="ui-btn-sm ui-btn-danger-soft !px-2" aria-label="Xem dòng thời gian vi phạm của ${escapeSubmissionHtml(s.studentName)}" title="Xem nhật ký giám sát">
                  ${uiIcon('shield-alert', 'ui-icon-xs')}
                </button>
                <button type="button" ${actionDisabled} onclick="openSubmissionDetail(${hasValidSessionId ? sessionId : 0})" class="ui-btn-sm ui-btn-primary">
                  ${uiIcon('edit', 'ui-icon-xs')}
                  <span>${s.gradingStatus==='PendingReview'?'Chấm bài':s.score==null?'Xem bài':'Phúc khảo'}</span>
                </button>
              </div>
            </td>
          </tr>
        `;
        }).join("");
        const pending=currentReportSessions.filter(row=>row.gradingStatus==='PendingReview');
        if(pending.length){
          queue.textContent='Chờ chấm ('+pending.length+')';
          queue.hidden=false;
          queue.onclick=()=>{if(requestId===reportRequestId)openSubmissionDetail(pending[0].id)};
        }
        setReportState('');
      } catch (e) {
        console.error(e);
        if (requestId !== reportRequestId) return;
        box.replaceChildren();
        grid.replaceChildren();
        grid.textContent = 'Không tải được thống kê CLO. Hãy làm mới ca thi để thử lại.';
        grid.removeAttribute('tabindex');
        document.getElementById('reportGradingState').textContent = '';
        currentReportSessions = [];
        body.replaceChildren();
        setReportState(e.message || 'Không thể tải báo cáo.', true);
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
      if (!currentReportSessions || currentReportSessions.length === 0) return showFloatingToast('Chưa có bài nộp để xuất bảng điểm.');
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
    let detailVersion=0, detailTarget=null, detailSaving=false;
    function detailSaveDisabled(value){
      document.querySelector('button[onclick="saveDetailedAppeal()"]').disabled=value;
    }
    function clearDetail(){
      currentDetailSession=null;
      for(const id of ['submStudentHeading','submClassName','submSubmittedAt','submOriginalScore','submStatusBadge','submViolationsCount','submReviewedInfo','submAuditHistory'])document.getElementById(id).textContent='';
      document.getElementById('submFinalScoreInput').value='';
      document.getElementById('submLecturerFeedback').value='';
      document.getElementById('submAnswersContainer').replaceChildren();
      detailSaveDisabled(true);
    }

    function escapeSubmissionHtml(value) {
      return String(value ?? '').replace(/[&<>"']/g, character => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[character]);
    }

    async function openSubmissionDetail(sessionId) {
      const version=++detailVersion;
      detailTarget=Number(sessionId);
      const current=()=>version===detailVersion && detailTarget===Number(sessionId);
      clearDetail();
      document.getElementById('gradeIntent').textContent='Chi tiết bài làm';
      document.getElementById('gradeAssessment').textContent=document.getElementById('reportExamSelect').selectedOptions[0]?.text || '';
      showLecturerDialog('modal-submission-detail',closeSubmissionDetail);
      const container = document.getElementById('submAnswersContainer');
      container.innerHTML = `<p class="text-xs text-slate-400 py-8 text-center">Đang tải dữ liệu bài làm và phân tích chấm thi...</p>`;

      try {
        const res = await fetch(`/api/lecturer/submissions/${sessionId}/detail`);
        if(!current())return;
        if(!res.ok)throw new Error('Không tải được chi tiết bài làm (HTTP '+res.status+').');
        const raw = await res.json();
        if(!current())return;
        const s = raw.session || raw;
        if(Number(s.id || s.sessionId)!==Number(sessionId)||!Array.isArray(raw.answers)||raw.answers.some(a=>!Number.isSafeInteger(Number(a.id||a.answerId))))
          throw new Error('Dữ liệu hoặc mã bài làm không hợp lệ.');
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

        document.getElementById('gradeIntent').textContent=currentDetailSession.gradingStatus==='PendingReview'?'Chấm bài':currentDetailSession.currentScore==null?'Chi tiết bài làm':'Phúc khảo';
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
          rev.innerText = `Lần duyệt gần nhất bởi: ${currentDetailSession.reviewedBy} (${new Date(currentDetailSession.reviewedAt).toLocaleString('vi-VN')})`;
        } else {
          rev.innerText = currentDetailSession.gradingStatus === 'PendingReview'
            ? 'Bài thi đang chờ giảng viên chấm và xác nhận điểm.' : 'Chưa có giảng viên phúc khảo.';
        }

        renderSubmissionAnswers(currentDetailSession.answers || []);
        recalculateTotalAppealScore();
        detailSaveDisabled(detailSaving);
        await loadSubmissionHistory(sessionId,version);
      } catch (err) {
        if(!current())return;
        clearDetail();
        container.textContent=err.message+' Đóng và mở lại để thử lại.';
      }
    }

    function closeSubmissionDetail() {
      ++detailVersion;detailTarget=null;clearDetail();
      hideLecturerDialog('modal-submission-detail');
    }

    async function loadSubmissionHistory(sessionId,version=detailVersion) {
      const current=()=>version===detailVersion && detailTarget===Number(sessionId);
      const historyBox = document.getElementById('submAuditHistory');
      historyBox.textContent = 'Đang tải lịch sử...';
      try {
        const response = await fetch(`/api/lecturer/sessions/${sessionId}/history`);
        if (!response.ok) throw new Error('Không thể tải lịch sử điều chỉnh.');
        const entries = await response.json();
        if(!current())return;
        if(!Array.isArray(entries))throw new Error("Lịch sử không hợp lệ.");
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
        if(current())historyBox.textContent = error.message;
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
              <span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-ictu font-mono">${escapeSubmissionHtml(a.clo || 'Chưa gán CLO')}</span>
              <span class="text-xs">${escapeSubmissionHtml(({mcq:'Trắc nghiệm',essay:'Tự luận',code:'Lập trình'})[a.questionType] || a.questionType || 'Trắc nghiệm')}</span>
            </div>
            <span class="text-xs text-slate-500">Thang điểm: <b class="text-slate-800">${a.maxScore}</b></span>
          </div>

          <p class="text-xs font-semibold text-slate-900 leading-relaxed">${escapeSubmissionHtml(a.questionText)}</p>

          <div class="review-comparison">
            <div class="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1.5">
              <span class="font-bold text-slate-700 block">Bài làm của sinh viên:</span>
              <pre class="font-mono text-slate-800 whitespace-pre-wrap text-xs bg-white p-2.5 rounded border border-slate-200 max-h-36 overflow-y-auto">${escapeSubmissionHtml(a.studentAnswer || '(Không có câu trả lời)')}</pre>
            </div>

            <div class="review-reference">
              <strong>Đáp án và gợi ý chấm</strong>
              <p class="text-emerald-900 text-xs whitespace-pre-wrap"><b>Tiêu chí:</b> ${escapeSubmissionHtml(a.correctAnswer || 'Chưa có barem')}</p>
              <p class="text-slate-700 text-xs"><b>Nhận xét tự động:</b> ${escapeSubmissionHtml(a.aiFeedback || 'Chưa có nhận xét')}</p>
              <div class="review-estimate">${a.questionType === 'mcq' ? 'Điểm tự động: ' : 'Điểm AI gợi ý: '}${a.aiScore == null ? 'Chưa có' : escapeSubmissionHtml(a.aiScore) + ' / ' + a.maxScore}</div>
            </div>
          </div>

          <div class="review-decision">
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
      if (!currentDetailSession || detailSaving || detailTarget!==Number(currentDetailSession.sessionId)) return;
      const version=detailVersion, target=currentDetailSession.sessionId, exam=currentExamId;
      const current=()=>version===detailVersion && detailTarget===Number(target);
      recalculateTotalAppealScore();
      const scoreInput = document.getElementById('submFinalScoreInput');
      const finalScore = Number(scoreInput.value);
      if (scoreInput.value === '' || !Number.isFinite(finalScore) || finalScore < 0 || finalScore > 10)
        return showFloatingToast('Chấm từng câu từ 0 đến 10 để tính điểm chính thức.', 'danger');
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

      const grading=currentDetailSession.gradingStatus==='PendingReview';
      detailSaving=true;detailSaveDisabled(true);
      const saveLabel=document.querySelector('button[onclick="saveDetailedAppeal()"] span');
      saveLabel.textContent='Đang lưu…';
      try {
        const res = await fetch("/api/lecturer/override-score", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: target,
            finalScore: finalScore,
            lecturerFeedback: lecturerFeedback,
            lecturerName: currentUser.fullName,
            questionOverrides: questionOverrides
          })
        });
        const data = await res.json();
        if(!current())return;
        if (res.ok && data.success) {
          closeSubmissionDetail();
          showFloatingToast(grading?'Đã lưu điểm chính thức.':'Đã lưu kết quả phúc khảo.', 'success');
          if (exam && currentExamId===exam) loadReport(exam);
        } else {
          showFloatingToast('Không lưu được điểm. Kiểm tra điểm và quyền chấm.', 'danger');
        }
      } catch (err) {
        if(!current())return;
        showFloatingToast('Không xác nhận được điểm. Kiểm tra lịch sử trước khi thử lại.', 'danger');
      } finally {saveLabel.textContent='Xác nhận & Lưu điểm';detailSaving=false;if(currentDetailSession)detailSaveDisabled(false);}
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
        showFloatingToast('Chọn ca thi trước khi xuất báo cáo.', 'danger');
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
        showFloatingToast('Không tải được báo cáo. Hãy chọn lại ca thi.', 'danger');
      }
    }

    function exportExcelScores(examId) {
      return downloadExamReport(examId, 'export-scores', 'BangDiem');
    }

    function exportCloReport(examId) {
      return downloadExamReport(examId, 'export-clo-report', 'BaoCao_CLO');
    }
