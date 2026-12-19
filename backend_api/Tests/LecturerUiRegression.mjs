// Verify actual UI login buttons against a disposable Development server.
// Usage: node BrowserDemoSmoke.mjs http://127.0.0.1:PORT/ "C:\Path\To\chrome.exe" 123456
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
const root = new URL('../wwwroot/', import.meta.url);
const rubricRequests = [];
const matrixRequests = [];
const server = createServer((req,res) => {
 if (req.url === '/api/lecturer/generate-questions') {
   let body = ''; req.on('data', chunk => body += chunk);
   req.on('end', () => { matrixRequests.push(JSON.parse(body)); res.setHeader('Content-Type','application/json');
     setTimeout(() => res.end(JSON.stringify({success:true,requested:2,source:'module3_documents',essayRubricsCreated:1,essayRubricsFailed:1,
       aiWarning:'Một câu tự luận bị loại do barem chưa hợp lệ.',
       questions:[{type:'essay',question:'Compare value and reference types in C#.',rubric:'Đáp án tham khảo: value copies data; reference shares object. Ý cần đạt: example (10 điểm).',clo_code:'CLO1'}]})), 50); });return;
 }
 if (req.url === '/api/lecturer/subjects/1/documents') {
   res.setHeader('Content-Type','application/json');
   res.end(JSON.stringify([{id:7,filename:'C textbook.pdf',extractStatus:'Extracted'}, {id:8,filename:'Scanned.pdf',extractStatus:'Failed'}]));return;
 }
 if (req.url === '/api/lecturer/generate-studio-document-questions') {
   let body = ''; req.on('data', chunk => body += chunk);
   req.on('end', () => { rubricRequests.push(JSON.parse(body)); res.setHeader('Content-Type','application/json');
     setTimeout(() => res.end(JSON.stringify({success:true,questions:[{type:'essay',question:'Explain dynamic memory allocation.',rubric:'Accuracy: 10 points',clo_code:'CLO1'}]})), 50); });return;
 }
 if(req.url.startsWith('/api/')) {res.setHeader('Content-Type','application/json');res.end(req.url.startsWith('/api/auth/session') ? JSON.stringify({success:false}) : '[]');return;}
 try {const file = new URL(req.url.split('?')[0].replace(/^\//,''),root);res.setHeader('Content-Type',file.pathname.endsWith('.js')?'text/javascript':file.pathname.endsWith('.css')?'text/css':'text/html');res.end(readFileSync(file));} catch {res.statusCode=404;res.end();}
});
await new Promise(r => server.listen(0,'127.0.0.1',r));
import { setTimeout as delay } from 'node:timers/promises';

const baseUrl = 'http://127.0.0.1:' + server.address().port + '/';
const chromeExecutable = process.argv[3];
const regularExamOtp = process.argv[4];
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
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return;
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    if (message.error) task.reject(new Error(message.error.message));
    else task.resolve(message.result);
  });

  await command('Page.enable');
  await command('Runtime.enable');
  await navigate('/index.html', `typeof openStudioCustomQuestionModal === 'function'`);
  const result = await evaluate(`(async () => {
    const overlay = document.getElementById('loginGateOverlay'); overlay.remove();
    const form = document.getElementById('uploadDocForm');
    if (!form.contains(document.getElementById('btnUploadDoc'))) throw new Error('Upload button outside form');
    if (!form.closest('.ui-card').contains(document.getElementById('uploadStatusBox'))) throw new Error('Status outside card');
    if (document.getElementById('newClassSubject').tagName !== 'INPUT') throw new Error('Subject not text');
    if (document.getElementById('newClassSemester').options.length !== 3) throw new Error('Semester options');
    openStudioCustomQuestionModal();
    if (!document.getElementById('customQuestionModal').open) throw new Error('Question dialog not open');
    closeCustomQuestionModal();
    toggleStudioMatrixDrawer();
    if (document.getElementById('studioMatrixDrawer').classList.contains('hidden')) throw new Error('Matrix not open');
    document.getElementById('examSubjectSelect').replaceChildren(new Option('Subject', '1'));
    document.getElementById('examClassSelect').replaceChildren(new Option('Class', '1'));
    await openStudioBankModal();
    if (document.getElementById('studioBankPicker').classList.contains('hidden')) throw new Error('Bank picker not open');
    closeStudioBankPicker();
    return true;
  })()`);
  if (!result) throw new Error('Failed UI regression');
  recordPass('Actual browser parses upload form correctly, offers three semesters and opens question editor and CLO matrix');
  await evaluate(`(async () => {
    await onStudioSubjectChanged('1');
    const select = document.getElementById('studioDocumentSelect');
    if (select.closest('#studioMatrixDrawer') || select.options.length !== 2 || select.options[1].value !== '7')
      throw new Error('Rubric document selector is hidden or incorrectly populated');
    select.closest('details').open = true;
    document.getElementById('studioRubricCriteria').value = 'Kiến thức cơ bản | 10';
    await generateStudioDocumentQuestions();
    if (!document.getElementById('studioDocumentStatus').textContent.includes('Chọn một tài liệu'))
      throw new Error('Missing document not explained clearly');
    select.value = '7';
    const first = generateStudioDocumentQuestions();
    await generateStudioDocumentQuestions();
    await first;
    if (tempGeneratedQuestions.length !== 1 || document.getElementById('btnStudioDocumentQuestions').disabled)
      throw new Error('Rubric draft not added or button remained disabled');
    select.value = '';
    await loadMatrixSourceDocuments();
    document.querySelector('#matrixDocBox .matrix-doc[value="7"]').checked = true;
    await generateStudioDocumentQuestions();
    if (tempGeneratedQuestions.length !== 2) throw new Error('Matrix checkbox not accepted by rubric generation');
    document.getElementById('studioRubricCriteria').value = 'Invalid | 10 | extra';
    await generateStudioDocumentQuestions();
    if (tempGeneratedQuestions.length !== 2) throw new Error('Invalid rubric submitted');
  })()`);
  if (rubricRequests.length !== 2 || rubricRequests.some(r => r.documentId !== 7 || r.criteria[0].points !== 10))
    throw new Error('Rubric request lost document or criterion, or was submitted more than once');
  recordPass('Rubric selects extracted document, accepts matrix checkbox and valid criterion, blocks double clicks and malformed input');
  await evaluate(`(async () => {
    document.getElementById('matrixNumMcq').value = '0';
    document.getElementById('matrixNumEssay').value = '2';
    document.getElementById('matrixNumCode').value = '0';
    const before = tempGeneratedQuestions.length;
    const request = handleGenerateQuestions({preventDefault(){}});
    if (!document.getElementById('matrixGenerationStatus').textContent.includes('barem riêng'))
      throw new Error('Matrix does not explain essay rubric generation');
    await handleGenerateQuestions({preventDefault(){}});
    await request;
    const status = document.getElementById('matrixGenerationStatus').textContent;
    if (tempGeneratedQuestions.length !== before + 1 || !status.includes('1/2') || !status.includes('thang 10 điểm') ||
        !tempGeneratedQuestions.at(-1).rubric.includes('Đáp án tham khảo') || document.getElementById('btnGenAI').disabled)
      throw new Error('Matrix lost rubric, partial-result warning or submit state');
  })()`);
  if (matrixRequests.length !== 1 || matrixRequests[0].numEssay !== 2)
    throw new Error('Matrix double submitted or requested wrong essay count');
  recordPass('CLO matrix displays individual essay rubric, partial success and 10-point scale without duplicate submissions');
} finally {
  socket?.close(); chrome.kill(); server.close();
  await delay(500);
  rmSync(profile, {recursive:true,force:true,maxRetries:5,retryDelay:200});
}
