(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  let users = [];
  let classes = [];
  let audits = [];
  let currentUserEmail = '';
  let toastTimer;

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers }
    });
    const data = await response.json().catch(() => null);
    if (response.status === 429) throw new Error('Đã thử đăng nhập nhiều lần. Vui lòng đợi một phút rồi thử lại.');
    if (!response.ok) throw new Error(data?.message || data?.Message || `Máy chủ trả lỗi ${response.status}`);
    return data;
  }

  function notify(message, isError = false) {
    const toast = $('statusToast');
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function cell(row, text) {
    const td = document.createElement('td');
    if (text != null) td.textContent = String(text);
    row.append(td);
    return td;
  }

  function roleName(role) {
    return { Admin: 'Quản trị viên', Lecturer: 'Giảng viên', Student: 'Sinh viên' }[role] || role;
  }

  let activeRoleFilter = 'ALL';

  function updateRoleCounts() {
    const counts = {
      ALL: users.length,
      Admin: users.filter(u => u.role === 'Admin').length,
      Lecturer: users.filter(u => u.role === 'Lecturer').length,
      Student: users.filter(u => u.role === 'Student').length
    };
    document.querySelectorAll('#userRoleTabs [data-count]').forEach(el => {
      const key = el.getAttribute('data-count');
      el.textContent = String(counts[key] ?? 0);
    });
  }

  document.querySelectorAll('#userRoleTabs .role-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      activeRoleFilter = btn.getAttribute('data-role') || 'ALL';
      document.querySelectorAll('#userRoleTabs .role-tab').forEach(b => b.classList.toggle('active', b === btn));
      renderUsers();
    });
  });

  function renderUsers() {
    updateRoleCounts();
    const needle = $('userSearch').value.trim().toLocaleLowerCase('vi');
    const matches = users.filter(user =>
      (activeRoleFilter === 'ALL' || user.role === activeRoleFilter) &&
      [user.fullName, user.email, user.studentCode]
        .some(text => String(text || '').toLocaleLowerCase('vi').includes(needle)));
    const body = $('usersBody');
    body.replaceChildren();
    $('usersEmpty').hidden = matches.length > 0;
    for (const user of matches) {
      const row = document.createElement('tr');
      const identity = cell(row);
      identity.append(element('strong', user.fullName), element('small', user.email));
      const role = cell(row);
      role.append(element('span', roleName(user.role), 'badge'));
      cell(row, user.studentCode || '—');
      const status = cell(row);
      status.append(element('span', user.isActive ? 'Đang hoạt động' : 'Đã khóa',
        `badge ${user.isActive ? 'active' : 'inactive'}`));
      const action = cell(row);
      const button = element('button', 'Chỉnh sửa', 'secondary');
      button.type = 'button';
      button.addEventListener('click', () => openEditor(user));
      action.append(button);
      body.append(row);
    }
  }

  function renderClasses() {
    const body = $('classesBody');
    body.replaceChildren();
    $('classesEmpty').hidden = classes.length > 0;
    const lecturers = users.filter(u => u.role === 'Lecturer' && u.isActive);
    for (const course of classes) {
      const row = document.createElement('tr');
      const classCell = cell(row);
      classCell.append(element('strong', course.classCode), element('small', course.className));
      const subject = cell(row);
      subject.append(element('strong', course.subjectCode), element('small', course.subjectName));
      const assigned = cell(row);
      assigned.append(element('strong', course.lecturerName || 'Chưa phân công'),
        element('small', course.lecturerEmail || ''));
      const action = cell(row);
      const wrapper = element('div', null, 'class-action');
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Giảng viên phụ trách lớp ${course.classCode}`);
      select.append(new Option('Chọn giảng viên', ''));
      for (const lecturer of lecturers) {
        const option = new Option(`${lecturer.fullName} (${lecturer.email})`, lecturer.id);
        if (lecturer.email.toLowerCase() === (course.lecturerEmail || '').toLowerCase()) option.selected = true;
        select.append(option);
      }
      const save = element('button', 'Lưu phân công', 'secondary');
      save.type = 'button';
      save.addEventListener('click', async () => {
        if (!select.value) return notify('Hãy chọn giảng viên đang hoạt động.', true);
        save.disabled = true;
        try {
          await api(`/api/admin/classes/${course.id}/lecturer`, {
            method: 'PUT', body: JSON.stringify({ lecturerUserId: Number(select.value) })
          });
          await refresh();
          notify(`Đã cập nhật giảng viên lớp ${course.classCode}.`);
        } catch (error) { notify(error.message, true); }
        finally { save.disabled = false; }
      });
      wrapper.append(select, save);
      action.append(wrapper);
      body.append(row);
    }
  }

  function renderAudits() {
    const body = $('auditBody');
    body.replaceChildren();
    $('auditEmpty').hidden = audits.length > 0;
    for (const entry of audits) {
      const row = document.createElement('tr');
      cell(row, new Date(entry.changedAtUtc).toLocaleString('vi-VN'));
      cell(row, { CreateAccount: 'Thêm tài khoản', UpdateAccount: 'Cập nhật tài khoản',
        ResetPassword: 'Đặt lại mật khẩu', AssignLecturer: 'Phân công giảng viên' }[entry.action] || entry.action);
      cell(row, entry.actorEmail);
      cell(row, `${entry.targetType} #${entry.targetId}`);
      const detailsCell = cell(row);
      const details = element('details', null, 'details');
      details.append(element('summary', 'Xem thay đổi'));
      details.append(element('pre', `Trước\n${entry.beforeJson || '—'}\n\nSau\n${entry.afterJson}`));
      detailsCell.append(details);
      body.append(row);
    }
  }

  function updateStudentField() {
    const student = $('userRole').value === 'Student';
    $('studentCodeField').hidden = !student;
    $('userStudentCode').required = student;
    $('userPasswordField').hidden = student;
    $('userPasswordHelp').hidden = student;
    $('userPassword').disabled = student;
  }

  function openEditor(user = null) {
    $('editUserId').value = user?.id ?? '';
    $('userEditorTitle').textContent = user ? `Cập nhật ${user.fullName}` : 'Thêm tài khoản';
    $('userFullName').value = user?.fullName || '';
    $('userEmail').value = user?.email || '';
    $('userEmail').readOnly = Boolean(user);
    $('userRole').value = user?.role || 'Student';
    $('userStudentCode').value = user?.studentCode || '';
    $('userStudentCode').readOnly = Boolean(user?.role === 'Student');
    $('userDepartment').value = user?.department || '';
    $('userTitle').value = user?.title || '';
    $('userActive').checked = user?.isActive ?? true;
    $('userPassword').value = '';
    updateStudentField();
    $('userEditor').hidden = false;
    $('userEditor').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('userFullName').focus({ preventScroll: true });
  }

  function closeEditor() {
    $('userEditor').hidden = true;
    $('userForm').reset();
  }

  async function saveUser(event) {
    event.preventDefault();
    const id = $('editUserId').value;
    const payload = {
      fullName: $('userFullName').value.trim(), email: $('userEmail').value.trim(),
      role: $('userRole').value, studentCode: $('userStudentCode').value.trim(),
      department: $('userDepartment').value.trim(), title: $('userTitle').value.trim(),
      isActive: $('userActive').checked,
      password: $('userRole').value === 'Student' ? null : $('userPassword').value || null
    };
    const button = $('userForm').querySelector('button[type=submit]');
    button.disabled = true;
    try {
      await api(id ? `/api/admin/users/${id}` : '/api/admin/users', {
        method: id ? 'PUT' : 'POST', body: JSON.stringify(payload)
      });
      closeEditor();
      if (payload.password && payload.email.toLowerCase() === currentUserEmail.toLowerCase()) {
        const session = await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' });
        if (session.status === 401) { location.reload(); return; }
      }
      await refresh();
      notify('Đã lưu tài khoản và cập nhật nhật ký.');
    } catch (error) { notify(error.message, true); }
    finally { button.disabled = false; }
  }

  async function refresh() {
    [users, classes, audits] = await Promise.all([
      api('/api/admin/users'), api('/api/admin/classes'), api('/api/admin/audit?limit=100')
    ]);
    renderUsers();
    renderClasses();
    renderAudits();
  }

  async function showWorkspace() {
    const session = await api('/api/auth/session');
    if (session.user?.role !== 'Admin') throw new Error('Tài khoản hiện tại không có quyền quản trị.');
    currentUserEmail = session.user.email;
    $('signedInAs').textContent = currentUserEmail;
    await refresh();
    $('loginPanel').hidden = true;
    $('adminWorkspace').hidden = false;
    $('logoutButton').hidden = false;
  }

  function selectPanel(panelId) {
    for (const button of document.querySelectorAll('.tabs button')) {
      const current = button.dataset.panel === panelId;
      button.setAttribute('aria-current', current ? 'page' : 'false');
      $(button.dataset.panel).hidden = !current;
    }
    closeEditor();
  }

  document.querySelectorAll('.tabs button').forEach(button =>
    button.addEventListener('click', () => selectPanel(button.dataset.panel)));
  $('userSearch').addEventListener('input', renderUsers);
  $('newUserButton').addEventListener('click', () => openEditor());
  $('cancelEditButton').addEventListener('click', closeEditor);
  $('cancelEditBottom').addEventListener('click', closeEditor);
  $('userRole').addEventListener('change', updateStudentField);
  $('userForm').addEventListener('submit', saveUser);
  $('reloadButton').addEventListener('click', () => refresh().then(() => notify('Đã tải lại dữ liệu.'))
    .catch(error => notify(error.message, true)));
  $('adminShowPassword').addEventListener('change', event => {
    $('adminLoginPassword').type = event.target.checked ? 'text' : 'password';
  });
  $('adminPasswordForm').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type="submit"]');
    button.disabled = true;
    $('adminLoginError').textContent = '';
    try {
      await api('/api/auth/password-login', { method: 'POST', body: JSON.stringify({
        email: $('adminLoginEmail').value.trim(), password: $('adminLoginPassword').value, portal: 'Admin'
      }) });
      $('adminLoginPassword').value = '';
      await showWorkspace();
    } catch (error) {
      $('adminLoginError').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  $('demoLoginForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      await api('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email: $('demoEmail').value.trim(), requireLecturer: false })
      });
      await showWorkspace();
    } catch (error) { notify(error.message, true); }
  });
  $('logoutButton').addEventListener('click', async () => {
    try { await api('/api/auth/logout', { method: 'POST' }); }
    catch (error) { notify(error.message, true); return; }
    location.reload();
  });

  showWorkspace().catch(() => {
    $('loginPanel').hidden = false;
    $('adminWorkspace').hidden = true;
  });
})();
