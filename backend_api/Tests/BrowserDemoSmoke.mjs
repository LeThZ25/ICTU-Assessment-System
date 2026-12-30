// Verify actual UI login buttons against a disposable Development server.
// AuthenticatedDemoSmoke.ps1 supplies the disposable access code on stdin.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const baseUrl = process.argv[2];
const chromeExecutable = process.argv[3];
const regularExamOtp = process.argv[4] === '-' ? readFileSync(0, 'utf8').trim() : process.argv[4];
const fixture = JSON.parse(readFileSync(new URL('./Fixtures/demo-v2.json', import.meta.url), 'utf8'));
if (fixture.schemaVersion !== 1 || fixture.id !== 'LCMS-DEMO-2026-11-v2') {
  throw new Error(`Unsupported demo fixture version: ${fixture.id} / ${fixture.schemaVersion}`);
}
const examTitles = Object.fromEntries(fixture.exams.map(exam => [exam.key, exam.title]));
const gradingTitle = fixture.homeAssignments.grading.title;
const mixedTitle = fixture.homeAssignments.mixed.title;
if (!baseUrl || !chromeExecutable || !/^\d{6}$/.test(regularExamOtp ?? '')) {
  throw new Error('Local base URL, Chrome path, and a six-digit exam OTP are required.');
}

let passedChecks = 0;
function recordPass(description) {
  passedChecks += 1;
  console.log(`PASS: ${description}`);
}

const profile = mkdtempSync(join(tmpdir(), 'ictu-browser-demo-'));
const chrome = spawn(chromeExecutable, [
  '--headless=new', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-gpu',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
  '--remote-allow-origins=*', `--user-data-dir=${profile}`, 'about:blank'
], { stdio: 'ignore', windowsHide: true });

let socket;
const pending = new Map();
let nextId = 0;

async function waitUntil(check, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

function command(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const response = await command('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true
  });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text);
  return response.result.value;
}

async function navigate(path, readyExpression) {
  await command('Page.navigate', { url: new URL(path, baseUrl).href });
  await waitUntil(() => evaluate(readyExpression), `browser page ${path}`);
}

try {
  const activePortFile = join(profile, 'DevToolsActivePort');
  await waitUntil(() => {
    if (chrome.exitCode !== null) throw new Error(`Chrome exited: ${chrome.exitCode}`);
    return existsSync(activePortFile);
  }, 'Chrome debugging port');

  const port = Number(readFileSync(activePortFile, 'utf8').split(/\r?\n/)[0]);
  const tabResponse = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  if (!tabResponse.ok) throw new Error(`Chrome tab creation returned ${tabResponse.status}`);
  const tab = await tabResponse.json();
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let observeHomeworkAlerts = false, rejectedEmpty = false, rejectedSubmission = false;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (observeHomeworkAlerts && message.method === 'Page.javascriptDialogOpening' && message.params.type === 'alert') {
      rejectedEmpty ||= message.params.message.includes('Trả lời đầy đủ');
      rejectedSubmission ||= message.params.message.startsWith('Không nộp được bài');
      void command('Page.handleJavaScriptDialog', {accept:true});
    }
    if (!message.id) return;
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    if (message.error) task.reject(new Error(message.error.message));
    else task.resolve(message.result);
  });

  await command('Page.enable');
  await command('Network.enable');
  await command('Network.setBlockedURLs', { urls: ['https://*'] });
  await command('Runtime.enable');
  await navigate('/index.html', `document.readyState === 'complete' && typeof loginAsLecturer === 'function'`);
  if (!await evaluate(`!document.getElementById('loginGateOverlay').classList.contains('hidden')`)) {
    throw new Error('Lecturer login screen did not appear.');
  }
  const demoReady = `document.querySelectorAll('#gateDemoAccounts button').length === 3 && !document.getElementById('gateDemoSection').hidden`;
  const lecturerReady = `document.getElementById('loginGateOverlay')?.classList.contains('hidden') && document.getElementById('sidebarUserEmail')?.textContent.trim() === ${JSON.stringify(fixture.accounts.lecturer)}`;
  await waitUntil(() => evaluate(demoReady), 'lecturer demo accounts from server');
  const offlineMessage = await evaluate(`(async () => {
    const originalFetch = window.fetch;
    window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    try {
      await loginAsLecturer(${JSON.stringify(fixture.accounts.lecturer)});
      return document.getElementById('loginGateErrorMsg').textContent.includes('Không kết nối được máy chủ') &&
        !document.getElementById('gateRetry').hidden && loadSavedLecturers().length === 0;
    } finally {
      window.fetch = originalFetch;
    }
  })()`);
  if (!offlineMessage) throw new Error('Lecturer sign-in did not explain a network failure or saved a rejected sign-in.');
  recordPass('Lecturer sign-in explains network failure and does not save an unverified account');
  await evaluate(`document.querySelector('#gateDemoSection summary').click(); document.querySelector('#gateDemoAccounts button').click()`);
  try {
    await waitUntil(() => evaluate(lecturerReady), 'lecturer browser login');
  } catch (error) {
    const state = await evaluate(`({
      hasError: !!document.getElementById('loginGateError')?.innerText,
      gateHidden: document.getElementById('loginGateOverlay')?.classList.contains('hidden'),
      hasIdentity: !!document.getElementById('sidebarUserEmail')?.textContent,
      origin: location.origin
    })`);
    throw new Error(`${error.message}. UI state: ${JSON.stringify(state)}`);
  }
  recordPass('Lecturer signs in through the actual browser login button');

  const lecturerNavigation = await evaluate(`(() => {
    switchTab('settings');
    switchSettingsSubTab('appearance');
    const appearance = document.getElementById('setTabBtnAppearance');
    const account = document.getElementById('setTabBtnAccount');
    const navButton = document.querySelector('#sidebarNav .side-nav-btn[onclick*="question-bank"]');
    const badge = document.getElementById('cheatBadge');
    if (appearance.getAttribute('aria-pressed') !== 'true' ||
        account.getAttribute('aria-pressed') !== 'false' ||
        !document.getElementById('setSubTabAccount').classList.contains('hidden') ||
        document.getElementById('setSubTabAppearance').classList.contains('hidden')) return false;

    toggleCompactSidebar(true);
    if (!navButton.getAttribute('aria-label')?.includes('Ngân Hàng Câu Hỏi') ||
        navButton.querySelector('span').classList.contains('hidden') !== matchMedia('(min-width:1024px)').matches ||
        !document.getElementById('mainSidebar').classList.contains('w-20')) return false;

    const previousSettings = sessionStorage.getItem(settingsStorageKey());
    sessionStorage.setItem(settingsStorageKey(), JSON.stringify({ sidebarCompact: true, showSeconds: false }));
    toggleCompactSidebar(false);
    toggleShowSeconds(true);
    loadSystemSettings();
    const restored = document.getElementById('settingSidebarCompact').checked &&
      document.getElementById('mainSidebar').classList.contains('w-20') &&
      !document.getElementById('settingShowSeconds').checked && !isShowingSeconds;

    if (previousSettings === null) sessionStorage.removeItem(settingsStorageKey());
    else sessionStorage.setItem(settingsStorageKey(), previousSettings);
    toggleCompactSidebar(false);
    toggleShowSeconds(true);
    switchSettingsSubTab('account');
    switchTab('dashboard');
    return restored && badge.classList.contains('hidden') &&
      !navButton.hasAttribute('aria-label') &&
      !navButton.querySelector('span').classList.contains('hidden');
  })()`);
  if (!lecturerNavigation) throw new Error('Lecturer settings tabs, compact menu or saved display preferences are inconsistent.');
  recordPass('Lecturer settings show active state and compact navigation preserves labels and badges');

  await command('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: false
  });
  const mobileNavigation = await evaluate(`(async () => {
    const trigger = document.getElementById('sidebarOpen');
    trigger.click();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const state = {
      mobile: window.matchMedia('(max-width: 1023px)').matches,
      expandedOnOpen: trigger.getAttribute('aria-expanded'),
      sidebarRole: document.getElementById('mainSidebar').getAttribute('role'),
      focusOnOpen: document.activeElement?.id,
      activeTag: document.activeElement?.tagName,
      sidebarVisibility: getComputedStyle(document.getElementById('mainSidebar')).visibility,
      closeVisibility: getComputedStyle(document.getElementById('sidebarClose')).visibility,
      closeDisplay: getComputedStyle(document.getElementById('sidebarClose')).display,
      sidebarInert: document.getElementById('mainSidebar').inert,
      closeRects: document.getElementById('sidebarClose').getClientRects().length
    };
    closeLecturerNavigation();
    return {
      ...state,
      expandedOnClose: trigger.getAttribute('aria-expanded'),
      focusOnClose: document.activeElement?.id,
      workspaceInert: document.querySelector('.portal-workspace').inert
    };
  })()`);
  await command('Emulation.clearDeviceMetricsOverride');
  if (!mobileNavigation.mobile || mobileNavigation.expandedOnOpen !== 'true' ||
      mobileNavigation.sidebarRole !== 'dialog' || mobileNavigation.focusOnOpen !== 'sidebarClose' ||
      mobileNavigation.expandedOnClose !== 'false' || mobileNavigation.focusOnClose !== 'sidebarOpen' ||
      mobileNavigation.workspaceInert) {
    throw new Error(`Mobile lecturer navigation did not expose its dialog or restore focus: ${JSON.stringify(mobileNavigation)}`);
  }
  recordPass('Mobile lecturer navigation opens, closes and restores keyboard focus');

  for (const width of [390, 1440]) {
    await command('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    const sections = await evaluate(`(() => {
      const tabs = ['dashboard', 'schedule', 'classes', 'exam-creator', 'question-bank', 'exams',
        'monitoring', 'documents', 'reports', 'settings', 'help'];
      return tabs.filter(tab => {
        if (${width} < 1024) document.getElementById('sidebarOpen').click();
        const button = document.querySelector("#sidebarNav button[onclick=\\\"switchTab('" + tab + "')\\\"]");
        button?.click();
        const section = document.getElementById('tab-' + tab);
        return button?.getAttribute('aria-current') !== 'page' || !section?.getClientRects().length ||
          document.querySelectorAll('main .tab-content:not(.hidden)').length !== 1;
      });
    })()`);
    if (sections.length) throw new Error(`Inactive lecturer sections at ${width}px: ${sections.join(', ')}`);
    recordPass(`All 11 lecturer sections open from navigation at ${width}px`);
  }
  await command('Emulation.clearDeviceMetricsOverride');

  await evaluate(`switchTab('question-bank')`);
  await waitUntil(() => evaluate(`document.querySelector('#groupedQuestionBankContainer details summary') !== null`), 'question bank previews');
  const bankPreview = await evaluate(`(() => {
    const previews = [...document.querySelectorAll('#groupedQuestionBankContainer details')];
    const mcq = previews.find(item => item.querySelector('summary').textContent.includes('đáp án'));
    const essay = previews.find(item => item.querySelector('summary').textContent.includes('barem'));
    mcq?.querySelector('summary').click();
    essay?.querySelector('summary').click();
    return mcq?.open && /^[A-D]$/.test(mcq.querySelector('.bank-answer p').textContent.trim()) &&
      essay?.open && essay.querySelector('.bank-answer p').textContent.trim().length > 20;
  })()`);
  if (!bankPreview) throw new Error('Question bank did not expose the answer key and essay rubric.');
  recordPass('Question bank previews the correct answer and essay rubric');

  const downloads = process.env.ICTU_CSV_DOWNLOADS || profile;
  await command('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await evaluate(`(async () => {
    await loadExams();
    openExamReport(allLoadedExams.find(e => e.title === 'H01 CSV fixture').id);
  })()`);
  await waitUntil(() => evaluate(`document.querySelector('#cloAchievementGrid').textContent.includes('100%')`), 'CLO report rate');
  for (const prefix of ['BangDiem', 'BaoCao_CLO']) {
    const action = prefix === 'BangDiem' ? 'exportExcelScores' : 'exportCloReport';
    await evaluate(`document.querySelector('button[data-requires-report][onclick^="${action}"]').click()`);
    const downloaded = () => readdirSync(downloads).find(name => name.startsWith(prefix) && name.endsWith('.csv'));
    await waitUntil(() => downloaded() && readFileSync(join(downloads, downloaded())).length > 0, prefix + ' download');
    const csv = readFileSync(join(downloads, downloaded()), 'utf8');
    if (!csv.includes(prefix === 'BangDiem' ? '8.5' : '100%')) throw new Error('Invalid CSV download ' + prefix + ', length=' + csv.length + ', fixture=' + csv.includes('H01 CSV fixture'));
    recordPass(prefix + ' CSV download via report button');
  }

  const lecturerEditor = await evaluate(`(() => {
    switchTab('exam-creator');
    document.querySelector('.studio-steps')?.children[1].click();
    document.querySelector('button[onclick="openStudioCustomQuestionModal()"]')?.click();
    const dialog = document.getElementById('customQuestionModal');
    if (!dialog.open || document.activeElement?.id !== 'cqQuestionText' ||
        dialog.querySelectorAll('#cqOptionsList input[type="text"]').length < 4) {
      throw new Error('Custom MCQ editor failed to open with four editable options');
    }
    closeCustomQuestionModal();
    return !dialog.open;
  })()`);
  if (!lecturerEditor) throw new Error('Custom question editor did not close.');
  recordPass('Lecturer question editor opens accessibly with MCQ options and closes');

  const matrixDrawer = await evaluate(`(() => {
    const button = document.getElementById('btnToggleMatrix');
    button.click();
    if (button.getAttribute('aria-expanded') !== 'true' ||
        document.getElementById('studioMatrixDrawer').classList.contains('hidden')) return false;
    button.click();
    return button.getAttribute('aria-expanded') === 'false' &&
      document.getElementById('studioMatrixDrawer').classList.contains('hidden');
  })()`);
  if (!matrixDrawer) throw new Error('AI CLO matrix toggle and accessibility state diverged.');
  recordPass('AI CLO matrix drawer opens and closes with matching accessibility state');

  await waitUntil(() => evaluate(`Number(document.getElementById('examSubjectSelect').value) > 0`), 'Studio subject options');
  await evaluate("document.querySelector('.studio-steps')?.children[1].click(); document.getElementById('btnToggleMatrix').focus()");
  for (const expanded of [true, false]) {
    for (const type of ['keyDown', 'keyUp']) {
      await command('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '' });
    }
    const correct = await evaluate(`document.getElementById('btnToggleMatrix').getAttribute('aria-expanded') === '${expanded}' &&
      !!document.getElementById('studioMatrixDrawer').getClientRects().length === ${expanded}`);
    if (!correct) {
      const state = await evaluate(`[document.activeElement.id, document.getElementById('btnToggleMatrix').getAttribute('aria-expanded'),
        getComputedStyle(document.getElementById('studioMatrixDrawer')).display]`);
      throw new Error('Keyboard matrix visibility diverged from ARIA ' + expanded + ' ' + state);
    }
  }
  recordPass('CLO matrix keyboard open and close match visibility');

  let matrixError;
  try {
    const generatedByMatrix = await evaluate(`(async () => {
      const subject = document.getElementById('examSubjectSelect');
      subject.value = '1';
      await onStudioSubjectChanged(subject.value);
      document.getElementById('btnToggleMatrix').click();
      document.getElementById('matrixNumMcq').value = '2';
      document.getElementById('matrixNumEssay').value = '1';
      document.getElementById('matrixNumCode').value = '0';
      await handleGenerateQuestions({ preventDefault() {} });
      const status = document.getElementById('matrixGenerationStatus');
      const questions = tempGeneratedQuestions.slice();
      tempGeneratedQuestions = [];
      renderGeneratedQuestions(tempGeneratedQuestions);
      document.getElementById('btnToggleMatrix').click();
      return status.getAttribute('role') === 'status' && status.textContent.includes('3 câu') &&
        questions.filter(q => q.type === 'mcq' && q.options.every(Boolean) && 'ABCD'.includes(q.correct_Option)).length === 2 &&
        questions.filter(q => q.type === 'essay' && q.rubric).length === 1 && questions.every(q => q.source);
    })()`);
    if (!generatedByMatrix) throw new Error('Matrix API did not return and announce usable question drafts.');
    recordPass('CLO matrix stages API questions with A–D, essay guidance and a provenance label');
  } catch (error) { matrixError = error; }
  const bankPicker = await evaluate(`(() => {
    const picker = document.getElementById('studioBankPicker');
    const button = document.getElementById('btnOpenStudioBank');
    picker.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    closeStudioBankPicker();
    return picker.classList.contains('hidden') &&
      button.getAttribute('aria-expanded') === 'false' && document.activeElement === button;
  })()`);
  if (!bankPicker) throw new Error('Question bank picker failed to close or restore keyboard focus.');
  recordPass('Question bank picker closes and restores focus to its trigger');

  const generatedQuestionEditor = await evaluate(`(() => {
    tempGeneratedQuestions = [
      studioNormalizeGeneratedQuestion({ type: 'mcq', question: 'Incomplete AI choices', options: ['First', 'Second'] }),
      studioNormalizeGeneratedQuestion({ type: 'mcq', question: 'Complete API choices',
        option_A: 'One', option_B: 'Two', option_C: 'Three', option_D: 'Four', correct_Option: 'c' }),
      studioNormalizeGeneratedQuestion({ type: 'essay', question: 'Essay from API',
        key_Points: '1. Define the concept (2 points)\\n2. Give examples (3 points)' }),
      studioNormalizeGeneratedQuestion({ type: 'essay', question: 'Essay without guidance' })
    ];
    renderGeneratedQuestions(tempGeneratedQuestions);
    const cards = document.querySelectorAll('#generatedQuestionsList [data-staged-index]');
    if (cards.length !== 4 || cards[0].querySelectorAll('input[type="radio"]').length !== 4 ||
        cards[0].querySelectorAll('input[id^="staged-option-"]').length !== 4 ||
        cards[0].querySelector('input[id="staged-option-0-D"]').value !== '' ||
        cards[1].querySelector('input[id="staged-option-1-D"]').value !== 'Four' ||
        cards[1].querySelector('input[id="staged-correct-1-C"]').checked !== true ||
        !cards[2].querySelector('textarea[id="staged-rubric-2"]').value.includes('Give examples') ||
        !cards[3].querySelector('[data-staged-feedback]').textContent.includes('barem') ||
        cards[3].querySelector('#staged-rubric-3').getAttribute('aria-invalid') !== 'true' ||
        cards[3].querySelector('#staged-rubric-3').getAttribute('aria-describedby') !== 'staged-feedback-3' ||
        cards[0].querySelector('#staged-option-0-C').getAttribute('aria-invalid') !== 'true' ||
        cards[0].querySelector('#staged-option-0-C').getAttribute('aria-describedby') !== 'staged-feedback-0' ||
        !document.getElementById('studioExamBadge').textContent.includes('Câu hỏi cần bổ sung')) return false;

    updateStagedOption(0, 2, 'Third');
    updateStagedOption(0, 3, 'Fourth');
    const activeQuestion = cards[0].querySelector('#staged-question-0');
    activeQuestion.focus();
    activeQuestion.value = 'Question currently being edited';
    const correctRadio = cards[0].querySelector('#staged-correct-0-B');
    correctRadio.checked = true;
    correctRadio.dispatchEvent(new Event('change', { bubbles: true }));
    if (cards[0] !== document.querySelector('#generatedQuestionsList [data-staged-index="0"]') ||
        document.activeElement !== activeQuestion ||
        activeQuestion.value !== 'Question currently being edited' ||
        !correctRadio.parentElement.classList.contains('border-emerald-300') ||
        cards[0].querySelector('#staged-correct-0-A').parentElement.classList.contains('border-emerald-300')) return false;
    activeQuestion.value = tempGeneratedQuestions[0].question;
    updateStagedRubric(3, '1. Accurate explanation (5 points)');
    if (studioValidateQuestion(tempGeneratedQuestions[0], 1).correctOption !== 'B' ||
        !studioValidateQuestion(tempGeneratedQuestions[3], 4).keyPoints ||
        !document.querySelector('#generatedQuestionsList [data-staged-index="0"] [data-staged-answer]').textContent.includes('B') ||
        cards[0].querySelector('[aria-invalid="true"]') ||
        cards[3].querySelector('[aria-invalid="true"]') ||
        document.getElementById('studioExamBadge').textContent !== 'Câu hỏi đã đầy đủ') return false;
    return true;
  })()`);
  if (!generatedQuestionEditor) throw new Error('AI-generated questions did not expose complete MCQ and essay grading editors.');
  await evaluate(`tempGeneratedQuestions = []; renderGeneratedQuestions(tempGeneratedQuestions)`);
  recordPass('AI questions show four editable MCQ choices, correct answer and essay grading guidance');

  const invalidBankPublish = await evaluate(`(async () => {
    const originalClasses = currentClassesList;
    const originalQuestions = tempGeneratedQuestions;
    const subjectSelect = document.getElementById('examSubjectSelect');
    const classSelect = document.getElementById('examClassSelect');
    const titleField = document.getElementById('examTitle');
    const originalForm = {
      subjectHtml: subjectSelect.innerHTML, subjectValue: subjectSelect.value,
      classHtml: classSelect.innerHTML, classValue: classSelect.value,
      title: titleField.value
    };
    const originalFetch = window.fetch;
    const notifications = document.getElementById('floatingToastContainer');
    notifications.replaceChildren();
    let requests = 0;
    try {
      currentClassesList = [{ id: 998, subjectId: 997 }];
      subjectSelect.innerHTML = '<option value="997">Test subject</option>';
      classSelect.innerHTML = '<option value="998">Test class</option>';
      titleField.value = 'Invalid bank question must not publish';
      tempGeneratedQuestions = [{
        bankId: 999, type: 'mcq', question: 'Incomplete legacy bank question',
        options: ['First', 'Second', '', ''], correct_Option: 'A'
      }];
      renderGeneratedQuestions(tempGeneratedQuestions);
      window.fetch = async () => { requests++; throw new Error('Unexpected network request'); };
      await publishStudioExamNow();
      const invalidOption = document.getElementById('staged-option-0-C');
      return requests === 0 && notifications.querySelector('[data-toast-type=danger]')?.textContent.includes('bốn đáp án') &&
        document.activeElement === invalidOption &&
        invalidOption.getAttribute('aria-invalid') === 'true' &&
        invalidOption.getAttribute('aria-describedby') === 'staged-feedback-0' &&
        !document.getElementById('staged-feedback-0').hidden;
    } finally {
      window.fetch = originalFetch;
      notifications.replaceChildren();
      currentClassesList = originalClasses;
      tempGeneratedQuestions = originalQuestions;
      subjectSelect.innerHTML = originalForm.subjectHtml;
      subjectSelect.value = originalForm.subjectValue;
      classSelect.innerHTML = originalForm.classHtml;
      classSelect.value = originalForm.classValue;
      titleField.value = originalForm.title;
      renderGeneratedQuestions(tempGeneratedQuestions);
    }
  })()`);
  if (!invalidBankPublish) throw new Error('Incomplete bank MCQ was not blocked before publishing an exam.');
  recordPass('Incomplete bank question is rejected with focus and accessible validation feedback');

  const previewReady = await evaluate(`(() => {
    tempGeneratedQuestions = [{ type: 'mcq', question: 'Browser preview question',
      options: ['Option A', 'Option B', 'Option C', 'Option D'] }];
    previewStudioExam();
    const dialog = document.getElementById('studioPreviewDialog');
    return dialog?.open && dialog.textContent.includes('Browser preview question') &&
      dialog.textContent.includes('Option D');
  })()`);
  if (!previewReady) throw new Error('Lecturer exam preview did not show the staged MCQ.');
  await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await waitUntil(() => evaluate(`!document.getElementById('studioPreviewDialog')?.open`), 'Escape closes exam preview');
  await evaluate(`tempGeneratedQuestions = []; renderGeneratedQuestions(tempGeneratedQuestions)`);
  recordPass('Exam preview renders MCQ options and closes with Escape');

  const savedEmail = await evaluate(`(() => {
    const accounts = loadSavedLecturers();
    return accounts.length === 1 && accounts[0].email === ${JSON.stringify(fixture.accounts.lecturer)} && accounts[0].method === 'demo' && Object.keys(accounts[0]).length === 2;
  })()`);
  if (!savedEmail) throw new Error('Quick sign-in persisted more than the verified email and sign-in method or failed to remember the account.');
  await evaluate(`document.querySelector('button[onclick="logoutLecturer()"]').click()`);
  await waitUntil(() => evaluate(`!!document.querySelector('#staffConfirm[open] #staffCancel:focus')`), 'logout cancel focus');
  await evaluate(`document.getElementById('staffAccept').click()`);
  await waitUntil(() => evaluate(`(${demoReady}) && document.querySelector('#gateSavedAccounts button[data-demo-sign-in]:enabled') !== null`), 'quick account after logout');
  const signedOut = await evaluate(`fetch('/api/auth/session').then(response => response.status === 401)`);
  if (!signedOut) throw new Error('Browser logout did not invalidate the cookie.');
  await evaluate(`document.querySelector('#gateSavedAccounts button[data-demo-sign-in]').click()`);
  await waitUntil(() => evaluate(lecturerReady), 'lecturer quick sign-in');
  recordPass('Quick sign-in survives logout and starts a fresh authenticated session');

  await evaluate(`openLoginModal()`);
  const removed = await evaluate(`(async () => {
    document.querySelector('#gateSavedAccounts [data-remove-saved-login]').click();
    const session = await fetch('/api/auth/session');
    return loadSavedLecturers().length === 0 && document.activeElement.id === 'lecturerGoogleLogin' && session.ok;
  })()`);
  if (!removed) throw new Error('Deleting a remembered account did not preserve the active session and keyboard focus.');
  await navigate('/index.html', lecturerReady);
  if (!await evaluate(`loadSavedLecturers().length === 0`)) throw new Error('Reload recreated a removed account.');
  recordPass('Quick sign-in removal persists across reload and preserves the current session');

  await evaluate(`(async () => {
    await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin_lcms@ictu.edu.vn' }) });
  })()`);
  await navigate('/admin.html', `document.readyState === 'complete' && document.getElementById('logoutButton')?.hidden === false`);
  const passwordFixture = 'Browser-fixture-2026!';
  const adminPasswordSaved = await evaluate(`(async () => {
    const users = await (await fetch('/api/admin/users')).json();
    const admin = users.find(user => user.email === 'admin_lcms@ictu.edu.vn');
    const row = [...document.querySelectorAll('#usersBody tr')].find(row => row.textContent.includes(admin.email));
    row.querySelector('button').click();
    document.getElementById('userPassword').value = ${JSON.stringify(passwordFixture)};
    document.querySelector('#userForm button[type="submit"]').click();
    return true;
  })()`);
  if (!adminPasswordSaved) throw new Error('Admin password editor failed');
  await waitUntil(() => evaluate(`document.getElementById('userEditor').hidden &&
    document.getElementById('statusToast').textContent.includes('Đã lưu')`), 'Admin saves a password in the account editor');
  await evaluate(`fetch('/api/auth/logout', { method: 'POST' })`);
  await navigate('/admin.html', `document.readyState === 'complete' && document.getElementById('loginPanel').hidden === false`);
  await evaluate(`(() => {
    document.getElementById('adminLoginEmail').value = 'admin_lcms@ictu.edu.vn';
    document.getElementById('adminLoginPassword').value = ${JSON.stringify(passwordFixture)};
    document.querySelector('#adminPasswordForm button[type="submit"]').click();
  })()`);
  await waitUntil(() => evaluate(`document.getElementById('adminWorkspace').hidden === false &&
    document.getElementById('signedInAs').textContent === 'admin_lcms@ictu.edu.vn'`), 'Admin password sign-in');
  recordPass('Admin sets a password through the account editor and signs in through the password form');

  await evaluate(`(async () => {
    const users = await (await fetch('/api/admin/users')).json();
    const user = users.find(user => user.email === ${JSON.stringify(fixture.accounts.lecturer)});
    const response = await fetch('/api/admin/users/' + user.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...user, password: ${JSON.stringify(passwordFixture)} }) });
    if (!response.ok) throw new Error('Cannot provision browser password fixture');
    await fetch('/api/auth/logout', { method: 'POST' });
  })()`);
  await navigate('/index.html', `document.readyState === 'complete' && typeof initializeLecturerLogin === 'function'`);
  await evaluate(`(() => {
    document.getElementById('lecturerLoginEmail').value = ${JSON.stringify(fixture.accounts.lecturer)};
    document.getElementById('lecturerLoginPassword').value = ${JSON.stringify(passwordFixture)};
    document.querySelector('#lecturerPasswordForm button[type="submit"]').click();
  })()`);
  await waitUntil(() => evaluate(lecturerReady), 'lecturer password login');
  if (!await evaluate(`loadSavedLecturers().some(user => user.method === 'password') &&
      !localStorage.getItem(lecturerQuickLoginKey).includes(${JSON.stringify(passwordFixture)})`))
    throw new Error('Password login did not remember only the account identity');
  recordPass('Lecturer signs in through the password form and quick sign-in stores only email and method');

  await evaluate(`(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    const response = await fetch('/api/auth/login', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ${JSON.stringify(fixture.accounts.lecturerUnassigned)} }) });
    if (!response.ok) throw new Error('Cannot sign in unassigned lecturer');
    sessionStorage.setItem('ictu_notifications', '{}');
  })()`);
  await navigate('/index.html', `document.readyState === 'complete' &&
    document.getElementById('sidebarUserEmail')?.textContent.trim() === ${JSON.stringify(fixture.accounts.lecturerUnassigned)} &&
    getComputedStyle(document.getElementById('loginGateOverlay')).display === 'none'`);
  await evaluate(`(async () => {
    initSignalR = () => { throw new Error('Simulated monitoring initialization failure'); };
    lecturerSessionActive = false;
    await openLoginModal();
    if (getComputedStyle(document.getElementById('loginGateOverlay')).display === 'none')
      throw new Error('Account switch did not reopen the login gate');
    await checkAuthentication();
  })()`);
  if (!await evaluate(`document.getElementById('loginGateOverlay').hidden &&
      getComputedStyle(document.getElementById('loginGateOverlay')).display === 'none' &&
      !document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('#loginGateOverlay')`))
    throw new Error('Authenticated login gate still intercepts dashboard interaction');
  recordPass('Unassigned lecturer can use the dashboard despite invalid notification storage and monitoring initialization failure');

  const logout = await evaluate(`fetch('/api/auth/logout', { method: 'POST' }).then(response => response.ok)`);
  if (!logout) throw new Error('Failed to sign out lecturer browser session.');
  await navigate('/student_web.html', `document.readyState === 'complete' && typeof loginDemoStudent === 'function'`);
  await waitUntil(() => evaluate(`document.querySelectorAll('#demoStudentAccountButtons button').length >= 2 && !document.getElementById('accountSwitchModal').classList.contains('hidden')`), 'student demo accounts in browser');
  await evaluate(`document.querySelector('#demoStudentAccountButtons button')?.click()`);
  await waitUntil(() => evaluate(`typeof currentStudentCode !== 'undefined' && currentStudentCode === ${JSON.stringify(fixture.accounts.studentCode)} && document.getElementById('accountSwitchModal').classList.contains('hidden')`), 'student browser login');
  recordPass('Student signs in through the actual browser demo button');

  await waitUntil(() => evaluate(`cachedDashboardData?.activeExams?.some(exam => exam.title === ${JSON.stringify(examTitles.final)}) && !document.getElementById('inpExamId').disabled`), 'enrolled student exams in browser');
  const exams = await evaluate(`(() => {
    const entries = cachedDashboardData.activeExams;
    const expected = ${JSON.stringify(fixture.exams.map(exam => exam.title))};
    const found = expected.map(title => entries.find(exam => exam.title === title));
    if (found.some(exam => !exam)) throw new Error('Missing a seeded student assessment');
    const options = [...document.getElementById('inpExamId').options];
    if (found.some(exam => !options.some(option => option.value === String(exam.id)))) {
      throw new Error('Enrolled assessments are missing from exam dropdown');
    }
    if (document.getElementById('lblPreExamStudentCode').textContent.trim() !== ${JSON.stringify(fixture.accounts.studentCode)}) {
      throw new Error('Student identity does not match authenticated account');
    }
    return { regular: found[0].id, quiz: found[1].id, final: found[2].id };
  })()`);
  recordPass('Authenticated student sees their scheduled assessments and verified identity');

  const categories = await evaluate(`(() => {
    switchLmsSection('regular-test');
    const home = document.getElementById('categoryExamsContainer').textContent;
    const homeHintHidden = document.getElementById('assessmentAccessHint').classList.contains('hidden');
    const homeNavActive = document.getElementById('nav-regular-test').classList.contains('active');
    switchLmsSection('classroom-test');
    const classroom = document.getElementById('categoryExamsContainer').textContent;
    const classroomHintVisible = !document.getElementById('assessmentAccessHint').classList.contains('hidden');
    const classroomNavActive = document.getElementById('nav-classroom-test').classList.contains('active');
    return { home, classroom, homeHintHidden, homeNavActive, classroomHintVisible, classroomNavActive };
  })()`);
  if (!categories.home.includes(gradingTitle) ||
      categories.home.includes(examTitles.regular) ||
      !categories.homeHintHidden || !categories.homeNavActive ||
      !fixture.exams.map(exam => exam.title)
        .every(title => categories.classroom.includes(title)) ||
      categories.classroom.includes(gradingTitle) ||
      !categories.classroomHintVisible || !categories.classroomNavActive) {
    throw new Error('Home assignments and classroom assessments were not rendered in their corresponding categories.');
  }
  const homeDeepLink = await evaluate(`(() => {
    switchLmsSection('regular-test');
    const course = cachedDashboardData.classes.find(c => c.homeAssignments?.some(a => a.title === ${JSON.stringify(gradingTitle)}));
    const assignment = course?.homeAssignments.find(a => a.title === ${JSON.stringify(gradingTitle)});
    if (!assignment) return false;
    openHomeAssignmentInClass(assignment.id);
    const target = document.getElementById('home-assignment-' + assignment.id);
    return !!target && !document.getElementById('sec-classes').classList.contains('hidden') &&
      target.textContent.includes(${JSON.stringify(gradingTitle)});
  })()`);
  if (!homeDeepLink) throw new Error('Home assignment deep link failed to open the actual class assignment.');
  recordPass('Home assignment and classroom exam categories render API data and homework deep link works');

  observeHomeworkAlerts = true;
  const multiQuestionHomework = await evaluate(`(async () => {
    const course = cachedDashboardData.classes.find(c =>
      c.homeAssignments?.some(a => a.title === ${JSON.stringify(mixedTitle)}));
    const assignment = course?.homeAssignments.find(a => a.title === ${JSON.stringify(mixedTitle)});
    if (!assignment || assignment.questions.length !== ${JSON.stringify(fixture.expected.mixedAssignmentQuestionCount)}) throw new Error('Missing multi-question homework');
    switchLmsSection('regular-test');
    openHomeAssignmentInClass(assignment.id);
    const card = document.getElementById('home-assignment-' + assignment.id);
    if (!card) throw new Error('Homework form was not rendered');
    const questionNodes = [...card.querySelectorAll('[data-home-question]')];
    if (questionNodes.length !== ${JSON.stringify(fixture.expected.mixedAssignmentQuestionCount)} || questionNodes[0].querySelectorAll('input[type="radio"]').length !== 4 ||
        !questionNodes[1].querySelector('textarea') || !questionNodes[2].querySelector('textarea')) {
      throw new Error('MCQ, essay, and code inputs are not available');
    }
    {
      await submitStudentHomeAssignment(assignment.id, course.courseClassId);
      questionNodes[0].querySelector('input[value="A"]').checked = true;
      questionNodes[1].querySelector('textarea').value = 'Normalization reduces duplication';
      questionNodes[2].querySelector('textarea').value = 'SELECT 1;';
      await submitStudentHomeAssignment(assignment.id, course.courseClassId);
      const updated = cachedDashboardData.classes.find(c => c.courseClassId === course.courseClassId)
        ?.homeAssignments.find(a => a.id === assignment.id);
      const updatedCard = document.getElementById('home-assignment-' + assignment.id);
      if (updated?.submissions?.[0]?.result !== 'Pending' ||
          !updatedCard?.textContent.includes('Chờ giảng viên chấm') ||
          updatedCard?.querySelector('button[onclick^="submitStudentHomeAssignment"]')) {
        throw new Error('Submitted homework did not enter pending review state');
      }
      return true;
    }
  })()`);
  observeHomeworkAlerts = false;
  if (!rejectedEmpty || rejectedSubmission) throw new Error('Unexpected homework validation result');
  if (!multiQuestionHomework) throw new Error('Multi-question homework browser submission failed.');
  recordPass('MCQ, essay, and code answers submit through browser and await grading');

  const selection = await evaluate(`(async () => {
    switchLmsSection('final-exam', true);
    const select = document.getElementById('inpExamId');
    if (select.value !== ${JSON.stringify(String(exams.final))}) throw new Error('Final exam was not preselected');
    openExamWithId(${JSON.stringify(exams.regular)});
    if (select.value !== ${JSON.stringify(String(exams.regular))}) throw new Error('Regular exam was not selected');
    await loadStudentDashboard();
    if (select.value !== ${JSON.stringify(String(exams.regular))}) throw new Error('Exam selection was lost on dashboard refresh');
    return document.getElementById('lblPreExamTitle').textContent.includes(${JSON.stringify(examTitles.regular)});
  })()`);
  if (!selection) throw new Error('Exam room summary did not match selected assessment.');
  recordPass('Final exam navigation and regular exam selection survive dashboard refresh');

  const monitoringMode = await evaluate(`(async () => {
    const select = document.getElementById('inpExamId');
    if (select.selectedOptions[0]?.dataset.examMode !== 'monitoring' ||
        !document.getElementById('lblPreExamMode').textContent.includes('Monitoring')) {
      throw new Error('Lecturer-selected Monitoring mode missing from pre-exam UI');
    }
    document.getElementById('inpAccessCode').value = ${JSON.stringify(regularExamOtp)};
    await handleStartExam({ preventDefault() {} });
    return isExamInProgress && currentExamMode === 'monitoring' &&
      document.getElementById('stepExam').classList.contains('hidden') === false &&
      document.getElementById('activeExamModeBannerText').textContent.includes('Monitoring') &&
      document.getElementById('examSecurityStatusText').textContent.includes('Monitoring') &&
      document.getElementById('btnDesktopProctorExit').classList.contains('hidden');
  })()`);
  if (!monitoringMode) throw new Error('Monitoring exam did not start with correct UI and security presentation.');
  recordPass('Lecturer-selected Monitoring mode reaches the student exam workspace');

  const nativeViolationLogged = await evaluate(`(() => {
    const originalWebview = window.chrome.webview;
    const originalLog = logViolation;
    const originalSession = currentSessionId;
    const originalSecurityMode = isExamSecurityActive;
    let messageHandler;
    let logged;
    try {
      window.chrome.webview = {
        addEventListener: (type, handler) => { if (type === 'message') messageHandler = handler; },
        postMessage: () => {}
      };
      checkDesktopKioskMode();
      logViolation = (type, details) => { logged = { type, details }; };
      currentSessionId = 123;
      isExamSecurityActive = true;
      messageHandler?.({ data: { eventType: 'nativeViolation', type: 'SystemKeyBlocked', details: 'Alt+Tab blocked' } });
      return logged?.type === 'SystemKeyBlocked' && logged.details === 'Alt+Tab blocked';
    } finally {
      window.chrome.webview = originalWebview;
      logViolation = originalLog;
      currentSessionId = originalSession;
      isExamSecurityActive = originalSecurityMode;
    }
  })()`);
  if (!nativeViolationLogged) throw new Error('Native desktop violation was not forwarded for API logging.');
  recordPass('Desktop security violations are forwarded to authenticated API logging');
  if (matrixError) throw matrixError;
  console.log(`BROWSER_DEMO_SMOKE_PASS_COUNT=${passedChecks}`);
} finally {
  if (socket) socket.close();
  chrome.kill();
  await delay(400);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
  catch (error) { console.warn(`Temporary Chrome profile was not removed: ${error.message}`); }
}
