// ==============================================================
// 6. COURSE CLASSES, ROSTERS & DOCUMENTS
// ==============================================================
    function filterClassWorkspace(value) {
      const query = value.trim().toLocaleLowerCase('vi');
      document.querySelectorAll('#classesListContainer > button').forEach(row => {
        const course = currentClassesList.find(c=>Number(c.id)===Number(row.dataset.classId));
        const subject = document.getElementById('classWorkspaceSubject')?.value || '';
        row.hidden = !row.textContent.toLocaleLowerCase('vi').includes(query) || !!subject && String(course?.subjectId)!==subject;
      });
    }
    let classListVersion=0;
    async function loadClasses() {
      const version=++classListVersion, owner=currentUser;
      try {
        const url = currentUser.email ? `/api/lecturer/classes?lecturerEmail=${encodeURIComponent(currentUser.email)}` : `/api/lecturer/classes`;
        const res = await fetch(url);
        const list = await res.json();
        if(version!==classListVersion||owner!==currentUser)return;
        if(!res.ok||!Array.isArray(list))throw Error('Không tải được danh sách lớp');
        currentClassesList = list;
        const subjects=new Map(list.filter(c=>c.subjectName).map(c=>[c.subjectId,c]));
        document.getElementById('lecturerSubjects').replaceChildren(...Array.from(subjects.values(),c=>{
          const opt=new Option(c.subjectName,c.subjectName);
          opt.label=(c.subjectCode||'ID '+c.subjectId)+' · '+c.subjectName;
          return opt;
        }));
        fetch('/api/lecturer/question-bank-grouped').then(r=>r.ok?r.json():[]).then(items=>{
          if(version!==classListVersion||owner!==currentUser||!Array.isArray(items))return;
          for(const opt of document.getElementById('lecturerSubjects').options){
            const match=items.find(row=>row.subjectName===opt.value&&subjects.has(row.subjectId??row.id));
            if(match?.subjectCode)opt.label=match.subjectCode+' · '+match.subjectName;
          }
        }).catch(()=>{});
        document.getElementById('classListCount').textContent=list.length+' lớp';
        const contextSelect=document.getElementById('classContextSelect');
        if(contextSelect)contextSelect.replaceChildren(...list.map(c=>new Option(c.classCode+' · '+c.className+' · ID '+c.id,String(c.id))));
        const subjectSelect = document.getElementById('classWorkspaceSubject');
        if(subjectSelect){
          const old=subjectSelect.value;
          subjectSelect.replaceChildren(new Option('Tất cả học phần',''),...Array.from(new Map(list.map(c=>[String(c.subjectId),c.subjectName])).entries()).map(([id,name])=>new Option(name,id)));
          if([...subjectSelect.options].some(o=>o.value===old))subjectSelect.value=old;
        }
        const desk = document.getElementById('deskClasses');
        if (desk) desk.innerHTML = list.slice(0,6).map(c =>
          `<li><div class="desk-class-name"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ic-book-open"></use></svg><strong>${escapeNotificationHtml(c.className)}</strong></div><small>${escapeNotificationHtml(c.classCode)} · ID ${Number(c.id)}</small>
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
              
            </div>
          `;
          return;
        }

        container.innerHTML = list.map(c => `<button type="button" class="class-workspace-row" data-class-id="${Number(c.id)}" onclick="showClassDetail(${Number(c.id)})"><span class="class-row-name">${uiIcon('book-open','ui-icon')}<span><strong>${escapeNotificationHtml(c.className)}</strong><small>${escapeNotificationHtml(c.classCode)} · ID ${Number(c.id)}</small></span></span><span class="class-row-term">${escapeNotificationHtml(c.semester)} · ${escapeNotificationHtml(c.academicYear)}</span><span class="class-row-count">${Number(c.totalStudents || 0)} sinh viên</span><span class="class-row-open">Mở lớp</span></button>`).join('');
        filterClassWorkspace(document.getElementById('classWorkspaceSearch')?.value || '');
      } catch (e) {
        const container = document.getElementById('classesListContainer');
        if(container)container.innerHTML='<p role="alert">Không tải được danh sách lớp.</p><button type="button" onclick="loadClasses()">Thử lại</button>';
        const desk = document.getElementById('deskClasses');
        if (desk) desk.innerHTML = '<li class="desk-list-empty">Không tải được danh sách lớp.</li>';
        console.error("Load classes error: ", e);
      }
    }

    let classDetailVersion = 0;
    async function showClassDetail(classId) {
      const version = ++classDetailVersion;
      try {
        const res = await fetch(`/api/lecturer/classes/${classId}`);
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (version !== classDetailVersion) return;
        selectedClassId = classId;
        const contextSelect=document.getElementById('classContextSelect');
        if(contextSelect)contextSelect.value=String(classId);

        document.getElementById('detailClassCodeBadge').innerText = data.classCode;
        document.getElementById('detailClassName').innerText = data.className;
        const context = currentClassesList.find(c => Number(c.id) === classId);
        document.getElementById('detailClassMeta').innerText = [context?.semester, context?.academicYear, data.room || 'Chưa xếp phòng', data.totalStudents + ' sinh viên'].filter(Boolean).join(' · ');

        const tbody = document.getElementById('classStudentsTableBody');
        let caption = document.getElementById('rosterSectionTitle');
        if(!caption){
          const bar=document.createElement('div');bar.className='roster-toolbar';
          caption=document.createElement('h4');caption.id='rosterSectionTitle';bar.append(caption);
          bar.append(document.querySelector('#classDetailsCard .ui-toolbar'));
          tbody.closest('.ui-table-wrap').before(bar);
        }
        caption.textContent='Danh sách sinh viên · '+(data.students?.length || 0);
        const scrollHint = document.getElementById('rosterScrollHint');
        if (scrollHint) tbody.closest('.ui-table-wrap').before(scrollHint);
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
        const back = card.querySelector('button[onclick="closeClassDetails()"]');
        if(back)back.textContent='Danh sách lớp';
        document.getElementById('tab-classes').classList.add('class-detail-open');
        document.querySelectorAll('[data-class-id]').forEach(row => row.setAttribute('aria-pressed', String(Number(row.dataset.classId) === classId)));
        if (window.innerWidth < 1024) card.scrollIntoView({behavior:'instant'});
      } catch (err) {
        if (version !== classDetailVersion) return;
        const contextSelect=document.getElementById('classContextSelect');
        if(contextSelect)contextSelect.value=selectedClassId?String(selectedClassId):'';
        showFloatingToast('Không tải được thông tin lớp. Hãy chọn lại lớp.', 'danger');
      }
    }

    function closeClassDetails() {
      document.getElementById('tab-classes').classList.remove('class-detail-open');
      ++classDetailVersion;
      document.getElementById('classDetailsCard').classList.add('hidden');
      selectedClassId = null;
      document.querySelectorAll('[data-class-id]').forEach(row => row.setAttribute('aria-pressed','false'));
      document.getElementById('classWorkspaceSearch')?.focus({preventScroll:true});
    }

    function openCreateClassModal() { document.getElementById('newClassError').textContent=''; document.getElementById('createClassModal').classList.remove('hidden'); }
    function closeCreateClassModal() { document.getElementById('createClassModal').classList.add('hidden'); }

    async function handleCreateClass(e) {
      e.preventDefault();
      const error = document.getElementById('newClassError');
      error.textContent='';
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
          error.textContent=res.status===409?'Mã lớp đã tồn tại. Chọn mã lớp khác.':'Không tạo được lớp. Kiểm tra mã lớp và học phần.';
          if(res.status===409)document.getElementById('newClassCode').focus();
        }
      } catch (err) {
        error.textContent='Không xác nhận được việc tạo lớp. Hãy kiểm tra danh sách lớp.';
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
    let documentUploadScopeVersion = 0;
    async function handleUploadDoc(e) {
      e.preventDefault();
      const subjectId = document.getElementById('docSubjectSelect').value;
      const fileInput = document.getElementById('docFileInput');
      const btn = document.getElementById('btnUploadDoc');
      const box = document.getElementById('uploadStatusBox');
      if (btn.disabled) return;
      if (!subjectId || !fileInput.files || fileInput.files.length === 0) {
        showFloatingToast('Chọn học phần và tệp tài liệu trước khi tải lên.', 'danger');
        return;
      }
      const file = fileInput.files[0];
      const scopeVersion = documentUploadScopeVersion;
      const currentScope = () => scopeVersion === documentUploadScopeVersion && document.getElementById('docSubjectSelect').value === subjectId;

      btn.disabled = true;
      btn.innerHTML = `${uiIcon('spinner', 'ui-spin')} <span>Đang trích xuất...</span>`;
      box.className = "p-3.5 rounded-lg text-xs bg-blue-50 text-ictu block border border-blue-200";
      box.textContent = "Đang tải tài liệu lên hệ thống và trích xuất nội dung học phần...";
      box.dataset.state='uploading';

      const formData = new FormData();
      formData.append("subjectId", subjectId);
      formData.append("file", file);

      try {
        const res = await fetch("/api/lecturer/upload-subject-document", { method: "POST", body: formData });
        const data = await res.json();
        if (!currentScope()) return;
        if (!res.ok || !data.success) throw new Error(data.message || 'Không thể tải tài liệu.');
        if (!data.document) throw new Error('Máy chủ chưa trả thông tin tài liệu. Hãy làm mới thư viện để kiểm tra.');
        if (data.document) {
          const extracted = data.document.extractStatus === 'Extracted';
          box.className = `p-3.5 rounded-lg text-xs block border ${extracted ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`;
          box.textContent = `${data.message || 'Đã lưu tài liệu.'} Tệp: ${data.document.filename}. Trạng thái: ${extracted ? 'Đã trích xuất' : 'Trích xuất thất bại'}.`;
          box.dataset.state=extracted?'extracted':'extract-failed';
          if (fileInput.files[0] === file) {
            fileInput.value = "";
            fileInput.dispatchEvent(new Event('change',{bubbles:true}));
          }
          if (typeof loadRubricDocuments === 'function') await loadRubricDocuments();
        }
      } catch (err) {
        if (!currentScope()) return;
        box.className = "p-3.5 rounded-lg text-xs bg-rose-50 text-rose-800 block border border-rose-200";
        box.textContent = `Lỗi: ${err.message}`;
        box.dataset.state='error';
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

// Presentation only: announce horizontal overflow at every viewport/zoom level.
(() => {
  const wrap = document.querySelector('#classDetailsCard .ui-table-wrap');
  const table = wrap?.querySelector('table');
  if (!table || document.getElementById('rosterScrollHint')) return;
  const hint = document.createElement('p');
  hint.id = 'rosterScrollHint';hint.className = 'roster-scroll-hint';hint.hidden = true;
  hint.textContent = 'Cuộn ngang bảng để xem đủ 7 cột, gồm Trạng thái dự thi và Xóa.';
  wrap.before(hint);
  wrap.setAttribute('aria-describedby', [wrap.getAttribute('aria-describedby'), hint.id].filter(Boolean).join(' '));
  const update = () => { hint.hidden = !(wrap.clientWidth > 0 && wrap.scrollWidth > wrap.clientWidth + 1); };
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(update);observer.observe(wrap);observer.observe(table);
  } else {
    window.addEventListener('resize', update);
    new MutationObserver(update).observe(table,{childList:true,subtree:true});
  }
  update();
})();
