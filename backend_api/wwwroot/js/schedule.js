// ==============================================================
// 5. SỔ TIẾN ĐỘ BÀI VỀ NHÀ & ĐIỀU KIỆN DỰ THI (LCMS ICTU)
// ==============================================================

let currentProgressClassId = null;
let currentEligibilityData = null;
let currentOverrideStudent = null;
let progressRequestVersion = 0;
let overrideWritePending = false;

function escapeScheduleHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function loadSchedule() {
  const version = ++progressRequestVersion;
  const summary = document.getElementById('eligibilitySummaryStats');
  if (summary) summary.textContent = 'Đang tải danh sách lớp…';
  currentEligibilityData = null;
  closeOverrideEligibilityModal();
  document.getElementById('eligibilityTableBody')?.replaceChildren();
  try {
    const res = await fetch('/api/lecturer/classes');
    if (!res.ok) throw new Error('Không tải được lớp');
    const classes = await res.json();
    if (version !== progressRequestVersion) return;
    if (!Array.isArray(classes)) throw new Error('Danh sách lớp không hợp lệ');

    const select = document.getElementById('progressClassSelect');
    if (!select) return;

    if (!Array.isArray(classes) || classes.length === 0) {
      select.innerHTML = '<option value="">-- Không có lớp học phần --</option>';
      currentProgressClassId = null;
      ++progressRequestVersion;
      currentEligibilityData = null;
      closeOverrideEligibilityModal();
      renderHomeAssignmentsList([]);
      renderEligibilityTable({ students: [], totalStudents: 0 });
      return;
    }

    if (!classes.some(c => c.id === currentProgressClassId)) {
      currentProgressClassId = classes[0].id;
    }
    select.replaceChildren(...classes.map(c => {
      const option = document.createElement('option');
      option.value = String(c.id);
      option.textContent = `${c.classCode} — ${c.className}`;
      option.selected = c.id === currentProgressClassId;
      return option;
    }));

    currentProgressClassId = Number(select.value);
    await loadClassProgressAndEligibility(currentProgressClassId);
  } catch (err) {
    if (version !== progressRequestVersion) return;
    if (summary) summary.textContent = 'Không tải được danh sách lớp. Hãy làm mới để thử lại.';
  }
}

function onProgressClassChanged(classId) {
  currentProgressClassId = Number(classId) || null;
  if (currentProgressClassId) loadClassProgressAndEligibility(currentProgressClassId);
  else {
    ++progressRequestVersion;
    currentEligibilityData = null;
    closeOverrideEligibilityModal();
    document.getElementById('eligibilitySummaryStats').textContent = 'Chọn lớp để xem điều kiện dự thi.';
    document.getElementById('eligibilityTableBody').replaceChildren();
  }
}

async function loadClassProgressAndEligibility(classId) {
  if (!classId) return;
  const version = ++progressRequestVersion;
  const isCurrent = () => version === progressRequestVersion && currentProgressClassId === classId;
  currentEligibilityData = null;
  closeOverrideEligibilityModal();
  const loadingTable = document.getElementById('eligibilityTableBody');
  if (loadingTable) loadingTable.innerHTML = '<tr><td colspan="9">Đang tải điều kiện dự thi của lớp đã chọn…</td></tr>';
  const summary = document.getElementById('eligibilitySummaryStats');
  if (summary) summary.textContent = 'Đang tải cơ sở đánh giá và điều kiện dự thi…';

  const assignContainer = document.getElementById('homeAssignmentsListContainer');
  if (assignContainer) {
    assignContainer.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center col-span-full">Đang tải danh sách bài tập về nhà...</p>';
    try {
      const res = await fetch(`/api/lecturer/classes/${classId}/home-assignments`);
      if (!isCurrent()) return;
      if (res.ok) {
        const json = await res.json();
        const assignments = Array.isArray(json) ? json : [];
        if (!isCurrent()) return;
        renderHomeAssignmentsList(assignments);
      } else {
        assignContainer.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center col-span-full">Không tải được bài tập về nhà.</p>';
      }
    } catch (e) {
      if (!isCurrent()) return;
      assignContainer.textContent = `Lỗi kết nối: ${e.message}`;
    }
  }

  const tableBody = document.getElementById('eligibilityTableBody');
  if (tableBody) {
    tableBody.innerHTML = '<tr><td colspan="9" class="py-6 text-center text-slate-400">Đang tính toán điều kiện dự thi...</td></tr>';
    try {
      const res = await fetch(`/api/lecturer/classes/${classId}/exam-eligibility`);
      if (!isCurrent()) return;
      if (res.ok) {
        const json = await res.json();
        if (!isCurrent()) return;
        if (!Array.isArray(json?.students) || json.students.some(s=>!s) ||
            (json.courseClassId != null && Number(json.courseClassId) !== classId)) throw new Error('Sai dữ liệu lớp');
        currentEligibilityData = json;
        renderEligibilityTable(currentEligibilityData);
      } else {
        if (summary) summary.textContent = res.status === 403 ? 'Không có quyền xem điều kiện dự thi của lớp này. Chọn lại lớp hoặc làm mới để thử lại.' : 'Không tải được điều kiện dự thi. Bấm Làm mới để thử lại.';
        tableBody.innerHTML = '<tr><td colspan="9" class="py-6 text-center text-rose-600">Lỗi nạp dữ liệu điều kiện dự thi.</td></tr>';
      }
    } catch (e) {
      if (!isCurrent()) return;
      if (summary) summary.textContent = 'Mất kết nối khi tải điều kiện dự thi. Bấm Làm mới để thử lại.';
      tableBody.innerHTML = '<tr><td colspan="9" class="py-6 text-center text-rose-600">Không thể kết nối để tải tư cách dự thi.</td></tr>';
    }
  }
}

function renderHomeAssignmentsList(assignments) {
  const container = document.getElementById('homeAssignmentsListContainer');
  if (!container) return;

  if (!assignments || assignments.length === 0) {
    container.innerHTML = `
      <div class="col-span-full p-6 text-center bg-slate-50 border border-dashed border-slate-300 rounded-lg space-y-1.5">
        <div class="inline-flex items-center justify-center w-9 h-9 rounded-full bg-white border border-slate-200 text-slate-400">
          ${uiIcon('folder')}
        </div>
        <p class="text-xs text-slate-700 font-semibold">Chưa có bài tập về nhà nào được giao cho lớp này.</p>
        <p class="text-xs text-slate-500">Chọn "Giao bài về nhà" trên thanh công cụ để tạo bài tự học tuần.</p>
      </div>
    `;
    return;
  }

  const now = new Date();
  container.innerHTML = assignments.map(a => {
    const deadline = new Date(a.deadlineUtc);
    const hasDeadline = !Number.isNaN(deadline.getTime());
    const isExpired = hasDeadline && deadline < now;
    return `
      <div class="p-4 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition flex flex-col justify-between gap-2.5">
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${isExpired ? 'bg-slate-100 text-slate-600 border border-slate-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'}">
              ${isExpired ? uiIcon('clock', 'ui-icon-xs') + '<span>Đã hết hạn</span>' : uiIcon('check-circle', 'ui-icon-xs') + '<span>Đang mở nộp</span>'}
            </span>
            <span class="text-[11px] font-semibold text-slate-500 whitespace-nowrap">Ngưỡng đạt ≥ ${escapeScheduleHtml(a.passThreshold ?? 60)}%</span>
          </div>

          <h5 class="text-xs font-bold text-slate-900 leading-snug">${escapeScheduleHtml(a.title)}</h5>
          ${a.description ? `<p class="text-xs text-slate-600 line-clamp-2">${escapeScheduleHtml(a.description)}</p>` : ''}
        </div>

        <div class="space-y-2 pt-2.5 border-t border-slate-100">
          <div class="text-xs text-slate-500">
            Hạn nộp: <strong class="text-slate-800">${hasDeadline ? `${deadline.toLocaleDateString('vi-VN')} ${deadline.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : 'Chưa thiết lập'}</strong>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span class="text-slate-600 tabular-nums">Đạt <b>${Number(a.passCount || 0)}</b> · Trượt <b>${Number(a.failCount || 0)}</b> · Chờ chấm <b>${Number(a.pendingCount || 0)}</b></span>
            <button type="button" data-home-assignment="${Number(a.id)}" class="ui-btn-sm ui-btn-blue-soft">Xem bài nộp</button>
          </div>
          <div id="homeSubmissionPanel-${Number(a.id)}" class="hidden text-xs space-y-2 pt-2 border-t border-slate-100"></div>
        </div>
      </div>
    `;
  }).join('');

  container.querySelectorAll('button[data-home-assignment]').forEach(button => {
    button.addEventListener('click', () => loadHomeSubmissions(Number(button.dataset.homeAssignment)));
  });
}

async function loadHomeSubmissions(assignmentId) {
  const panel = document.getElementById(`homeSubmissionPanel-${assignmentId}`);
  if (!panel) return;
  panel.classList.remove('hidden');
  panel.textContent = 'Đang tải bài nộp...';
  try {
    const response = await fetch(`/api/lecturer/home-assignments/${assignmentId}/submissions`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Không thể tải bài nộp.');
    const submissions = data.submissions || [];
    const pending = s => s.result === 'Pending' && s.status === 'Submitted';
    const aiBar = submissions.some(s => pending(s) && s.hasFrozenRubric && !s.aiSuggestedResult)
      ? `<div class="flex flex-wrap items-center gap-2 p-2 bg-indigo-50 border border-indigo-200 rounded-lg">
           <span>AI chỉ gợi ý Đạt/Không đạt. Giảng viên duyệt từng kết quả.</span>
           <button type="button" data-home-ai-all class="px-2 py-1 bg-indigo-600 text-white rounded">Lấy gợi ý cho các lượt đủ điều kiện chưa có gợi ý</button>
         </div>` : '';
    const rubricStatus = data.hasApprovedRubric === true
      ? '<p>Bài tập có rubric đã duyệt. Mỗi lượt nộp vẫn dùng snapshot riêng.</p>'
      : data.hasApprovedRubric === false ? '<p>Bài tập hiện không có rubric đã duyệt. Snapshot của lượt cũ, nếu có, vẫn được giữ nguyên.</p>' : '';
    const historicalSuggestion = id => data.previousAiSuggestions?.[id];
    if (!submissions.length) { panel.innerHTML = rubricStatus + '<p>Chưa có sinh viên nộp bài.</p>'; return; }
    panel.innerHTML = rubricStatus + aiBar + submissions.map(s => `
      <div class="p-3 bg-slate-50 border rounded-lg space-y-2">
        <p class="font-semibold">${escapeScheduleHtml(s.studentCode)} · Lần ${Number(s.attemptNumber)} · ${escapeScheduleHtml(s.result)} · ${escapeScheduleHtml(s.status)}
          ${s.gradedBy === 'AI' ? '<span class="ml-1 px-1.5 py-0.5 bg-indigo-100 text-indigo-800 rounded text-[10px]">AI chấm</span>' : ''}
          ${s.gradedBy === 'Lecturer' ? '<span class="ml-1 px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded text-[10px]">GV chấm</span>' : ''}</p>
        <p class="whitespace-pre-wrap max-h-36 overflow-y-auto">${escapeScheduleHtml(s.answerText || 'Không có nội dung bài làm.')}</p>
        ${s.aiError && s.result === 'Pending' ? `<p class="text-rose-700">AI chưa chấm được: ${escapeScheduleHtml(s.aiError)}</p>` : ''}
        ${pending(s) && s.aiFlags ? `<p class="text-amber-900"><b>Cờ cần xem lại:</b> ${escapeScheduleHtml(homeAiFlagLabels(s.aiFlags))}</p>` : ''}
        ${historicalSuggestion(s.id) === 'Pass' || historicalSuggestion(s.id) === 'Fail'
          ? `<p class="text-indigo-900"><b>AI từng đề xuất:</b> ${historicalSuggestion(s.id) === 'Pass' ? 'Đạt' : 'Không đạt'} (không phải kết quả chính thức).</p>` : ''}
        ${pending(s) && s.hasFrozenRubric && ['Pass', 'Fail'].includes(s.aiSuggestedResult) ? `
          <div class="p-2 bg-amber-50 border border-amber-300 rounded space-y-1">
            <p class="text-amber-900"><i class="fa-solid fa-flag mr-1"></i><b>Cần xem lại:</b> AI đề xuất <b>${s.aiSuggestedResult === 'Pass' ? 'Đạt' : 'Không đạt'}</b></p>
            <div class="flex flex-wrap gap-2">
              <button type="button" data-home-confirm-ai="${Number(s.id)}" data-result="${escapeScheduleHtml(s.aiSuggestedResult || '')}" class="px-2 py-1 bg-amber-600 text-white rounded">Chốt theo AI (${s.aiSuggestedResult === 'Pass' ? 'Đạt' : 'Không đạt'})</button>
              <button type="button" data-home-confirm-ai="${Number(s.id)}" data-result="${s.aiSuggestedResult === 'Pass' ? 'Fail' : 'Pass'}" class="px-2 py-1 bg-white border rounded">Đổi thành ${s.aiSuggestedResult === 'Pass' ? 'Không đạt' : 'Đạt'}</button>
            </div>
          </div>` : ''}
        ${s.aiFeedback ? `<p class="text-indigo-900"><b>Nhận xét AI:</b> ${escapeScheduleHtml(s.aiFeedback)}</p>` : ''}
        ${renderHomeAiCriteria(s.aiCriteriaJson)}
        ${pending(s) ? `
          <div class="flex flex-wrap gap-2 items-center">
            ${s.hasFrozenRubric ? `<button type="button" data-home-ai="${Number(s.id)}" class="px-2 py-1 bg-indigo-100 text-indigo-900 rounded">Lấy gợi ý theo rubric đã chốt</button>` : '<span>Thiếu rubric hợp lệ cho lượt này, cần chấm thủ công.</span>'}
            <input type="number" data-home-percent min="0" max="100" step="0.1" placeholder="Điểm %" class="w-24 border rounded p-1">
            <input data-home-note placeholder="Nhận xét" class="border rounded p-1 flex-1">
            <button type="button" data-home-grade="${Number(s.id)}" class="px-2 py-1 bg-emerald-100 text-emerald-900 rounded">Chấm bài</button>
          </div>` : ''}
        ${s.status === 'RetakeRequested' ? `<button type="button" data-home-retake="${Number(s.id)}" class="px-2 py-1 bg-amber-100 rounded">Duyệt làm lại</button>` : ''}
        ${s.result !== 'Pending' ? `<p>${s.aiSuggestedResult ? `Tiêu chí AI ghi nhận ${Number(s.rawPercent)}% (chỉ GV thấy)` : `Điểm ${Number(s.rawPercent)}%`} · ${escapeScheduleHtml(s.lecturerNote || '')}</p>` : ''}
      </div>`).join('');
    bindHomeAiAll(panel, assignmentId);
    panel.querySelectorAll('[data-home-ai]').forEach(button => button.addEventListener('click', async () => {
      button.disabled = true;
      button.textContent = 'AI đang chấm...';
      await updateHomeSubmission(assignmentId, Number(button.dataset.homeAi), 'grade-by-ai');
    }));
    panel.querySelectorAll('[data-home-confirm-ai]').forEach(button => button.addEventListener('click', async () => {
      const card = button.closest('.border.rounded-lg');
      await updateHomeSubmission(assignmentId, Number(button.dataset.homeConfirmAi), 'confirm-ai',
        { result: button.dataset.result, note: card?.querySelector('[data-home-note]')?.value || null });
    }));
    panel.querySelectorAll('[data-home-grade]').forEach(button => button.addEventListener('click', async () => {
      const card = button.closest('.border.rounded-lg');
      const field = card.querySelector('[data-home-percent]');
      const percent = Number(field.value);
      if (!field.value || !Number.isFinite(percent) || percent < 0 || percent > 100) {
        showFloatingToast('Nhập điểm phần trăm từ 0 đến 100.', 'danger'); field.focus(); return;
      }
      await updateHomeSubmission(assignmentId, Number(button.dataset.homeGrade), 'grade',
        { correctPercent: percent, note: card.querySelector('[data-home-note]').value });
    }));
    panel.querySelectorAll('[data-home-retake]').forEach(button => button.addEventListener('click', async () => {
      const id = Number(button.dataset.homeRetake);
      await confirmStaffAction('Duyệt làm lại bài tập #' + assignmentId + '?',
        'Sinh viên có bài nộp #' + id + ' sẽ được phép làm lại.', 'Duyệt làm lại',
        () => updateHomeSubmission(assignmentId, id, 'approve-retake'));
    }));
  } catch (error) {
    panel.textContent = `Lỗi tải bài nộp: ${error.message}`;
  }
}

// Per-criterion AI result (homework: met / not met + reason), lecturer view only.
const HOME_AI_FLAG_LABELS = {
  injection_suspected: 'nghi cố tình điều khiển AI chấm',
  unreadable: 'không đọc được nội dung',
  truncated: 'bài quá dài, AI chỉ đọc một phần',
  grading_error: 'lỗi hệ thống khi chấm',
  diagram_present: 'có hình vẽ cần chấm tay',
  no_valid_files: 'không có tệp hợp lệ',
  not_executed: 'chưa chạy được bài kiểm thử',
  needs_review: 'AI yêu cầu xem lại'
};
function homeAiFlagLabels(raw) {
  return String(raw || '').split(',').map(f => f.trim()).filter(Boolean)
    .map(f => HOME_AI_FLAG_LABELS[f] || f).join(', ');
}

function renderHomeAiCriteria(raw) {
  let items = [];
  try { items = raw ? JSON.parse(raw) : []; } catch (_) { items = []; }
  if (!Array.isArray(items) || !items.length) return '';
  return `<ul class="space-y-1">${items.map(c => `
    <li class="flex gap-2"><span class="${c.met ? 'text-emerald-700' : 'text-rose-700'} font-bold">${c.met ? '✓' : '✗'}</span>
      <span><b>${escapeScheduleHtml(c.name || c.criterion_id)}</b> (${escapeScheduleHtml(c.level || '')}): ${escapeScheduleHtml(c.reason || '')}</span></li>`).join('')}</ul>`;
}

function bindHomeAiAll(panel, assignmentId) {
  const button = panel.querySelector('[data-home-ai-all]');
  if (!button) return;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const response = await fetch(`/api/lecturer/home-assignments/${assignmentId}/grade-pending-by-ai`, { method: 'POST' });
      const data = await response.json();
      if (!response.ok || data.success === false) throw new Error(data.message || 'Không gửi được yêu cầu.');
      showFloatingToast('Đã gửi yêu cầu AI. Mở lại mục Xem bài nộp sau ít phút để kiểm tra.', 'success');
    } catch (error) {
      showFloatingToast('Không gửi được yêu cầu AI. Hãy kiểm tra lại trạng thái bài nộp.', 'danger');
    } finally {
      button.disabled = false;
    }
  });
}

async function updateHomeSubmission(assignmentId, submissionId, action, body) {
  try {
    const response = await fetch(`/api/lecturer/home-submissions/${submissionId}/${action}`, {
      method: 'POST',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})
    });
    const data = await response.json();
    if (!response.ok || data.success === false) throw new Error(data.message || 'Không cập nhật được.');
    await loadHomeSubmissions(assignmentId);
    if (currentProgressClassId) await loadClassProgressAndEligibility(currentProgressClassId);
  } catch (error) {
    showFloatingToast('Không cập nhật được bài nộp. Tải lại danh sách để kiểm tra.', 'danger');
  }
}

function renderEligibilityTable(data) {
  const renderedClassId = currentProgressClassId;
  const renderedVersion = progressRequestVersion;
  const tableBody = document.getElementById('eligibilityTableBody');
  const statsContainer = document.getElementById('eligibilitySummaryStats');
  if (!tableBody) return;

  const students = Array.isArray(data.students) ? data.students : [];
  const threshold = data.thresholdPercent ?? 30;
  const expiredCount = staffCharts.count(data.eligibleHomeCount) ? data.eligibleHomeCount : null;
  const bannedCount = students.filter(s => s.examEligibility === 'Banned').length;
  const eligibleCount = students.filter(s => s.examEligibility === 'Eligible').length;
  const pendingCount = students.filter(s => s.examEligibility === 'PendingReview').length;

  if (statsContainer) {
    const total = data.totalStudents;
    statsContainer.replaceChildren();
    const valid = staffCharts.count(total) && total === students.length &&
      eligibleCount + bannedCount + pendingCount === total;
    if (!valid) statsContainer.textContent = 'Chưa đủ dữ liệu nhất quán để tổng hợp điều kiện dự thi.';
    else if (!total) statsContainer.textContent = 'Chưa có dữ liệu sinh viên.';
    else {
      const body = document.createElement('div');
      body.className = 'share-body';
      if (expiredCount > 0) body.append(staffCharts.ring(eligibleCount,total));
      const labels = document.createElement('div');
      labels.className = 'share-labels';
      const ratio = document.createElement('strong');
      ratio.className = 'eligibility-ratio';
      ratio.textContent = eligibleCount + ' / ' + total + ' đủ điều kiện dự thi';
      labels.append(ratio, pendingCount + ' chờ chấm · ' + bannedCount + ' cấm thi');
      body.append(labels);
      const evidence = document.createElement('p');
      evidence.className = 'eligibility-evidence';
      evidence.textContent = expiredCount === null ? 'Chưa có dữ liệu về số bài hết hạn.' :
        expiredCount > 0 ? 'Cơ sở đánh giá: ' + expiredCount + ' bài về nhà đã hết hạn. Chỉ kết quả được duyệt mới là kết quả chính thức.' :
        'Chưa có bài về nhà hết hạn để đánh giá. Trạng thái dự thi hiện tại do hệ thống xác định theo chính sách, không biểu thị đã hoàn thành bài tập.';
      statsContainer.append(body,evidence);
    }
  }

  if (students.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="9" class="py-6 text-center text-slate-400">Lớp chưa có sinh viên nào ghi danh.</td></tr>';
    return;
  }

  tableBody.innerHTML = students.map((s, idx) => {
    const isBanned = s.examEligibility === 'Banned';
    const isPending = s.examEligibility !== 'Eligible' && !isBanned;
    const hasOverride = s.overrideDecision !== null && s.overrideDecision !== undefined;
    const overrideText = hasOverride
      ? (s.overrideDecision === 'Allow'
          ? `<span class="text-emerald-700 font-semibold">Cho dự thi:</span> ${escapeScheduleHtml(s.overrideReason)}`
          : `<span class="text-rose-700 font-semibold">Cấm thi:</span> ${escapeScheduleHtml(s.overrideReason)}`)
      : `<span class="text-slate-500">${escapeScheduleHtml(s.reason || 'Theo quy chế')}</span>`;
    const passCount = Math.max(0, (s.eligibleHomeCount ?? expiredCount) - (s.failCount ?? 0) - (s.pendingCount ?? 0));
    const statusClass = isPending
      ? 'bg-amber-50 text-amber-800 border border-amber-200'
      : isBanned ? 'bg-rose-50 text-rose-700 border border-rose-200'
        : 'bg-emerald-50 text-emerald-800 border border-emerald-200';
    const statusLabel = isPending ? (s.examEligibility === 'PendingReview' ? 'Chờ chấm' : 'Chưa xác định') : isBanned ? 'Cấm thi' : 'Đủ điều kiện';

    return `
      <tr>
        <td class="font-mono font-bold text-ictu">${escapeScheduleHtml(s.studentCode)}</td>
        <td class="font-medium text-slate-900">${escapeScheduleHtml(s.studentName)}</td>
        <td class="text-center text-slate-600 font-semibold">${expiredCount ?? '—'}</td>
        <td class="text-center text-emerald-700 font-bold">${passCount}</td>
        <td class="text-center text-rose-600 font-bold">${escapeScheduleHtml(s.failCount ?? 0)}</td>
        <td class="text-center font-bold ${(s.failRate ?? 0) > threshold ? 'text-rose-600' : 'text-slate-700'}">
          ${Number(s.failRate ?? 0).toFixed(1)}%
        </td>
        <td class="text-center">
          <span class="inline-block px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${statusClass}">
            ${statusLabel}
          </span>
        </td>
        <td class="text-xs text-slate-600 max-w-xs truncate" title="${escapeScheduleHtml(s.reason)}">
          ${overrideText}
        </td>
        <td class="text-right">
          <button type="button" data-eligibility-index="${idx}" class="ui-btn-sm ui-btn-secondary">
            ${uiIcon('edit', 'ui-icon-xs')}
            <span>Xét duyệt</span>
          </button>
        </td>
      </tr>
    `;
  }).join('');

  tableBody.querySelectorAll('button[data-eligibility-index]').forEach(button => {
    button.addEventListener('click', () => {
      if (renderedClassId !== currentProgressClassId || renderedVersion !== progressRequestVersion || currentEligibilityData !== data) return;
      const s = students[Number(button.dataset.eligibilityIndex)];
      openOverrideEligibilityModal(s.studentCode, s.studentName, s.examEligibility === 'Banned', s.overrideDecision, s.overrideReason, renderedClassId, renderedVersion);
    });
  });
}

function openCreateHomeAssignmentModal() {
  const course=currentClassesList.find(item=>Number(item.id)===Number(currentProgressClassId));
  if(!course) return showFloatingToast('Chọn lớp trước khi giao bài.', 'danger');
  startNewAssessment(course);
}

function openOverrideEligibilityModal(studentCode, studentName, isBanned, currentDecision, currentReason, classId, version) {
  if (classId !== currentProgressClassId || version !== progressRequestVersion || !currentEligibilityData) return;
  currentOverrideStudent = { studentCode, studentName, classId, version };
  const modal = document.getElementById('overrideEligibilityModal');
  if (!modal) return;

  document.getElementById('overrideStudentNameDisplay').innerText = studentName;
  document.getElementById('overrideStudentCodeDisplay').innerText = studentCode;

  const radios = document.getElementsByName('overrideDecisionRadio');
  const targetVal = currentDecision || (isBanned ? 'Allow' : 'Deny');
  for (const r of radios) {
    r.checked = (r.value === targetVal);
  }

  document.getElementById('overrideReasonText').value = currentReason || '';
  document.getElementById('btnSaveOverride').disabled = overrideWritePending;
  modal.classList.remove('hidden');
}

function closeOverrideEligibilityModal() {
  const modal = document.getElementById('overrideEligibilityModal');
  if (modal) modal.classList.add('hidden');
  currentOverrideStudent = null;
}

async function handleSaveOverrideEligibility(e) {
  e.preventDefault();
  const target = currentOverrideStudent;
  if (!target || overrideWritePending || target.classId !== currentProgressClassId || target.version !== progressRequestVersion) return;
  const isCurrentTarget = () => currentOverrideStudent === target && target.classId === currentProgressClassId && target.version === progressRequestVersion;
  overrideWritePending = true;

  const btn = document.getElementById('btnSaveOverride');
  btn.disabled = true;
  btn.textContent = 'Đang lưu...';

  const radios = document.getElementsByName('overrideDecisionRadio');
  let decision = 'Allow';
  for (const r of radios) {
    if (r.checked) decision = r.value;
  }
  const reason = document.getElementById('overrideReasonText').value.trim();

  try {
    const classId = target.classId;
    const res = await fetch(`/api/lecturer/classes/${classId}/exam-eligibility/${encodeURIComponent(target.studentCode)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reason })
    });

    const json = await res.json();
    if (!isCurrentTarget()) return;
    if (res.ok) {
      showFloatingToast('Đã cập nhật quyết định dự thi.', 'success');
      closeOverrideEligibilityModal();
      if (currentProgressClassId === classId) await loadClassProgressAndEligibility(classId);
    } else {
      showFloatingToast('Không lưu được quyết định dự thi.', 'danger');
    }
  } catch (err) {
    if (isCurrentTarget()) showFloatingToast('Chưa xác nhận được quyết định dự thi. Kiểm tra sổ tiến độ.', 'danger');
  } finally {
    overrideWritePending = false;
    btn.disabled = false;
    btn.textContent = 'Lưu quyết định';
  }
}

async function syncFromPortal() {
  if(document.getElementById('sampleSync').hidden) return;
  try {
    const res = await fetch("/api/lecturer/sync-training-portal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lecturerEmail: currentUser.email,
        lecturerName: currentUser.fullName
      })
    });
    const data = await res.json();
    if (!res.ok || data.success === false) throw new Error();
    showFloatingToast('Đã đồng bộ dữ liệu mẫu.', 'success');
    loadClasses();
  } catch (e) {
    showFloatingToast('Không đồng bộ được dữ liệu. Kiểm tra kết nối.', 'danger');
  }
}
