// Lecturer UI for AI rubrics (Module 3): generate -> edit -> validate -> approve.
// Depends on lcmsJson / lcmsEscape / lcmsFillSelect from lcms-flows.js.
let aiRubricCurrent = null;

function aiRubricSubjectId() {
  return Number(document.getElementById('docSubjectSelect')?.value) || 0;
}

function aiRubricStatus(text, kind) {
  const el = document.getElementById('aiRubricStatus');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'text-xs ' + (kind === 'error' ? 'text-rose-700' : kind === 'ok' ? 'text-emerald-700' : 'text-slate-600');
}

// Refresh the AI rubric card whenever the subject of the Documents tab changes.
const aiRubricOriginalLoadDocuments = loadRubricDocuments;
loadRubricDocuments = async function () {
  // Uploads refresh the library without replacing the active target or editor.
  const sameSubject = document.getElementById('aiRubricDocs')?.dataset.subject === String(aiRubricSubjectId());
  const refresh = sameSubject && (aiRubricCurrent || aiRubricGenerating)
    ? aiRubricLoadDocs() : aiRubricOnSubjectChanged();
  await aiRubricOriginalLoadDocuments();
  await refresh;
};

async function aiRubricOnSubjectChanged() {
  aiRubricCloseEditor();
  await Promise.all([aiRubricLoadDocs(), aiRubricLoadTargets()]);
}

let aiDocsVersion = 0;
let aiEditorDirty = false;
let aiOpenVersion = 0;
function syncAiDocs() {
  const choices = [...document.querySelectorAll('.ai-rubric-doc')];
  const count = choices.filter(el=>el.checked).length;
  document.getElementById('aiDocsCount').textContent = count + ' / 5';
  choices.forEach(el=>el.disabled = !el.checked && count >= 5);
}

async function aiRubricLoadDocs() {
  const version = ++aiDocsVersion;
  const box = document.getElementById('aiRubricDocs');
  const subjectId = aiRubricSubjectId();
  if (!box) return;
  const selected = box.dataset.subject === String(subjectId)
    ? [...box.querySelectorAll(':checked')].map(el=>el.value) : [];
  box.dataset.subject = String(subjectId);
  box.textContent = 'Đang tải tài liệu…';
  box.onchange = syncAiDocs;
  syncAiDocs();
  if (!subjectId) { box.textContent = 'Chọn học phần.'; return; }
  try {
    const docs = await lcmsJson(`/api/lecturer/subjects/${subjectId}/documents`);
    if (version !== aiDocsVersion || subjectId !== aiRubricSubjectId()) return;
    const usable = docs.filter(d => d.aiReady || d.aiUploadable);
    box.innerHTML = usable.length
      ? usable.map(d => `<label class="flex items-center gap-1"><input type="checkbox" class="ai-rubric-doc" value="${Number(d.id)}">
          <span>${lcmsEscape(d.filename)}<small>ID ${Number(d.id)} · ${d.aiReady ? 'Sẵn sàng cho AI' : 'Sẽ tải lên AI khi dùng'}</small></span></label>`).join('')
      : '<span class="text-slate-500">Chưa có tài liệu PDF/DOCX. Không chọn tài liệu thì rubric được tạo từ đề bài, đáp án mẫu và thông tin học phần (gắn nhãn "không bám tài liệu").</span>';
    box.querySelectorAll('input').forEach(el=>el.checked=selected.includes(el.value));
    syncAiDocs();
  } catch (error) {
    if (version !== aiDocsVersion || subjectId !== aiRubricSubjectId()) return;
    box.textContent = `Không tải được tài liệu: ${error.message}`;
  }
}

let aiRubricTargetLoadSeq = 0;
let aiRubricListLoadSeq = 0;
let aiRubricListScope = '';
let aiRubricSelectionSeq = 0;
let aiRubricGenerating = false;

function aiRubricSyncGenerateButton() {
  const button = document.getElementById('aiRubricGenerateBtn');
  if (button) button.disabled = aiRubricGenerating || Boolean(document.getElementById('aiRubricTargetSelect')?.disabled);
}

function aiRubricOnTargetChanged() {
  ++aiRubricSelectionSeq;
  aiRubricStatus('');
  return aiRubricLoadList();
}

function aiRubricScope() {
  return `${aiRubricTargetLoadSeq}:${aiRubricSelectionSeq}:${aiRubricSubjectId()}:${document.getElementById('aiRubricTargetKind')?.value}:${document.getElementById('aiRubricTargetSelect')?.value}`;
}

async function aiRubricLoadTargets() {
  const subjectId = aiRubricSubjectId();
  const target = document.getElementById('aiRubricTargetSelect');
  const list = document.getElementById('aiRubricList');
  if (!target) return;

  const kind = document.getElementById('aiRubricTargetKind')?.value;
  const seq = ++aiRubricTargetLoadSeq;
  const isCurrent = () => seq === aiRubricTargetLoadSeq && subjectId === aiRubricSubjectId() &&
    kind === document.getElementById('aiRubricTargetKind')?.value;
  aiRubricCloseEditor();
  if (list) list.innerHTML = '';
  aiRubricStatus('');
  target.innerHTML = '<option value="">-- Đang tải bài đánh giá... --</option>';
  target.disabled = true;
  aiRubricSyncGenerateButton();

  if (!subjectId) {
    target.innerHTML = '<option value="">-- Chọn bài đánh giá --</option>';
    target.disabled = false;
    aiRubricSyncGenerateButton();
    return;
  }

  try {
    let items;
    if (kind === 'assessment') {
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
    if (!isCurrent()) return;
    lcmsFillSelect(target, items, '-- Chọn bài đánh giá --', item => item.title);
    target.value = '';
  } catch (error) {
    if (!isCurrent()) return;
    target.innerHTML = '<option value="">-- Chọn bài đánh giá --</option>';
    aiRubricStatus(`Không tải được bài đánh giá: ${error.message}`, 'error');
  } finally {
    if (isCurrent()) {
      target.disabled = false;
      aiRubricSyncGenerateButton();
    }
  }
}

function aiRubricTargetQuery() {
  const select = document.getElementById('aiRubricTargetSelect');
  const raw = select?.disabled ? '' : String(select?.value || '');
  const [type, idStr] = raw.includes(':') ? raw.split(':') : ['', raw];
  const id = Number(idStr) || 0;
  const kind = document.getElementById('aiRubricTargetKind')?.value;
  let key;
  if (type === 'exam') key = 'examId';
  else if (type === 'home' || kind !== 'assessment') key = 'homeAssignmentId';
  else key = 'inClassAssessmentId';
  return { id, key };
}

async function aiRubricLoadList() {
  const list = document.getElementById('aiRubricList');
  const subjectId = aiRubricSubjectId();
  const target = aiRubricTargetQuery();
  if (!list) return;
  const scope = aiRubricScope();
  const seq = ++aiRubricListLoadSeq;
  if (aiRubricListScope !== scope) aiRubricCloseEditor();
  aiRubricListScope = scope;
  list.innerHTML = '';
  if (!subjectId || !target.id) { list.innerHTML = ''; return; }
  try {
    const data = await lcmsJson(`/api/lecturer/ai-rubrics?subjectId=${subjectId}&${target.key}=${target.id}`);
    if (scope !== aiRubricScope() || seq !== aiRubricListLoadSeq) return;
    const rubrics = data.rubrics || [];
    list.innerHTML = rubrics.length ? rubrics.map(r => `
      <div class="flex flex-wrap items-center justify-between gap-2 p-2 border rounded-lg ${r.status === 'Approved' ? 'border-emerald-300 bg-emerald-50/40' : ''}">
        <div>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${r.status === 'Approved' ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}">${r.status === 'Approved' ? 'ĐÃ DUYỆT' : 'NHÁP'}</span>
          ${r.grounded ? '' : '<span class="px-1.5 py-0.5 rounded text-[10px] bg-amber-100 text-amber-800">không bám tài liệu</span>'}
          <span class="ml-1">${lcmsEscape((r.questionText || '').slice(0, 120))}</span>
          <span class="text-slate-400 ml-1">· ${(r.rubric?.criteria || []).length} tiêu chí</span>
        </div>
        <div class="flex gap-1">
          <button type="button" class="px-2 py-1 bg-indigo-50 text-indigo-800 rounded" onclick="aiRubricOpen(${Number(r.id)})">Xem / sửa</button>
          <button type="button" class="px-2 py-1 bg-rose-50 text-rose-700 rounded" onclick="aiRubricDelete(${Number(r.id)})">Xóa</button>
        </div>
      </div>`).join('') : '<p class="text-slate-500">Bài đánh giá này chưa có rubric AI.</p>';
  } catch (error) {
    if (scope !== aiRubricScope() || seq !== aiRubricListLoadSeq) return;
    list.textContent = `Không tải được rubric: ${error.message}`;
  }
}

async function aiRubricGenerate() {
  if (aiRubricGenerating) return;
  const subjectId = aiRubricSubjectId();
  const target = aiRubricTargetQuery();
  const scope = aiRubricScope();
  const question = document.getElementById('aiRubricQuestion').value.trim();
  const expectedAnswer = document.getElementById('aiRubricExpected').value.trim();
  const documentIds = Array.from(document.querySelectorAll('.ai-rubric-doc:checked')).map(el => Number(el.value));
  if (documentIds.length > 5) { aiRubricStatus('Chỉ được chọn tối đa 5 tài liệu.', 'error'); return; }
  if (!subjectId || !target.id) { aiRubricStatus('Chọn học phần và bài đánh giá.', 'error'); return; }
  if (question.length < 5 || expectedAnswer.length < 5) { aiRubricStatus('Nhập đề bài và đáp án mẫu (ít nhất 5 ký tự).', 'error'); return; }
  aiRubricGenerating = true;
  aiRubricSyncGenerateButton();
  aiRubricStatus('AI đang sinh rubric, có thể mất 30–90 giây (máy chủ AI có thể đang khởi động)...');
  try {
    const body = { subjectId, question, expectedAnswer, documentIds, [target.key]: target.id };
    const data = await lcmsJson('/api/lecturer/ai-rubrics/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (scope !== aiRubricScope()) return;
    aiRubricStatus('Đã sinh rubric nháp. Kiểm tra từng tiêu chí rồi bấm "Duyệt".', 'ok');
    await aiRubricLoadList();
    if (scope === aiRubricScope()) aiRubricShowEditor(data.rubric, data.reviewIssues);
  } catch (error) {
    if (scope !== aiRubricScope()) return;
    aiRubricStatus(`Không sinh được rubric: ${error.message}`, 'error');
  } finally {
    aiRubricGenerating = false;
    aiRubricSyncGenerateButton();
  }
}

async function aiRubricOpen(id) {
  const version = ++aiOpenVersion;
  const scope = aiRubricScope();
  try {
    const data = await lcmsJson(`/api/lecturer/ai-rubrics/${id}`);
    if (version === aiOpenVersion && scope === aiRubricScope()) aiRubricShowEditor(data.rubric);
  } catch (error) {
    if (scope === aiRubricScope()) aiRubricStatus(error.message, 'error');
  }
}

async function aiRubricDelete(id) {
  return confirmStaffAction('Xóa rubric #' + id + '?', 'Các lượt đã chốt rubric vẫn giữ bản chụp của mình.', 'Xóa rubric',
    () => deleteApprovedOrDraftRubric(id));
}

async function deleteApprovedOrDraftRubric(id) {
  try {
    await lcmsJson(`/api/lecturer/ai-rubrics/${id}`, { method: 'DELETE' });
    if (aiRubricCurrent?.id === id) aiRubricCloseEditor();
    await aiRubricLoadList();
  } catch (error) {
    aiRubricStatus(error.message, 'error');
  }
}

function aiRubricCloseEditor() {
  ++aiOpenVersion;
  aiEditorDirty = false;
  aiRubricCurrent = null;
  const editor = document.getElementById('aiRubricEditor');
  if (editor) { editor.classList.add('hidden'); editor.innerHTML = ''; }
}

// ---------------------------------------------------------------- editor

function aiRubricShowEditor(record, reviewIssues) {
  ++aiOpenVersion;
  aiEditorDirty = false;
  aiRubricCurrent = JSON.parse(JSON.stringify(record));
  const rubric = aiRubricCurrent.rubric || {};
  rubric.criteria = Array.isArray(rubric.criteria) ? rubric.criteria : [];
  rubric.pass_rule = rubric.pass_rule || { all_required_met: true, min_percentage: 50 };
  aiRubricCurrent.rubric = rubric;
  aiRubricRenderEditor(reviewIssues);
}

function aiRubricRenderEditor(reviewIssues, violations) {
  const editor = document.getElementById('aiRubricEditor');
  const r = aiRubricCurrent;
  if (!editor || !r) return;
  const homework = r.assessmentContext === 'homework';
  const crit = r.rubric.criteria;
  editor.classList.remove('hidden');
  editor.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h4 class="text-sm font-bold text-slate-800">Rubric #${Number(r.id)} · ${homework ? 'Bài về nhà (Đạt / Không đạt)' : 'Bài trên lớp (thang 10)'}
        <span class="ml-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${r.status === 'Approved' ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}">${r.status === 'Approved' ? 'ĐÃ DUYỆT' : 'NHÁP'}</span></h4>
      <span id="aiRubricTotal" class="text-xs font-bold"></span>
    </div>
    ${r.grounded ? '' : '<div class="p-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">Rubric không bám tài liệu: kiểm tra kỹ nội dung từng tiêu chí trước khi duyệt.</div>'}
    <label class="block text-xs">Đề bài<textarea id="aiEdQuestion" rows="2" maxlength="2000" class="block w-full border rounded p-2 mt-1">${lcmsEscape(r.questionText)}</textarea></label>
    <label class="block text-xs">Đáp án mẫu / ý chính<textarea id="aiEdExpected" rows="2" maxlength="10000" class="block w-full border rounded p-2 mt-1">${lcmsEscape(r.expectedAnswer)}</textarea></label>
    ${homework ? `<label class="block text-xs">Ngưỡng đạt (% điểm các tiêu chí đạt)
      <input id="aiEdMinPct" type="number" min="0" max="100" step="1" value="${Number(r.rubric.pass_rule.min_percentage ?? 50)}" class="w-24 border rounded p-1 ml-2"></label>
      <p class="text-[11px] text-slate-500">Đạt khi mọi tiêu chí "bắt buộc" đều đạt và tổng điểm các tiêu chí đạt ≥ ngưỡng.</p>` : ''}
    <div id="aiEdCriteria" class="space-y-3">${crit.map((c, i) => aiRubricCriterionHtml(c, i, homework)).join('')}</div>
    <button type="button" onclick="aiRubricAddCriterion()" class="px-2 py-1 text-xs bg-slate-100 rounded"><i class="fa-solid fa-plus mr-1"></i>Thêm tiêu chí</button>
    ${aiRubricIssuesHtml(reviewIssues, 'Góp ý của AI review', 'amber')}
    ${aiRubricIssuesHtml(violations, 'Lỗi rubric cần sửa trước khi duyệt', 'rose')}
    <div class="flex flex-wrap gap-2 pt-2 border-t">
      <button type="button" onclick="aiRubricSave(false)" class="px-3 py-1.5 bg-indigo-50 text-indigo-800 text-xs font-semibold rounded">Lưu & kiểm tra</button>
      <button type="button" onclick="aiRubricSave(true)" class="px-3 py-1.5 bg-emerald-600 text-white text-xs font-semibold rounded">Lưu & duyệt</button>
      <button type="button" onclick="aiRubricCloseEditor()" class="px-3 py-1.5 border text-xs rounded">Đóng</button>
      <span id="aiEdStatus" class="text-xs self-center"></span>
    </div>`;
  editor.querySelectorAll('input,textarea').forEach(el => el.addEventListener('input', aiRubricUpdateTotal));
  aiRubricUpdateTotal();
}

function aiRubricCriterionHtml(c, i, homework) {
  const levels = Array.isArray(c.levels) ? c.levels : [];
  return `
    <div class="p-3 border rounded-lg bg-slate-50/60 space-y-2 text-xs ai-ed-criterion" data-id="${lcmsEscape(c.criterion_id || `C${i + 1}`)}">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-bold text-slate-500">${lcmsEscape(c.criterion_id || `C${i + 1}`)}</span>
        <input class="ai-ed-name flex-1 min-w-[200px] border rounded p-1" maxlength="200" value="${lcmsEscape(c.name || '')}" placeholder="Tên tiêu chí">
        <label>Điểm tối đa <input class="ai-ed-max w-20 border rounded p-1" type="number" min="0.25" step="0.25" value="${Number(c.max_points ?? 0)}"></label>
        ${homework ? `<label class="flex items-center gap-1"><input class="ai-ed-required" type="checkbox" ${c.required ? 'checked' : ''}> Bắt buộc để Đạt</label>` : ''}
        <button type="button" class="px-2 py-0.5 text-rose-700" onclick="aiRubricRemoveCriterion(${i})">Xóa</button>
      </div>
      <input class="ai-ed-desc w-full border rounded p-1" maxlength="1000" value="${lcmsEscape(c.description || '')}" placeholder="Mô tả tiêu chí">
      <label class="block">Ý chính (mỗi dòng một ý)
        <textarea class="ai-ed-keys w-full border rounded p-1" rows="2">${lcmsEscape((c.key_points || []).join('\n'))}</textarea></label>
      <table class="w-full"><thead><tr class="text-left text-slate-500"><th class="w-32">Mức</th><th class="w-20">Điểm</th><th>Mô tả quan sát được</th><th class="w-8"></th></tr></thead>
        <tbody>${levels.map((lv, j) => `<tr class="ai-ed-level">
          <td><input aria-label="Mức" class="ai-ed-lv-label w-full border rounded p-1" maxlength="60" value="${lcmsEscape(lv.label || '')}"></td>
          <td><input aria-label="Điểm" class="ai-ed-lv-points w-full border rounded p-1" type="number" min="0" step="0.25" value="${Number(lv.points ?? 0)}"></td>
          <td><input aria-label="Mô tả quan sát được" class="ai-ed-lv-desc w-full border rounded p-1" maxlength="600" value="${lcmsEscape(lv.descriptor || '')}"></td>
          <td><button type="button" aria-label="Xóa mức" class="text-rose-600" onclick="aiRubricRemoveLevel(${i}, ${j})">×</button></td></tr>`).join('')}</tbody></table>
      <button type="button" class="px-2 py-0.5 bg-white border rounded" onclick="aiRubricAddLevel(${i})">+ Mức</button>
    </div>`;
}

function aiRubricIssuesHtml(items, title, color) {
  if (!Array.isArray(items) || !items.length) return '';
  return `<div class="p-2 bg-${color}-50 border border-${color}-200 rounded text-xs text-${color}-900">
    <b>${title}:</b><ul class="list-disc ml-5">${items.map(v =>
      `<li>[${lcmsEscape(v.rule)}${v.criterion_id ? ' · ' + lcmsEscape(v.criterion_id) : ''}] ${lcmsEscape(v.message)}</li>`).join('')}</ul></div>`;
}

// Read the editor DOM back into aiRubricCurrent.rubric (keeps unknown fields such as clo / bloom_level).
function aiRubricCollect() {
  const r = aiRubricCurrent;
  const old = new Map((r.rubric.criteria || []).map(c => [c.criterion_id, c]));
  r.questionText = document.getElementById('aiEdQuestion')?.value.trim() ?? r.questionText;
  r.expectedAnswer = document.getElementById('aiEdExpected')?.value.trim() ?? r.expectedAnswer;
  r.rubric.criteria = Array.from(document.querySelectorAll('#aiEdCriteria .ai-ed-criterion')).map(el => ({
    ...(old.get(el.dataset.id) || {}),
    criterion_id: el.dataset.id,
    name: el.querySelector('.ai-ed-name').value.trim(),
    description: el.querySelector('.ai-ed-desc').value.trim(),
    max_points: Number(el.querySelector('.ai-ed-max').value),
    required: r.assessmentContext === 'homework' ? !!el.querySelector('.ai-ed-required')?.checked : false,
    key_points: el.querySelector('.ai-ed-keys').value.split('\n').map(s => s.trim()).filter(Boolean),
    levels: Array.from(el.querySelectorAll('.ai-ed-level')).map(row => ({
      label: row.querySelector('.ai-ed-lv-label').value.trim(),
      points: Number(row.querySelector('.ai-ed-lv-points').value),
      descriptor: row.querySelector('.ai-ed-lv-desc').value.trim()
    }))
  }));
  const pct = document.getElementById('aiEdMinPct');
  if (pct) r.rubric.pass_rule = { ...(r.rubric.pass_rule || {}), min_percentage: Number(pct.value) };
  return r.rubric;
}

function aiRubricUpdateTotal() {
  const el = document.getElementById('aiRubricTotal');
  if (!el) return;
  const total = Array.from(document.querySelectorAll('#aiEdCriteria .ai-ed-max')).reduce((s, i) => s + (Number(i.value) || 0), 0);
  const ok = Math.abs(total - 10) < 0.001;
  el.textContent = `Tổng điểm: ${Math.round(total * 100) / 100} / 10`;
  el.className = `text-xs font-bold ${ok ? 'text-emerald-700' : 'text-rose-700'}`;
}

function aiRubricAddCriterion() {
  aiRubricCollect();
  const ids = new Set(aiRubricCurrent.rubric.criteria.map(c => c.criterion_id));
  let n = ids.size + 1;
  while (ids.has(`C${n}`)) n++;
  aiRubricCurrent.rubric.criteria.push({
    criterion_id: `C${n}`, name: '', description: '', max_points: 1, required: false, key_points: [],
    levels: [{ label: 'Đầy đủ', points: 1, descriptor: '' }, { label: 'Một phần', points: 0.5, descriptor: '' },
             { label: 'Không đạt', points: 0, descriptor: '' }]
  });
  aiRubricRenderEditor();
}

function aiRubricRemoveCriterion(i) {
  aiRubricCollect();
  aiRubricCurrent.rubric.criteria.splice(i, 1);
  aiRubricRenderEditor();
}

function aiRubricAddLevel(i) {
  aiRubricCollect();
  aiRubricCurrent.rubric.criteria[i].levels.push({ label: '', points: 0, descriptor: '' });
  aiRubricRenderEditor();
}

function aiRubricRemoveLevel(i, j) {
  aiRubricCollect();
  aiRubricCurrent.rubric.criteria[i].levels.splice(j, 1);
  aiRubricRenderEditor();
}

async function aiRubricSave(approve) {
  const status = document.getElementById('aiEdStatus');
  const scope = aiRubricScope();
  const rubric = aiRubricCollect();
  const id = aiRubricCurrent.id;
  status.textContent = approve ? 'Đang lưu và duyệt...' : 'Đang lưu và kiểm tra...';
  status.className = 'text-xs self-center text-slate-600';
  try {
    const saved = await lcmsJson(`/api/lecturer/ai-rubrics/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rubric, question: aiRubricCurrent.questionText, expectedAnswer: aiRubricCurrent.expectedAnswer })
    });
    if (scope !== aiRubricScope() || aiRubricCurrent?.id !== id) return;
    aiEditorDirty = false;
    aiRubricCurrent = { ...saved.rubric };
    const violations = saved.violations || [];
    if (!approve || violations.length) {
      aiRubricRenderEditor(null, violations);
      const st = document.getElementById('aiEdStatus');
      st.textContent = violations.length ? `Còn ${violations.length} lỗi cần sửa.` : 'Rubric hợp lệ. Bấm "Lưu & duyệt" để dùng chấm bài.';
      st.className = `text-xs self-center ${violations.length ? 'text-rose-700' : 'text-emerald-700'}`;
      await aiRubricLoadList();
      return;
    }
    const approved = await lcmsJson(`/api/lecturer/ai-rubrics/${id}/approve`, { method: 'POST' });
    if (scope !== aiRubricScope() || aiRubricCurrent?.id !== id) return;
    aiRubricCurrent = { ...approved.rubric };
    aiRubricRenderEditor();
    const st = document.getElementById('aiEdStatus');
    st.textContent = approved.queuedSubmissions
      ? `Đã duyệt. ${approved.queuedSubmissions} bài nộp đang chờ được đưa vào hàng AI chấm.` : 'Đã duyệt rubric.';
    st.className = 'text-xs self-center text-emerald-700';
    await aiRubricLoadList();
  } catch (error) {
    if (scope !== aiRubricScope() || aiRubricCurrent?.id !== id) return;
    const st = document.getElementById('aiEdStatus');
    if (st) { st.textContent = error.message; st.className = 'text-xs self-center text-rose-700'; }
  }
}

