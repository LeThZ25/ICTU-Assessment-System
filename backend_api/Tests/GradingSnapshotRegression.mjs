import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const elements = {};
function element(id) {
  return elements[id] ??= { value: '1', classList: { remove() {} }, querySelector: () => null, querySelectorAll: () => [] };
}
let submissions;
let roomMode = 'rubric';
let historicalSuggestions = {};
const context = vm.createContext({
  document: { getElementById: element },
  fetch: async () => ({ ok: true, json: async () => ({ session: { id: 1, status: 'Closed' },
    hasApprovedRubric: true, gradingMode: roomMode, submissions, previousAiSuggestions: historicalSuggestions }) })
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
submissions = [
  { ...home, id: 4, hasFrozenRubric: true, aiFlags: 'REVIEW_NO_SUGGESTION' },
  { ...home, id: 5, aiFlags: 'REVIEW_NO_SNAPSHOT', aiSuggestedResult: 'Fail' },
  { ...home, id: 6, result: 'Pass', gradedBy: 'Lecturer', rawPercent: 85 }
];
historicalSuggestions = { 6: 'Fail' };
await context.loadHomeSubmissions(1);
assert.ok(panel.innerHTML.includes('REVIEW_NO_SUGGESTION') && panel.innerHTML.includes('REVIEW_NO_SNAPSHOT'));
assert.ok(!panel.innerHTML.includes('data-home-confirm-ai') && !panel.innerHTML.includes('data-home-ai="5"'));
assert.ok(panel.innerHTML.includes('AI từng đề xuất:</b> Không đạt') && panel.innerHTML.includes('Điểm 85%'));
submissions = [];
await context.loadHomeSubmissions(1);
assert.ok(panel.innerHTML.includes('Bài tập có rubric đã duyệt') && panel.innerHTML.includes('Chưa có sinh viên nộp bài'));
for (const gradingMode of ['manual', 'rubric', 'preliminary']) {
  roomMode = gradingMode;
  const roomText = { manual: 'cần chấm thủ công', rubric: 'rubric AI đã duyệt', preliminary: 'nhận xét sơ bộ' }[gradingMode];
  submissions = [];
  await context.loadLcmsCodeSubmissions();
  assert.ok(element('lcmsCodeSubmissionList').textContent.includes(roomText), 'room status even without submissions');
  submissions = [{ id: 1, gradingMode, status: 'Submitted' }];
  await context.loadLcmsCodeSubmissions();
  const html = element('lcmsCodeSubmissionList').innerHTML;
  assert.ok(html.includes(roomText) && html.includes('data-code-action="confirm"'));
  assert.equal(html.includes('data-code-action="ai"'), gradingMode !== 'manual');
  assert.ok(html.includes({ manual: 'chấm thủ công', rubric: 'rubric', preliminary: 'sơ bộ' }[gradingMode]));
}
console.log('PASS: grading controls follow individual snapshots and unflagged suggestions');
