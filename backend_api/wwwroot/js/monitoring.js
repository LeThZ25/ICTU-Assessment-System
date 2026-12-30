// ==============================================================
// 10. REAL-TIME SIGNALR MONITORING & VIOLATIONS TIMELINE
// ==============================================================
    let connection = null;
    let violationCount = 0;
    let monitorStartPending = false;
    let monitorConnected = false;
    let monitorConnectionVersion = 0;

    function updateMonitorConnectionStatus(message, connected, phase = connected ? 'live' : 'disconnected') {
      monitorConnected = connected;
      const status = document.getElementById('monitorConnectionStatus');
      if (!status) return;
      status.textContent = message;
      status.dataset.connected=String(connected);
      status.dataset.phase = phase;
      status.className = `text-xs px-2.5 py-1.5 border rounded-md font-medium whitespace-nowrap ${connected ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`;
      const retry = document.getElementById('monitorRetryButton');
      if (retry) retry.disabled = monitorStartPending || phase === 'reconnecting';
      const empty = document.getElementById('emptyViolationRow');
      if (empty) empty.textContent = connected
        ? 'Chưa nhận cảnh báo trên trình duyệt này. Đây không phải kết luận ca thi không có vi phạm.'
        : 'Chưa ghi nhận cảnh báo trong phiên theo dõi này. Dữ liệu có thể chưa đầy đủ khi giám sát chưa kết nối.';
    }

    function initSignalR() {
      if (monitorStartPending) return;
      if (!navigator.onLine) {
        updateMonitorConnectionStatus('Trình duyệt đang ngoại tuyến. Cảnh báo có thể chưa đầy đủ.', false, 'offline');
        return;
      }
      if (typeof signalR === 'undefined') {
        updateMonitorConnectionStatus('Không tải được kết nối giám sát. Thư viện kết nối chưa sẵn sàng; thử lại hoặc tải lại trang khi có mạng.', false, 'unavailable');
        return;
      }
      if (!connection) {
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
        if (emptyRow) emptyRow.hidden = true;
        document.getElementById('monitorViolationScroll')?.classList.remove('hidden');

        if (tableBody) {
          const tr = document.createElement('tr');
          const eventLabel = data.violationType === 'MonitoringBlockedApp'
            ? ['Ứng dụng bị cấm', data.details].filter(Boolean).join(' · ')
            : data.violationType === 'FocusLost' ? 'Rời cửa sổ thi' : data.violationType;
          tr.setAttribute('role', 'row');
          tr.innerHTML = `
            <td role="cell">${escapeNotificationHtml(data.timestamp || new Date().toLocaleTimeString('vi-VN'))}</td>
            <td role="cell">${escapeNotificationHtml(data.studentCode)}</td>
            <td role="cell">${escapeNotificationHtml(data.studentName || 'Sinh viên')}</td>
            <td role="cell">${escapeNotificationHtml(eventLabel)}</td>
            <td role="cell"><span>${uiIcon('alert-triangle', 'ui-icon-xs')} Cảnh báo</span></td>
          `;
          tableBody.insertBefore(tr, tableBody.firstChild);
          document.getElementById('monitorAlertCount').textContent = tableBody.rows.length;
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
        showFloatingToast('Có cảnh báo mới. Xem nhật ký giám sát để kiểm tra.', 'danger');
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
        showFloatingToast('Đã nhận bài nộp mới.', 'success');
        loadExams();
      });

      connection.onreconnecting(() => {
        ++monitorConnectionVersion;
        updateMonitorConnectionStatus('Đang kết nối lại giám sát… Cảnh báo đã nhận có thể chưa đầy đủ.', false, 'reconnecting');
      });
      connection.onreconnected(async () => {
        const version = ++monitorConnectionVersion;
        updateMonitorConnectionStatus('Đang xác nhận lại quyền giám sát…', false, 'reconnecting');
        try {
          await connection.invoke('JoinLecturerMonitor');
          if (version !== monitorConnectionVersion) return;
          if (navigator.onLine) updateMonitorConnectionStatus('Đang giám sát trực tiếp. Chỉ ghi nhận từ lúc kết nối.', true);
        } catch (error) {
          if (version !== monitorConnectionVersion) return;
          console.error('Không thể tham gia lại giám sát:', error);
          updateMonitorConnectionStatus('Không thể khôi phục giám sát. Kiểm tra phiên đăng nhập và quyền giảng viên rồi thử lại.', false, 'error');
        }
      });
      connection.onclose(() => {
        ++monitorConnectionVersion;
        updateMonitorConnectionStatus('Giám sát đã ngắt kết nối. Nhật ký đang thấy có thể chưa đầy đủ; thử lại để tiếp tục.', false);
      });
      }
      if (monitorConnected) return;
      monitorStartPending = true;
      const version = ++monitorConnectionVersion;
      updateMonitorConnectionStatus('Đang kết nối giám sát…', false, 'connecting');
      return Promise.resolve().then(() => connection.state === 'Connected' ? undefined : connection.start())
        .then(() => version === monitorConnectionVersion && navigator.onLine ? connection.invoke('JoinLecturerMonitor') : undefined)
        .then(() => {
          if (version !== monitorConnectionVersion) return;
          if (navigator.onLine) updateMonitorConnectionStatus('Đang giám sát trực tiếp. Chỉ ghi nhận từ lúc kết nối.', true);
          else updateMonitorConnectionStatus('Trình duyệt đang ngoại tuyến. Dữ liệu có thể chưa đầy đủ.', false, 'offline');
        })
        .catch(error => {
          if (version !== monitorConnectionVersion) return;
          console.error('Kết nối giám sát thất bại:', error);
          updateMonitorConnectionStatus('Không kết nối được giám sát. Kiểm tra mạng, phiên đăng nhập và quyền giảng viên rồi thử lại.', false, 'error');
        }).finally(() => {
          monitorStartPending = false;
          const retry = document.getElementById('monitorRetryButton');
          if (retry) retry.disabled = document.getElementById('monitorConnectionStatus')?.dataset.phase === 'reconnecting';
        });
    }

    window.addEventListener('offline', () => {
      ++monitorConnectionVersion;
      updateMonitorConnectionStatus('Trình duyệt đang ngoại tuyến. Cảnh báo có thể chưa đầy đủ.', false, 'offline');
    });
    window.addEventListener('online', () => {
      if (!monitorConnected) updateMonitorConnectionStatus('Mạng đã trở lại. Thử lại kết nối để xác nhận trạng thái giám sát.', false);
    });

    function clearViolationLogs() {
      document.getElementById('violationTableBody').replaceChildren();
      document.getElementById('monitorAlertCount').textContent = '0';
      document.getElementById('emptyViolationRow').hidden = false;
      document.getElementById('monitorViolationScroll').classList.add('hidden');
      violationCount = 0;
      document.getElementById('cheatBadge').classList.add('hidden');
      document.getElementById('statCheats').innerText = "0";
    }

    // ==========================================
    // VIOLATIONS TIMELINE & LIVE CONTROLS
    // ==========================================
    let currentTimelineSessionId = null;
    let timelineRequestVersion = 0;

    async function openViolationsTimeline(sessionId, studentName) {
      const version = ++timelineRequestVersion;
      const current = () => version === timelineRequestVersion && currentTimelineSessionId === sessionId;
      currentTimelineSessionId = sessionId;
      document.getElementById('modal-violations-timeline').classList.remove('hidden');
      document.getElementById('timelineStudentTitle').innerText = `Thí sinh: ${studentName || 'Mã phiên #' + sessionId}`;

      const history = document.getElementById('unknownAppHistory');
      history.textContent = 'Đang tải…';
      fetch('/api/lecturer/sessions/' + sessionId + '/history?observationsOnly=true')
        .then(async response => {
          if(!response.ok)throw new Error('HTTP '+response.status);
          const rows=await response.json();
          if(!Array.isArray(rows)||rows.some(row=>!row||typeof row.action!=='string'))throw new Error('Dữ liệu nhật ký không hợp lệ');
          return rows;
        })
        .then(rows => {
          if (!current()) return;
          history.textContent = rows.filter(row => row.action === 'MonitoringUnknownApp')
            .map(row => new Date(row.changedAtUtc).toLocaleString('vi-VN') + ' · ' + JSON.parse(row.afterJson).app)
            .join('\n') || 'Chưa ghi nhận ứng dụng nào.';
        }).catch(error => {
          if (current()) history.textContent = 'Không tải được nhật ký ứng dụng ('+error.message+'). Đóng và mở lại để thử lại.';
        });
      const tbody = document.getElementById('timelineTableBody');
      tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-400">Đang tải nhật ký giám sát...</td></tr>`;

      try {
        const res = await fetch(`/api/lecturer/violations/${sessionId}/timeline`);
        if(!res.ok)throw new Error(res.status===403?'Không có quyền xem nhật ký (HTTP 403)':'Không tải được nhật ký (HTTP '+res.status+')');
        const logs = await res.json();
        if(!Array.isArray(logs)||logs.some(row=>!row||typeof row.violationType!=='string'))throw new Error('Dữ liệu nhật ký không hợp lệ');
        if (!current()) return;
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
        if (!current()) return;
        tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-rose-600">${escapeNotificationHtml(err.message)}. Đóng và mở lại để thử lại.</td></tr>`;
      }
    }

    function closeViolationsTimeline() {
      ++timelineRequestVersion;
      document.getElementById('modal-violations-timeline').classList.add('hidden');
    }

    async function reopenCurrentSession() {
      const id = currentTimelineSessionId;
      if (!id) return;
      return confirmStaffAction('Mở lại phiên #' + id + '?', 'Thí sinh sẽ có thể tiếp tục làm bài.', 'Mở lại',
        () => changeTimelineSession(id,'reopen'));
    }

    async function forceSubmitCurrentSession() {
      const id = currentTimelineSessionId;
      if (!id) return;
      return confirmStaffAction('Thu bài phiên #' + id + '?', 'Thí sinh sẽ bị đình chỉ và thu bài thi ngay lập tức.', 'Thu bài',
        () => changeTimelineSession(id,'force-submit'));
    }

    async function changeTimelineSession(id, action) {
      if (id !== currentTimelineSessionId) return;
      try {
        const res = await fetch(`/api/lecturer/sessions/${id}/${action}`, { method: "POST" });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error();
        showFloatingToast(action === 'reopen' ? 'Đã mở lại phiên thi.' : 'Đã thu bài.', 'success');
        if (id === currentTimelineSessionId && action === 'force-submit') closeViolationsTimeline();
        if (currentExamId) loadReport(currentExamId);
      } catch {
        showFloatingToast('Không xác nhận được thay đổi. Hãy kiểm tra lại phiên thi.', 'danger');
      }
    }

    async function forceCloseEntireRoom() {
      return requestRoomChange('close');
    }
