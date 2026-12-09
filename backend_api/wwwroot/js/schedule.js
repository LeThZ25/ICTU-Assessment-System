// ==============================================================
// 5. SỔ TIẾN ĐỘ BÀI VỀ NHÀ & ĐIỀU KIỆN DỰ THI (LCMS ICTU)
// ==============================================================

let currentProgressClassId = null;
let currentEligibilityData = null;
let currentOverrideStudent = null;

function escapeScheduleHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function loadSchedule() {
  try {
    const res = await fetch('/api/lecturer/classes');
    if (!res.ok) return;
    const classes = await res.json();

    const select = document.getElementById('progressClassSelect');
    if (!select) return;

    if (!Array.isArray(classes) || classes.length === 0) {
      select.innerHTML = '<option value="">-- Không có lớp học phần --</option>';
      currentProgressClassId = null;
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
    console.error("loadSchedule error:", err);
  }
}

function onProgressClassChanged(classId) {
  currentProgressClassId = Number(classId) || null;
  if (currentProgressClassId) loadClassProgressAndEligibility(currentProgressClassId);
}

async function loadClassProgressAndEligibility(classId) {
  if (!classId) return;

  const assignContainer = document.getElementById('homeAssignmentsListContainer');
  if (assignContainer) {
    assignContainer.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center col-span-full">Đang tải danh sách bài tập về nhà...</p>';
    try {
      const res = await fetch(`/api/lecturer/classes/${classId}/home-assignments`);
      if (res.ok) {
        const json = await res.json();
        const assignments = Array.isArray(json) ? json : [];
        if (currentProgressClassId !== classId) return;
        renderHomeAssignmentsList(assignments);
      } else {
        assignContainer.innerHTML = '<p class="text-xs text-slate-500 py-4 text-center col-span-full">Không tải được bài tập về nhà.</p>';
      }
    } catch (e) {
      assignContainer.textContent = `Lỗi kết nối: ${e.message}`;
    }
  }

  const tableBody = document.getElementById('eligibilityTableBody');
  if (tableBody) {
    tableBody.innerHTML = '<tr><td colspan="9" class="py-6 text-center text-slate-400">Đang tính toán điều kiện dự thi...</td></tr>';
    try {
      const res = await fetch(`/api/lecturer/classes/${classId}/exam-eligibility`);
      if (res.ok) {
        const json = await res.json();
        if (currentProgressClassId !== classId) return;
        currentEligibilityData = json;
        renderEligibilityTable(currentEligibilityData);
      } else {
        tableBody.innerHTML = '<tr><td colspan="9" class="py-6 text-center text-rose-600">Lỗi nạp dữ liệu điều kiện dự thi.</td></tr>';
      }
    } catch (e) {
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
    const questions = data.questions || [];
    if (!submissions.length) { panel.textContent = 'Chưa có sinh viên nộp bài.'; return; }

    const questionReference = questions.length ? `<details class="bg-blue-50/60 border border-blue-200 rounded-lg p-3" open>
      <summary class="cursor-pointer font-semibold text-ictu">Đề bài (${questions.length} câu) · Đối chiếu khi chấm</summary>
      <div class="space-y-1.5 mt-2 text-slate-700">${questions.map((q, i) => `<div class="whitespace-pre-wrap"><b>Câu ${i + 1}</b> (${escapeScheduleHtml(q.type)}): ${escapeScheduleHtml(q.questionText)}</div>`).join('')}</div>
    </details>` : '';

    panel.innerHTML = questionReference + submissions.map(s => `
      <div class="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
          <span class="font-mono text-ictu">${escapeScheduleHtml(s.studentCode)} · Lần ${Number(s.attemptNumber)}</span>
          <span class="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px]">${escapeScheduleHtml(s.result)} · ${escapeScheduleHtml(s.status)}</span>
        </div>
        <p class="whitespace-pre-wrap max-h-36 overflow-y-auto bg-white p-2 rounded border border-slate-200 text-slate-700">${escapeScheduleHtml(s.answerText || 'Không có nội dung bài làm.')}</p>
        ${s.result === 'Pending' && s.status === 'Submitted' ? `
          <div class="flex flex-wrap gap-2 items-center pt-1">
            <input type="number" data-home-percent min="0" max="100" step="0.1" placeholder="Điểm %" class="w-24">
            <input type="text" data-home-note placeholder="Nhận xét bài làm..." class="flex-1 min-w-[140px]">
            <button type="button" data-home-grade="${Number(s.id)}" class="ui-btn ui-btn-success">Chấm bài</button>
          </div>` : ''}
        ${s.status === 'RetakeRequested' ? `<button type="button" data-home-retake="${Number(s.id)}" class="ui-btn-sm ui-btn-amber-soft">Duyệt làm lại</button>` : ''}
        ${s.result !== 'Pending' ? `<p class="text-slate-600">Điểm: <b>${Number(s.rawPercent)}%</b>${s.lecturerNote ? ` · ${escapeScheduleHtml(s.lecturerNote)}` : ''}</p>` : ''}
      </div>`).join('');

    panel.querySelectorAll('[data-home-grade]').forEach(button => button.addEventListener('click', async () => {
      const card = button.closest('.border.rounded-lg');
      const field = card.querySelector('[data-home-percent]');
      const percent = Number(field.value);
      if (!field.value || !Number.isFinite(percent) || percent < 0 || percent > 100) {
        alert('Nhập điểm phần trăm từ 0 đến 100.'); return;
      }
      await updateHomeSubmission(assignmentId, Number(button.dataset.homeGrade), 'grade',
        { correctPercent: percent, note: card.querySelector('[data-home-note]').value });
    }));
    panel.querySelectorAll('[data-home-retake]').forEach(button => button.addEventListener('click', async () => {
      if (confirm('Duyệt sinh viên làm lại bài này?'))
        await updateHomeSubmission(assignmentId, Number(button.dataset.homeRetake), 'approve-retake');
    }));
  } catch (error) {
    panel.textContent = `Lỗi tải bài nộp: ${error.message}`;
  }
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
    alert(`Không cập nhật được bài nộp: ${error.message}`);
  }
}

function renderEligibilityTable(data) {
  const tableBody = document.getElementById('eligibilityTableBody');
  const statsContainer = document.getElementById('eligibilitySummaryStats');
  if (!tableBody) return;

  const students = Array.isArray(data.students) ? data.students : [];
  const threshold = data.thresholdPercent ?? 30;
  const expiredCount = data.eligibleHomeCount ?? 0;
  const bannedCount = students.filter(s => s.examEligibility === 'Banned').length;
  const eligibleCount = students.filter(s => s.examEligibility === 'Eligible').length;
  const pendingCount = students.filter(s => s.examEligibility !== 'Eligible' && s.examEligibility !== 'Banned').length;

  if (statsContainer) {
    statsContainer.innerHTML = `
      <span class="px-2.5 py-1 bg-slate-100 text-slate-700 rounded border border-slate-200 whitespace-nowrap tabular-nums">Sĩ số: <b>${escapeScheduleHtml(data.totalStudents ?? students.length)}</b></span>
      <span class="px-2.5 py-1 bg-emerald-50 text-emerald-800 rounded border border-emerald-200 whitespace-nowrap tabular-nums">Đủ điều kiện: <b>${eligibleCount}</b></span>
      <span class="px-2.5 py-1 ${bannedCount > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-slate-100 text-slate-600 border-slate-200'} rounded border whitespace-nowrap tabular-nums">Cấm thi: <b>${bannedCount}</b></span>
      <span class="px-2.5 py-1 bg-amber-50 text-amber-800 rounded border border-amber-200 whitespace-nowrap tabular-nums">Chờ chấm: <b>${pendingCount}</b></span>
    `;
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
    const statusLabel = isPending ? 'Chờ chấm' : isBanned ? 'Cấm thi' : 'Đủ điều kiện';

    return `
      <tr>
        <td class="font-mono font-bold text-ictu">${escapeScheduleHtml(s.studentCode)}</td>
        <td class="font-medium text-slate-900">${escapeScheduleHtml(s.studentName)}</td>
        <td class="text-center text-slate-600 font-semibold">${expiredCount}</td>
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
      const s = students[Number(button.dataset.eligibilityIndex)];
      openOverrideEligibilityModal(s.studentCode, s.studentName, s.examEligibility === 'Banned', s.overrideDecision, s.overrideReason);
    });
  });
}

function openCreateHomeAssignmentModal() {
  switchTab('exam-creator');
  const c = currentClassesList.find(item => Number(item.id) === Number(currentProgressClassId));
  if (c) {
    document.getElementById('examSubjectSelect').value = String(c.subjectId);
    onStudioSubjectChanged(String(c.subjectId));
    document.getElementById('examClassSelect').value = String(c.id);
    onStudioClassChanged(String(c.id));
  }
  document.getElementById('studioAssessmentCategory').value = 'home';
  onAssessmentCategoryChanged('home');
  document.getElementById('examTitle').focus();
}

function openOverrideEligibilityModal(studentCode, studentName, isBanned, currentDecision, currentReason) {
  currentOverrideStudent = { studentCode, studentName, classId: currentProgressClassId };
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
  modal.classList.remove('hidden');
}

function closeOverrideEligibilityModal() {
  const modal = document.getElementById('overrideEligibilityModal');
  if (modal) modal.classList.add('hidden');
  currentOverrideStudent = null;
}

async function handleSaveOverrideEligibility(e) {
  e.preventDefault();
  if (!currentOverrideStudent) return;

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
    const classId = currentOverrideStudent.classId;
    const res = await fetch(`/api/lecturer/classes/${classId}/exam-eligibility/${encodeURIComponent(currentOverrideStudent.studentCode)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reason })
    });

    const json = await res.json();
    if (res.ok) {
      alert(`Đã cập nhật quyết định cho sinh viên ${currentOverrideStudent.studentName}: ${decision === 'Allow' ? 'Cho phép dự thi' : 'Cấm thi'}`);
      closeOverrideEligibilityModal();
      if (currentProgressClassId === classId) await loadClassProgressAndEligibility(classId);
    } else {
      alert('Lỗi cập nhật: ' + (json.message || 'Không thể lưu quyết định'));
    }
  } catch (err) {
    alert('Lỗi kết nối: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Lưu quyết định';
  }
}

async function syncFromPortal() {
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
    alert(data.message);
    loadClasses();
  } catch (e) {
    alert("Lỗi kết nối đồng bộ: " + e.message);
  }
}
