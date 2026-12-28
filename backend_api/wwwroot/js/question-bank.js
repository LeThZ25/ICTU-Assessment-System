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

    async function loadGroupedQuestionBank() {
      const container = document.getElementById('groupedQuestionBankContainer');
      try {
        const res = await fetch("/api/lecturer/question-bank-grouped");
        if (!res.ok) throw new Error('Không tải được ngân hàng câu hỏi.');
        const list = await res.json();

        let totalQuestions = 0;
        container.innerHTML = list.map(subj => {
          const common = subj.commonQuestions || [];
          const classBanks = subj.classBanks || [];
          totalQuestions += common.length;
          classBanks.forEach(cb => totalQuestions += (cb.questions || []).length);
          const subjTotal = common.length + classBanks.reduce((acc, c) => acc + (c.questions?.length || 0), 0);

          return `
            <div class="border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
              <div class="bg-white px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 min-w-0">
                  <span class="px-2 py-0.5 bg-ictu text-white text-xs font-bold rounded font-mono shrink-0">${studioEscape(subj.subjectCode)}</span>
                  <h4 class="text-sm font-bold text-slate-900 truncate">${studioEscape(subj.subjectName)}</h4>
                </div>
                <span class="px-2.5 py-0.5 bg-blue-50 text-ictu border border-blue-200 rounded text-xs font-semibold whitespace-nowrap tabular-nums">
                  Tổng: ${subjTotal} câu hỏi
                </span>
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
            </div>
          `;
        }).join("");

        if (!list.length) container.textContent = 'Chưa có ngân hàng câu hỏi trong phạm vi phụ trách.';
        document.getElementById('statQuestions').innerText = totalQuestions;
      } catch (err) {
        container.textContent = 'Không tải được ngân hàng câu hỏi. Hãy chọn Làm mới để thử lại.';
        console.error('Load grouped bank error:', err);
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
        <div class="p-3.5 bg-white border border-slate-200 rounded-lg hover:border-slate-300 transition flex items-start gap-3 text-xs">
          <input type="checkbox" class="q-checkbox mt-0.5" aria-label="Chọn câu ${Number(q.id)} để sao chép" value="${Number(q.id)}">
          <div class="flex-1 min-w-0 space-y-1.5">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="font-mono font-bold text-slate-400">#${Number(q.id)}</span>
              ${typeBadge}
              <span class="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-semibold">${studioEscape(q.cloCode)}</span>
              <span class="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[11px]">${studioEscape(q.bloomLevel)}</span>
            </div>
            <p class="font-semibold text-slate-900 leading-relaxed">${studioEscape(q.questionText)}</p>
            ${q.type === 'mcq' ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600 pt-1">
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>A.</b> ${studioEscape(q.optionA)}</div>
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>B.</b> ${studioEscape(q.optionB)}</div>
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>C.</b> ${studioEscape(q.optionC)}</div>
                <div class="p-1.5 rounded bg-slate-50 border border-slate-100"><b>D.</b> ${studioEscape(q.optionD)}</div>
              </div>
            ` : ''}
            ${q.type === 'mcq' || q.type === 'essay' ? `
              <details class="pt-1">
                <summary class="cursor-pointer font-semibold text-ictu select-none">${q.type === 'mcq' ? 'Xem đáp án đúng' : 'Xem barem chấm điểm'}</summary>
                <p class="whitespace-pre-wrap break-words text-slate-700 mt-1 p-2 rounded bg-slate-50 border border-slate-200 font-medium">${studioEscape(q.type === 'mcq'
                  ? q.correctOption || 'Chưa chọn đáp án' : q.keyPoints || 'Chưa có barem')}</p>
              </details>
            ` : ''}
            ${q.type === 'code' && q.starterCode ? `
              <pre class="bg-slate-900 text-emerald-300 p-2.5 rounded-lg text-[11px] overflow-x-auto mt-1">${studioEscape(q.starterCode)}</pre>
            ` : ''}
          </div>
        </div>
      `;
    }

    function openCopyToClassModal() {
      const checkedBoxes = Array.from(document.querySelectorAll('.q-checkbox:checked'));
      if (checkedBoxes.length === 0) {
        showFloatingToast('Chọn ít nhất một câu hỏi để sao chép.', 'danger');
        return;
      }
      const select = document.getElementById('copyTargetClassSelect');
      select.innerHTML = currentClassesList.map(c =>
        `<option value="${c.id}">${c.classCode} — ${c.className}</option>`
      ).join("");
      document.getElementById('copyToClassModal').classList.remove('hidden');
    }

    function closeCopyToClassModal() {
      document.getElementById('copyToClassModal').classList.add('hidden');
    }

    async function executeCopyQuestions() {
      const checkedBoxes = Array.from(document.querySelectorAll('.q-checkbox:checked'));
      const qIds = checkedBoxes.map(b => parseInt(b.value));
      const targetClassId = parseInt(document.getElementById('copyTargetClassSelect').value);

      try {
        const res = await fetch("/api/lecturer/copy-questions-to-class", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetCourseClassId: targetClassId, questionIds: qIds })
        });
        const data = await res.json();
        if (data.success) {
          showFloatingToast('Đã sao chép câu hỏi vào lớp.', 'success');
          closeCopyToClassModal();
          loadGroupedQuestionBank();
        } else {
          showFloatingToast('Không sao chép được câu hỏi. Kiểm tra lớp đã chọn.', 'danger');
        }
      } catch (err) {
        showFloatingToast('Không xác nhận được việc sao chép câu hỏi.', 'danger');
      }
    }

    function openImportQuestionsModal() {
      document.getElementById('modal-import-questions').classList.remove('hidden');
      populateImportClassSelect();
    }

    function closeImportQuestionsModal() {
      document.getElementById('modal-import-questions').classList.add('hidden');
    }

    function populateImportClassSelect() {
      const sel = document.getElementById('importClassSelect');
      sel.innerHTML = `<option value="">-- Kho dùng chung toàn học phần --</option>` +
        currentClassesList.map(c => `<option value="${c.id}">${c.classCode} — ${c.className}</option>`).join("");
    }

    async function handleBatchImport(e) {
      e.preventDefault();
      const subjectId = parseInt(document.getElementById('importSubjectSelect').value);
      const classIdVal = document.getElementById('importClassSelect').value;
      const classId = classIdVal ? parseInt(classIdVal) : null;
      const rawText = document.getElementById('importRawText').value.trim();
      const btn = document.getElementById('btnSubmitImport');

      if (!rawText) return showFloatingToast('Nhập nội dung câu hỏi.', 'danger');

      btn.disabled = true;
      btn.innerHTML = `${uiIcon('spinner', 'ui-spin')} <span>Đang phân tích...</span>`;

      try {
        const res = await fetch("/api/lecturer/import-questions-batch", {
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
