// Lecturer identity always comes from the server-verified session.
const lecturerQuickLoginKey = 'ictu_lecturer_quick_login';
let lecturerSessionActive = false;
let lecturerDemoEnabled = false;
let lecturerSignInPending = false;

function showGateError(title, message, { retry = false, focus = false } = {}) {
  const error = document.getElementById('loginGateError');
  document.getElementById('loginGateErrorTitle').textContent = title;
  document.getElementById('loginGateErrorMsg').textContent = message;
  document.getElementById('gateRetry').hidden = !retry;
  error.classList.remove('hidden');
  if (focus) error.focus();
}

function isLecturerEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^@\s]+@ictu\.edu\.vn$/i.test(value);
}

function loadSavedLecturers() {
  try {
    const accounts = JSON.parse(localStorage.getItem(lecturerQuickLoginKey) ?? '[]');
    return Array.isArray(accounts) ? accounts.filter(account => isLecturerEmail(account?.email) &&
      ['google', 'demo', 'password'].includes(account.method)) : [];
  } catch {
    return [];
  }
}

function rememberLecturer(user) {
  if (!isLecturerEmail(user.email) || !['google', 'demo', 'password'].includes(user.signInMethod)) return;
  const email = user.email.toLowerCase();
  try {
    const saved = loadSavedLecturers().filter(account => account.email.toLowerCase() !== email);
    localStorage.setItem(lecturerQuickLoginKey, JSON.stringify([{ email, method: user.signInMethod }, ...saved]));
  } catch {
    // Browser storage may be disabled. Authentication can still proceed.
  }
}

function lecturerLoginButton(label, email) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'w-full min-w-0 min-h-12 px-3 py-2 border border-slate-200 rounded-xl text-left text-xs font-semibold text-slate-800 hover:border-ictu hover:bg-ictu-light break-words disabled:opacity-60';
  button.textContent = label;
  if (email) {
    const description = document.createElement('span');
    description.className = 'block text-[11px] font-normal text-slate-500';
    description.textContent = email;
    button.append(description);
  }
  return button;
}

function renderSavedLecturers() {
  const list = document.getElementById('gateSavedAccounts');
  const accounts = loadSavedLecturers();
  list.replaceChildren();
  accounts.forEach((account, index) => {
    const row = document.createElement('li');
    row.className = 'flex items-stretch gap-2';
    const button = lecturerLoginButton(account.email, account.method === 'google' ? 'Google' : account.method === 'password' ? 'Mật khẩu' : 'Trải nghiệm');
    const identity = document.createElement('span');
    identity.className = 'saved-account-identity';
    const emailLabel = document.createElement('span');
    emailLabel.className = 'saved-account-email';
    emailLabel.textContent = account.email;
    emailLabel.title = account.email;
    const method = button.querySelector('span');
    method.className = 'saved-account-method';
    identity.append(emailLabel, method);
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');
    icon.setAttribute('class','saved-account-icon');
    const use = document.createElementNS('http://www.w3.org/2000/svg','use');
    use.setAttribute('href','#ic-user-cog');
    icon.append(use);
    button.replaceChildren(icon, identity);
    button.setAttribute('aria-label', `Chọn tài khoản ${account.email} · ${method.textContent}`);
    if (account.method === 'demo') {
      button.dataset.demoSignIn = '';
      button.disabled = !lecturerDemoEnabled || lecturerSignInPending;
      button.addEventListener('click', () => loginAsLecturer(account.email));
    } else if (account.method === 'password') {
      button.addEventListener('click', () => {
        document.getElementById('lecturerLoginEmail').value = account.email;
        document.getElementById('lecturerLoginPassword').focus();
      });
    } else {
      const url = new URL(document.getElementById('lecturerGoogleLogin').href);
      url.searchParams.set('email', account.email);
      button.addEventListener('click', () => window.location.assign(url.href));
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Xóa';
    remove.className = 'min-h-12 min-w-12 px-2 text-xs font-semibold text-rose-700 rounded-xl border border-slate-200 hover:bg-rose-50';
    remove.setAttribute('aria-label', `Xóa ${account.email} khỏi đăng nhập nhanh`);
    remove.dataset.removeSavedLogin = '';
    remove.addEventListener('click', () => {
      const status = document.getElementById('gateSavedStatus');
      try {
        const remaining = loadSavedLecturers().filter(item => item.email !== account.email);
        localStorage.setItem(lecturerQuickLoginKey, JSON.stringify(remaining));
        renderSavedLecturers();
        const controls = list.querySelectorAll('[data-remove-saved-login]');
        (controls[Math.min(index, controls.length - 1)] ?? document.getElementById('lecturerGoogleLogin')).focus();
        status.textContent = `Đã xóa ${account.email} khỏi danh sách.`;
      } catch {
        status.textContent = 'Không thể cập nhật danh sách trên trình duyệt này.';
      }
    });
    row.append(button, remove);
    list.append(row);
  });
}

async function authRequest(path, options) {
  let response;
  try {
    response = await fetch(path, {
      credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(10000), ...options
    });
  } catch {
    throw new Error('Không kết nối được máy chủ. Nếu chạy trên máy này, hãy mở cổng giảng viên tại http://localhost:5000 sau khi backend khởi động.');
  }
  return { response, data: await response.json().catch(() => null) };
}

async function fetchLecturerSession() {
  const { response, data } = await authRequest('/api/auth/session');
  if (response.status === 401) return null;
  if (!response.ok || !data?.success)
    throw new Error(data?.message || 'Không tìm thấy API đăng nhập tại địa chỉ hiện tại. Hãy mở cổng từ địa chỉ của backend.');
  return data.user?.role === 'Lecturer' ? data.user : null;
}

async function loadLecturerDemoAccounts() {
  const section = document.getElementById('gateDemoSection');
  const list = document.getElementById('gateDemoAccounts');
  const { response, data } = await authRequest('/api/auth/lecturer-demo-accounts');
  lecturerDemoEnabled = response.ok && Array.isArray(data?.accounts);
  section.hidden = !lecturerDemoEnabled;
  if (response.status !== 404 && !lecturerDemoEnabled)
    throw new Error(data?.message || 'Không tải được danh sách tài khoản trải nghiệm. Vui lòng thử lại.');
  list.replaceChildren();
  if (lecturerDemoEnabled) {
    for (const account of data.accounts) {
      const button = lecturerLoginButton(account.fullName || account.email, account.fullName ? account.email : '');
      button.dataset.demoSignIn = '';
      button.disabled = lecturerSignInPending;
      button.addEventListener('click', () => loginAsLecturer(account.email));
      list.append(button);
    }
  }
  renderSavedLecturers();
}

async function loginAsLecturer(rawEmail) {
  if (!lecturerDemoEnabled || lecturerSignInPending) return false;
  const email = rawEmail?.trim().toLowerCase();
  if (!isLecturerEmail(email)) {
    showGateError('Kiểm tra email', 'Nhập email trải nghiệm thuộc tên miền @ictu.edu.vn.', { focus: true });
    return false;
  }
  document.getElementById('loginGateError').classList.add('hidden');
  const buttons = document.querySelectorAll('[data-demo-sign-in], #btnGateSubmit');
  lecturerSignInPending = true;
  buttons.forEach(button => { button.disabled = true; });
  try {
    const { response, data } = await authRequest('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, requireLecturer: true })
    });
    if (!response.ok || !data?.success)
      throw new Error(data?.message || 'Máy chủ từ chối đăng nhập trải nghiệm. Vui lòng thử lại.');
    const user = await fetchLecturerSession();
    if (!user || user.email?.toLowerCase() !== email)
      throw new Error('Không xác nhận được phiên giảng viên. Hãy kiểm tra cài đặt cookie của trình duyệt rồi thử lại.');
    rememberLecturer(user);
    resetExamOtpChoices();
    clearLecturerTabSession();
    window.location.reload();
    return true;
  } catch (error) {
    showGateError('Đăng nhập trải nghiệm thất bại', error.message, { retry: true, focus: true });
    return false;
  } finally {
    lecturerSignInPending = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}

function closeLoginGate() {
  const overlay = document.getElementById('loginGateOverlay');
  overlay.hidden = true;
  overlay.classList.add('hidden');
}

async function openLoginModal() {
  lecturerTourUI.reset();
  document.getElementById('loginGateOverlay').hidden = false;
  document.getElementById('loginGateOverlay').classList.remove('hidden');
  document.getElementById('gateReturn').hidden = !lecturerSessionActive;
  document.getElementById('loginGateError').classList.add('hidden');
  document.getElementById('gateSavedStatus').textContent = '';
  renderSavedLecturers();
  try {
    await loadLecturerDemoAccounts();
  } catch (error) {
    showGateError('Không tải được tài khoản trải nghiệm', error.message, { retry: true });
  }
}

function clearLecturerTabSession() {
  try {
    sessionStorage.removeItem('ictu_lecturer_session');
    sessionStorage.removeItem('ictu_notifications');
  } catch {
    // Sessions are server-managed even when browser storage is disabled.
  }
}

async function logoutLecturer() {
  return confirmStaffAction('Đăng xuất cổng giảng viên?', 'Phiên hiện tại sẽ kết thúc. Hãy lưu nội dung đang soạn trước khi đăng xuất.', 'Đăng xuất', endLecturerSession);
}

async function endLecturerSession() {
  try {
    const { response, data } = await authRequest('/api/auth/logout', { method: 'POST' });
    if (!response.ok && response.status !== 401) throw new Error(data?.message || 'Vui lòng thử lại.');
    resetExamOtpChoices();
    clearLecturerTabSession();
    window.location.reload();
  } catch (error) {
    document.getElementById('loginGateOverlay').hidden = false;
    document.getElementById('loginGateOverlay').classList.remove('hidden');
    document.getElementById('gateReturn').hidden = !lecturerSessionActive;
    showGateError('Đăng xuất thất bại', error.message, { focus: true });
  }
}

function applyUserSession(user) {
  currentUser = user;
  const sync = document.getElementById('sampleSync');
  const hint = document.getElementById('portalUnavailable');
  sync.hidden = true;
  hint.hidden = false;
  authRequest('/api/auth/lecturer-demo-accounts').then(({response,data})=>{
    if(currentUser !== user || !response.ok || !Array.isArray(data?.accounts)) return;
    sync.hidden=false;
    hint.hidden=true;
  }).catch(()=>{});
  loadSystemSettings();
  const name = user.fullName || 'Giảng viên';
  document.getElementById('sidebarUserName').textContent = name;
  document.getElementById('sidebarUserEmail').textContent = user.email;
  document.getElementById('topBarUserName').textContent = name;
  document.getElementById('settingLecturerName').value = name;
  document.getElementById('settingLecturerEmail').value = user.email;
  if (user.title) document.getElementById('settingLecturerTitle').value = user.title;

  // Optional dashboard features must not block an authenticated session.
  for (const initialize of [loadNotifications, initSignalR, loadClasses,
    loadSchedule, loadGroupedQuestionBank, loadExams]) {
    Promise.resolve().then(initialize).catch(error => {
      console.error('Không thể khởi tạo dữ liệu giảng viên:', error);
    });
  }
  setTimeout(() => Promise.resolve().then(initStudioQuestionsIfEmpty)
    .catch(error => console.error('Không thể khởi tạo trình soạn:', error)), 300);
}

async function checkAuthentication() {
  document.getElementById('loginGateError').classList.add('hidden');
  const url = new URL(window.location.href);
  const signedIn = url.searchParams.get('signedIn') === 'google';
  const authError = url.searchParams.has('authError');
  let user;
  try {
    user = await fetchLecturerSession();
  } catch (error) {
    showGateError('Không kết nối được cổng giảng viên', error.message, { retry: true });
    return;
  }

  if (signedIn || authError) {
    url.searchParams.delete('signedIn');
    url.searchParams.delete('authError');
    history.replaceState(null, '', url);
  }

  if (user) {
    if (signedIn && user.signInMethod === 'google') {
      rememberLecturer(user);
      clearLecturerTabSession();
    }
    const initializeSession = !lecturerSessionActive;
    lecturerSessionActive = true;
    // Release the gate before initializing dashboard features.
    if (!authError) closeLoginGate();
    if (initializeSession) applyUserSession(user);
    if (!authError) {
      closeLoginGate();
      lecturerTourUI.start(user);
      return;
    }
  } else {
    lecturerSessionActive = false;
    clearLecturerTabSession();
  }

  await openLoginModal();
  if (authError || signedIn) {
    showGateError('Đăng nhập Google không thành công', 'Hãy dùng tài khoản ICTU đã được cấp quyền giảng viên.');
  }
}

function initializeLecturerLogin() {
  try { localStorage.removeItem('ictu_user'); } catch {}
  renderSavedLecturers();
  document.getElementById('lecturerShowPassword').addEventListener('change', event => {
    document.getElementById('lecturerLoginPassword').type = event.target.checked ? 'text' : 'password';
  });
  document.getElementById('lecturerPasswordForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (lecturerSignInPending) return;
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    lecturerSignInPending = true;
    button.disabled = true;
    document.getElementById('loginGateError').classList.add('hidden');
    try {
      const { response, data } = await authRequest('/api/auth/password-login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: document.getElementById('lecturerLoginEmail').value.trim(),
          password: document.getElementById('lecturerLoginPassword').value, portal: 'Lecturer'
        })
      });
      if (response.status === 429) throw new Error('Đã thử đăng nhập nhiều lần. Vui lòng đợi một phút rồi thử lại.');
      if (!response.ok || !data?.success) throw new Error(data?.message || 'Không thể đăng nhập. Vui lòng thử lại.');
      const user = await fetchLecturerSession();
      if (!user) throw new Error('Không xác nhận được phiên giảng viên.');
      rememberLecturer(user);
      document.getElementById('lecturerLoginPassword').value = '';
      clearLecturerTabSession();
      closeLoginGate();
      window.location.reload();
    } catch (error) {
      showGateError('Đăng nhập thất bại', error.message, { focus: true });
    } finally {
      lecturerSignInPending = false;
      button.disabled = false;
    }
  });
  document.getElementById('gateDemoForm').addEventListener('submit', event => {
    event.preventDefault();
    loginAsLecturer(document.getElementById('gateEmailInput').value);
  });
  document.getElementById('gateReturn').addEventListener('click', closeLoginGate);
  document.getElementById('gateRetry').addEventListener('click', checkAuthentication);
  window.addEventListener('storage', event => {
    if (event.key === lecturerQuickLoginKey || event.key === null) renderSavedLecturers();
  });
  checkAuthentication();
}
