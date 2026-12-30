// ==============================================================
// 7. QUESTION BANK, MANUAL CREATOR & BATCH IMPORT
// ==============================================================
    function onManualSubjectChanged(subjectId) {
      const select = document.getElementById('manClassSelect');
      if (!select) return;
      const matched = currentClassesList.filter(c => c.subjectId == subjectId);
      select.innerHTML = `<option value="">-- Kho câu hỏi dùng chung toàn môn --</option>` + matched.map(c =>
        `<option value="${c.id}">Gán riêng cho lớp ${c.classCode} (${c.className})</option>`
      ).join("");
    }

    async function handleCreateManualQuestion(e) {
      e.preventDefault();
      const subjectId = parseInt(document.getElementById('manSubjectSelect').value);
      const classVal = document.getElementById('manClassSelect').value;
      const courseClassId = classVal ? parseInt(classVal) : null;
      const type = document.getElementById('manQuestionType').value;
      const questionText = document.getElementById('manQuestionText').value.trim();
      const cloCode = document.getElementById('manCloCode').value;
      const bloomLevel = document.getElementById('manBloomLevel').value;

      const payload = {
        subjectId,
        courseClassId,
        type,
        questionText,
        cloCode,
        bloomLevel,
        difficulty: "Medium"
      };

      if (type === 'mcq') {
        payload.optionA = document.getElementById('manOptA').value.trim();
        payload.optionB = document.getElementById('manOptB').value.trim();
        payload.optionC = document.getElementById('manOptC').value.trim();
        payload.optionD = document.getElementById('manOptD').value.trim();
        payload.correctOption = document.getElementById('manCorrectOption').value;
        payload.explanation = document.getElementById('manExplanation').value.trim();
      } else if (type === 'code') {
        payload.programmingLanguage = document.getElementById('manCodeLanguage').value;
        payload.starterCode = document.getElementById('manStarterCode').value.trim();
        payload.testCasesJson = document.getElementById('manTestCases').value.trim();
        payload.keyPoints = `Yêu cầu code hợp lệ bằng ${payload.programmingLanguage}`;
      } else if (type === 'essay') {
        payload.keyPoints = document.getElementById('manKeyPoints').value.trim();
      }

      try {
        const res = await fetch("/api/lecturer/create-question", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          showFloatingToast('Đã lưu câu hỏi vào ngân hàng.', 'success');
          document.getElementById('manQuestionText').value = "";
          loadGroupedQuestionBank();
        } else {
          showFloatingToast('Không tạo được câu hỏi. Kiểm tra nội dung và đáp án.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Không xác nhận được việc lưu câu hỏi.', 'danger');
      }
    }

    function filterQuestionBank() {
      const text=document.getElementById('bankTextFilter').value.trim().toLocaleLowerCase('vi');
      const type=document.getElementById('bankTypeFilter').value;
      const subject=document.getElementById('bankSubjectFilter').value;
      let count=0;
      document.querySelectorAll('[data-bank-subject]').forEach(group=>{
        let visible=0;
        group.querySelectorAll('[data-bank-type]').forEach(row=>{
          row.hidden=!!subject&&group.dataset.bankSubject!==subject || !!type&&row.dataset.bankType!==type || !row.textContent.toLocaleLowerCase('vi').includes(text);
          if(row.hidden)row.querySelector('.q-checkbox').checked=false;
          if(!row.hidden)visible++;
        });
        group.hidden=(!!subject&&group.dataset.bankSubject!==subject)||((!!text||!!type)&&visible===0);
        count+=visible;
      });
      document.getElementById('bankFilterStatus').textContent=count ? count+' câu hỏi trong bộ lọc' : 'Không có câu hỏi phù hợp.';
      document.getElementById('btnOpenCopyModal').disabled=!document.querySelector('.q-checkbox:checked');
    }
    let bankLoadVersion = 0;
    async function loadGroupedQuestionBank() {
      const version = ++bankLoadVersion;
      const container = document.getElementById('groupedQuestionBankContainer');
      container.setAttribute('aria-busy','true');
      try {
        const res = await fetch("/api/lecturer/question-bank-grouped");
        if (!res.ok) throw new Error('Không tải được ngân hàng câu hỏi.');
        const list = await res.json();
        if(version!==bankLoadVersion)return;
        const pick=document.getElementById('bankSubjectFilter'), previous=pick.value;
        pick.replaceChildren(new Option('Tất cả học phần',''),...list.map(s=>new Option(s.subjectName,s.subjectCode)));
        if([...pick.options].some(o=>o.value===previous))pick.value=previous;

        let totalQuestions = 0;
        container.innerHTML = list.map(subj => {
          const common = subj.commonQuestions || [];
          const classBanks = subj.classBanks || [];
          totalQuestions += common.length;
          classBanks.forEach(cb => totalQuestions += (cb.questions || []).length);
          const subjTotal = common.length + classBanks.reduce((acc, c) => acc + (c.questions?.length || 0), 0);

          return `
            <section data-bank-subject="${studioEscape(subj.subjectCode)}" data-subject-id="${Number(subj.subjectId || subj.id)}" class="bank-subject">
              <div class="bg-white px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <span class="px-2 py-0.5 bg-ictu text-white text-xs font-bold rounded font-mono shrink-0">${studioEscape(subj.subjectCode)}</span>
                  <h4 class="text-sm font-bold text-slate-900">${studioEscape(subj.subjectName)}</h4>
                </div>
                <span class="bank-total-count"><span>Tổng</span><strong>${subjTotal}</strong><span>câu hỏi</span></span>
              </div>

              <div class="p-4 space-y-4">
                <div>
                  <h5 class="text-xs font-bold text-slate-700 uppercase mb-2.5 flex items-center gap-1.5">
                    ${uiIcon('folder', 'text-ictu ui-icon-xs')}
                    <span>Kho câu hỏi dùng chung toàn môn (${common.length})</span>
                  </h5>
                  <div class="space-y-2">
                    ${common.length === 0 ? '<p class="text-xs text-slate-400">Chưa có câu hỏi dùng chung.</p>' : common.map(q => renderQuestionCard(q)).join("")}
                  </div>
                </div>

                ${classBanks.map(cb => `
                  <div class="pt-3.5 border-t border-slate-200">
                    <h5 class="text-xs font-bold text-slate-700 uppercase mb-2.5 flex items-center gap-1.5">
                      ${uiIcon('users', 'text-slate-500 ui-icon-xs')}
                      <span>Lớp ${studioEscape(cb.classCode)} — ${studioEscape(cb.className)} (${cb.questions?.length || 0})</span>
                    </h5>
                    <div class="space-y-2">
                      ${cb.questions?.length === 0 ? '<p class="text-xs text-slate-400">Chưa có câu hỏi gán riêng cho lớp này.</p>' : cb.questions.map(q => renderQuestionCard(q)).join("")}
                    </div>
                  </div>
                `).join("")}
              </div>
            </section>
          `;
        }).join("");

        if (!list.length) container.textContent = 'Chưa có ngân hàng câu hỏi trong phạm vi phụ trách.';
        document.getElementById('statQuestions').innerText = totalQuestions;
        filterQuestionBank();
      } catch (err) {
        if(version!==bankLoadVersion)return;
        container.textContent = 'Không tải được ngân hàng câu hỏi. Hãy chọn Làm mới để thử lại.';
        document.getElementById('bankFilterStatus').textContent = 'Chưa tải được dữ liệu.';
        console.error('Load grouped bank error:', err);
      } finally {
        if(version===bankLoadVersion)container.setAttribute('aria-busy','false');
      }
    }

    function renderQuestionCard(q) {
      let typeBadge = `<span class="px-2 py-0.5 bg-blue-50 text-ictu border border-blue-200 rounded font-semibold text-[11px]">Trắc nghiệm</span>`;
      if (q.type === 'code') {
        typeBadge = `<span class="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded font-semibold text-[11px]">${uiIcon('code', 'ui-icon-xs')} Code ${studioEscape(q.programmingLanguage?.toUpperCase())}</span>`;
      } else if (q.type === 'essay') {
        typeBadge = `<span class="px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded font-semibold text-[11px]">Tự luận</span>`;
      }

      return `
        <div data-bank-type="${studioEscape(q.type)}" class="bank-question flex items-start gap-3 text-xs">
          <label class="bank-select-target" for="bank-select-${Number(q.id)}">
            <input id="bank-select-${Number(q.id)}" type="checkbox" class="q-checkbox" aria-label="Chọn câu ${Number(q.id)} để sao chép" value="${Number(q.id)}">
          </label>
          <details class="bank-disclosure"><summary class="bank-row-summary">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-mono font-bold text-slate-400">#${Number(q.id)}</span>
              ${typeBadge}
              <span class="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-semibold">${studioEscape(q.cloCode)}</span>
              <span class="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[11px]">${studioEscape(q.bloomLevel)}</span>
            </div>
            <p class="bank-question-title">${studioEscape(q.questionText)}</p>
 <span class="bank-disclosure-label"><span class="bank-disclosure-text">${q.type === 'mcq' ? 'Xem đáp án' : q.type === 'essay' ? 'Xem barem' : 'Xem mã'}</span><span class="bank-collapse-text">Thu gọn</span><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg></span></summary>
            ${q.type === 'mcq' ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600 pt-1">
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>A.</b> ${studioEscape(q.optionA)}</div>
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>B.</b> ${studioEscape(q.optionB)}</div>
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>C.</b> ${studioEscape(q.optionC)}</div>
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>D.</b> ${studioEscape(q.optionD)}</div>
              </div>
            ` : ''}
            ${q.type === 'mcq' || q.type === 'essay' ? `
              <div class="bank-answer">

                <p class="whitespace-pre-wrap break-words text-slate-700 mt-1 p-2 rounded bg-slate-50 border border-slate-200 font-medium">${studioEscape(q.type === 'mcq'
                  ? q.correctOption || 'Chưa chọn đáp án' : q.keyPoints || 'Chưa có barem')}</p>
              </div>
            ` : ''}
            ${q.type === 'code' ? `
              <pre class="bg-slate-900 text-emerald-300 p-2.5 rounded-lg text-[11px] overflow-x-auto mt-1">${studioEscape(q.starterCode || '')}</pre>
              <p>${studioEscape(q.keyPoints || 'Chưa có barem')}</p>
            ` : ''}
          </details>
        </div>
      `;
    }

    function openCopyToClassModal() {
      const checkedBoxes = Array.from(document.querySelectorAll('.q-checkbox:checked')).filter(box=>!box.closest('[data-bank-type]').hidden);
      if (checkedBoxes.length === 0) {
        showFloatingToast('Chọn ít nhất một câu hỏi để sao chép.', 'danger');
        return;
      }
      const select = document.getElementById('copyTargetClassSelect');
      const ids=new Set(checkedBoxes.map(box=>box.closest('[data-bank-subject]').dataset.bankSubject));
      if(ids.size!==1){showFloatingToast('Chọn câu hỏi trong cùng một học phần.','danger');return;}
      const subjectCode=[...ids][0];
      select.innerHTML = currentClassesList.filter(c=>String(c.subjectId)===checkedBoxes[0].closest('[data-bank-subject]').dataset.subjectId).map(c =>
        `<option value="${c.id}">${c.classCode} — ${c.className}</option>`
      ).join("");
      document.getElementById('copyToClassModal').classList.remove('hidden');
    }

    function closeCopyToClassModal() {
      document.getElementById('copyToClassModal').classList.add('hidden');
    }

    let bankCopyPending=false;
    async function executeCopyQuestions() {
      if(bankCopyPending)return;
      const checkedBoxes = Array.from(document.querySelectorAll('.q-checkbox:checked')).filter(box=>!box.closest('[data-bank-type]').hidden);
      const qIds = checkedBoxes.map(b => parseInt(b.value));
      const targetClassId = parseInt(document.getElementById('copyTargetClassSelect').value);

      if(!qIds.length||!currentClassesList.some(c=>Number(c.id)===targetClassId))return;
      bankCopyPending=true;
      try {
        const res = await fetch("/api/lecturer/copy-questions-to-class", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetCourseClassId: targetClassId, questionIds: qIds })
        });
        const data = await res.json();
        if (res.ok && data.success) {
          showFloatingToast('Đã sao chép câu hỏi vào lớp.', 'success');
          closeCopyToClassModal();
          loadGroupedQuestionBank();
        } else {
          showFloatingToast('Không sao chép được câu hỏi. Kiểm tra lớp đã chọn.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Không xác nhận được việc sao chép câu hỏi.', 'danger');
      } finally {bankCopyPending=false;}
    }

    function openImportQuestionsModal() {
      document.getElementById('modal-import-questions').classList.remove('hidden');
      const subject=document.getElementById('importSubjectSelect');
      subject.replaceChildren(...Array.from(document.getElementById('examSubjectSelect').options).filter(o=>o.value).map(o=>new Option(o.text,o.value)));
      subject.onchange=populateImportClassSelect;
      populateImportClassSelect();
    }

    function closeImportQuestionsModal() {
      document.getElementById('modal-import-questions').classList.add('hidden');
    }

    function populateImportClassSelect() {
      const sel = document.getElementById('importClassSelect');
      sel.innerHTML = `<option value="">-- Kho dùng chung toàn học phần --</option>` +
        currentClassesList.filter(c=>String(c.subjectId)===document.getElementById('importSubjectSelect').value).map(c => `<option value="${c.id}">${studioEscape(c.classCode)} — ${studioEscape(c.className)}</option>`).join("");
    }

    async function handleBatchImport(e) {
      e.preventDefault();
      const subjectId = parseInt(document.getElementById('importSubjectSelect').value);
      const classIdVal = document.getElementById('importClassSelect').value;
      const classId = classIdVal ? parseInt(classIdVal) : null;
      const rawText = document.getElementById('importRawText').value.trim();
      const btn = document.getElementById('btnSubmitImport');

      if (!rawText) return showFloatingToast('Nhập nội dung câu hỏi.', 'danger');

      if(btn.disabled)return;
      btn.disabled = true;
      btn.innerHTML = `${uiIcon('spinner', 'ui-spin')} <span>Đang phân tích...</span>`;

      try {
        const res = await fetch("/api/lecturer/import-questions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subjectId, courseClassId: classId, rawText })
        });
        const data = await res.json();
        if (data.success) {
          showFloatingToast('Đã nhập câu hỏi.', 'success');
          document.getElementById('importRawText').value = "";
          closeImportQuestionsModal();
          loadGroupedQuestionBank();
        } else {
          showFloatingToast('Không nhập được đề. Kiểm tra định dạng câu hỏi.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Không xác nhận được việc nhập đề.', 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = `${uiIcon('upload')} <span>Phân tích &amp; Lưu vào ngân hàng</span>`;
      }
    }

document.getElementById('groupedQuestionBankContainer')?.addEventListener('change',()=>{
  document.getElementById('btnOpenCopyModal').disabled=!document.querySelector('.q-checkbox:checked');
});
