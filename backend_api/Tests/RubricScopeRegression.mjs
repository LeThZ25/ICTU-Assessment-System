import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    value: '', innerHTML: '', textContent: '', disabled: false,
    classList: { add() {} }
  });
  return elements.get(id);
}
const pending = [];
const context = vm.createContext({
  document: { getElementById: element, querySelectorAll: () => [] },
  loadRubricDocuments: async () => {},
  lcmsEscape: String,
  lcmsFillSelect: (el, items) => { el.items = items; el.value = ''; },
  lcmsJson: (url, options) => new Promise((resolve, reject) => pending.push({ url, options, resolve, reject })),
  confirm: () => true
});
vm.runInContext(fs.readFileSync(new URL('../wwwroot/js/ai-rubrics.js', import.meta.url), 'utf8'), context);
element('docSubjectSelect').value = '1';
element('aiRubricTargetKind').value = 'assessment';
element('aiRubricTargetSelect').value = 'exam:99';
const first = context.aiRubricLoadTargets();
assert.equal(element('aiRubricTargetSelect').disabled, true);
assert.equal(element('aiRubricGenerateBtn').disabled, true);
assert.equal(context.aiRubricTargetQuery().id, 0);
element('docSubjectSelect').value = '2';
const second = context.aiRubricLoadTargets();
pending[1].resolve({ exams: [{ id: 22, title: 'Exam B' }], assessments: [{ id: 23, title: 'Assessment B' }] });
await second;
pending[0].resolve({ exams: [{ id: 11, title: 'Stale A' }] });
await first;
assert.deepEqual(Array.from(element('aiRubricTargetSelect').items, x => x.id), ['exam:22', 'assessment:23']);
assert.equal(element('aiRubricGenerateBtn').disabled, false);
element('aiRubricTargetSelect').value = 'exam:22';
assert.equal(context.aiRubricTargetQuery().key, 'examId');
const oldList = context.aiRubricLoadList();
element('aiRubricTargetSelect').value = 'assessment:23';
const newList = context.aiRubricLoadList();
pending[3].resolve({ rubrics: [] });
await newList;
const currentList = element('aiRubricList').innerHTML;
pending[2].resolve({ rubrics: [{ id: 11, questionText: 'STALE RUBRIC' }] });
await oldList;
assert.equal(element('aiRubricList').innerHTML, currentList);

element('aiRubricQuestion').value = 'Question text';
element('aiRubricExpected').value = 'Expected answer';
const generation = context.aiRubricGenerate();
assert.equal(JSON.parse(pending[4].options.body).inClassAssessmentId, 23);
element('aiRubricTargetKind').value = 'homework';
const switchKind = context.aiRubricLoadTargets();
pending[4].resolve({ rubric: { id: 99 } });
await generation;
assert.equal(element('aiRubricGenerateBtn').disabled, true, 'stale generation must not unlock a loading scope');
pending[5].resolve([]);
await switchKind;
assert.equal(element('aiRubricGenerateBtn').disabled, false);
assert.equal(vm.runInContext('aiRubricCurrent', context), null);
console.log('PASS: BUG-05 target merge, examId payload, stale target/list/generation guards');

// Exercise the real approval function with edited and original rubric values.
const flows = fs.readFileSync(new URL('../wwwroot/js/lcms-flows.js', import.meta.url), 'utf8');
const approval = flows.slice(flows.indexOf('async function approveLcmsRubricDraft()'), flows.indexOf('async function loadLcmsRoomSessions()'));
vm.runInContext('let currentRubricDraft = "draft-1";\n' + approval, context);
const row = {
  dataset: { title: 'Knowledge', points: '10', originalRubric: 'Original barem' },
  querySelector: selector => ({ value: selector === '.rubric-guide' ? '' : selector === '.rubric-clo' ? 'CLO1' : 'Edited question' })
};
context.document.querySelectorAll = () => [row];
const approve = context.approveLcmsRubricDraft();
assert.equal(JSON.parse(pending[6].options.body).questions[0].rubric, 'Original barem');
pending[6].resolve({ message: 'Approved' });
await approve;
vm.runInContext('currentRubricDraft = "draft-2"', context);
row.querySelector = selector => ({ value: selector === '.rubric-guide' ? 'Edited barem' : selector === '.rubric-clo' ? 'CLO1' : 'Edited question' });
const edited = context.approveLcmsRubricDraft();
assert.equal(JSON.parse(pending[7].options.body).questions[0].rubric, 'Edited barem');
pending[7].resolve({ message: 'Approved' });
await edited;
console.log('PASS: BUG-04 approval sends original or edited rubric');
