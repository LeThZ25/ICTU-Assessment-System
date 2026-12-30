// Lecturer LCMS workflows for documents, rubric approval and programming submissions.
let currentRubricDraft = null;
let lcmsClassLessons = [];
let studioDocumentRequestId = 0;
let rubricDocumentReadVersion = 0;

function lcmsEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
}

async function lcmsJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    throw new Error(data.message || data.code || `Máy chủ trả về HTTP ${response.status}.`);
  }
  return data;
}

// Per-criterion AI suggestion for an in-class submission (points per criterion + reason + evidence).
function lcmsRenderAiCriteria(raw) {
  let items = [];
  try { items = raw ? JSON.parse(raw) : []; } catch (_) { items = []; }
  if (!Array.isArray(items) || !items.length) return '';
  return `<table class="w-full text-[11px] border"><thead class="bg-slate-50"><tr>
      <th class="p-1 text-left">Tiêu chí</th><th class="p-1">Mức</th><th class="p-1">Điểm</th><th class="p-1 text-left">Lý do / trích dẫn</th></tr></thead>
    <tbody>${items.map(c => `<tr class="border-t">
      <td class="p-1">${lcmsEscape(c.name || c.criterion_id)}</td>
      <td class="p-1 text-center">${lcmsEscape(c.level || '')}</td>
      <td class="p-1 text-center">${c.points == null ? '—' : `${Number(c.points)}/${Number(c.max_points)}`}</td>
      <td class="p-1">${lcmsEscape(c.reason || '')}${c.evidence ? `<div class="text-slate-500 italic">“${lcmsEscape(c.evidence)}”</div>` : ''}</td></tr>`).join('')}</tbody></table>`;
}

function lcmsFillSelect(select, items, placeholder, label) {
  if (!select) return;
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ''), ...items.map(item =>
    new Option(label(item), String(item.id))));
  if (items.some(item => String(item.id) === previous)) select.value = previous;
  else if (items.length) select.value = String(items[0].id);
}

async function loadLcmsDocumentsTab() {
  if (currentRubricDraft || rubricBusy || (typeof aiEditorDirty !== 'undefined' && (aiEditorDirty || aiRubricGenerating))) return;
  if(lessonHasUnsavedChanges())return;
  const status = document.getElementById('uploadedDocumentsList');
  try {
    const subjects = await lcmsJson('/api/lecturer/subjects');
    const select = document.getElementById('docSubjectSelect');
    lcmsFillSelect(select, subjects, '-- Chọn học phần --', s => `${s.code} — ${s.name}`);
    if (select && !select.value && Array.isArray(subjects) && subjects.length > 0) {
      select.value = String(subjects[0].id);
    }
    await onLessonSubjectChanged();
  } catch (error) {
    if (status) status.textContent = `Không tải được học phần: ${error.message}`;
  }
}

async function loadRubricDocuments() {
  const version=++rubricDocumentReadVersion;
  const subjectId = Number(document.getElementById('docSubjectSelect')?.value);
  const list = document.getElementById('uploadedDocumentsList');
  if (!list) return;
  list.setAttribute('aria-busy','true');
  list.textContent='Đang tải tài liệu học phần…';
    if (!subjectId) {
    list.textContent = 'Chọn học phần để xem tài liệu đã tải.';
    lcmsFillSelect(document.getElementById('lessonDocumentSelect'), [], 'Không đính kèm tài liệu', d => d.filename);
    lcmsFillSelect(document.getElementById('rubricDocumentSelect'), [], '-- Chọn tài liệu đã trích xuất --', d => d.filename);
    list.setAttribute('aria-busy','false');
    return;
  }
  try {
    const docs = await lcmsJson(`/api/lecturer/subjects/${subjectId}/documents`);
    if (version!==rubricDocumentReadVersion || Number(document.getElementById('docSubjectSelect')?.value) !== subjectId) return;
    const lessonDocSelect = document.getElementById('lessonDocumentSelect');
    const previousDocId = lessonDocSelect?.value;
    if (lessonDocSelect) {
      lessonDocSelect.replaceChildren(new Option('Không đính kèm tài liệu', ''),
        ...docs.map(d => new Option(d.filename, String(d.id))));
      if (docs.some(d => String(d.id) === previousDocId)) lessonDocSelect.value = previousDocId;
    }
    const extractedDocs = docs.filter(d => d.extractStatus === 'Extracted');
    lcmsFillSelect(document.getElementById('rubricDocumentSelect'), extractedDocs,
      extractedDocs.length ? '-- Chọn tài liệu đã trích xuất --' : '-- Chưa có tài liệu trích xuất được văn bản --',
      d => d.filename + ' · ID ' + d.id);
    if (!currentRubricDraft) await loadRubricTargets();
    if (version!==rubricDocumentReadVersion || Number(document.getElementById('docSubjectSelect')?.value) !== subjectId) return;
    list.innerHTML = docs.length ? docs.map(d => `
      <div class="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border ${d.extractStatus === 'Extracted' ? 'border-slate-200 bg-slate-50' : 'border-amber-200 bg-amber-50/60'} p-3">
        <div class="min-w-0 flex-1">
          <div class="font-semibold text-slate-900 truncate" title="${lcmsEscape(d.filename)}">${lcmsEscape(d.filename)}</div>
          <div class="text-[11px] ${d.extractStatus === 'Extracted' ? 'text-slate-500' : 'text-amber-700 font-medium'} mt-0.5">${lcmsEscape(d.extractStatus === 'Extracted' ? 'Đã trích xuất nội dung' : 'Không trích xuất được văn bản (PDF scan hoặc tệp cũ đã mất trên máy chủ — hãy xóa và tải lại)')} · ${Number(d.fileSize || 0).toLocaleString('vi-VN')} bytes</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <a class="ui-btn-sm ui-btn-secondary" href="/api/lecturer/subjects/${subjectId}/documents/${Number(d.id)}/download">
            ${uiIcon('download', 'ui-icon-xs')}
            <span>Tải xuống</span>
          </a>
          ${d.extractStatus === 'Extracted' ? `<button type="button" class="ui-btn-sm ui-btn-primary" onclick="useStudioDocument(${subjectId}, ${Number(d.id)})">Tạo câu hỏi</button>` : ''}
          <button type="button" class="ui-btn-sm ui-btn-secondary text-rose-600" onclick="deleteSubjectDocument(${subjectId}, ${Number(d.id)})">Xóa</button>
        </div>
      </div>`).join('') : '<p class="text-slate-500 py-4 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">Học phần này chưa có tài liệu đính kèm.</p>';
  } catch (error) {
    if (version===rubricDocumentReadVersion && Number(document.getElementById('docSubjectSelect')?.value) === subjectId)
      list.textContent = `Không tải được tài liệu: ${error.message}`;
  } finally {
    if(version===rubricDocumentReadVersion)list.setAttribute('aria-busy','false');
  }
}

let lessonEditorBaseline = null;
let lessonDraftEditVersion = 0;
let lessonReadVersion = 0;
let lessonScopeReadVersion = 0;
let lessonWritePending = false;
let lessonReadPending = false;
function setLessonReadPending(pending) {
  lessonReadPending=pending;
  for(const id of ['lessonTitle','lessonContent','lessonDocumentSelect','lessonSelect','lessonRevisionSelect','lessonSaveButton']) {
    const element=document.getElementById(id);
    if(element)element.disabled=pending;
  }
  const publish=document.getElementById('lessonPublishButton');
  if(publish)publish.disabled=pending||!document.getElementById('lessonRevisionSelect')?.value;
}
function lessonContextMatches() {
  return lessonEditorBaseline && lessonScopeIds.every(id=>readLessonEditor()[id]===lessonEditorBaseline[id]);
}
const lessonScopeIds = ['docSubjectSelect','lessonClassSelect','lessonSelect','lessonRevisionSelect'];
function readLessonEditor() {
  return Object.fromEntries([...lessonScopeIds,'lessonTitle','lessonContent','lessonDocumentSelect']
    .map(id=>[id,document.getElementById(id)?.value || '']));
}
function lessonHasUnsavedChanges() {
  if(!lessonEditorBaseline)return false;
  const state=readLessonEditor();
  return ['lessonTitle','lessonContent','lessonDocumentSelect'].some(id=>state[id]!==lessonEditorBaseline[id]);
}
function markLessonEditorClean() { lessonEditorBaseline=readLessonEditor(); }

async function onLessonSubjectChanged() {
  if(lessonHasUnsavedChanges()||lessonWritePending)return;
  ++documentUploadScopeVersion;
  document.getElementById('uploadStatusBox').classList.add('hidden');
  const requestVersion=++lessonScopeReadVersion;
  const subjectId=document.getElementById('docSubjectSelect')?.value;
  ++lessonReadVersion;
  setLessonReadPending(true);
  lcmsClassLessons=[];
  document.getElementById('lessonClassSelect').replaceChildren(new Option('Đang tải lớp học phần…',''));
  document.getElementById('lessonSelect').replaceChildren(new Option('Tạo bài học mới',''));
  onLessonSelected();
  await loadRubricDocuments();
  if(requestVersion!==lessonScopeReadVersion||subjectId!==document.getElementById('docSubjectSelect')?.value)return;
  await loadLessonClasses();
}

async function loadLessonClasses() {
  if(lessonHasUnsavedChanges())return;
  ++lessonReadVersion;
  setLessonReadPending(true);
  const requestVersion=++lessonScopeReadVersion;
  const editVersion=lessonDraftEditVersion;
  const subjectId = Number(document.getElementById('docSubjectSelect')?.value);
  const select = document.getElementById('lessonClassSelect');
  const status = document.getElementById('lessonStatus');
  if (!select) return;
  if (!subjectId) {
    select.replaceChildren(new Option('Chọn học phần ở trên', ''));
    await loadClassLessons();
    return;
  }
  try {
    const classes = (await lcmsJson('/api/lecturer/classes'))
      .filter(c => Number(c.subjectId) === subjectId);
    if (requestVersion!==lessonScopeReadVersion || editVersion!==lessonDraftEditVersion || Number(document.getElementById('docSubjectSelect')?.value) !== subjectId) return;
    lcmsFillSelect(select, classes, '-- Chọn lớp học phần --', c => `${c.classCode} — ${c.className}`);
    await loadClassLessons();
  } catch (error) {
    if (requestVersion!==lessonScopeReadVersion || editVersion!==lessonDraftEditVersion || Number(document.getElementById('docSubjectSelect')?.value) !== subjectId) return;
    select.replaceChildren(new Option('Không tải được lớp', ''));
    status.textContent = `Không tải được lớp học phần: ${error.message}`;
    setLessonReadPending(false);
  }
}

async function loadClassLessons(preferredLessonId) {
  if(lessonHasUnsavedChanges())return;
  const requestVersion=++lessonReadVersion;
  const editVersion=lessonDraftEditVersion;
  const classId = Number(document.getElementById('lessonClassSelect')?.value);
  const select = document.getElementById('lessonSelect');
  const status = document.getElementById('lessonStatus');
  if (!select) return;
  setLessonReadPending(true);
  if (!classId) {
    lcmsClassLessons = [];
    select.replaceChildren(new Option('Tạo bài học mới', ''));
    onLessonSelected();
    status.textContent = 'Học phần này chưa có lớp hoặc chưa chọn lớp.';
    setLessonReadPending(false);
    return;
  }
  try {
    const previousId = preferredLessonId ?? Number(select.value);
    const lessons = await lcmsJson(`/api/lecturer/classes/${classId}/lessons`);
    if (requestVersion!==lessonReadVersion || editVersion!==lessonDraftEditVersion || Number(document.getElementById('lessonClassSelect')?.value) !== classId) return;
    lcmsClassLessons = lessons;
    select.replaceChildren(new Option('Tạo bài học mới', ''), ...lcmsClassLessons.map(lesson => {
      const latest = lesson.revisions[0];
      return new Option(`${latest?.title || 'Bài học'} · v${latest?.version || 1}`, String(lesson.id));
    }));
    if (lcmsClassLessons.some(lesson => lesson.id === previousId)) select.value = String(previousId);
    onLessonSelected();
  } catch (error) {
    if (requestVersion!==lessonReadVersion || editVersion!==lessonDraftEditVersion || Number(document.getElementById('lessonClassSelect')?.value) !== classId) return;
    lcmsClassLessons = [];
    select.replaceChildren(new Option('Tạo bài học mới', ''));
    onLessonSelected();
    status.textContent = `Không tải được bài học: ${error.message}`;
  } finally {
    if(requestVersion===lessonReadVersion)setLessonReadPending(false);
  }
}

function onLessonSelected() {
  const lessonId = Number(document.getElementById('lessonSelect')?.value);
  const lesson = lcmsClassLessons.find(item => item.id === lessonId);
  const revisions = document.getElementById('lessonRevisionSelect');
  revisions.replaceChildren(new Option('Chưa có phiên bản', ''),
    ...(lesson?.revisions || []).map(r => new Option(`Phiên bản ${r.version}${r.id === lesson.publishedRevisionId ? ' · Đã xuất bản' : ''}`, String(r.id))));
  if (lesson?.revisions?.length) revisions.value = String(lesson.revisions[0].id);
  onLessonRevisionChanged();
}

function onLessonRevisionChanged() {
  const lessonId = Number(document.getElementById('lessonSelect')?.value);
  const lesson = lcmsClassLessons.find(item => item.id === lessonId);
  const revisionId = Number(document.getElementById('lessonRevisionSelect')?.value);
  const revision = lesson?.revisions.find(item => item.id === revisionId);
  document.getElementById('lessonTitle').value = revision?.title || '';
  document.getElementById('lessonContent').value = revision?.content || '';
  const docSelect = document.getElementById('lessonDocumentSelect');
  docSelect.value = revision?.academicDocumentId ? String(revision.academicDocumentId) : '';
  document.getElementById('lessonPublishButton').disabled = !revision;
  document.getElementById('lessonStatus').textContent = !lesson
    ? 'Bài học mới. Nhập nội dung rồi lưu để tạo bản nháp.'
    : revision?.id === lesson.publishedRevisionId
      ? `Đang xem phiên bản ${revision.version} đã xuất bản. Lưu để tạo phiên bản mới.`
      : `Đang xem phiên bản ${revision?.version}. Lưu sẽ tạo phiên bản ${lesson.revisions[0].version + 1}.`;
  markLessonEditorClean();
}

async function saveLesson() {
  if(lessonWritePending||lessonReadPending||!lessonContextMatches())return;
  const status = document.getElementById('lessonStatus');
  const button = document.getElementById('lessonSaveButton');
  const classId = Number(document.getElementById('lessonClassSelect')?.value);
  const lessonId = Number(document.getElementById('lessonSelect')?.value);
  const lesson = lcmsClassLessons.find(item => item.id === lessonId);
  const title = document.getElementById('lessonTitle').value.trim();
  const content = document.getElementById('lessonContent').value.trim();
  const academicDocumentId = Number(document.getElementById('lessonDocumentSelect').value) || null;
  if (!classId || !title || (!content && !academicDocumentId)) {
    status.textContent = 'Chọn lớp, nhập tiêu đề và nội dung hoặc đính kèm một tài liệu.';
    return;
  }
  button.disabled = true;
  lessonWritePending=true;
  try {
    const data = await lcmsJson(lesson
      ? `/api/lecturer/lessons/${lesson.id}/revisions`
      : `/api/lecturer/classes/${classId}/lessons`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content, academicDocumentId, baseVersion: lesson?.revisions[0]?.version || 0 })
    });
    if(title!==document.getElementById('lessonTitle').value.trim() || content!==document.getElementById('lessonContent').value.trim() || academicDocumentId!==(Number(document.getElementById('lessonDocumentSelect').value)||null)) {
      status.textContent='Đã lưu phiên bản. Các chỉnh sửa mới hơn vẫn chưa lưu.';
      return;
    }
    markLessonEditorClean();
    await loadClassLessons(data.lessonId);
    status.textContent = `Đã lưu bản nháp phiên bản ${data.version}. Chọn Xuất bản để sinh viên xem.`;
  } catch (error) {
    status.textContent = `Không lưu được bài học: ${error.message}`;
  } finally {
    lessonWritePending=false;
    button.disabled = false;
  }
}

async function publishLesson() {
  if(lessonHasUnsavedChanges()||lessonWritePending||lessonReadPending||!lessonContextMatches())return;
  const status = document.getElementById('lessonStatus');
  const button = document.getElementById('lessonPublishButton');
  const lessonId = Number(document.getElementById('lessonSelect')?.value);
  const revisionId = Number(document.getElementById('lessonRevisionSelect')?.value);
  if (!lessonId || !revisionId) return;
  button.disabled = true;
  lessonWritePending=true;
  const editVersion=lessonDraftEditVersion;
  try {
    const result = await lcmsJson(`/api/lecturer/lessons/${lessonId}/publish`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revisionId })
    });
    if(editVersion!==lessonDraftEditVersion){status.textContent='Đã xuất bản phiên bản đã chọn. Các chỉnh sửa mới hơn vẫn chưa lưu.';return;}
    await loadClassLessons(lessonId);
    document.getElementById('lessonRevisionSelect').value = String(revisionId);
    onLessonRevisionChanged();
    status.textContent = `Đã xuất bản phiên bản ${result.version} cho sinh viên thuộc lớp này.`;
  } catch (error) {
    status.textContent = `Không xuất bản được: ${error.message}`;
    button.disabled = false;
  } finally {
    lessonWritePending=false;
  }
}

async function loadStudioRubricDocuments() {
  const requestId = ++studioDocumentRequestId;
  const subjectId = Number(document.getElementById('examSubjectSelect')?.value);
  const select = document.getElementById('studioDocumentSelect');
  const status = document.getElementById('studioDocumentStatus');
  if (!select) return;
  if (!subjectId) {
    lcmsFillSelect(select, [], '-- Chọn học phần trước --', d => d.filename);
    if (status) status.textContent = '';
    return;
  }
  const previousDocumentId = select.value;
  lcmsFillSelect(select, [], 'Đang tải tài liệu...', d => d.filename);
  try {
    const docs = await lcmsJson(`/api/lecturer/subjects/${subjectId}/documents`);
    if (requestId !== studioDocumentRequestId ||
        Number(document.getElementById('examSubjectSelect')?.value) !== subjectId) return;
    const availableDocs = docs.filter(d => d.extractStatus === 'Extracted');
    lcmsFillSelect(select, availableDocs,
      '-- Chọn tài liệu đã trích xuất --', d => d.filename);
    select.value = availableDocs.some(d => String(d.id) === previousDocumentId) ? previousDocumentId : '';
    if (status) status.textContent = '';
  } catch (error) {
    if (requestId !== studioDocumentRequestId ||
        Number(document.getElementById('examSubjectSelect')?.value) !== subjectId) return;
    lcmsFillSelect(select, [], '-- Không tải được tài liệu --', d => d.filename);
    if (status) status.textContent = error.message;
  }
}

async function useStudioDocument(subjectId, documentId) {
  switchTab('exam-creator');
  const subject = document.getElementById('examSubjectSelect');
  if (tempGeneratedQuestions.length && Number(subject.value)!==Number(subjectId)) {
    showFloatingToast('Hãy lưu câu hỏi vào ngân hàng rồi đổi học phần trong Thiết lập.', 'danger');
    return;
  }
  document.querySelector('.studio-steps')?.children[1].click();
  subject.value = String(subjectId);
  await onStudioSubjectChanged(subject.value);
  if (subject.value !== String(subjectId)) return;
  const drawer = document.getElementById('studioMatrixDrawer');
  if (drawer?.classList.contains('hidden')) await toggleStudioMatrixDrawer();
  const checkbox = document.querySelector(`#matrixDocBox .matrix-doc[value="${Number(documentId)}"]`);
  if (checkbox) {
    checkbox.checked = true;
    checkbox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  const documentSelect = document.getElementById('studioDocumentSelect');
  if (documentSelect && Array.from(documentSelect.options).some(option => option.value === String(documentId))) {
    documentSelect.value = String(documentId);
  }
}

async function deleteSubjectDocument(subjectId, documentId) {
  return confirmStaffAction('Xóa tài liệu #' + documentId + '?', 'Tài liệu sẽ bị gỡ khỏi học phần #' + subjectId + '.', 'Xóa tài liệu',
    () => removeSubjectDocument(subjectId, documentId));
}

async function removeSubjectDocument(subjectId, documentId) {
  try {
    await lcmsJson(`/api/lecturer/subjects/${Number(subjectId)}/documents/${Number(documentId)}`, { method: 'DELETE' });
    await loadRubricDocuments();
    if (typeof loadStudioSubjectDocuments === 'function') {
      const studioSubj = document.getElementById('examSubjectSelect')?.value;
      if (Number(studioSubj) === Number(subjectId)) await loadStudioSubjectDocuments(studioSubj);
    }
  } catch (error) {
    showFloatingToast('Không xác nhận được việc xóa. Hãy kiểm tra kho tài liệu.', 'danger');
  }
}

function parseLcmsRubricCriteria(raw) {
  return raw.split('\n').filter(line => line.trim()).map(line => {
    const parts = line.split('|');
    return {
      title: parts[0].trim(),
      points: parts.length === 2 ? Number(parts[1].trim().replace(',', '.')) : NaN
    };
  });
}

async function generateStudioDocumentQuestions() {
  const button = document.getElementById('btnStudioDocumentQuestions');
  if (button?.disabled) return;
  const status = document.getElementById('studioDocumentStatus');
  const subjectId = Number(document.getElementById('examSubjectSelect').value);
  const selectedDocumentId = () => {
    const explicit = Number(document.getElementById('studioDocumentSelect')?.value);
    if (explicit) return explicit;
    const checked = Array.from(document.querySelectorAll('#matrixDocBox .matrix-doc:checked'));
    return checked.length === 1 && Number(document.getElementById('matrixDocBox')?.dataset.subjectId) === subjectId
      ? Number(checked[0].value) : 0;
  };
  const documentId = selectedDocumentId();
  const criteria = parseLcmsRubricCriteria(document.getElementById('studioRubricCriteria').value);
  if (!subjectId) {
    status.textContent = 'Chọn học phần trước khi biên soạn câu hỏi.';
    document.getElementById('examSubjectSelect').focus();
    return;
  }
  if (!documentId) {
    status.textContent = 'Chọn một tài liệu trong danh sách bên trên hoặc đánh dấu đúng một tài liệu ở Ma trận CLO.';
    document.getElementById('studioDocumentSelect')?.focus();
    return;
  }
  if (!criteria.length || criteria.length > 20 ||
      criteria.some(c => !c.title || c.title.length > 150 || !Number.isFinite(c.points) || c.points <= 0 || c.points > 100)) {
    status.textContent = 'Nhập 1–20 tiêu chí theo mẫu Tên tiêu chí | Điểm; tên tối đa 150 ký tự, điểm lớn hơn 0 và không quá 100.';
    document.getElementById('studioRubricCriteria').focus();
    return;
  }
  if (button) button.disabled = true;
  status.textContent = 'AI đang soạn câu hỏi, đáp án và barem chi tiết...';
  try {
    const result = await lcmsJson('/api/lecturer/generate-studio-document-questions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subjectId, documentId, criteria })
    });
    if (Number(document.getElementById('examSubjectSelect').value) !== subjectId ||
        selectedDocumentId() !== documentId) return;
    if (!Array.isArray(result.questions) || result.questions.length === 0)
      throw new Error('Tài liệu chưa tạo được câu hỏi hợp lệ.');
    tempGeneratedQuestions.push(...(result.questions || []).map(studioNormalizeGeneratedQuestion));
    renderGeneratedQuestions(tempGeneratedQuestions);
    status.textContent = `Đã thêm ${(result.questions || []).length} bản nháp với đáp án tham khảo và barem phân mức điểm. Hãy kiểm duyệt trước khi giao.`;
  } catch (error) {
    if (Number(document.getElementById('examSubjectSelect').value) === subjectId &&
        selectedDocumentId() === documentId)
      status.textContent = `Không tạo được câu hỏi: ${error.message}`;
  } finally {
    if (button) button.disabled = false;
  }
}

let rubricTargetLoadSeq = 0;

function clearRubricDraftUi() {
  currentRubricDraft = null;
  const list = document.getElementById('rubricDraftQuestions');
  if (list) list.innerHTML = '';
  const status = document.getElementById('rubricDraftStatus');
  if (status) status.textContent = '';
  document.getElementById('rubricApproveButton')?.classList.add('hidden');
}

async function loadRubricTargets() {
  const subjectId = Number(document.getElementById('docSubjectSelect')?.value);
  const target = document.getElementById('rubricTargetSelect');
  const status = document.getElementById('rubricDraftStatus');
  const generateBtn = document.getElementById('rubricGenerateButton');
  if (!target) return;

  const hint=document.getElementById('rubricEmptyHint');
  hint.textContent='';
  const seq = ++rubricTargetLoadSeq;
  clearRubricDraftUi();
  target.innerHTML = '<option value="">-- Đang tải bài đánh giá... --</option>';
  target.disabled = true;
  if (generateBtn) generateBtn.disabled = true;

  if (!subjectId) {
    target.innerHTML = '<option value="">-- Chọn bài đánh giá --</option>';
    target.disabled = false;
    if (generateBtn) generateBtn.disabled = false;
    return;
  }

  try {
    let items;
    if (document.getElementById('rubricTargetKind').value === 'assessment') {
      const data = await lcmsJson(`/api/lecturer/subjects/${subjectId}/in-class-assessments`);
      const examItems = (data.exams || []).map(e => ({
        id: `exam:${e.id}`,
        title: `[Đề kiểm tra] ${e.title}`
      }));
      const assessmentItems = (data.assessments || []).map(a => ({
        id: `assessment:${a.id}`,
        title: `[Đánh giá lớp] ${a.title}`
      }));
      items = [...examItems, ...assessmentItems];
    } else {
      const classes = await lcmsJson('/api/lecturer/classes');
      const matching = classes.filter(c => Number(c.subjectId) === subjectId);
      const grouped = await Promise.all(matching.map(async c => {
        const assignments = await lcmsJson(`/api/lecturer/classes/${c.id}/home-assignments`);
        return assignments.map(a => ({ id: `home:${a.id}`, title: `${c.classCode} · ${a.title}` }));
      }));
      items = grouped.flat();
    }
    if (seq !== rubricTargetLoadSeq) return;
    lcmsFillSelect(target, items, '-- Chọn bài đánh giá --', item => item.title);
    if(!items.length)hint.textContent='Chưa có bài phù hợp. Chọn loại bài khác hoặc vào Sổ tiến độ, chọn đúng lớp rồi giao bài về nhà.';
  } catch (error) {
    if (seq !== rubricTargetLoadSeq) return;
    target.innerHTML = '<option value="">-- Chọn bài đánh giá --</option>';
    if (status) status.textContent = `Không tải được bài đánh giá: ${error.message}`;
  } finally {
    if (seq === rubricTargetLoadSeq) {
      target.disabled = false;
      if (generateBtn) generateBtn.disabled = false;
    }
  }
}

let rubricBusy = false;
let rubricInputVersion = 0;
function questionScope() {
  return [rubricInputVersion,rubricTargetLoadSeq,...['docSubjectSelect','rubricDocumentSelect','rubricTargetKind','rubricTargetSelect','rubricCriteriaInput'].map(id=>document.getElementById(id)?.value)].join('|');
}
async function generateLcmsRubricDraft() {
  if (rubricBusy) return;
  const status = document.getElementById('rubricDraftStatus');
  const subjectId = Number(document.getElementById('docSubjectSelect').value);
  const documentId = Number(document.getElementById('rubricDocumentSelect').value);
  const targetRaw = String(document.getElementById('rubricTargetSelect').value || '');
  const [targetType, targetIdStr] = targetRaw.includes(':') ? targetRaw.split(':') : ['', targetRaw];
  const targetId = Number(targetIdStr);
  const criteria = parseLcmsRubricCriteria(document.getElementById('rubricCriteriaInput').value);
  if (!subjectId || !documentId || !targetId || !criteria.length ||
    criteria.some(c => !c.title || !Number.isFinite(c.points) || c.points <= 0)) {
    status.textContent = 'Chọn tài liệu, bài đánh giá và nhập tiêu chí đúng mẫu Tên | Điểm.';
    return;
  }
  const kind = document.getElementById('rubricTargetKind').value;
  const body = { subjectId, documentId, criteria };
  if (targetType === 'exam') body.examId = targetId;
  else if (targetType === 'home' || kind !== 'assessment') body.homeAssignmentId = targetId;
  else body.inClassAssessmentId = targetId;
  const scope = questionScope();
  rubricBusy = true;
  const button = document.getElementById('rubricGenerateButton');
  if (button) button.disabled = true;
  try {
    status.textContent = 'Đang tạo bản nháp...';
    const data = await lcmsJson('/api/lecturer/generate-rubric-questions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (scope !== questionScope()) return;
    currentRubricDraft = data.draftId;
    const list = document.getElementById('rubricDraftQuestions');
    list.innerHTML = data.questions.map(q => `
      <div class="border rounded-lg p-3 space-y-2 rubric-question text-xs" data-title="${lcmsEscape(q.criterionTitle)}" data-points="${Number(q.points)}">
        <div class="font-semibold">${lcmsEscape(q.criterionTitle)} — ${Number(q.points)} điểm</div>
        <label>CLO<select class="rubric-clo border rounded p-1 ml-2">${['CLO1', 'CLO2', 'CLO3', 'CLO4'].map(code => `<option value="${code}" ${q.cloCode === code ? 'selected' : ''}>${code}</option>`).join('')}</select></label>
        <label class="block font-medium text-slate-700">Nội dung câu hỏi
          <textarea class="rubric-text w-full border rounded p-2 mt-1 font-normal" rows="3" maxlength="5000">${lcmsEscape(q.questionText)}</textarea>
        </label>
        <label class="block font-medium text-slate-700">Barem &amp; hướng dẫn chấm
          <textarea class="rubric-guide w-full border rounded p-2 mt-1 font-normal" rows="3" maxlength="5000">${lcmsEscape(q.rubric || '')}</textarea>
        </label>
      </div>`).join('');
    status.textContent = 'Kiểm tra và chỉnh sửa từng câu cùng barem chấm điểm trước khi duyệt.';
    document.getElementById('rubricApproveButton')?.classList.remove('hidden');
  } catch (error) {
    if (scope === questionScope()) status.textContent = 'Không tạo được bản nháp: ' + error.message;
  } finally {
    rubricBusy = false;
    if (button) button.disabled = false;
  }
}

async function approveLcmsRubricDraft() {
  if (!currentRubricDraft || rubricBusy) return;
  const status = document.getElementById('rubricDraftStatus');
  const questions = Array.from(document.querySelectorAll('.rubric-question')).map(el => {
    const editedRubric = el.querySelector('.rubric-guide')?.value.trim() || '';
    return {
      criterionTitle: el.dataset.title,
      points: Number(el.dataset.points),
      type: 'essay',
      cloCode: el.querySelector('.rubric-clo').value,
      questionText: el.querySelector('.rubric-text').value.trim(),
      rubric: editedRubric
    };
  });
  if (questions.some(q => !q.questionText || !q.rubric)) {
    status.textContent = 'Mỗi câu phải có đầy đủ nội dung đề bài và barem chấm điểm.';
    return;
  }
  const draft = currentRubricDraft;
  const scope = questionScope();
  rubricBusy = true;
  try {
    const data = await lcmsJson('/api/lecturer/approve-rubric-draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draftId: currentRubricDraft, questions })
    });
    if (scope !== questionScope() || currentRubricDraft !== draft) return;
    currentRubricDraft = null;
    document.getElementById('rubricApproveButton')?.classList.add('hidden');
    status.textContent = data.message || 'Đã duyệt câu hỏi.';
  } catch (error) {
    if (scope === questionScope()) status.textContent = 'Không duyệt được: ' + error.message;
  } finally { rubricBusy = false; }
}

let roomListVersion = 0;
let roomViewVersion = 0;
let roomWritePending = false;
let roomExpiryTimer;

function roomControls(message, available = false) {
  document.getElementById('lcmsRoomState').textContent = message;
  for (const id of ['lcmsCloseRoomButton', 'lcmsReissueRoomOtpButton']) {
    document.getElementById(id).disabled = roomWritePending || !available;
  }
}

function updateRoomStatus(room, version) {
  if (version !== roomViewVersion) return;
  const utc = value => Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : value + 'Z');
  const deadline = room.submissionDeadlineUtc ? utc(room.submissionDeadlineUtc) : Infinity;
  const expiry = utc(room.otpExpiresAtUtc || '');
  const now = Date.now();
  const open = ['Published','InProgress'].includes(room.status) && deadline > now;
  const status = document.getElementById('lcmsRoomOtpStatus');
  if (!open) {
    roomControls('Ca thi không còn mở hoặc đã hết hạn nộp.');
    status.textContent = 'Trạng thái ca thi: ' + room.status;
    return;
  }
  roomControls('Đang mở phòng #' + room.id + '.', true);
  const valid = expiry > now && /^\d{6}$/.test(room.sessionOtp);
  status.textContent = (valid ? 'OTP hiện tại: ' + room.sessionOtp + ' · Hết hạn mã: ' +
    new Date(expiry).toLocaleString('vi-VN') : 'OTP đã hết hạn hoặc chưa được cấp.') +
    ' · Hạn nộp: ' + (Number.isFinite(deadline) ? new Date(deadline).toLocaleString('vi-VN') : 'Chưa thiết lập');
  const next = valid ? Math.min(deadline, expiry) : deadline;
  if (Number.isFinite(next)) roomExpiryTimer = setTimeout(() => updateRoomStatus(room, version), Math.min(next-now, 2147483647));
}

async function loadLcmsRoomSessions(preserveDraftsFor = 0) {
  const version = ++roomListVersion;
  ++roomViewVersion;
  if (roomExpiryTimer) clearTimeout(roomExpiryTimer);
  roomControls('Đang tải danh sách phòng…');
  document.getElementById('lcmsRoomOtpStatus').textContent = '';
  const list = document.getElementById('lcmsCodeSubmissionList');
  try {
    const sessions = await lcmsJson('/api/lecturer/exam-room-sessions');
    if (version !== roomListVersion) return;
    lcmsFillSelect(document.getElementById('monitorRoomSessionSelect'), sessions,
      '-- Chọn ca thi LCMS --', s => `#${s.id} · ${s.classCode} · ${s.assessmentTitle} · ${s.status}`);
    await loadLcmsCodeSubmissions(preserveDraftsFor);
  } catch (error) {
    if (version !== roomListVersion) return;
    roomControls('Không tải được danh sách phòng. Hãy mở lại mục Giám sát.');
    if (list && !preserveDraftsFor) list.textContent = 'Không tải được ca thi.';
  }
}

async function loadLcmsCodeSubmissions(preserveDraftsFor = 0) {
  const version = ++roomViewVersion;
  if (roomExpiryTimer) clearTimeout(roomExpiryTimer);
  const sessionId = Number(document.getElementById('monitorRoomSessionSelect')?.value);
  const list = document.getElementById('lcmsCodeSubmissionList');
  if (!list) return;
  const current = () => version === roomViewVersion && Number(document.getElementById('monitorRoomSessionSelect').value) === sessionId;
  roomControls(sessionId ? 'Đang kiểm tra phòng…' : 'Chọn phòng thực hành để quản lý ca thi.');
  const keepDrafts = sessionId > 0 && sessionId === preserveDraftsFor;
  if (!keepDrafts) list.textContent = 'Đang tải bài nộp…';
  document.getElementById('lcmsRoomOtpStatus').textContent = '';
  if (!sessionId) {
    list.textContent = 'Chọn phòng để xem bài nộp.';
    document.getElementById('lcmsRoomOtpStatus').textContent = 'Chọn ca thi để xem mã OTP và hạn dùng.';
    document.getElementById('lcmsReissueRoomOtpButton').disabled = true;
    return;
  }
  try {
    const detail = await lcmsJson(`/api/lecturer/exam-room-sessions/${sessionId}`);
    if (!current()) return;
    const room = detail.session;
    if (Number(room.id) !== sessionId) throw new Error();
    updateRoomStatus(room, version);
    if (keepDrafts) return;
    const data = await lcmsJson(`/api/lecturer/exam-room-sessions/${sessionId}/code-submissions`);
    if (!current()) return;
    const submissions = data.submissions || [];
    const roomRubric = {
      rubric: 'Phòng dùng rubric AI đã duyệt và được cố định khi phát hành.',
      preliminary: 'Phòng không có rubric AI trong snapshot; AI chỉ hỗ trợ nhận xét sơ bộ.',
      manual: 'Phòng không có căn cứ chấm AI hợp lệ; cần chấm thủ công.'
    };
    const roomStatus = roomRubric[data.gradingMode] || '';
    if (!submissions.length) { list.textContent = [roomStatus, 'Ca thi này chưa có bài lập trình được nộp.'].filter(Boolean).join(' '); return; }
    const guidance = {
      rubric: 'Gợi ý theo rubric đã chốt khi phát hành phòng. Giảng viên duyệt điểm.',
      preliminary: 'Nhận xét sơ bộ theo yêu cầu đã lưu của phòng. Giảng viên duyệt điểm.'
    };
    list.innerHTML = (roomStatus ? `<p class="text-slate-700">${roomStatus}</p>` : '') + submissions.map(s => `
      <div class="p-3 border rounded-lg space-y-2" data-code-submission="${Number(s.id)}">
        <div class="font-semibold text-slate-800">${lcmsEscape(s.studentCode)} · ${lcmsEscape(s.originalFileName)} · ${lcmsEscape(s.language)}</div>
        <div>Trạng thái: ${lcmsEscape(s.status)} · Điểm giảng viên: ${s.score == null ? 'Chờ chấm' : `${Number(s.score)}/10`}</div>
        <div class="text-amber-800">AI đề xuất chưa xác thực bằng test: ${s.aiSuggestedScore == null ? 'Chưa có' : `${Number(s.aiSuggestedScore)}/10`}. ${lcmsEscape(s.aiFeedback || '')}</div>
        ${lcmsRenderAiCriteria(s.aiCriteriaJson)}
        ${s.aiFlags ? `<div class="text-rose-700">Cờ cần xem lại: ${lcmsEscape(s.aiFlags)}</div>` : ''}
        ${s.feedbackReport ? `<p>Nhận xét giảng viên: ${lcmsEscape(s.feedbackReport)}</p>` : ''}
        <div class="flex flex-wrap items-center gap-2">
          <a class="text-ictu underline" href="/api/lecturer/code-submissions/${Number(s.id)}/file">Tải mã nguồn</a>
          ${s.status !== 'LecturerConfirmed' ? `
            ${['rubric', 'preliminary'].includes(s.gradingMode)
              ? `<span>${guidance[s.gradingMode]}</span><button type="button" data-code-action="ai" class="ui-btn ui-btn-blue-soft">Lấy gợi ý AI</button>`
              : '<span>Phòng thiếu căn cứ chấm hợp lệ, cần chấm thủ công.</span>'}
            <input data-code-score type="number" min="0" max="10" step="0.1" value="${s.aiSuggestedScore ?? ''}" placeholder="Điểm 0–10" class="w-28">
            <input data-code-feedback type="text" value="${lcmsEscape(s.feedbackReport || '')}" placeholder="Nhận xét của giảng viên..." class="flex-1 min-w-[180px]">
            <button type="button" data-code-action="confirm" class="ui-btn ui-btn-success">Xác nhận điểm</button>
          ` : `<button type="button" data-code-action="reopen" class="ui-btn ui-btn-amber-soft">Mở chấm lại</button>`}
        </div>
      </div>`).join('');
    list.querySelectorAll('button[data-code-action]').forEach(button => button.addEventListener('click',
      () => performLcmsCodeAction(button.closest('[data-code-submission]'), button.dataset.codeAction)));
  } catch (error) {
    if (!current()) return;
    if (roomExpiryTimer) clearTimeout(roomExpiryTimer);
    if (!keepDrafts) list.textContent = 'Không tải được bài lập trình.';
    roomControls('Không xác minh được phòng. Hãy chọn lại phòng.');
    document.getElementById('lcmsRoomOtpStatus').textContent = '';
  }
}

async function reissueLcmsRoomOtp() {
  return requestRoomChange('reissue-otp');
}

function requestRoomChange(action) {
  const select = document.getElementById('monitorRoomSessionSelect');
  const id = Number(select.value);
  const close = action === 'close';
  const button = document.getElementById(close ? 'lcmsCloseRoomButton' : 'lcmsReissueRoomOtpButton');
  if (!id || button.disabled || roomWritePending) return;
  const version = roomViewVersion;
  return confirmStaffAction(close ? 'Đóng ca thi LCMS?' : 'Cấp lại OTP?',
    select.selectedOptions[0].textContent + '. ' + (close
      ? 'Phòng sẽ ngừng nhận lượt tham gia mới. Các bài đã nộp vẫn được lưu.'
      : 'Mã cũ sẽ mất hiệu lực ngay.'),
    close ? 'Đóng ca thi' : 'Cấp lại OTP', async () => {
      if (version !== roomViewVersion || id !== Number(select.value) || button.disabled) return;
      roomWritePending = true;
      select.disabled = true;
      ++roomViewVersion;
      ++roomListVersion;
      roomControls(close ? 'Đang đóng ca thi…' : 'Đang cấp lại OTP…');
      document.getElementById('lcmsRoomOtpStatus').textContent = '';
      try {
        const data = await lcmsJson(`/api/lecturer/exam-room-sessions/${id}/${action}`, {method:'POST'});
        if (data.success !== true) throw new Error();
        showFloatingToast(close ? 'Đã đóng ca thi LCMS.' : 'Đã cấp lại OTP.', 'success');
      } catch {
        showFloatingToast('Không xác nhận được thay đổi. Kiểm tra trạng thái phòng trước khi thử lại.', 'danger');
      } finally {
        roomWritePending = false;
        select.disabled = false;
        await loadLcmsRoomSessions(close ? 0 : id);
        if (document.activeElement === document.body) select.focus({preventScroll:true});
      }
    });
}

async function performLcmsCodeAction(row, action) {
  const id = Number(row.dataset.codeSubmission);
  const path = action === 'ai' ? 'grade-by-ai' : action === 'confirm' ? 'confirm' : 'reopen';
  const options = { method: 'POST' };
  if (action === 'ai') {
    const btn = row.querySelector('[data-code-action="ai"]');
    if (btn) { btn.disabled = true; btn.textContent = 'AI đang chấm...'; }
  }
  if (action === 'confirm') {
    const scoreField = row.querySelector('[data-code-score]');
    const score = Number(scoreField.value);
    if (!scoreField.value || !Number.isFinite(score) || score < 0 || score > 10) {
      showFloatingToast('Điểm xác nhận phải nằm trong thang 0–10.', 'danger'); scoreField.focus(); return;
    }
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify({ score, feedback: row.querySelector('[data-code-feedback]').value });
  }
  if (action === 'reopen') return confirmStaffAction('Mở lại bài lập trình #' + id + '?',
    'Giảng viên sẽ có thể chấm lại bài nộp này.', 'Mở lại', () => sendCodeAction(id,path,options));
  return sendCodeAction(id,path,options);
}

async function sendCodeAction(id,path,options) {
  try {
    await lcmsJson(`/api/lecturer/code-submissions/${id}/${path}`, options);
    await loadLcmsCodeSubmissions();
  } catch (error) {
    showFloatingToast('Không cập nhật được bài lập trình. Hãy tải lại danh sách bài nộp.', 'danger');
  }
}
