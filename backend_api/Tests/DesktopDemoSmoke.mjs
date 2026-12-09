import { setTimeout as delay } from 'node:timers/promises';

const test = JSON.parse(process.env.ICTU_TEST_DESKTOP);
const portUrl = `http://127.0.0.1:${test.debugPort}`;
let target;
for (let i = 0; !target && i < 60; i++) {
  const targets = await (await fetch(portUrl + '/json/list')).json();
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
try {
  const dashboardReady = `typeof currentStudentCode !== 'undefined' &&
    currentStudentCode === ${JSON.stringify(test.code)} && !!cachedDashboardData?.classes?.length`;
  if (test.phase === 'join') {
    await wait('document.readyState === "complete" && typeof loginDemoStudent === "function" && !!window.chrome?.webview');
    await evaluate(`loginDemoStudent(${JSON.stringify(test.email)})`);
    await wait(dashboardReady);
    console.log('PASS real WinForms WebView2 demo login and authenticated dashboard');
    const joined = await evaluate(`(async () => {
      openExamWithId(${test.exam});
      const alerts = [];
      window.alert = value => alerts.push(value);
      document.getElementById('inpAccessCode').value = ${JSON.stringify(test.oldOtp)};
      await handleStartExam({preventDefault(){}});
      if (isExamInProgress || !alerts.length) return false;
      document.getElementById('inpAccessCode').value = ${JSON.stringify(test.otp)};
      await handleStartExam({preventDefault(){}});
      if (!isExamInProgress || currentExamMode !== 'monitoring' || questionsList.length !== 1) return false;
      document.querySelector('#mcqOptionsContainer input[value="C"]').click();
      return currentSessionId > 0;
    })()`);
    if (!joined) throw new Error('WebView2 could not reject the revoked OTP and join with the current OTP');
    console.log('PASS real WebView2 rejects revoked OTP, accepts the current OTP and saves a draft');
  } else {
    await command('Page.reload');
    await wait(dashboardReady + ` && !!cachedDashboardData.activeExams?.find(exam => exam.id === ${test.exam} && exam.canResume)`);
    const result = await evaluate(`(async () => {
      openExamWithId(${test.exam});
      const otp = document.getElementById('inpAccessCode');
      if (!otp.disabled || otp.required || !document.getElementById('btnStart').textContent.includes('Tiếp tục'))
        return { step: 'resume-form' };
      const alerts = [];
      window.alert = value => alerts.push(value);
      await handleStartExam({preventDefault(){}});
      if (!isExamInProgress || !document.querySelector('#mcqOptionsContainer input[value="C"]')?.checked)
        return { step: 'restore-draft', alerts };
      await submitExam(true);
      return { step: 'submitted', score: document.getElementById('resScore').textContent.trim(), alerts };
    })()`);
    if (result.score !== '10') throw new Error(`WebView2 resume failed: ${JSON.stringify(result)}`);
    console.log('PASS real WebView2 resumes a closed room without OTP, restores the draft, submits and displays 10/10');
    await evaluate('setTimeout(exitDesktopApp, 100)');
  }
} finally {
  socket.close();
}
