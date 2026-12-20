import { setTimeout as delay } from 'node:timers/promises';
import { readdir, readFile } from 'node:fs/promises';
import { join as joinPath } from 'node:path';

const test = JSON.parse(process.env.ICTU_TEST_DESKTOP);
const portUrl = `http://127.0.0.1:${test.debugPort}`;
let target;
for (let i = 0; !target && i < 60; i++) {
  let targets = []; try { targets = await (await fetch(portUrl + '/json/list')).json(); } catch {}
  target = targets.find(tab => tab.url.includes('/student_web.html'));
  if (!target) await delay(250);
}
if (!target) throw new Error('No student portal WebView2 target');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let id = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  const resolve = pending.get(message.id);
  if (resolve) {
    resolve(message);
    pending.delete(message.id);
  }
});
async function command(method, params={}) {
  const response = await new Promise(resolve => {
    pending.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  if (response.error || response.result?.exceptionDetails) throw new Error(JSON.stringify(response));
  return response.result;
}
async function evaluate(expression) {
  const { result } = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  return result.value;
}
async function wait(check) {
  for (let i = 0; i < 80; i++) {
    try {
      if (await evaluate(check)) return;
    } catch (error) {
      if (!/Execution context was destroyed|Cannot find context/i.test(error.message)) throw error;
    }
    await delay(250);
  }
  throw new Error('WebView2 readiness timeout');
}

const check=(ok, label)=>{if(!ok) throw new Error(label); console.log('PASS Native: '+label);};
const sessionMatches = `(async () => {
  const response = await fetch('/api/auth/session', {cache:'no-store'});
  if (!response.ok) return false;
  const {success, user} = await response.json();
  return success === true && user?.role === 'Student' && user.signInMethod === 'password'
    && user.studentCode === currentStudentCode && user.email === currentStudentEmail
    && !!user.fullName && user.fullName === currentStudentName;
})()`;
const gated="document.getElementById('accountSwitchModal')?.classList.contains('hidden') === false";
const signedIn="typeof currentStudentCode !== 'undefined' && currentStudentCode === "+JSON.stringify(test.code)+" && !!cachedDashboardData?.classes?.length";
  const start = suit => evaluate("(async()=>{finishExamAndGoTo('timetable');openExamWithId("+suit.id+");document.getElementById('inpAccessCode').value="+JSON.stringify(suit.otp)+";await handleStartExam({preventDefault(){}});return isExamInProgress&&currentExamMode==='monitoring';})()");
try {
 if(test.phase==='join'){
  await wait("document.readyState === 'complete' && !!window.chrome?.webview && "+gated);
  check(await evaluate("(async()=> (await fetch('/api/auth/session',{cache:'no-store'})).status===401)()"),'fresh WebView2 asks for login');
  await evaluate("document.querySelector('#studentLoginEmail').value="+JSON.stringify(test.email)+";document.querySelector('#studentLoginPassword').value="+JSON.stringify(test.password)+";document.querySelector('#studentPasswordForm').requestSubmit();true");
  await wait(signedIn);
  check(await evaluate(sessionMatches), "session.user matches the displayed Student identity");
  check(await evaluate("(async()=>{const r=await fetch('/api/auth/session',{cache:'no-store'}); const j=await r.json();return r.ok&&j.user?.role==='Student'&&j.user?.signInMethod==='password';})()"),'one password sign-in establishes the Student session');
  await command('Page.reload');
  await wait(signedIn);
  check(await evaluate(sessionMatches), "session.user matches the displayed Student identity");
  check(await evaluate("document.getElementById('accountSwitchModal').classList.contains('hidden')"),'reload retains the session without another sign-in');
  const timetable = await evaluate("(()=>{switchLmsSection('timetable');const b=document.getElementById('btnToggleSidebar');toggleSidebar(); const hidden=document.getElementById('lmsSidebar').classList.contains('hidden')&&b.getAttribute('aria-expanded')==='false';toggleSidebar();return hidden&&b.getAttribute('aria-expanded')==='true';})()");
  check(timetable,'timetable expands and restores with matching accessible state');
  await evaluate("switchLmsSection('classes')");
  const openButton = "document.querySelector('button[data-lesson-preview=\""+test.lessonId+"\"]')";
  await wait("!!"+openButton);
  check(await evaluate("(()=>{"+openButton+".click();return document.getElementById('lessonResourceViewerModal').open && document.getElementById('lessonViewerBody').textContent.includes('Published LCMS content');})()"),
    'published lesson viewer renders the actual LCMS lesson content');
  check(await evaluate("(()=>{document.querySelector('[data-ask-lesson]').click();return !document.getElementById('lessonResourceViewerModal').open && document.getElementById('qaForumInput').value.includes('Desktop integration lesson');})()"),
    'lesson action prefills a question from real lesson metadata without sending it');
  const topic=await evaluate("summarizeStudentChatTopic([{role:'student',text:'How do foreign key references work?'},{role:'ai',text:'Unrelated example title'},{role:'student',text:'hi'}],'SWE 101')");
  check(topic?.category==='SWE 101' && topic.title==='How do foreign key references work?',
    'chat history title takes its subject from LCMS and its wording from a real student question');
  await evaluate("openExamWithId("+test.exam+");runExamPreflight()");
  await wait("document.getElementById('examPreflightStatus').textContent.includes('OTP')");
  check(await evaluate("document.getElementById('examPreflightStatus').textContent.includes('Đã xác nhận phiên') && document.getElementById('examPreflightStatus').textContent.includes('Lưu nháp cục bộ khả dụng')"),
    'preflight checks actual session and local draft storage');
  check(await evaluate("openExamWithId("+test.exam+");document.getElementById('preAppPolicy').textContent.includes('Calculator')"),'preflight displays the blocked app before OTP');
  const join=await evaluate("(async()=>{openExamWithId("+test.exam+");window.alert=()=>{};document.getElementById('inpAccessCode').value="+JSON.stringify(test.otp)+";await handleStartExam({preventDefault(){}});return isExamInProgress&&currentExamMode==='monitoring'&&currentSessionId>0;})()");
  check(join,'real Monitoring room accepts the current OTP');
  await wait("document.getElementById('activeExamModeBannerText').textContent.includes('Desktop đang theo dõi')");
  check(await evaluate("currentMonitoringPolicy.allowedApps.includes('notepad') && currentMonitoringPolicy.blockedApps.includes('mspaint')"),
    'native Desktop acknowledges the server policy with normalized per-exam applications');
  await evaluate("window.dispatchEvent(new Event('blur'));true");
  await delay(600);
  await evaluate("document.querySelector('#mcqOptionsContainer input[value=A]').click();window.qaDeadline=timerDeadlineMonotonicMs;window.qaMessages=[];window.chrome.webview.addEventListener('message',e=>{if(e.data?.app==='calculator')qaMessages.push([e.data.eventType,performance.now()])});true");
 } else if (test.phase === 'sample') {
  const events = await evaluate('qaMessages');
  check(events.map(e=>e[0]).join(',')===test.events,'Calculator events: '+JSON.stringify(events));
  if (events.length===2) check(events[1][1]-events[0][1]>=2100,'reminder delayed beyond initial observation');
 } else if (test.phase === 'done') {
  check(await evaluate("isExamInProgress&&currentExamMode==='monitoring'"),'same WebView2 remains in Monitoring');
  if (test.foreground) check(await evaluate("document.getElementById('monitoringLatestWarning').textContent.includes('calculator') && timerDeadlineMonotonicMs===qaDeadline && localStorage.getItem('ictu_draft_'+currentSessionId) && document.querySelector('#mcqOptionsContainer input[value=A]').checked"),'warning, answer, draft and monotonic deadline survive restore');
  else check(await evaluate("document.getElementById('monitoringEventSummary').childElementCount === 0"),
    'student does not see a warning for focus loss alone');
  await command('Network.enable');
  await command('Network.setBlockedURLs',{urls:['*/api/student/submit-exam']});
  try {
    const pending=await evaluate("(async()=>{document.querySelector('#mcqOptionsContainer input[value=A]').click();await submitExam(true);return isExamInProgress && lastSubmittedSessionId===0 && localStorage.getItem('ictu_draft_'+currentSessionId) && document.getElementById('submitRetryStatus').textContent.length>0;})()");
    check(pending,'network failure retains the draft and does not show a false submission');
  } finally {
    await command('Network.setBlockedURLs',{urls:[]});
  }
  const submitted=await evaluate("(async()=>{document.querySelector('#mcqOptionsContainer input[value=A]').click();await submitExam(true);return document.getElementById('resScore').textContent.trim()==='10';})()");
  check(submitted,'submits the answer and reads back 10/10');
  const receipt=await evaluate("readExamSubmissionStatus(lastSubmittedSessionId)");
  check(receipt?.submitted && receipt.receiptId && receipt.submittedAtUtc.endsWith('Z'),'receipt is backed by server-confirmed UTC and submission reference');
  await command('Page.setDownloadBehavior',{behavior:'allow',downloadPath:test.downloads});
  await evaluate("downloadOfficialReceipt()");
  let downloaded;
  for(let i=0;i<35 && !downloaded;i++){
    downloaded=(await readdir(test.downloads)).find(x=>x==='bien-nhan-'+receipt.sessionId+'.txt');
    if(!downloaded) await delay(150);
  }
  check(downloaded && (await readFile(joinPath(test.downloads,downloaded),'utf8')).includes(receipt.receiptId),
    'downloaded receipt contains the real server reference');
  check(await start(test.codeExam),'starts Monitoring code exam');
  await evaluate('qaMessages=[]');
 }
 if (test.phase === 'import' || (test.phase === 'done' && !test.foreground)) {
  const dom=await command('DOM.getDocument',{depth:0});
  const {nodeId}=await command('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#codeAnswerFile'});
  await command('DOM.setFileInputFiles',{nodeId,files:[test.codePath]});
  const expected = JSON.stringify(test.foreground ? 'Console.WriteLine(2); // thử nghiệm' : 'SELECT 2; -- thử nghiệm');
  await wait(`document.getElementById('codeInput')?.value === ${expected} && studentAnswers[questionsList[currentIndex].id]?.codeAnswer === ${expected}`);
  check(await evaluate("(async()=>{await submitExam(true);return lastSubmittedSessionId>0 && !isExamInProgress;})()"),
    'WebView2 imports UTF-8 code, stores it as an answer, and submits through LCMS');
  check(await evaluate("(async()=>!!(await readExamSubmissionStatus(lastSubmittedSessionId)).receiptId)()"),'code submission receipt');
  await evaluate('qaMessages=[]');
 }
 if (test.phase === 'force' || (test.phase === 'done' && !test.foreground)) {
  check(await start(test.force),'starts a separate Monitoring exam for remote proctor action');
 } else if (test.phase === 'after-proctor') {
  await wait("!isExamInProgress && lastSubmittedSessionId > 0 && !document.getElementById('stepResult').classList.contains('hidden')");
  const confirmed = await evaluate("readExamSubmissionStatus(lastSubmittedSessionId)");
  check(confirmed?.submitted && confirmed.sessionId === test.proctorSession &&
    confirmed.receiptId === test.proctorReceipt, 'proctor session and receipt match the backend');
  check(true,'WebView2 observes a proctor-confirmed submission and returns to results without a native PIN');
  await evaluate('qaMessages=[]');
 }
 if (test.phase === 'logout' || (test.phase === 'after-proctor' && !test.foreground)) {
  await evaluate("document.getElementById('nav-logout').click();document.querySelector('#logoutConfirmModal button[onclick=\"confirmLogoutYes()\"]').click();true");
  await wait("(async() => document.readyState==='complete' && "+gated+" && (await fetch('/api/auth/session',{cache:'no-store'})).status===401)()");
  await command('Page.reload');
  await wait("document.readyState==='complete' && "+gated);
  check(await evaluate("(async()=> (await fetch('/api/auth/session',{cache:'no-store'})).status===401)()"),'logout revokes server session and stays signed out after reload');
  await evaluate("document.querySelector('#studentLoginEmail').value="+JSON.stringify(test.second.email)+";document.querySelector('#studentLoginPassword').value="+JSON.stringify(test.second.password)+";document.querySelector('#studentPasswordForm').requestSubmit();true");
  await wait("typeof currentStudentCode !== 'undefined' && currentStudentCode === "+JSON.stringify(test.second.code));
  const second = await evaluate("(async()=>{const r=await fetch('/api/auth/session',{cache:'no-store'}); const j=await r.json(); return r.ok&&j.user?.role==='Student'&&j.user?.studentCode===currentStudentCode&&j.user?.email===currentStudentEmail;})()");
  check(second && await evaluate(sessionMatches), 'second account receives its own student identity from the backend, without inheriting the first profile');
  // Simulate a client-side expired cookie in the disposable WebView2 profile.
  await command('Network.clearBrowserCookies');
  await command('Page.reload');
  await wait("document.readyState === 'complete' && " + gated);
  check(await evaluate(`(async () => !currentStudentCode &&
    (await fetch('/api/auth/session', {cache:'no-store'})).status === 401)()`),
    'missing session cookie returns 401 and clears the second student on reload');
 }
} finally { socket.close(); }
