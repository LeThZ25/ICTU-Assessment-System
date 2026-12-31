// ==============================================================
// 10. REAL-TIME SIGNALR MONITORING & VIOLATIONS TIMELINE
// ==============================================================
    let connection = null;
    let violationCount = 0;

    function updateMonitorConnectionStatus(message, connected) {
      const status = document.getElementById('monitorConnectionStatus');
      if (!status) return;
      status.textContent = message;
      status.className = `text-xs px-2.5 py-1.5 border rounded-md font-medium whitespace-nowrap ${connected ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`;
    }

    function initSignalR() {
      if (typeof signalR === 'undefined') {
        updateMonitorConnectionStatus('Không tải được kết nối giám sát', false);
        return;
      }
      connection = new signalR.HubConnectionBuilder().withUrl("/examHub").withAutomaticReconnect().build();
      connection.on("OnViolationAlert", function (data) {
        violationCount++;
        const badge = document.getElementById('cheatBadge');
        if (badge) {
          badge.innerText = violationCount;
          badge.classList.remove('hidden');
        }
        const statCheats = document.getElementById('statCheats');
        if (statCheats) statCheats.innerText = violationCount;

        const tableBody = document.getElementById('violationTableBody');
        const emptyRow = document.getElementById('emptyViolationRow');
        if (emptyRow) emptyRow.remove();

        if (tableBody) {
          const tr = document.createElement('tr');
          tr.className = "pulse-alert font-medium";
          setTimeout(() => tr.classList.remove('pulse-alert'), 4000);
          tr.innerHTML = `
            <td class="text-slate-500 font-mono text-xs">${escapeNotificationHtml(data.timestamp || new Date().toLocaleTimeString('vi-VN'))}</td>
            <td class="font-mono font-bold text-ictu">${escapeNotificationHtml(data.studentCode)}</td>
            <td class="text-slate-900">${escapeNotificationHtml(data.studentName || 'Sinh viên')}</td>
            <td class="text-rose-700 font-semibold"><span class="inline-flex items-center gap-1.5">${uiIcon('alert-triangle', 'ui-icon-xs text-rose-600')} ${escapeNotificationHtml(data.violationType === 'MonitoringBlockedApp' ? 'App bị cấm · ' + data.details : data.violationType)}</span></td>
            <td><span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">Cảnh báo</span></td>
          `;
          tableBody.insertBefore(tr, tableBody.firstChild);
        }

        const blocked = data.violationType === 'MonitoringBlockedApp';
        addExamNotification({
          type: 'violation',
          badgeText: data.violationType === 'MonitoringBlockedApp' ? 'App bị cấm' : 'Cảnh báo Kiosk',
          badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200',
          title: blocked ? 'App bị cấm' : `Cảnh báo vi phạm (${data.violationType || 'Rời màn hình'})`,
          message: blocked ? `${data.studentCode} · ${data.details}. Cần đối chiếu tín hiệu Desktop.` : `Thí sinh ${data.studentCode} (${data.studentName || 'Sinh viên'}) vi phạm quy chế thi.`,
          timestamp: Date.now()
        });
        showFloatingToast(`Cảnh báo: Thí sinh ${data.studentCode} — ${blocked ? data.details : data.violationType}`, 'danger');
      });

      connection.on("OnStudentSubmitted", function (data) {
        const scoreLabel = data.gradingStatus === 'PendingReview' || data.score == null
          ? 'Chờ chấm' : `${data.score}/10`;
        addExamNotification({
          type: 'submission',
          badgeText: 'Nộp bài thi',
          badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
          title: `Thí sinh ${data.studentName || data.studentCode} nộp bài`,
          message: `Thí sinh ${data.studentName || ''} (${data.studentCode}) đã nộp bài thi. Kết quả: ${scoreLabel}.`,
          timestamp: Date.now()
        });
        showFloatingToast(`Thí sinh ${data.studentName || data.studentCode} đã nộp bài (${scoreLabel}).`, 'success');
        loadExams();
      });

      connection.onreconnecting(() => updateMonitorConnectionStatus('Đang kết nối lại giám sát…', false));
      connection.onreconnected(async () => {
        try {
          await connection.invoke('JoinLecturerMonitor');
          updateMonitorConnectionStatus('Đang giám sát trực tiếp', true);
        } catch (error) {
          console.error('Không thể tham gia lại giám sát:', error);
          updateMonitorConnectionStatus('Không thể khôi phục giám sát', false);
        }
      });
      connection.onclose(() => updateMonitorConnectionStatus('Giám sát đã ngắt kết nối', false));
      connection.start()
        .then(() => connection.invoke('JoinLecturerMonitor'))
        .then(() => updateMonitorConnectionStatus('Đang giám sát trực tiếp', true))
        .catch(error => {
          console.error('Kết nối giám sát thất bại:', error);
          updateMonitorConnectionStatus('Không kết nối được giám sát', false);
        });
    }

    function clearViolationLogs() {
      document.getElementById('violationTableBody').innerHTML = `<tr id="emptyViolationRow"><td colspan="5" class="py-8 text-center text-slate-400">Chưa ghi nhận hành vi vi phạm nào.</td></tr>`;
      violationCount = 0;
      document.getElementById('cheatBadge').classList.add('hidden');
      document.getElementById('statCheats').innerText = "0";
    }

    // ==========================================
    // VIOLATIONS TIMELINE & LIVE CONTROLS
    // ==========================================
    let currentTimelineSessionId = null;

    async function openViolationsTimeline(sessionId, studentName) {
      currentTimelineSessionId = sessionId;
      document.getElementById('modal-violations-timeline').classList.remove('hidden');
      document.getElementById('timelineStudentTitle').innerText = `Thí sinh: ${studentName || 'Mã phiên #' + sessionId}`;

      const history = document.getElementById('unknownAppHistory');
      history.textContent = 'Đang tải…';
      fetch('/api/lecturer/sessions/' + sessionId + '/history?observationsOnly=true')
        .then(response => response.json())
        .then(rows => {
          if (currentTimelineSessionId !== sessionId) return;
          history.textContent = rows.filter(row => row.action === 'MonitoringUnknownApp')
            .map(row => new Date(row.changedAtUtc).toLocaleString('vi-VN') + ' · ' + JSON.parse(row.afterJson).app)
            .join('\n') || 'Chưa ghi nhận ứng dụng nào.';
        }).catch(() => {
          if (currentTimelineSessionId === sessionId) history.textContent = 'Không tải được nhật ký ứng dụng.';
        });
      const tbody = document.getElementById('timelineTableBody');
      tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-400">Đang tải nhật ký giám sát...</td></tr>`;

      try {
        const res = await fetch(`/api/lecturer/violations/${sessionId}/timeline`);
        const logs = await res.json();
        if (currentTimelineSessionId !== sessionId) return;
        if (logs.length === 0) {
          tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-emerald-700 font-medium">Không có vi phạm quy chế nào trong suốt phiên thi.</td></tr>`;
          return;
        }

        tbody.innerHTML = logs.map(l => `
          <tr>
            <td class="font-mono text-slate-500 text-xs">${escapeNotificationHtml(l.timestamp || (l.exactTime ? new Date(l.exactTime).toLocaleTimeString('vi-VN') : '--:--'))}</td>
            <td class="font-semibold text-rose-700">${escapeNotificationHtml(l.violationType === 'MonitoringBlockedApp' ? 'App bị cấm' : l.violationType)}</td>
            <td>
              <span class="px-2 py-0.5 rounded text-[11px] font-semibold ${l.severity === 'Critical' ? 'bg-rose-600 text-white' : 'bg-rose-50 text-rose-700 border border-rose-200'}">
                ${escapeNotificationHtml(l.severity || 'Cảnh báo')}
              </span>
            </td>
            <td class="text-slate-600">${escapeNotificationHtml(l.details || l.description || 'Ghi nhận từ ứng dụng khảo thí')}</td>
          </tr>
        `).join("");
      } catch (err) {
        if (currentTimelineSessionId !== sessionId) return;
        tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-rose-600">Lỗi: ${escapeNotificationHtml(err.message)}</td></tr>`;
      }
    }

    function closeViolationsTimeline() {
      document.getElementById('modal-violations-timeline').classList.add('hidden');
    }

    async function reopenCurrentSession() {
      if (!currentTimelineSessionId) return;
      if (!confirm("Xác nhận mở lại phiên thi cho thí sinh này? Thí sinh sẽ có thể tiếp tục làm bài.")) return;
      try {
        const res = await fetch(`/api/lecturer/sessions/${currentTimelineSessionId}/reopen`, { method: "POST" });
        const data = await res.json();
        alert(data.message);
        if (currentExamId) loadReport(currentExamId);
      } catch (err) {
        alert("Lỗi: " + err.message);
      }
    }

    async function forceSubmitCurrentSession() {
      if (!currentTimelineSessionId) return;
      if (!confirm("Cảnh báo: Thí sinh sẽ bị đình chỉ và thu bài thi ngay lập tức. Xác nhận?")) return;
      try {
        const res = await fetch(`/api/lecturer/sessions/${currentTimelineSessionId}/force-submit`, { method: "POST" });
        const data = await res.json();
        alert(data.message);
        closeViolationsTimeline();
        if (currentExamId) loadReport(currentExamId);
      } catch (err) {
        alert("Lỗi: " + err.message);
      }
    }

    async function forceCloseEntireRoom() {
      const sessionId = Number(document.getElementById('monitorRoomSessionSelect')?.value);
      if (!sessionId) {
        alert('Chọn ca thi LCMS cần đóng.');
        return;
      }
      if (!confirm('Đóng ca thi LCMS này? Ca thi sẽ ngừng nhận lượt tham gia mới. Các bài đã nộp vẫn được lưu.')) return;
      try {
        const res = await fetch(`/api/lecturer/exam-room-sessions/${sessionId}/close`, { method: 'POST' });
        const data = await res.json();
        if (res.ok) {
          alert(data.message || 'Đã đóng ca thi.');
          await loadLcmsRoomSessions();
        } else {
          alert(data.message || 'Không đóng được ca thi.');
        }
      } catch (err) {
        alert("Lỗi thực hiện: " + err.message);
      }
    }
