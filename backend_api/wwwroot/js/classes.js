// ==============================================================
// 6. COURSE CLASSES, ROSTERS & DOCUMENTS
// ==============================================================
    async function loadClasses() {
      try {
        const url = currentUser.email ? `/api/lecturer/classes?lecturerEmail=${encodeURIComponent(currentUser.email)}` : `/api/lecturer/classes`;
        const res = await fetch(url);
        const list = await res.json();
        currentClassesList = list;
        const desk = document.getElementById('deskClasses');
        if (desk) desk.innerHTML = list.slice(0,6).map(c =>
          `<li><div class="desk-class-name"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-book-open"></use></svg><strong>${escapeNotificationHtml(c.className)}</strong></div><small>${escapeNotificationHtml(c.classCode)}</small>
          <button type="button" onclick="switchTab('classes');showClassDetail(${Number(c.id)})">Mở lớp <svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-chevron-right"></use></svg></button></li>`
        ).join('') || '<li class="desk-list-empty">Chưa có lớp được phân công.</li>';
        document.getElementById('statClasses').innerText = list.length;
        document.getElementById('badgeClassCount').innerText = list.length;

        const examSubjectSelect = document.getElementById('examSubjectSelect');
        if (examSubjectSelect) {
          const previousSubject = examSubjectSelect.value;
          const subjects = Array.from(new Map(list.map(c => [String(c.subjectId), {
            id: c.subjectId, name: c.subjectName
          }])).values());
          examSubjectSelect.replaceChildren(new Option('-- Chọn học phần --', ''),
            ...subjects.map(s => new Option(s.name, String(s.id))));
          examSubjectSelect.value = subjects.some(s => String(s.id) === previousSubject)
            ? previousSubject : String(subjects[0]?.id || '');
          onStudioSubjectChanged(examSubjectSelect.value);
        }

        const container = document.getElementById('classesListContainer');
        if (list.length === 0) {
          container.innerHTML = `
            <div class="col-span-2 text-center py-8 bg-slate-50 border border-dashed border-slate-300 rounded-lg space-y-2.5">
              <p class="text-xs text-slate-600 font-medium">Chưa có lớp học phần nào được phân công trong học kỳ này.</p>
              <button type="button" onclick="syncFromPortal()" class="ui-btn-sm ui-btn-primary">
                ${uiIcon('refresh', 'ui-icon-xs')}
                <span>Đồng bộ thời khóa biểu</span>
              </button>
            </div>
          `;
          return;
        }

        container.innerHTML = list.map(c => `
          <div class="p-4 bg-white border border-slate-200 rounded-lg hover:border-slate-300 transition flex flex-col justify-between gap-3.5">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <span class="inline-block px-2 py-0.5 bg-blue-50 text-ictu border border-blue-200 text-xs font-bold rounded font-mono">${escapeNotificationHtml(c.classCode)}</span>
                <h4 class="text-sm font-bold text-slate-900 mt-1.5">${escapeNotificationHtml(c.className)}</h4>
                <p class="text-xs text-slate-600 mt-0.5">Học phần: <strong class="text-slate-800">${escapeNotificationHtml(c.subjectName)}</strong></p>
              </div>
              <span class="px-2.5 py-1 bg-slate-50 border border-slate-200 rounded text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 tabular-nums">
                ${Number(c.totalStudents || 0)} sinh viên
              </span>
            </div>

            <dl class="text-xs text-slate-600 space-y-1.5 bg-slate-50 p-3 rounded-lg border border-slate-200/80">
              <div class="flex items-center justify-between gap-2">
                <dt class="text-slate-500">Giảng viên:</dt>
                <dd class="font-semibold text-slate-800 text-right">${escapeNotificationHtml(c.lecturerName)}</dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-slate-500">Học kỳ / Năm học:</dt>
                <dd class="text-right">${escapeNotificationHtml(c.semester)} · ${escapeNotificationHtml(c.academicYear)}</dd>
              </div>
              <div class="flex items-center justify-between gap-2">
                <dt class="text-slate-500">Phòng học:</dt>
                <dd class="text-right">${escapeNotificationHtml(c.room || 'Chưa xếp phòng')}</dd>
              </div>
            </dl>

            <div class="flex items-center justify-end gap-2">
              <button type="button" onclick="showClassDetail(${Number(c.id)})" class="ui-btn-sm ui-btn-primary">
                ${uiIcon('users', 'ui-icon-xs')}
                <span>Danh sách sinh viên</span>
              </button>
            </div>
          </div>
        `).join("");
      } catch (e) {
        const desk = document.getElementById('deskClasses');
        if (desk) desk.innerHTML = '<li class="desk-list-empty">Không tải được danh sách lớp.</li>';
        console.error("Load classes error: ", e);
      }
    }

    async function showClassDetail(classId) {
      selectedClassId = classId;
      try {
        const res = await fetch(`/api/lecturer/classes/${classId}`);
        const data = await res.json();

        document.getElementById('detailClassCodeBadge').innerText = data.classCode;
        document.getElementById('detailClassName').innerText = data.className;
        document.getElementById('detailClassMeta').innerText = `Giảng viên: ${data.lecturerName} · Phòng: ${data.room || '—'} · Sĩ số: ${data.totalStudents} sinh viên`;

        const tbody = document.getElementById('classStudentsTableBody');
        if (!data.students || data.students.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-400">Lớp học phần chưa có sinh viên ghi danh. Chọn "Thêm sinh viên" để bổ sung.</td></tr>`;
        } else {
          tbody.innerHTML = data.students.map((st, i) => `
            <tr>
              <td class="text-slate-400 font-medium">${i + 1}</td>
              <td class="font-mono font-bold text-ictu">${escapeNotificationHtml(st.studentCode)}</td>
              <td class="font-semibold text-slate-800">${escapeNotificationHtml(st.studentName)}</td>
              <td class="text-slate-600">${escapeNotificationHtml(st.administrativeClass)}</td>
              <td class="text-slate-500 font-mono text-xs">${escapeNotificationHtml(st.studentEmail)}</td>
              <td>
                ${st.hasSubmittedExam
                  ? `<span class="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">Đã nộp (${escapeNotificationHtml(st.latestScore)}đ)</span>`
                  : `<span class="px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 whitespace-nowrap">Chưa dự thi</span>`}
              </td>
              <td class="text-right">
                <button type="button" onclick="removeStudentFromClass(${Number(classId)}, '${escapeNotificationHtml(st.studentCode)}')" aria-label="Xóa sinh viên ${escapeNotificationHtml(st.studentCode)}" class="ui-btn-sm ui-btn-danger-soft !px-2" title="Xóa khỏi lớp">
                  ${uiIcon('trash', 'ui-icon-xs')}
                </button>
              </td>
            </tr>
          `).join("");
        }

        const card = document.getElementById('classDetailsCard');
        card.classList.remove('hidden');
        card.scrollIntoView({ behavior: 'smooth' });
      } catch (err) {
        showFloatingToast('Không tải được thông tin lớp. Hãy chọn lại lớp.', 'danger');
      }
    }

    function closeClassDetails() {
      document.getElementById('classDetailsCard').classList.add('hidden');
      selectedClassId = null;
    }

    function openCreateClassModal() { document.getElementById('createClassModal').classList.remove('hidden'); }
    function closeCreateClassModal() { document.getElementById('createClassModal').classList.add('hidden'); }

    async function handleCreateClass(e) {
      e.preventDefault();
      const subjectName = document.getElementById('newClassSubject').value.trim();
      const classCode = document.getElementById('newClassCode').value.trim();
      const className = document.getElementById('newClassName').value.trim();
      const semester = document.getElementById('newClassSemester').value.trim();
      const academicYear = document.getElementById('newClassYear').value.trim();
      const room = document.getElementById('newClassRoom').value.trim();

      try {
        const res = await fetch("/api/lecturer/classes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subjectName, classCode, className, semester, academicYear, room, lecturerEmail: currentUser.email, lecturerName: currentUser.fullName })
        });
        const data = await res.json();
        if (data.success) {
          showFloatingToast('Đã tạo lớp học phần.', 'success');
          closeCreateClassModal();
          loadClasses();
        } else {
          showFloatingToast('Không tạo được lớp. Kiểm tra mã lớp và học phần.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Không xác nhận được việc tạo lớp. Hãy kiểm tra danh sách lớp.', 'danger');
      }
    }

    function openEnrollStudentModal() {
      if (!selectedClassId) return showFloatingToast('Chọn lớp học phần trước khi ghi danh.', 'danger');
      document.getElementById('enrollStudentModal').classList.remove('hidden');
    }
    function closeEnrollStudentModal() { document.getElementById('enrollStudentModal').classList.add('hidden'); }

    async function handleEnrollStudent(e) {
      e.preventDefault();
      if (!selectedClassId) return;

      const studentCode = document.getElementById('enrollStudentCode').value.trim();
      const studentName = document.getElementById('enrollStudentName').value.trim();
      const administrativeClass = document.getElementById('enrollAdminClass').value.trim();
      const studentEmail = document.getElementById('enrollStudentEmail').value.trim();

      try {
        const res = await fetch(`/api/lecturer/classes/${selectedClassId}/enroll`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentCode, studentName, administrativeClass, studentEmail })
        });
        const data = await res.json();
        if (data.success) {
          showFloatingToast('Đã ghi danh sinh viên.', 'success');
          closeEnrollStudentModal();
          showClassDetail(selectedClassId);
          loadClasses();
        } else {
          showFloatingToast('Không ghi danh được. Kiểm tra mã sinh viên và lớp.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Chưa xác nhận được việc ghi danh. Kiểm tra danh sách lớp.', 'danger');
      }
    }

    async function removeStudentFromClass(classId, studentCode) {
      return confirmStaffAction('Gỡ sinh viên khỏi lớp?', `Gỡ sinh viên ${studentCode} khỏi lớp #${classId}. Tài khoản vẫn được giữ.`, 'Gỡ khỏi lớp',
        () => unenrollStudent(classId, studentCode));
    }

    async function unenrollStudent(classId, studentCode) {
      try {
        const res = await fetch(`/api/lecturer/classes/${classId}/students/${studentCode}`, { method: "DELETE" });
        const data = await res.json();
        if (res.ok && data.success) {
          showFloatingToast('Đã gỡ sinh viên khỏi lớp.', 'success');
          showClassDetail(classId);
          loadClasses();
        } else showFloatingToast('Không thể gỡ sinh viên khỏi lớp.', 'danger');
      } catch (err) {
        showFloatingToast('Kiểm tra lại danh sách lớp trước khi thử lại.', 'danger');
      }
    }

    // Upload Document
    async function handleUploadDoc(e) {
      e.preventDefault();
      const subjectId = document.getElementById('docSubjectSelect').value;
      const fileInput = document.getElementById('docFileInput');
      const btn = document.getElementById('btnUploadDoc');
      const box = document.getElementById('uploadStatusBox');
      if (!subjectId || !fileInput.files || fileInput.files.length === 0) {
        showFloatingToast('Chọn học phần và tệp tài liệu trước khi tải lên.', 'danger');
        return;
      }

      btn.disabled = true;
      btn.innerHTML = `${uiIcon('spinner', 'ui-spin')} <span>Đang trích xuất...</span>`;
      box.className = "p-3.5 rounded-lg text-xs bg-blue-50 text-ictu block border border-blue-200";
      box.textContent = "Đang tải tài liệu lên hệ thống và trích xuất nội dung học phần...";

      const formData = new FormData();
      formData.append("subjectId", subjectId);
      formData.append("file", fileInput.files[0]);

      try {
        const res = await fetch("/api/lecturer/upload-subject-document", { method: "POST", body: formData });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Không thể tải tài liệu.');
        if (data.document) {
          const extracted = data.document.extractStatus === 'Extracted';
          box.className = `p-3.5 rounded-lg text-xs block border ${extracted ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`;
          box.textContent = `${data.message || 'Đã lưu tài liệu.'} Tệp: ${data.document.filename}. Trạng thái: ${extracted ? 'Đã trích xuất' : 'Trích xuất thất bại'}.`;
          fileInput.value = "";
          if (typeof loadRubricDocuments === 'function') await loadRubricDocuments();
        }
      } catch (err) {
        box.className = "p-3.5 rounded-lg text-xs bg-rose-50 text-rose-800 block border border-rose-200";
        box.textContent = `Lỗi: ${err.message}`;
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${uiIcon('upload')} <span>Tải lên &amp; trích xuất</span>`;
      }
    }

async function handleImportStudentsExcel(input) {
  const file = input.files?.[0];
  input.value = '';
  const classId = selectedClassId;
  if (!file || !classId) return;
  const formData = new FormData();
  formData.append('file', file);
  try {
    const res = await fetch(`/api/Lecturer/classes/${classId}/import-students`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (res.ok && data.success) {
      showFloatingToast('Đã nhập danh sách sinh viên.', 'success');
      if (classId === selectedClassId) await showClassDetail(classId);
      await loadClasses();
    } else {
      showFloatingToast('Không nhập được danh sách. Kiểm tra định dạng tệp.', 'danger');
    }
  } catch (err) {
    showFloatingToast('Mất kết nối. Kiểm tra danh sách sinh viên trước khi nhập lại.', 'danger');
  }
}
