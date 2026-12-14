// Run: node backend_api/Tests/LoginGateRegression.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const elements = new Map();
const element = id => {
  if (!elements.has(id)) {
    const classes = new Set();
    elements.set(id, { hidden: false, value: '', textContent: '',
      classList: { add: x => classes.add(x), remove: x => classes.delete(x), contains: x => classes.has(x) } });
  }
  return elements.get(id);
};
const errors = [];
const calls = [];
let user = { email: 'unassigned@ictu.edu.vn', fullName: 'Unassigned lecturer', role: 'Lecturer' };
const context = vm.createContext({ URL, Promise, setTimeout: fn => fn(),
  document: { getElementById: element },
  window: { location: { href: 'https://example.test/index.html' } },
  history: { replaceState() {} }, console: { error: (...args) => errors.push(args) },
  currentUser: null,
  loadNotifications: () => { throw new Error('Invalid notification storage'); },
  initSignalR: () => { throw new Error('Monitoring startup failure'); },
  loadClasses: () => calls.push('classes'), loadSchedule: () => calls.push('schedule'),
  loadGroupedQuestionBank: () => calls.push('questions'), loadExams: () => calls.push('exams'),
  initStudioQuestionsIfEmpty: () => Promise.reject(new Error('Editor failure'))
});
vm.runInContext(readFileSync(new URL('../wwwroot/js/auth.js', import.meta.url), 'utf8'), context);
context.fetchLecturerSession = async () => user;
context.loadLecturerDemoAccounts = async () => {};
context.renderSavedLecturers = () => {};
context.clearLecturerTabSession = () => {};
await context.checkAuthentication();
await new Promise(resolve => setImmediate(resolve));
assert.equal(element('loginGateOverlay').hidden, true);
assert.equal(element('sidebarUserEmail').textContent, user.email);
assert.deepEqual(calls.sort(), ['classes', 'exams', 'questions', 'schedule']);
assert.equal(errors.length, 3);
console.log('PASS: verified session closes gate despite notification, monitoring and editor failures; remaining data loads continue');
await context.openLoginModal();
assert.equal(element('loginGateOverlay').hidden, false);
assert.equal(element('gateReturn').hidden, false);
await context.checkAuthentication();
assert.equal(element('loginGateOverlay').hidden, true);
console.log('PASS: account switch reopens gate and returning to verified session closes it');
user = null;
await context.checkAuthentication();
assert.equal(element('loginGateOverlay').hidden, false);
assert.equal(element('gateReturn').hidden, true);
console.log('PASS: unauthenticated session still requires login');
assert.match(readFileSync(new URL('../wwwroot/css/lecturer.css', import.meta.url), 'utf8'),
  /#loginGateOverlay\[hidden\]\s*\{\s*display:\s*none\s*!important/);
console.log('PASS: hidden gate cannot be displayed by utility CSS');
