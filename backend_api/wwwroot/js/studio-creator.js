// Rearrange existing controls only; generation, scope and publication stay in their handlers.
(() => {
  const root=document.getElementById('tab-exam-creator');
  if(!root)return;
  const editor=root.querySelector('.studio-editor');
  const header=editor.querySelector('.ui-card-header');
  const sources=header.querySelector('.ui-toolbar');
  sources.classList.add('studio-source-paths');
  const hints=['Nhập câu trắc nghiệm, tự luận hoặc lập trình.','Chọn câu đã duyệt trong đúng học phần/lớp.','AI chỉ tạo bản nháp; cần kiểm tra đáp án và barem.'];
  [...sources.children].forEach((button,i)=>{
    button.setAttribute('aria-label',['Soạn câu hỏi mới','Chọn từ ngân hàng','Tạo nháp theo ma trận CLO'][i]);
    const group=document.createElement('div');group.className='studio-source-path';
    const note=document.createElement('p');note.textContent=hints[i];note.id='studio-source-note-'+i;button.setAttribute('aria-describedby',note.id);
    group.append(button,note);sources.append(group);
  });
  header.after(sources);
  const form=document.getElementById('aiMatrixForm');
  const counts=document.getElementById('matrixNumMcq').parentElement.parentElement.parentElement;
  const criteria=document.getElementById('matrixDifficulty').parentElement.parentElement;
  const references=document.getElementById('matrixDocBox').parentElement;
  counts.classList.add('matrix-counts');criteria.classList.add('matrix-criteria');references.classList.add('matrix-references');
  document.getElementById('matrixNumMcq').parentElement.parentElement.classList.add('matrix-count-grid');
  const clos=document.getElementById('clo1Check').parentElement.parentElement;
  clos.classList.add('matrix-clos');
  const essayHint=document.getElementById('matrixNumEssay').parentElement.querySelector('p');
  essayHint.id='matrixEssayHint';
  document.getElementById('matrixNumEssay').setAttribute('aria-describedby',essayHint.id);
  counts.insertBefore(essayHint,clos);
  const countTitle=document.createElement('h5');
  countTitle.textContent='Số câu yêu cầu tạo';
  counts.prepend(countTitle);
  form.prepend(criteria,references,counts);
})();

const monitoringAppLabels = new Map([
  ['code', 'Visual Studio Code'], ['devenv', 'Visual Studio'], ['ssms', 'SQL Server Management Studio'],
  ['notepad', 'Notepad'], ['winword', 'Microsoft Word'], ['excel', 'Microsoft Excel'],
  ['chrome', 'Google Chrome'], ['msedge', 'Microsoft Edge'], ['firefox', 'Mozilla Firefox'], ['calculator', 'Calculator']
]);

function monitoringAppId(value) {
  const id = value.trim().toLowerCase().replace(/\.exe$/, '');
  const aliases = { 'vscode': 'code', 'visual studio code': 'code', 'visual studio': 'devenv',
    'calc': 'calculator', 'calculatorapp': 'calculator' };
  return Object.hasOwn(aliases, id) ? aliases[id] : id;
}

function monitoringProcessLines(prefix, group) {
  return [...new Set((document.getElementById(prefix + group)?.value || '')
    .split(/\r?\n/).map(v => v.trim()).filter(Boolean).map(monitoringAppId))];
}

function monitoringPolicyMessage(prefix, message, isError = false) {
  const field = document.getElementById(prefix + 'Message');
  if (!field) return;
  field.classList.toggle('is-error', isError);
  field.textContent = message;
}

function readMonitoringPolicy(mode, prefix) {
  if (mode !== 'monitoring') return {};
  const allowed = monitoringProcessLines(prefix, 'Allowed');
  const blocked = monitoringProcessLines(prefix, 'Blocked');
  const invalid = [...allowed, ...blocked].some(id =>
    !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || id.endsWith('.exe'));
  const countInvalid = allowed.length > 25 || blocked.length > 25;
  const overlap = allowed.find(id => blocked.includes(id));
  if (invalid || countInvalid || overlap) {
    const error = invalid ? 'Có tên tiến trình không hợp lệ. Hãy dùng tên tệp tiến trình, không dùng đường dẫn.'
      : countInvalid ? 'Mỗi danh sách chỉ được có tối đa 25 ứng dụng.'
      : (monitoringAppLabels.get(overlap) || overlap) + ' đang có ở cả hai danh sách. Hãy bỏ ứng dụng khỏi một nhóm.';
    monitoringPolicyMessage(prefix, error, true);
    const details = document.getElementById(prefix + 'Advanced');
    if (details) {
      details.open = true;
      const first = (allowed.length > 25 || allowed.includes(overlap) ||
        allowed.some(id => !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id) || id.endsWith('.exe'))) ? 'Allowed' : 'Blocked';
      document.getElementById(prefix + first)?.focus();
    }
    return null;
  }
  return {
    monitoringRemindUnknownApps: (allowed.length + blocked.length > 0) &&
      !!document.getElementById(prefix + 'Remind')?.checked,
    monitoringAllowedApps: allowed,
    monitoringBlockedApps: blocked
  };
}

function bindMonitoringPolicyFields() {
  for (const [modeId, prefix] of [['examExecutionMode', 'studioMonitoring'], ['pkgExamMode', 'packageMonitoring']]) {
    const get = suffix => document.getElementById(prefix + suffix);
    const mode = document.getElementById(modeId);
    const fields = get('Policy');
    if (!mode || !fields || fields.dataset.bound) continue;
    fields.dataset.bound = 'true';

    function paint() {
      let total = 0;
      for (const group of ['Allowed', 'Blocked']) {
        const ids = monitoringProcessLines(prefix, group);
        const list = get(group + 'Apps');
        if (!list) continue;
        total += ids.length;
        list.replaceChildren(...ids.map(id => {
          const li = document.createElement('li');
          const name = document.createElement('span');
          name.textContent = monitoringAppLabels.get(id) || id;
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = '×';
          remove.setAttribute('aria-label', 'Bỏ ' + name.textContent +
            (group === 'Allowed' ? ' khỏi danh sách được phép' : ' khỏi danh sách bị cấm'));
          remove.addEventListener('click', () => {
            get(group).value = ids.filter(value => value !== id).join('\n');
            paint();
            monitoringPolicyMessage(prefix, 'Đã bỏ ' + name.textContent + '.');
            get(group + 'Pick').focus();
          });
          li.append(name, remove);
          return li;
        }));
        get(group + 'Empty').hidden = ids.length > 0;
      }
      if (get('State')) get('State').textContent = total
        ? 'Đã chọn ' + total + ' ứng dụng' : 'Chưa theo dõi ứng dụng';
    }

    function append(group, ids) {
      const existing = monitoringProcessLines(prefix, group);
      const other = monitoringProcessLines(prefix, group === 'Allowed' ? 'Blocked' : 'Allowed');
      const overlap = ids.find(id => other.includes(id));
      if (overlap) {
        monitoringPolicyMessage(prefix, (monitoringAppLabels.get(overlap) || overlap) +
          ' đã ở nhóm còn lại. Hãy bỏ ứng dụng khỏi nhóm đó trước.', true);
        return false;
      }
      const updated = [...new Set([...existing, ...ids])];
      if (updated.length > 25) {
        monitoringPolicyMessage(prefix, 'Mỗi danh sách chỉ được có tối đa 25 ứng dụng.', true);
        return false;
      }
      get(group).value = updated.join('\n');
      paint();
      monitoringPolicyMessage(prefix, updated.length === existing.length
        ? 'Ứng dụng đã có trong danh sách.' : 'Đã thêm ' + (updated.length - existing.length) + ' ứng dụng.');
      return true;
    }

    for (const group of ['Allowed', 'Blocked']) {
      const select = get(group + 'Pick');
      const add = get(group + 'Add');
      if (!select || !add) continue;
      select.replaceChildren(new Option('Chọn ứng dụng…', ''), ...[...monitoringAppLabels]
        .map(([id, label]) => new Option(label, id)));
      add.disabled = true;
      select.addEventListener('change', () => { add.disabled = !select.value; });
      add.addEventListener('click', () => {
        if (select.value && append(group, [select.value])) {
          select.value = '';
          select.focus();
          add.disabled = true;
        }
      });
      get(group)?.addEventListener('input', () => { paint(); monitoringPolicyMessage(prefix, ''); });
    }
    get('CSharp')?.addEventListener('click', () => append('Allowed', ['code', 'devenv']));
    get('Sql')?.addEventListener('click', () => append('Allowed', ['ssms']));
    function sync() { fields.hidden = mode.value !== 'monitoring'; fields.disabled = fields.hidden; }
    mode.addEventListener('change', sync);
    paint();
    sync();
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindMonitoringPolicyFields);
else bindMonitoringPolicyFields();

// ==============================================================
// 9. UNIFIED EXAM & QUESTION STUDIO 3-IN-1
// ==============================================================
    let tempGeneratedQuestions = [];

    function studioEscape(value) {
      return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[char]);
    }

    function studioDetachBankQuestion(index) {
      if (tempGeneratedQuestions[index]) delete tempGeneratedQuestions[index].bankId;
    }

    function studioNormalizeGeneratedQuestion(q) {
      const options = Array.isArray(q.options) ? q.options : [
        q.option_A ?? q.option_a ?? q.optionA ?? q.OptionA,
        q.option_B ?? q.option_b ?? q.optionB ?? q.OptionB,
        q.option_C ?? q.option_c ?? q.optionC ?? q.OptionC,
        q.option_D ?? q.option_d ?? q.optionD ?? q.OptionD
      ];
      return {
        ...q,
        options: Array.from({ length: 4 }, (_, index) => String(options[index] ?? '')),
        correct_Option: String(q.correct_Option || q.correct_option || q.correctOption || q.CorrectOption || '').trim().toUpperCase(),
        rubric: q.rubric || q.key_Points || q.key_points || q.keyPoints || q.KeyPoints || '',
        clo_code: q.clo_code || q.clo_Code || q.cloCode || 'CLO1',
        bloom_level: q.bloom_level || q.bloom_Level || q.bloomLevel || 'Vận dụng',
        programmingLanguage: q.programmingLanguage || q.programming_Language || q.programming_language || 'sql'
      };
    }

    function studioQuestionPayload(q) {
      const options = q.options || [];
      return {
        type: q.type, questionText: String(q.question || '').trim(),
        optionA: options[0] || null, optionB: options[1] || null,
        optionC: options[2] || null, optionD: options[3] || null,
        correctOption: q.correct_Option || q.correct_option || null,
        explanation: q.explanation || null, keyPoints: q.rubric || null,
        programmingLanguage: q.programmingLanguage || 'sql',
        starterCode: q.starter_Code || q.starter_code || null,
        testCasesJson: q.test_cases || q.test_Cases || null,
        difficulty: q.difficulty || 'Medium',
        cloCode: q.clo_code || 'CLO1', bloomLevel: q.bloom_level || 'Vận dụng'
      };
    }

    function studioValidateQuestion(q, number) {
      const payload = studioQuestionPayload(q);
      if (!payload.questionText || payload.questionText.length > 10000)
        throw new Error(`Câu ${number}: Nội dung phải có từ 1 đến 10.000 ký tự.`);
      if (!['mcq', 'essay', 'code'].includes(payload.type))
        throw new Error(`Câu ${number}: Loại câu hỏi chưa được hỗ trợ.`);
      if (payload.type === 'mcq' &&
          (![payload.optionA, payload.optionB, payload.optionC, payload.optionD].every(o => o && o.trim() && o.length <= 2000) ||
           !['A', 'B', 'C', 'D'].includes(payload.correctOption)))
        throw new Error(`Câu ${number}: Cần bốn đáp án hợp lệ và chọn đúng một đáp án A–D.`);
      if (payload.type === 'essay' && !payload.keyPoints?.trim())
        throw new Error(`Câu ${number}: Cần có barem chấm điểm và hướng dẫn đánh giá.`);
      return payload;
    }

    function studioQuestionIssue(q) {
      const issues = [];
      const question = String(q.question ?? '').trim();
      if (!question || question.length > 10000)
        issues.push('Nội dung câu hỏi phải có từ 1 đến 10.000 ký tự.');
      if (q.type === 'mcq') {
        const letters = ['A', 'B', 'C', 'D'];
        const missing = letters.filter((_, index) => !String(q.options?.[index] ?? '').trim());
        const tooLong = letters.filter((_, index) => String(q.options?.[index] ?? '').length > 2000);
        if (missing.length) issues.push(`Thiếu nội dung phương án ${missing.join(', ')}.`);
        if (tooLong.length) issues.push(`Phương án ${tooLong.join(', ')} vượt quá 2.000 ký tự.`);
        if (!['A', 'B', 'C', 'D'].includes(String(q.correct_Option || q.correct_option || '').toUpperCase()))
          issues.push('Chưa chọn đáp án đúng A–D.');
      } else if (q.type === 'essay' && !String(q.rubric ?? '').trim()) {
        issues.push('Chưa nhập barem, tiêu chí và hướng dẫn đánh giá.');
      } else if (!['mcq', 'essay', 'code'].includes(q.type)) {
        issues.push('Loại câu hỏi chưa được hỗ trợ.');
      }
      return issues.join(' ');
    }

    function studioInvalidQuestionField(index) {
      const q = tempGeneratedQuestions[index];
      if (!q) return null;
      const field = id => document.getElementById(`staged-${id}-${index}`);
      const question = String(q.question ?? '').trim();
      if (!question || question.length > 10000) return field('question');
      if (q.type === 'mcq') {
        const letters = ['A', 'B', 'C', 'D'];
        const invalidOption = letters.findIndex((_, i) => {
          const value = String(q.options?.[i] ?? '');
          return !value.trim() || value.length > 2000;
        });
        if (invalidOption >= 0) return document.getElementById(`staged-option-${index}-${letters[invalidOption]}`);
        if (!letters.includes(String(q.correct_Option || q.correct_option || '').toUpperCase()))
          return document.getElementById(`staged-correct-${index}-A`);
      }
      if (q.type === 'essay' && !String(q.rubric ?? '').trim()) return field('rubric');
      return q.type === 'mcq' || q.type === 'essay' || q.type === 'code' ? null : field('question');
    }

    function studioSyncQuestionStatus(index) {
      const q = tempGeneratedQuestions[index];
      const card = document.querySelector(`#generatedQuestionsList [data-staged-index="${index}"]`);
      if (q && card) {
        const issue = studioQuestionIssue(q);
        const status = card.querySelector('[data-staged-status]');
        const feedback = card.querySelector('[data-staged-feedback]');
        const answer = card.querySelector('[data-staged-answer]');
        status.textContent = issue ? 'Cần bổ sung' : 'Đã đầy đủ';
        status.className = `px-2 py-0.5 rounded text-[11px] font-semibold ${issue ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`;
        feedback.textContent = issue;
        feedback.hidden = !issue;
        card.querySelectorAll('[aria-invalid="true"]').forEach(field => {
          field.removeAttribute('aria-invalid');
          field.removeAttribute('aria-describedby');
        });
        const invalidField = issue && studioInvalidQuestionField(index);
        if (invalidField) {
          invalidField.setAttribute('aria-invalid', 'true');
          invalidField.setAttribute('aria-describedby', `staged-feedback-${index}`);
        }
        if (answer) answer.textContent = `Đáp án đúng: ${q.correct_Option || q.correct_option || 'Chưa chọn'}`;
      }
      updateStudioHeaderStats();
    }

    async function handleGenerateQuestions(e) {
      e.preventDefault();
      const subjectId = parseInt(document.getElementById('matrixSubjectSelect').value);
      const classVal = document.getElementById('matrixClassSelect').value;
      const courseClassId = classVal ? parseInt(classVal) : null;
      const numMcq = parseInt(document.getElementById('matrixNumMcq').value) || 0;
      const numEssay = parseInt(document.getElementById('matrixNumEssay').value) || 0;
      const numCode = parseInt(document.getElementById('matrixNumCode').value) || 0;
      const difficulty = document.getElementById('matrixDifficulty').value;
      const topicFocus = document.getElementById('matrixTopicFocus').value.trim();
      const assessmentTitle = document.getElementById('examTitle')?.value.trim() || '';
      const assessmentDescription = document.getElementById('studioHomeDescription')?.value.trim() || '';
      const documentId = document.getElementById('studioDocumentSelect')?.value || '';
      const checkedDocIds = Array.from(document.querySelectorAll('.matrix-doc:checked'))
        .map(input => Number(input.value))
        .filter(n => Number.isInteger(n) && n > 0);

      const clos = [];
      if (document.getElementById('clo1Check')?.checked) clos.push('CLO1');
      if (document.getElementById('clo2Check')?.checked) clos.push('CLO2');
      if (document.getElementById('clo3Check')?.checked) clos.push('CLO3');
      if (document.getElementById('clo4Check')?.checked) clos.push('CLO4');

      const btn = document.getElementById('btnGenAI');
      if (btn.disabled) return;
      const status = document.getElementById('matrixGenerationStatus');
      const sourceNote = document.getElementById('matrixSourceNote');
      status.textContent = '';
      if (sourceNote) sourceNote.textContent = '';
      if (!subjectId || numMcq + numEssay + numCode === 0) {
        status.textContent = 'Hãy chọn học phần và nhập ít nhất một câu hỏi.';
        return;
      }

      const originalLabel = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = 'Đang tạo bản nháp…';
      const scopeVersion = studioScopeVersion;
      const isCurrentScope = () => scopeVersion === studioScopeVersion && Number(document.getElementById('matrixSubjectSelect').value) === subjectId &&
        document.getElementById('matrixClassSelect').value === classVal &&
        (document.getElementById('studioDocumentSelect')?.value || '') === documentId;

      try {
        status.textContent = numEssay > 0
          ? 'AI đang tạo câu hỏi và barem riêng cho từng câu tự luận (thang 10 điểm). Có thể cần thêm thời gian để kiểm tra barem…'
          : 'Đang kết nối AI sinh câu hỏi theo yêu cầu…';
        const selectedDocIds = [...new Set([
          ...(Number.isInteger(Number(documentId)) && Number(documentId) > 0 ? [Number(documentId)] : []),
          ...checkedDocIds
        ])].slice(0, 5);
        const res = await fetch('/api/lecturer/generate-questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subjectId, courseClassId, numMcq, numEssay, numCode, difficulty,
            topicFocus: topicFocus || null,
            assessmentTitle: assessmentTitle || null,
            assessmentDescription: assessmentDescription || null,
            cloDistribution: clos.join(', '),
            documentIds: selectedDocIds
          })
        });
        const data = await res.json().catch(() => null);
        if (!isCurrentScope()) return;
        if (!res.ok || !data?.success || !Array.isArray(data.questions))
          throw new Error(data?.message || 'Không thể tạo bản nháp. Vui lòng thử lại.');

        tempGeneratedQuestions.push(...data.questions.map(studioNormalizeGeneratedQuestion));
        renderGeneratedQuestions(tempGeneratedQuestions);
        const templateCount = data.questions.filter(q => ['lcms_template', 'local_template'].includes(q.source)).length;
        const count = data.questions.length;
        const preview = count < data.requested
          ? `Đã thêm ${count}/${data.requested} câu theo ma trận. Có thể bổ sung câu còn thiếu từ ngân hàng.`
          : `Đã thêm ${count} câu vào bản nháp.`;
        const groundedMsg = data.source === 'module3_documents'
          ? 'Câu hỏi được AI sinh bám sát tài liệu đã chọn.'
          : data.source === 'module3_course'
            ? 'Câu hỏi được AI sinh theo học phần, tiêu đề và chủ đề trọng tâm.'
            : '';
        if (sourceNote && data.aiWarning) {
          sourceNote.className = 'text-xs mt-1 text-amber-700 font-medium';
          sourceNote.textContent = data.aiWarning;
        }
        status.textContent = [preview, groundedMsg,
          data.essayRubricsCreated ? `${data.essayRubricsCreated} câu tự luận có đáp án và rubric đã kiểm tra, mỗi câu thang 10 điểm.` : '',
          templateCount ? `${templateCount} câu dùng mẫu có sẵn.` : '',
          data.aiWarning || '',
          'Kiểm tra đáp án và barem trước khi giao bài.'].filter(Boolean).join(' ');
      } catch (err) {
        if (isCurrentScope()) status.textContent = err.message;
      } finally {
        btn.disabled = false;
        btn.innerHTML = originalLabel;
      }
    }

    function renderGeneratedQuestions(questions) {
      const container = document.getElementById('generatedQuestionsList');
      const card = document.getElementById('aiResultCard');
      card.classList.remove('hidden');
      container.innerHTML = "";

      if (!questions || questions.length === 0) {
        container.innerHTML = `<div class="p-6 text-center bg-slate-50 border border-dashed border-slate-300 rounded-lg text-xs text-slate-500">Chưa có câu hỏi nào trong bài đang soạn. Chọn "Soạn câu hỏi mới", "Chọn từ ngân hàng" hoặc "Tạo nháp theo ma trận CLO".</div>`;
        updateStudioHeaderStats();
        return;
      }

      questions.forEach((q, idx) => {
        const div = document.createElement('div');
        div.className = "p-4 bg-white border border-slate-200 rounded-lg space-y-3 text-xs transition hover:border-slate-300";
        div.dataset.stagedIndex = idx;
        const clo = studioEscape(q.clo_code || '');
        const bloom = studioEscape(q.bloom_level || q.difficulty || '');
        const typeLabel = q.type === 'mcq' ? 'Trắc nghiệm (MCQ)' : (q.type === 'code' ? 'Lập trình / SQL' : 'Tự luận & Barem');
        const sourceLabel = {
          primary: 'AI chính', local_ai: 'AI nội bộ', local_service: 'Dịch vụ nội bộ',
          local_template: 'Câu mẫu dịch vụ nội bộ', lcms_template: 'Câu mẫu LCMS'
        }[q.source];
        const typeBadgeColor = q.type === 'mcq' ? 'bg-blue-50 text-ictu border-blue-200' : (q.type === 'code' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200');

        let bodyHtml = `
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2 py-0.5 border rounded text-[11px] font-bold ${typeBadgeColor}">Câu ${idx + 1} · ${typeLabel}${q.bankId ? ' · Ngân hàng' : ''}</span>
              <span class="px-2 py-0.5 bg-slate-100 text-slate-700 font-semibold rounded text-[11px]">${clo}</span>
              <span class="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-[11px]">${bloom}</span>
              ${sourceLabel ? `<span class="px-2 py-0.5 bg-slate-50 border border-slate-200 text-slate-600 rounded text-[11px]">${studioEscape(sourceLabel)}</span>` : ''}
              <span data-staged-status></span>
            </div>
            <button type="button" onclick="deleteStagedQuestion(${idx})" class="ui-btn-sm ui-btn-danger-soft" title="Xóa câu hỏi này">
              ${uiIcon('trash', 'ui-icon-xs')}
              <span>Xóa</span>
            </button>
          </div>
          <div>
            <label for="staged-question-${idx}" class="block text-xs font-semibold text-slate-700 mb-1">Nội dung câu hỏi / Đề bài:</label>
            <textarea id="staged-question-${idx}" rows="2" onchange="updateStagedQuestionText(${idx}, this.value)" class="w-full font-medium text-slate-800">${studioEscape(q.question)}</textarea>
          </div>
          <p id="staged-feedback-${idx}" data-staged-feedback role="status" class="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5" hidden></p>
        `;

        if (q.type === 'mcq') {
          const opts = Array.from({ length: 4 }, (_, optionIndex) => q.options?.[optionIndex] ?? '');
          const correct = q.correct_Option || q.correct_option || '';
          bodyHtml += `
            <fieldset class="pt-1">
              <legend class="text-xs font-semibold text-slate-700 mb-2">Các phương án A–D (chọn nút tròn trước đáp án đúng):</legend>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${opts.map((opt, optIdx) => {
                const letter = String.fromCharCode(65 + optIdx);
                const isCorrect = letter === correct;
                return `
                  <div class="flex items-center gap-2 p-2 rounded-lg border ${isCorrect ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-white'}">
                    <input id="staged-correct-${idx}-${letter}" type="radio" name="staged_correct_${idx}" value="${letter}" ${isCorrect ? 'checked' : ''} onchange="updateStagedCorrect(${idx}, '${letter}')">
                    <label for="staged-correct-${idx}-${letter}" class="font-bold text-slate-700 w-4 cursor-pointer">${letter}.</label>
                    <label for="staged-option-${idx}-${letter}" class="sr-only">Nội dung phương án ${letter}</label>
                    <input id="staged-option-${idx}-${letter}" type="text" value="${studioEscape(opt)}" placeholder="Nhập phương án ${letter}" onchange="updateStagedOption(${idx}, ${optIdx}, this.value)" class="flex-1 min-w-0 !min-h-[32px] !py-1 text-xs">
                  </div>
                `;
              }).join('')}
              </div>
              <p data-staged-answer class="mt-2 text-xs font-semibold text-emerald-800"></p>
            </fieldset>
          `;
        } else if (q.type === 'essay') {
          bodyHtml += `
            <div class="pt-1">
              <label for="staged-rubric-${idx}" class="block text-xs font-semibold text-slate-700 mb-1">Barem chấm điểm &amp; Hướng dẫn đánh giá:</label>
              <textarea id="staged-rubric-${idx}" rows="3" placeholder="Ghi tiêu chí cần đạt, số điểm từng tiêu chí và hướng dẫn đánh giá" onchange="updateStagedRubric(${idx}, this.value)" class="w-full text-xs">${studioEscape(q.rubric)}</textarea>
            </div>
          `;
        } else if (q.type === 'code') {
          bodyHtml += `
            <div class="pt-1 space-y-2.5">
              <div>
                <label for="staged-starter-code-${idx}" class="block text-xs font-semibold text-slate-700 mb-1">Mã nguồn khởi tạo (Starter Code):</label>
                <textarea id="staged-starter-code-${idx}" rows="3" onchange="updateStagedStarterCode(${idx}, this.value)" class="w-full font-mono text-xs">${studioEscape(q.starter_Code || q.starter_code)}</textarea>
              </div>
              <div>
                <label for="staged-test-cases-${idx}" class="block text-xs font-semibold text-slate-700 mb-1">Test cases tham chiếu:</label>
                <input id="staged-test-cases-${idx}" type="text" value="${studioEscape(q.test_Cases || q.test_cases)}" onchange="updateStagedTestCases(${idx}, this.value)" class="w-full font-mono text-xs">
              </div>
            </div>
          `;
        }

        div.innerHTML = bodyHtml;
        container.appendChild(div);
        studioSyncQuestionStatus(idx);
      });
      updateStudioHeaderStats();
    }

    function deleteStagedQuestion(idx) {
      tempGeneratedQuestions.splice(idx, 1);
      renderGeneratedQuestions(tempGeneratedQuestions);
    }

    function updateStagedQuestionText(idx, val) {
      if (tempGeneratedQuestions[idx]) tempGeneratedQuestions[idx].question = val;
      studioDetachBankQuestion(idx);
      studioSyncQuestionStatus(idx);
    }

    function updateStagedOption(idx, optIdx, val) {
      if (tempGeneratedQuestions[idx] && tempGeneratedQuestions[idx].options) {
        tempGeneratedQuestions[idx].options[optIdx] = val;
      }
      studioDetachBankQuestion(idx);
      studioSyncQuestionStatus(idx);
    }

    function updateStagedCorrect(idx, val) {
      if (tempGeneratedQuestions[idx]) {
        tempGeneratedQuestions[idx].correct_Option = val;
        tempGeneratedQuestions[idx].correct_option = val;
      }
      studioDetachBankQuestion(idx);
      const card = document.querySelector(`#generatedQuestionsList [data-staged-index="${idx}"]`);
      card?.querySelectorAll(`input[name="staged_correct_${idx}"]`).forEach(input => {
        const selected = input.value === val;
        input.parentElement.classList.toggle('border-emerald-300', selected);
        input.parentElement.classList.toggle('bg-emerald-50/40', selected);
        input.parentElement.classList.toggle('border-slate-200', !selected);
        input.parentElement.classList.toggle('bg-white', !selected);
      });
      studioSyncQuestionStatus(idx);
    }

    function updateStagedRubric(idx, val) {
      if (tempGeneratedQuestions[idx]) tempGeneratedQuestions[idx].rubric = val;
      studioDetachBankQuestion(idx);
      studioSyncQuestionStatus(idx);
    }

    function updateStagedStarterCode(idx, val) {
      if (tempGeneratedQuestions[idx]) {
        tempGeneratedQuestions[idx].starter_Code = val;
        tempGeneratedQuestions[idx].starter_code = val;
      }
      studioDetachBankQuestion(idx);
    }

    function updateStagedTestCases(idx, val) {
      if (tempGeneratedQuestions[idx]) {
        tempGeneratedQuestions[idx].test_Cases = val;
        tempGeneratedQuestions[idx].test_cases = val;
      }
      studioDetachBankQuestion(idx);
    }

    async function approveAllGeneratedQuestions() {
      const subjectId = parseInt(document.getElementById('examSubjectSelect').value);
      const classVal = document.getElementById('examClassSelect').value;
      const courseClassId = classVal ? parseInt(classVal) : null;
      const btn = document.getElementById('btnApproveAll');
      const unsaved = tempGeneratedQuestions.map((q, index) => ({ q, index })).filter(item => !item.q.bankId);
      if (!subjectId || !courseClassId) {
        showFloatingToast('Chọn học phần và lớp học phần trước khi lưu câu hỏi.', 'danger');
        return;
      }
      if (!unsaved.length) {
        showFloatingToast('Các câu hỏi trong đề đã có trong ngân hàng.');
        return;
      }
      btn.disabled = true;
      btn.innerHTML = `${uiIcon('spinner', 'ui-spin')} <span>Đang lưu...</span>`;

      try {
        // Map the UI edit fields (options / rubric) back to the fields the approval endpoint stores.
        const questions = tempGeneratedQuestions.map(q => {
          const out = { ...q };
          if (Array.isArray(q.options)) {
            ['option_A', 'option_B', 'option_C', 'option_D'].forEach((k, i) => { if (q.options[i] != null) out[k] = q.options[i]; });
          }
          if (q.correct_option && !q.correct_Option) out.correct_Option = q.correct_option;
          if (q.type === 'essay' && q.rubric) out.key_Points = q.rubric;
          return out;
        });
        const res = await fetch("/api/lecturer/approve-questions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subjectId, courseClassId, questions })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error();
        document.getElementById('aiResultCard').classList.add('hidden');
        renderGeneratedQuestions(tempGeneratedQuestions);
        if (typeof loadGroupedQuestionBank === 'function') loadGroupedQuestionBank();
        showFloatingToast('Đã lưu câu hỏi vào ngân hàng.', 'success');
      } catch (err) {
        renderGeneratedQuestions(tempGeneratedQuestions);
        showFloatingToast('Không xác nhận được việc lưu. Kiểm tra ngân hàng trước khi thử lại.', 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${uiIcon('save', 'text-ictu')} <span>Lưu tất cả vào ngân hàng</span>`;
      }
    }

    function openPackageExamModal() {
      if (!tempGeneratedQuestions || tempGeneratedQuestions.length === 0) {
        showFloatingToast('Thêm câu hỏi trước khi đóng gói đề thi.', 'danger');
        return;
      }
      const subSelect = document.getElementById('matrixSubjectSelect');
      const subjectId = parseInt(subSelect.value);
      const subjectName = subSelect.options?.[subSelect.selectedIndex]?.text || "Học phần";

      const pkgSub = document.getElementById('pkgExamSubject');
      pkgSub.innerHTML = `<option value="${subjectId}">${subjectName}</option>`;

      const pkgClass = document.getElementById('pkgExamClass');
      pkgClass.innerHTML = `<option value="">-- Dùng chung học phần --</option>` +
        currentClassesList.filter(c => c.subjectId === subjectId).map(c => `<option value="${c.id}">${c.classCode} — ${c.className}</option>`).join("");

      const selectedClass = document.getElementById('matrixClassSelect').value;
      if (selectedClass) pkgClass.value = selectedClass;

      const now = new Date();
      const dateStr = now.toLocaleDateString('vi-VN').replace(/\//g, '.');
      document.getElementById('pkgExamTitle').value = `Đánh giá Chuẩn đầu ra ${subjectName.split(' - ')[0]} - Ca ${dateStr}`;
      document.getElementById('packageExamModal').classList.remove('hidden');
    }

    function closePackageExamModal() {
      document.getElementById('packageExamModal').classList.add('hidden');
    }

    async function submitPackageExam(e) {
      e.preventDefault();
      const title = document.getElementById('pkgExamTitle').value.trim();
      const subjectId = parseInt(document.getElementById('matrixSubjectSelect').value);
      const classVal = document.getElementById('pkgExamClass').value;
      const courseClassId = classVal ? parseInt(classVal) : null;
      const durationMinutes = parseInt(document.getElementById('pkgExamDuration').value) || 30;
      const examMode = document.getElementById('pkgExamMode').value;
      const monitoringPolicy = readMonitoringPolicy(examMode, 'packageMonitoring');
      if (!monitoringPolicy) return;
      const autoVariants = document.getElementById('pkgAutoVariants').checked;
      const isFinalExam = document.getElementById('pkgIsFinalExam')?.checked === true;

      const btn = document.getElementById('btnSubmitPkg');
      btn.disabled = true;
      btn.innerHTML = `${uiIcon('spinner', 'ui-spin')} <span>Đang tạo đề...</span>`;

      try {
        const payload = {
          subjectId,
          courseClassId,
          title,
          durationMinutes,
          examMode,
          ...monitoringPolicy,
          isFinalExam,
          questions: tempGeneratedQuestions
        };

        const res = await fetch("/api/lecturer/create-exam-from-matrix", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!data.success) {
          showFloatingToast('Không tạo được đề thi. Kiểm tra lớp và danh sách câu hỏi.', 'danger');
          return;
        }

        const createdExamId = data.examId;
        let variantsCreated = false;
        if (autoVariants && createdExamId) {
          try {
            const varRes = await fetch(`/api/lecturer/exams/${createdExamId}/generate-variants`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ variantCount: 4 })
            });
            const varData = await varRes.json();
            variantsCreated = varRes.ok && varData.success === true;
          } catch (errVar) {
            variantsCreated = false;
          }
        }

        if (autoVariants && !variantsCreated) {
          showFloatingToast('Đã tạo đề nhưng chưa xác nhận được các mã hoán vị. Kiểm tra đề trước khi mở phòng.', 'danger');
        } else {
          showFloatingToast(variantsCreated ? 'Đã tạo đề và các mã hoán vị.' : 'Đã tạo đề thi. Phòng đang đóng.', 'success');
        }
        closePackageExamModal();
        document.getElementById('aiResultCard').classList.add('hidden');
        await loadExams();
        switchTab('exams');
      } catch (err) {
        showFloatingToast('Chưa xác nhận được việc tạo đề. Kiểm tra danh sách đề trước khi thử lại.', 'danger');
      } finally {
        btn.disabled = false;
        btn.textContent = "Xác nhận tạo đề";
      }
    }

    // =========================================================================
    // STUDIO 3-IN-1 STATE & DIALOG ENGINE
    // =========================================================================
    let editingQuestionIdx = null;
    let studioDraftSubjectId = null;
    let studioScopeVersion = 0;
    let studioBankVersion = 0;

    function initStudioQuestionsIfEmpty() {
      renderGeneratedQuestions(tempGeneratedQuestions);
      updateStudioHeaderStats();
    }

    function updateStudioHeaderStats() {
      const qCountElem = document.getElementById('studioQuestionCount');
      const scoreElem = document.getElementById('studioTotalScore');
      if (!qCountElem || !scoreElem) return;

      const totalCount = tempGeneratedQuestions.length;
      qCountElem.innerText = totalCount;
      scoreElem.innerText = document.getElementById('studioAssessmentCategory').value === 'home' ? 'Đạt / Không đạt' : '10';

      const badge = document.getElementById('studioExamBadge');
      if (badge) {
        const ready = totalCount > 0 && tempGeneratedQuestions.every(q => !studioQuestionIssue(q));
        badge.innerText = ready ? "Câu hỏi đã đầy đủ" : (totalCount ? "Câu hỏi cần bổ sung" : "Chưa có câu hỏi");
        badge.className = ready
          ? "inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800"
          : "inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-100 text-amber-800";
      }
    }

    function toggleStudioMatrixDrawer() {
      const drawer = document.getElementById('studioMatrixDrawer');
      if (!drawer) return;
      const expanded = !drawer.classList.toggle('hidden');
      document.getElementById('btnToggleMatrix')?.setAttribute('aria-expanded', String(expanded));
      if (expanded) return loadMatrixSourceDocuments();
    }

    // Reference documents for AI question generation (none selected = course information only).
    let matrixDocumentVersion=0;
    async function loadMatrixSourceDocuments() {
      const request=++matrixDocumentVersion;
      const box = document.getElementById('matrixDocBox');
      const subjectId = parseInt(document.getElementById('matrixSubjectSelect')?.value);
      if (!box) return;
      const selected = Number(box.dataset.subjectId) === subjectId
        ? new Set([...box.querySelectorAll('.matrix-doc:checked')].map(input=>input.value)) : new Set();
      box.dataset.subjectId = '';
      if (!subjectId) { box.textContent = 'Chọn học phần trước.'; return; }
      box.textContent = 'Đang tải tài liệu...';
      try {
        const res = await fetch(`/api/lecturer/subjects/${subjectId}/documents`);
        if(!res.ok)throw new Error("HTTP "+res.status);
        const docs = await res.json();
        if(request!==matrixDocumentVersion)return;
        if (Number(document.getElementById('matrixSubjectSelect')?.value) !== subjectId) return;
        box.dataset.subjectId = String(subjectId);
        const allDocs = Array.isArray(docs) ? docs : [];
        const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
        box.innerHTML = allDocs.length
          ? allDocs.map(d => {
              const ok = d.extractStatus === 'Extracted' || d.aiReady;
              const warn = ok ? '' : (d.fileExists === false
                ? ' <span class="text-rose-600 font-medium">(Tệp cũ đã mất trên máy chủ — vào Học liệu &amp; Bài giảng bấm Xóa rồi tải lại)</span>'
                : ' <span class="text-amber-700 font-medium">(Không có lớp chữ / PDF ảnh scan)</span>');
              return `<label class="flex flex-wrap items-center gap-1.5 ${ok || d.aiUploadable ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}"><input type="checkbox" class="matrix-doc w-3.5 h-3.5" value="${Number(d.id)}" ${ok || d.aiUploadable ? '' : 'disabled'}> <span>${esc(d.filename)}</span>${warn}</label>`;
            }).join('')
          : '<span class="text-slate-500">Học phần chưa có tài liệu PDF/DOCX (tải lên ở mục Học liệu &amp; Bài giảng).</span>';
        box.querySelectorAll('.matrix-doc:enabled').forEach(input=>{input.checked=selected.has(input.value)});
      } catch (err) {
        if(request!==matrixDocumentVersion)return;
        box.textContent = 'Không tải được tài liệu: ' + err.message;
      }
    }

    async function onStudioSubjectChanged(subId) {
      const subVal = Number(subId);
      if (studioDraftSubjectId && studioDraftSubjectId !== subVal && tempGeneratedQuestions.length) {
        tempGeneratedQuestions = [];
        renderGeneratedQuestions(tempGeneratedQuestions);
      }
      if (studioDraftSubjectId !== subVal) ++studioScopeVersion;
      studioDraftSubjectId = subVal || null;
      const clsSelect = document.getElementById('examClassSelect');
      if (clsSelect) {
        const previous = clsSelect.value;
        const matched = currentClassesList.filter(c => Number(c.subjectId) === subVal);
        clsSelect.replaceChildren(new Option('-- Chọn lớp học phần --', ''),
          ...matched.map(c => new Option(`${c.classCode} — ${c.className}`, String(c.id))));
        clsSelect.value = matched.some(c => String(c.id) === previous)
          ? previous : String(matched[0]?.id || '');
      }
      const mSub = document.getElementById('matrixSubjectSelect');
      if (mSub) mSub.value = subId;
      onStudioClassChanged(clsSelect?.value || '');
      await loadStudioRubricDocuments();
      if (!document.getElementById('studioMatrixDrawer')?.classList.contains('hidden')) await loadMatrixSourceDocuments();
    }

    function onStudioClassChanged(classId) {
      const mClass = document.getElementById('matrixClassSelect');
      if (mClass && mClass.value !== String(classId)) ++studioScopeVersion;
      if (mClass) mClass.value = classId;
      const matrixStatus = document.getElementById('matrixGenerationStatus');
      if (matrixStatus) matrixStatus.textContent = '';
      const invalid = tempGeneratedQuestions.filter(q => q.bankId && q.bankClassId && String(q.bankClassId) !== String(classId));
      if (invalid.length) {
        tempGeneratedQuestions = tempGeneratedQuestions.filter(q => !invalid.includes(q));
        renderGeneratedQuestions(tempGeneratedQuestions);
      }
      document.getElementById('studioBankPicker')?.classList.add('hidden');
      document.getElementById('btnOpenStudioBank')?.setAttribute('aria-expanded', 'false');
    }

    function onAssessmentCategoryChanged(cat) {
      const isHome = cat === 'home';
      document.getElementById('studioHomeFields')?.classList.toggle('hidden', !isHome);
      document.getElementById('studioExamSettings')?.classList.toggle('hidden', isHome);
      const btn = document.getElementById('btnStudioPublish');
      if (btn) {
        btn.innerHTML = `${uiIcon('send')} <span>${isHome ? 'Tạo & giao bài về nhà' : 'Tạo & phát hành bài kiểm tra'}</span>`;
      }
      const deadline = document.getElementById('studioHomeDeadline');
      if (isHome && deadline && !deadline.value) {
        const date = new Date(Date.now() + 7 * 86400000);
        date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
        deadline.value = date.toISOString().slice(0, 16);
      }
    }

    function openStudioCustomQuestionModal(editIdx = null) {
      editingQuestionIdx = editIdx;
      const modal = document.getElementById('customQuestionModal');
      const title = document.getElementById('customModalTitle');

      if (editIdx !== null && tempGeneratedQuestions[editIdx]) {
        title.innerText = `Chỉnh sửa câu hỏi #${editIdx + 1}`;
        const q = tempGeneratedQuestions[editIdx];
        document.getElementById('cqType').value = q.type || 'mcq';
        document.getElementById('cqCloCode').value = q.clo_code || 'CLO2';
        document.getElementById('cqBloomLevel').value = q.bloom_level || 'Vận dụng';
        document.getElementById('cqQuestionText').value = q.question || '';
        onCustomQuestionTypeChanged(q.type || 'mcq');

        if (q.type === 'mcq' || q.type === 'mcq_multi' || q.type === 'true_false') {
          populateCustomOptions(q.options || ['', '', '', ''], q.correct_Option || q.correct_option || '');
          document.getElementById('cqExplanation').value = q.explanation || '';
        } else if (q.type === 'code') {
          document.getElementById('cqCodeLanguage').value = q.programmingLanguage || 'sql';
          document.getElementById('cqStarterCode').value = q.starter_Code || q.starter_code || '';
          populateCustomTestCases(q.test_cases || "");
        } else if (q.type === 'essay') {
          document.getElementById('cqKeyPoints').value = q.rubric || '';
          populateCustomRubrics('');
        }
      } else {
        title.innerText = "Biên soạn câu hỏi mới";
        document.getElementById('cqQuestionText').value = "";
        document.getElementById('cqCloCode').value = 'CLO1';
        document.getElementById('cqBloomLevel').value = 'Vận dụng';
        document.getElementById('cqExplanation').value = '';
        document.getElementById('cqKeyPoints').value = '';
        document.getElementById('cqStarterCode').value = '';
        document.getElementById('cqCodeLanguage').value = 'sql';
        document.getElementById('cqOptionsList').innerHTML = '';
        document.getElementById('cqTestCasesList').innerHTML = '';
        document.getElementById('cqRubricList').innerHTML = '';
        document.getElementById('cqType').value = "mcq";
        onCustomQuestionTypeChanged('mcq');
      }
      if (!modal.open) modal.showModal();
      document.getElementById('cqQuestionText')?.focus();
    }

    function closeCustomQuestionModal() {
      const modal = document.getElementById('customQuestionModal');
      if (modal?.open) modal.close();
      editingQuestionIdx = null;
    }

    function onCustomQuestionTypeChanged(type) {
      const mcqSec = document.getElementById('cqMcqSection');
      const codeSec = document.getElementById('cqCodeSection');
      const essaySec = document.getElementById('cqEssaySection');

      mcqSec.classList.add('hidden');
      codeSec.classList.add('hidden');
      essaySec.classList.add('hidden');

      if (type === 'mcq') {
        mcqSec.classList.remove('hidden');
        if (!document.getElementById('cqOptionsList').children.length) {
          populateCustomOptions(['', '', '', ''], '');
        }
      } else if (type === 'code') {
        codeSec.classList.remove('hidden');
      } else if (type === 'essay') {
        essaySec.classList.remove('hidden');
      }
    }

    function populateCustomOptions(opts, correctLetter = "A") {
      const container = document.getElementById('cqOptionsList');
      container.innerHTML = "";
      opts.forEach((optText, i) => {
        const letter = String.fromCharCode(65 + i);
        const isChecked = correctLetter === letter;
        const div = document.createElement('div');
        div.className = "flex items-center gap-2.5 p-2 bg-white rounded-lg border border-slate-200 text-xs";
        div.innerHTML = `
          <input type="radio" name="cq_correct" value="${letter}" ${isChecked ? 'checked' : ''}>
          <span class="font-bold text-slate-700 w-4">${letter}.</span>
          <input type="text" value="${studioEscape(optText)}" placeholder="Nhập phương án ${letter}" class="flex-1 min-w-0 !min-h-[32px] !py-1">
        `;
        container.appendChild(div);
      });
    }

    function addCqOptionRow() {
      const container = document.getElementById('cqOptionsList');
      const idx = container.children.length;
      const letter = String.fromCharCode(65 + idx);
      const isMulti = document.getElementById('cqType').value === 'mcq_multi';

      const div = document.createElement('div');
      div.className = "flex items-center gap-2.5 p-2 bg-white rounded-lg border border-slate-200 text-xs";
      div.innerHTML = `
        <input type="${isMulti ? 'checkbox' : 'radio'}" name="cq_correct" value="${letter}">
        <span class="font-bold text-slate-700 w-4">${letter}.</span>
        <input type="text" placeholder="Phương án ${letter}" class="flex-1 min-w-0 !min-h-[32px] !py-1">
        <button type="button" onclick="removeCqOptionRow(this)" aria-label="Xóa phương án" class="p-1 text-slate-400 hover:text-rose-600">${uiIcon('close', 'ui-icon-xs')}</button>
      `;
      container.appendChild(div);
    }

    function removeCqOptionRow(btn) {
      const container = document.getElementById('cqOptionsList');
      if (container.children.length <= 2) {
        showFloatingToast('Câu hỏi trắc nghiệm cần ít nhất hai phương án.', 'danger');
        return;
      }
      btn.closest('div').remove();
      Array.from(container.children).forEach((row, i) => {
        const letter = String.fromCharCode(65 + i);
        row.querySelector('span').innerText = `${letter}.`;
        row.querySelector('input[type="radio"], input[type="checkbox"]').value = letter;
      });
    }

    function populateCustomTestCases(tcString) {
      const container = document.getElementById('cqTestCasesList');
      container.innerHTML = "";
      const lines = tcString ? tcString.split('|') : [];
      lines.forEach((line, idx) => {
        const div = document.createElement('div');
        div.className = "flex items-center gap-2 bg-slate-800 p-2 rounded-lg border border-slate-700 text-xs";
        div.innerHTML = `
          <span class="font-mono text-sky-300 font-bold">TC${idx + 1}:</span>
          <input type="text" value="${studioEscape(line.trim())}" class="flex-1 !min-h-[32px] !py-1 !bg-slate-900 !border-slate-700 !text-slate-100 font-mono text-xs">
          <label class="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap">
            <input type="checkbox" ${idx === 0 ? 'checked' : ''}>
            <span>Công khai</span>
          </label>
          <button type="button" onclick="this.closest('div').remove()" aria-label="Xóa test case" class="p-1 text-slate-400 hover:text-rose-400">${uiIcon('close', 'ui-icon-xs')}</button>
        `;
        container.appendChild(div);
      });
    }

    function addCqTestCaseRow() {
      const container = document.getElementById('cqTestCasesList');
      const idx = container.children.length + 1;
      const div = document.createElement('div');
      div.className = "flex items-center gap-2 bg-slate-800 p-2 rounded-lg border border-slate-700 text-xs";
      div.innerHTML = `
        <span class="font-mono text-sky-300 font-bold">TC${idx}:</span>
        <input type="text" placeholder="Input -> Expected Output" class="flex-1 !min-h-[32px] !py-1 !bg-slate-900 !border-slate-700 !text-slate-100 font-mono text-xs">
        <label class="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap">
          <input type="checkbox">
          <span>Công khai</span>
        </label>
        <button type="button" onclick="this.closest('div').remove()" aria-label="Xóa test case" class="p-1 text-slate-400 hover:text-rose-400">${uiIcon('close', 'ui-icon-xs')}</button>
      `;
      container.appendChild(div);
    }

    function populateCustomRubrics(rubricStr) {
      const container = document.getElementById('cqRubricList');
      container.innerHTML = "";
      const lines = rubricStr ? rubricStr.split('\n') : [];
      lines.forEach((line, idx) => {
        const div = document.createElement('div');
        div.className = "flex items-center gap-2 bg-white p-2 rounded-lg border border-slate-200 text-xs";
        div.innerHTML = `
          <span class="font-bold text-slate-700">#${idx + 1}</span>
          <input type="text" value="${studioEscape(line.trim())}" class="flex-1 !min-h-[32px] !py-1">
          <button type="button" onclick="this.closest('div').remove()" aria-label="Xóa tiêu chí" class="p-1 text-slate-400 hover:text-rose-600">${uiIcon('close', 'ui-icon-xs')}</button>
        `;
        container.appendChild(div);
      });
    }

    function addCqRubricRow() {
      const container = document.getElementById('cqRubricList');
      const idx = container.children.length + 1;
      const div = document.createElement('div');
      div.className = "flex items-center gap-2 bg-white p-2 rounded-lg border border-slate-200 text-xs";
      div.innerHTML = `
        <span class="font-bold text-slate-700">#${idx}</span>
        <input type="text" placeholder="Ví dụ: Trình bày đúng định nghĩa và ví dụ (2.0 điểm)" class="flex-1 !min-h-[32px] !py-1">
        <button type="button" onclick="this.closest('div').remove()" aria-label="Xóa tiêu chí" class="p-1 text-slate-400 hover:text-rose-600">${uiIcon('close', 'ui-icon-xs')}</button>
      `;
      container.appendChild(div);
    }

    function insertCqSnippet(kind) {
      const txt = document.getElementById('cqQuestionText');
      if (!txt) return;
      if (kind === 'code') {
        txt.value += "\n```sql\nSELECT * FROM TableName WHERE Condition;\n```\n";
      } else if (kind === 'math') {
        txt.value += " R(A, B, C) -> A -> B ";
      }
      txt.focus();
    }

    async function saveCustomQuestion(addToExam = true, saveToBank = false) {
      const type = document.getElementById('cqType').value;
      const questionText = document.getElementById('cqQuestionText').value.trim();
      const cloCode = document.getElementById('cqCloCode').value;
      const bloomLevel = document.getElementById('cqBloomLevel').value;

      const qObj = {
        type,
        question: questionText,
        clo_code: cloCode,
        bloom_level: bloomLevel,
        difficulty: bloomLevel === 'Nhận biết' ? 'Easy' : (bloomLevel === 'Vận dụng cao' ? 'Hard' : 'Medium')
      };

      if (type === 'mcq') {
        const rows = document.querySelectorAll('#cqOptionsList > div');
        qObj.options = Array.from(rows, r => r.querySelector('input[type="text"]')?.value.trim() || '');
        qObj.correct_Option = document.querySelector('#cqOptionsList input[name="cq_correct"]:checked')?.value || '';
        qObj.correct_option = qObj.correct_Option;
        qObj.explanation = document.getElementById('cqExplanation').value.trim();
      } else if (type === 'code') {
        qObj.programmingLanguage = document.getElementById('cqCodeLanguage').value;
        qObj.starter_Code = document.getElementById('cqStarterCode').value.trim();
        qObj.starter_code = qObj.starter_Code;
        const tcInputs = document.querySelectorAll('#cqTestCasesList input[type="text"]');
        const tcList = Array.from(tcInputs).map(i => i.value.trim()).filter(Boolean);
        qObj.test_cases = tcList.join(' | ');
      } else if (type === 'essay') {
        const criteria = Array.from(document.querySelectorAll('#cqRubricList input[type="text"]'), i => i.value.trim()).filter(Boolean);
        const notes = document.getElementById('cqKeyPoints').value.trim();
        qObj.rubric = [...criteria, notes].filter(Boolean).join('\n');
      }

      try {
        studioValidateQuestion(qObj, editingQuestionIdx === null ? tempGeneratedQuestions.length + 1 : editingQuestionIdx + 1);
      } catch (err) {
        showFloatingToast(err.message, 'danger');
        return;
      }

      if (saveToBank) {
        const subId = parseInt(document.getElementById('examSubjectSelect').value);
        const clsVal = document.getElementById('examClassSelect').value;
        if (!subId || !clsVal) {
          showFloatingToast('Chọn học phần và lớp học phần trước khi lưu vào ngân hàng.', 'danger');
          return;
        }
        try {
          const res = await fetch("/api/lecturer/create-question", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subjectId: subId, courseClassId: Number(clsVal), ...studioQuestionPayload(qObj) })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.success || !data.questionId)
            throw new Error(data.message || `HTTP ${res.status}`);
          qObj.bankId = data.questionId;
          qObj.bankClassId = Number(clsVal);
          if (typeof loadGroupedQuestionBank === 'function') loadGroupedQuestionBank();
          showFloatingToast('Đã lưu câu hỏi vào ngân hàng.', 'success');
        } catch (err) {
          showFloatingToast('Không lưu được câu hỏi. Kiểm tra nội dung và lớp đã chọn.', 'danger');
          return;
        }
      }

      if (addToExam) {
        if (editingQuestionIdx !== null && tempGeneratedQuestions[editingQuestionIdx])
          tempGeneratedQuestions[editingQuestionIdx] = qObj;
        else tempGeneratedQuestions.push(qObj);
        renderGeneratedQuestions(tempGeneratedQuestions);
      }

      closeCustomQuestionModal();
    }

    function previewStudioExam() {
      if (!tempGeneratedQuestions || tempGeneratedQuestions.length === 0) {
        showFloatingToast('Thêm ít nhất một câu hỏi trước khi xem thử.', 'danger');
        return;
      }
      document.getElementById('studioPreviewDialog')?.remove();
      const dialog = document.createElement('dialog');
      dialog.id = 'studioPreviewDialog';
      dialog.className = 'studio-preview-dialog';
      dialog.setAttribute('aria-label', 'Xem trước bài đánh giá');
      const questions = tempGeneratedQuestions.map((q, index) => {
        const options = q.type === 'mcq'
          ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 text-xs">${(q.options || []).map((option, i) =>
              `<div class="border border-slate-200 rounded-lg p-2 bg-slate-50"><b>${String.fromCharCode(65 + i)}.</b> ${studioEscape(option)}</div>`).join('')}</div>`
          : q.type === 'code'
            ? `<pre class="bg-slate-900 text-emerald-300 p-3 rounded-lg mt-2 overflow-x-auto text-xs">${studioEscape(q.starter_Code || q.starter_code || '')}</pre>`
            : '';
        return `<section class="border border-slate-200 rounded-lg p-4 space-y-2"><h4 class="font-bold text-xs uppercase text-ictu">Câu ${index + 1} · ${q.type === 'mcq' ? 'Trắc nghiệm' : q.type === 'code' ? 'Lập trình' : 'Tự luận'}</h4>
          <p class="whitespace-pre-wrap text-sm font-medium text-slate-900">${studioEscape(q.question)}</p>${options}</section>`;
      }).join('');
      dialog.innerHTML = `<div class="bg-white max-w-3xl w-full max-h-[90dvh] overflow-y-auto p-6 space-y-4">
        <div class="flex justify-between items-center gap-3 pb-3 border-b border-slate-200">
          <div>
            <h3 class="font-bold text-base text-slate-900">${studioEscape(document.getElementById('examTitle').value || 'Bản nháp bài đánh giá')}</h3>
            <p class="text-xs text-slate-500 mt-0.5">${tempGeneratedQuestions.length} câu hỏi · Bản xem trước dành cho giảng viên</p>
          </div>
          <button type="button" id="studioClosePreview" class="ui-btn ui-btn-secondary">Đóng</button>
        </div>
        ${questions}</div>`;
      document.body.appendChild(dialog);
      dialog.showModal();
      dialog.querySelector('#studioClosePreview').addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
    }

    async function publishStudioExamNow() {
      if (!tempGeneratedQuestions.length || tempGeneratedQuestions.length > 100) {
        showFloatingToast('Bài đánh giá cần từ 1 đến 100 câu hỏi.', 'danger');
        return;
      }

      const subjectId = Number(document.getElementById('examSubjectSelect').value);
      const courseClassId = Number(document.getElementById('examClassSelect').value);
      const title = document.getElementById('examTitle').value.trim();
      const category = document.getElementById('studioAssessmentCategory').value;
      if (!subjectId || !courseClassId || !title ||
          !currentClassesList.some(c => Number(c.id) === courseClassId && Number(c.subjectId) === subjectId)) {
        showFloatingToast('Chọn học phần, lớp học phần và nhập tiêu đề bài đánh giá.', 'danger');
        return;
      }
      let questionIds = [];
      let newQuestions = [];
      let questionOrder = [];
      try {
        tempGeneratedQuestions.forEach((q, index) => {
          let validated;
          try {
            validated = studioValidateQuestion(q, index + 1);
          } catch (err) {
            err.stagedQuestionIndex = index;
            throw err;
          }
          if (q.bankId) {
            const bankId = Number(q.bankId);
            questionIds.push(bankId);
            questionOrder.push(bankId);
          } else {
            newQuestions.push(validated);
            questionOrder.push(-newQuestions.length);
          }
        });
        if (new Set(questionIds).size !== questionIds.length)
          throw new Error('Có câu hỏi ngân hàng được chọn trùng lặp.');
      } catch (err) {
        showFloatingToast(err.message, 'danger');
        if (Number.isInteger(err.stagedQuestionIndex)) {
          studioSyncQuestionStatus(err.stagedQuestionIndex);
          document.querySelector('.studio-steps')?.children[1].click();
          studioInvalidQuestionField(err.stagedQuestionIndex)?.focus();
        }
        return;
      }

      let url = '/api/lecturer/create-exam';
      let request = { subjectId, courseClassId, title, questionIds, newQuestions, questionOrder };
      if (category === 'home') {
        const deadlineValue = document.getElementById('studioHomeDeadline').value;
        const deadline = new Date(deadlineValue);
        const passThresholdField = document.getElementById('studioHomeThreshold');
        const passThreshold = Number(passThresholdField.value);
        if (!deadlineValue || !Number.isFinite(deadline.getTime()) || deadline.getTime() <= Date.now() ||
            !passThresholdField.value || !Number.isFinite(passThreshold) || passThreshold < 0 || passThreshold > 100) {
          showFloatingToast('Nhập hạn nộp trong tương lai và ngưỡng đạt từ 0 đến 100%.', 'danger');
          return;
        }
        url = `/api/lecturer/classes/${courseClassId}/home-assignments`;
        request = { ...request, format: 'Quiz',
          description: document.getElementById('studioHomeDescription').value.trim(),
          deadlineUtc: deadline.toISOString(), passThreshold };
      } else {
        const durationField = document.getElementById('examDuration');
        const durationMinutes = Number(durationField.value);
        if (!durationField.value || !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 180) {
          showFloatingToast('Thời lượng kiểm tra cần từ 5 đến 180 phút.', 'danger');
          return;
        }
        const examMode = document.getElementById('examExecutionMode').value;
        const monitoringPolicy = readMonitoringPolicy(examMode, 'studioMonitoring');
        if (!monitoringPolicy) {
          document.querySelector('.studio-steps')?.children[0].click();
          return;
        }
        request = { ...request, durationMinutes, examMode,
          ...monitoringPolicy,
          isFinalExam: category === 'final_exam' };
      }

      const btn = document.getElementById('btnStudioPublish');
      const studio = document.getElementById('tab-exam-creator');
      if (studio.inert) return;
      studio.inert = true;
      btn.disabled = true;
      btn.textContent = 'Đang tạo bài đánh giá...';

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.message || `HTTP ${res.status}`);
        finishStudioPublication();
        showFloatingToast(category === 'home' ? 'Đã giao bài tập.' : 'Đã tạo bài kiểm tra.', 'success');
        if (category === 'home') {
          if (typeof loadSchedule === 'function') await loadSchedule();
          switchTab('schedule');
        } else {
          if (typeof loadExams === 'function') await loadExams();
          switchTab('exams');
        }
      } catch (err) {
        showFloatingToast('Không xác nhận được việc tạo bài đánh giá. Kiểm tra danh sách trước khi thử lại.', 'danger');
      } finally {
        studio.inert = false;
        btn.disabled = false;
        onAssessmentCategoryChanged(document.getElementById('studioAssessmentCategory').value);
      }
    }

    function closeStudioBankPicker() {
      document.getElementById('studioBankPicker')?.classList.add('hidden');
      const button = document.getElementById('btnOpenStudioBank');
      button?.setAttribute('aria-expanded', 'false');
      button?.focus();
    }

    async function openStudioBankModal() {
      const subjectId = Number(document.getElementById('examSubjectSelect').value);
      const classId = Number(document.getElementById('examClassSelect').value);
      if (!subjectId || !classId) {
        showFloatingToast('Chọn học phần và lớp học phần trước khi lấy câu hỏi.', 'danger');
        return;
      }
      const picker = document.getElementById('studioBankPicker');
      const list = document.getElementById('studioBankQuestionList');
      picker.classList.remove('hidden');
      document.getElementById('btnOpenStudioBank')?.setAttribute('aria-expanded', 'true');
      picker.focus();
      const requestVersion = ++studioBankVersion;
      const scopeVersion = studioScopeVersion;
      const current = () => requestVersion === studioBankVersion && scopeVersion === studioScopeVersion;
      list.textContent = 'Đang tải câu hỏi ngân hàng...';
      try {
        const response = await fetch(`/api/lecturer/questions?subjectId=${subjectId}`);
        const items = await response.json().catch(() => []);
        if (!response.ok || !Array.isArray(items)) throw new Error(`HTTP ${response.status}`);
        if (!current()) return;
        const approved = items.filter(q => q.isApproved &&
          (q.courseClassId == null || Number(q.courseClassId) === classId));
        if (!approved.length) {
          list.textContent = 'Chưa có câu hỏi đã duyệt trong phạm vi học phần và lớp này.';
          return;
        }
        list.replaceChildren();
        approved.forEach(q => {
          const row = document.createElement('div');
          row.className = 'flex items-center justify-between gap-3 p-3 bg-white border border-slate-200 rounded-lg';
          const details = document.createElement('div');
          details.className = 'min-w-0 flex-1';
          details.innerHTML = `<p class="font-semibold text-slate-900 whitespace-pre-wrap">${studioEscape(q.questionText)}</p><p class="text-slate-500 mt-0.5">${studioEscape(q.type)} · ${studioEscape(q.cloCode || '')}</p>`;
          const button = document.createElement('button');
          button.type = 'button';
          const added = tempGeneratedQuestions.some(staged => Number(staged.bankId) === Number(q.id));
          button.className = added ? 'ui-btn-sm ui-btn-secondary' : 'ui-btn-sm ui-btn-primary';
          button.textContent = added ? 'Đã chọn' : 'Thêm vào đề';
          button.disabled = added;
          button.addEventListener('click', () => {
            if (!current()) return;
            if (tempGeneratedQuestions.some(staged => Number(staged.bankId) === Number(q.id))) return;
            tempGeneratedQuestions.push({
              bankId: q.id, bankClassId: q.courseClassId,
              type: q.type, question: q.questionText,
              options: [q.optionA, q.optionB, q.optionC, q.optionD].map(v => v ?? ''),
              correct_Option: q.correctOption, explanation: q.explanation,
              rubric: q.keyPoints, programmingLanguage: q.programmingLanguage,
              starter_Code: q.starterCode, test_cases: q.testCasesJson,
              difficulty: q.difficulty, clo_code: q.cloCode, bloom_level: q.bloomLevel
            });
            button.textContent = 'Đã chọn';
            button.className = 'ui-btn-sm ui-btn-secondary';
            button.disabled = true;
            renderGeneratedQuestions(tempGeneratedQuestions);
          });
          row.append(details, button);
          list.appendChild(row);
        });
      } catch (err) {
        if (!current()) return;
        list.textContent = 'Không tải được ngân hàng câu hỏi: ' + err.message;
      }
    }
