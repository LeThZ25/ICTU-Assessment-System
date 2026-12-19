import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const elements = {};
function element(id) {
  return elements[id] ??= { value: '1', classList: { remove() {} }, querySelector: () => null, querySelectorAll: () => [] };
}
let submissions;
const context = vm.createContext({
  document: { getElementById: element },
  fetch: async () => ({ ok: true, json: async () => ({ session: { status: 'Closed' }, hasApprovedRubric: true, submissions }) })
});
for (const file of ['schedule', 'lcms-flows']) {
  vm.runInContext(readFileSync(new URL('../wwwroot/js/' + file + '.js', import.meta.url), 'utf8'), context);
}
const home = { id: 1, status: 'Submitted', result: 'Pending', hasFrozenRubric: false };
submissions = [home];
await context.loadHomeSubmissions(1);
const panel = element('homeSubmissionPanel-1');
assert.ok(!panel.innerHTML.includes('data-home-ai') && panel.innerHTML.includes('chấm thủ công'), 'legacy homework');
submissions.push({ ...home, id: 2, hasFrozenRubric: true }, { ...home, id: 3, hasFrozenRubric: true, aiSuggestedResult: 'Fail' });
await context.loadHomeSubmissions(1);
assert.ok(panel.innerHTML.includes('data-home-ai-all') && !panel.innerHTML.includes('data-home-ai="1"'));
assert.ok(panel.innerHTML.includes('data-home-ai="2"') && panel.innerHTML.includes('data-home-confirm-ai="3"'));
assert.ok(!panel.innerHTML.includes('bị gắn cờ'));
for (const gradingMode of ['manual', 'rubric', 'preliminary']) {
  submissions = [{ id: 1, gradingMode, status: 'Submitted' }];
  await context.loadLcmsCodeSubmissions();
  const html = element('lcmsCodeSubmissionList').innerHTML;
  assert.ok(html.includes('data-code-action="confirm"'));
  assert.equal(html.includes('data-code-action="ai"'), gradingMode !== 'manual');
  assert.ok(html.includes({ manual: 'chấm thủ công', rubric: 'rubric', preliminary: 'sơ bộ' }[gradingMode]));
}
console.log('PASS: grading controls follow individual snapshots and unflagged suggestions');
