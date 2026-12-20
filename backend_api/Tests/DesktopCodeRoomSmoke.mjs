import { setTimeout as delay } from 'node:timers/promises';

const test = JSON.parse(process.env.ICTU_TEST_DESKTOP);
const debugUrl = `http://127.0.0.1:${test.debugPort}`;
let target;
for (let attempt = 0; !target && attempt < 60; attempt++) {
  const targets = await (await fetch(debugUrl + '/json/list')).json();
  target = targets.find(tab => tab.url.includes('/student_web.html'));
  if (!target) await delay(250);
}
if (!target) throw new Error('Student WebView2 tab unavailable');

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

let nextId = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  const resolve = pending.get(message.id);
  if (resolve) {
    pending.delete(message.id);
    resolve(message);
  }
});

async function command(method, params = {}) {
  const response = await new Promise(resolve => {
    pending.set(++nextId, resolve);
    socket.send(JSON.stringify({ id: nextId, method, params }));
  });
  if (response.error || response.result?.exceptionDetails) {
    throw new Error(JSON.stringify(response));
  }
  return response.result;
}

async function evaluate(expression) {
  const response = await command('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true
  });
  return response.result.value;
}

async function waitFor(expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      if (await evaluate(expression)) return;
    } catch (error) {
      if (!/Execution context was destroyed|Cannot find context/i.test(error.message)) throw error;
    }
    await delay(250);
  }
  throw new Error(`WebView2 wait timed out: ${expression}`);
}

const dashboardReady = `typeof currentStudentCode !== 'undefined' &&
  currentStudentCode === ${JSON.stringify(test.code)} && !!cachedDashboardData?.classes?.length`;
const roomReady = `selectedCodeRoomId === ${test.roomId} &&
  document.getElementById('codeRoomStatus').textContent !== 'Đang xác minh lượt tham gia...'`;

try {
  if (test.phase === 'join' || test.phase === 'rejoin') {
    await waitFor('document.readyState === "complete" && typeof loginDemoStudent === "function" && !!window.chrome?.webview');
    if (test.phase === 'join') await evaluate(`loginDemoStudent(${JSON.stringify(test.email)})`);
    await waitFor(dashboardReady);

    await evaluate("switchLmsSection('classroom-test')");
    await waitFor(`!!document.querySelector('button[onclick="selectStudentCodeRoom(${test.roomId})"]')`);
    const result = await evaluate(`(async () => {
      await selectStudentCodeRoom(${test.roomId});
      const before = Date.parse(${JSON.stringify(test.deadline)});
      if (codeRoomJoined || !document.getElementById('codeRoomUploadForm').classList.contains('hidden') ||
          codeRoomDeadlineMs !== before) return { step: 'initial-state', joined: codeRoomJoined, deadline: codeRoomDeadlineMs };
      document.getElementById('codeRoomOtp').value = ${JSON.stringify(test.oldOtp)};
      await joinSelectedCodeRoom({ preventDefault() {} });
      if (codeRoomJoined || !document.getElementById('codeRoomStatus').textContent.includes('Không thể tham gia'))
        return { step: 'revoked-otp' };
      document.getElementById('codeRoomOtp').value = ${JSON.stringify(test.otp)};
      await joinSelectedCodeRoom({ preventDefault() {} });
      return { joined: codeRoomJoined, nativeId: codeRoomActiveNativeId,
        uploadVisible: !document.getElementById('codeRoomUploadForm').classList.contains('hidden'),
        remaining: codeRoomRemainingMs(), deadline: codeRoomDeadlineMs };
    })()`);
    if (!result.joined || result.nativeId !== test.roomId || !result.uploadVisible ||
        result.deadline !== Date.parse(test.deadline) || result.remaining <= 0) {
      throw new Error(`Desktop room join/OTP failed: ${JSON.stringify(result)}`);
    }
    console.log('PASS T07/T08 WinForms WebView2 login, revoked/current OTP, native monitoring and server deadline');
  } else if (test.phase === 'refresh') {
    await command('Page.reload');
    await waitFor(dashboardReady);
    await evaluate(`switchLmsSection('classroom-test')`);
    await waitFor(roomReady + ' && codeRoomJoined && codeRoomActiveNativeId === ' + test.roomId);

    if (!await evaluate(`codeRoomActiveAttempt === ${test.attempt} && codeRoomDeadlineMs === Date.parse(${JSON.stringify(test.deadline)})`))
      throw new Error('Deadline changed after reload');
  } else if (test.phase === 'submit') {
    const result = await evaluate(`(async () => {
      if (codeRoomDeadlineMs !== Date.parse(${JSON.stringify(test.deadline)}) ||
          document.getElementById('codeRoomUploadForm').classList.contains('hidden'))
        return { step: 'restore', deadline: codeRoomDeadlineMs, joined: codeRoomJoined };
      const fileInput = document.getElementById('codeRoomFile');
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(test.contents)}], 'desktop_main.py', { type: 'text/plain' }));
      fileInput.files = files.files;
      window.confirm = () => true;
      await submitSelectedCodeFile({ preventDefault() {} });
      return { status: document.getElementById('codeRoomStatus').textContent,
        uploadHidden: document.getElementById('codeRoomUploadForm').classList.contains('hidden'),
        nativeId: codeRoomActiveNativeId };
    })()`);
    if (!result.status?.includes('Đang chờ giảng viên chấm') || !result.uploadHidden || result.nativeId !== 0) {
      throw new Error(`WebView2 restore/upload failed: ${JSON.stringify(result)}`);
    }
    console.log('PASS T08/T09 WebView2 reload preserves joined room/deadline and uploads a source file once');
  } else if (test.phase === 'grade') {
    await command('Page.reload');
    await waitFor(dashboardReady);
    await evaluate(`switchLmsSection('classroom-test')`);
    await waitFor(roomReady + ` && document.getElementById('codeRoomStatus').textContent.includes('${test.score}/10')`);
    const result = await evaluate(`({status: document.getElementById('codeRoomStatus').textContent,
      uploadHidden: document.getElementById('codeRoomUploadForm').classList.contains('hidden'),
      nativeId: codeRoomActiveNativeId})`);
    if (!result.uploadHidden || result.nativeId !== 0) {
      throw new Error(`WebView2 graded result failed: ${JSON.stringify(result)}`);
    }
    console.log(`PASS T09 lecturer-confirmed ${test.score}/10 after reload; upload locked`);
    if (!result.status.includes(test.feedback)) throw new Error('Missing feedback');
  } else if (test.phase === 'still-closed' || test.phase === 'reopened') {
    await evaluate(`selectStudentCodeRoom(${test.roomId})`);
    const open = test.phase === 'reopened';
    await waitFor(`codeRoomActiveNativeId === ${open ? test.roomId : 0} &&
      document.getElementById('codeRoomUploadForm').classList.contains('hidden') === ${!open}`);
    if (open) {
      await evaluate(`window.chrome.webview.postMessage(JSON.stringify({
        action:'examRoomEnded', roomSessionId:${test.roomId}, roomAttempt:1, examMode:'monitoring'
      }))`);
    }
    console.log('PASS same WebView2 room upload enabled=' + open);
  } else if (test.phase === 'closed') {
    await evaluate(`selectStudentCodeRoom(${test.roomId})`);
    await waitFor(`codeRoomActiveNativeId === 0 && document.getElementById('codeRoomUploadForm').classList.contains('hidden')
      && document.getElementById('codeRoomStatus').textContent.includes('không nhận bài')`);
  } else if (test.phase === 'exit') {
    await evaluate('setTimeout(exitDesktopApp, 100)');
  } else {
    throw new Error(`Unknown desktop phase: ${test.phase}`);
  }
} finally {
  socket.close();
}
