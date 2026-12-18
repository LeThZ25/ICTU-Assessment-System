// Run: node backend_api/Tests/AdminStudentPasswordRegression.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function element(tag = '') {
  return {
    tag, value: '', textContent: '', hidden: false, disabled: false, children: [], handlers: new Map(),
    classList: { toggle() {} },
    addEventListener(event, handler) { this.handlers.set(event, handler); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren() { this.children = []; },
    scrollIntoView() {}, focus() {},
  };
}
const elements = new Map();
const get = id => {
  if (!elements.has(id)) elements.set(id, element());
  return elements.get(id);
};
const form = get('userForm');
form.querySelector = () => get('userFormSubmit');
form.reset = () => { get('userPassword').value = ''; };
const student = {
  id: 123, role: 'Student', studentCode: 'DTC909090901',
  email: 'dtc909090901@ictu.edu.vn', fullName: 'Synthetic student', isActive: true,
};
const requests = [];
const context = vm.createContext({
  document: { getElementById: get, querySelectorAll: () => [], createElement: element },
  setTimeout: () => 0, clearTimeout() {},
  async fetch(path, { method = 'GET', body } = {}) {
    if (body) requests.push({ path, method, payload: JSON.parse(body) });
    const data = path === '/api/auth/session' ? { user: { role: 'Admin', email: 'admin@test.invalid' } }
      : method === 'GET' && path === '/api/admin/users' ? [student] : [];
    return { ok: true, status: 200, json: async () => data };
  },
});
vm.runInContext(readFileSync(new URL('../wwwroot/js/admin.js', import.meta.url), 'utf8'), context);
await new Promise(resolve => setImmediate(resolve));

const visible = () => {
  assert.equal(get('userPasswordField').hidden, false);
  assert.equal(get('userPasswordHelp').hidden, false);
  assert.equal(get('userPassword').disabled, false);
};
const submit = () => form.handlers.get('submit')({ preventDefault() {} });
const edit = () => {
  const button = get('usersBody').children[0].children.flatMap(c => c.children).find(c => c.tag === 'button');
  assert.ok(button, 'Student row has an edit button');
  button.handlers.get('click')();
};

get('newUserButton').handlers.get('click')();
assert.equal(get('userRole').value, 'Student');
assert.equal(get('userStudentCode').required, true);
visible();
get('userFullName').value = student.fullName;
get('userEmail').value = student.email;
get('userStudentCode').value = student.studentCode;
const initial = randomUUID();
get('userPassword').value = initial;
await submit();
assert.deepEqual(requests.at(-1), {
  path: '/api/admin/users', method: 'POST',
  payload: { fullName: student.fullName, email: student.email, role: 'Student', studentCode: student.studentCode,
    department: '', title: '', isActive: true, password: initial },
});

edit();
visible();
assert.equal(get('userPassword').value, '');
const replacement = randomUUID();
get('userPassword').value = replacement;
await submit();
assert.equal(requests.at(-1).method, 'PUT');
assert.equal(requests.at(-1).path, '/api/admin/users/123');
assert.equal(requests.at(-1).payload.password, replacement);
edit();
await submit();
assert.equal(requests.at(-1).payload.password, null);

get('newUserButton').handlers.get('click')();
for (const role of ['Lecturer', 'Admin', 'Student']) {
  get('userRole').value = role;
  get('userRole').handlers.get('change')();
  visible();
  assert.equal(get('userStudentCode').required, role === 'Student');
}
const html = readFileSync(new URL('../wwwroot/admin.html', import.meta.url), 'utf8');
assert.match(html, /id="userPassword"[^>]*type="password"[^>]*autocomplete="new-password"[^>]*minlength="12"[^>]*maxlength="128"/);
console.log('PASS: Admin can set or reset an optional Student password; blank editing keeps the existing password.');
