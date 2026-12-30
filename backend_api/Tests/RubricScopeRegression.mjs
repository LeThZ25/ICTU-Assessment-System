import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const elements = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    value: '', innerHTML: '', textContent: '', disabled: false,
    classList: { add() {}, remove() {} }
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
element('aiRubricTargetKind').value = 'assessment';
const loadAgain = context.aiRubricLoadTargets();
pending.at(-1).resolve({ exams: [{ id: 21, title: 'One' }, { id: 22, title: 'Two' }] });
await loadAgain;
element('aiRubricTargetSelect').value = 'exam:21';
const pendingGeneration = context.aiRubricGenerate();
const oldGenerationRequest = pending.at(-1);
assert.equal(JSON.parse(oldGenerationRequest.options.body).examId, 21);
element('aiRubricTargetSelect').value = 'exam:22';
const switchedList = context.aiRubricOnTargetChanged();
pending.at(-1).resolve({ rubrics: [] });
await switchedList;
assert.equal(element('aiRubricGenerateBtn').disabled, true, 'do not duplicate an active request');
oldGenerationRequest.resolve({ rubric: { id: 98 } });
await pendingGeneration;
assert.equal(element('aiRubricGenerateBtn').disabled, false, 'changing only assessment must not leave generate disabled');
assert.equal(vm.runInContext('aiRubricCurrent', context), null);
console.log('PASS: target merge, examId payload, stale target/list/generation and button state');

// Exercise the real approval function with edited and original rubric values.
const flows = fs.readFileSync(new URL('../wwwroot/js/lcms-flows.js', import.meta.url), 'utf8');
const questionScope = flows.slice(flows.indexOf('let rubricBusy ='), flows.indexOf('async function generateLcmsRubricDraft()'));
vm.runInContext('let rubricTargetLoadSeq = 0;\n' + questionScope, context);
const approval = flows.slice(flows.indexOf('async function approveLcmsRubricDraft()'), flows.indexOf('async function loadLcmsRoomSessions()'));
vm.runInContext('let currentRubricDraft = "draft-1";\n' + approval, context);
const row = {
  dataset: { title: 'Knowledge', points: '10', originalRubric: 'Original barem' },
  querySelector: selector => ({ value: selector === '.rubric-guide' ? '' : selector === '.rubric-clo' ? 'CLO1' : 'Edited question' })
};
context.document.querySelectorAll = () => [row];
const countBeforeBlank = pending.length;
await context.approveLcmsRubricDraft();
assert.equal(pending.length, countBeforeBlank, 'clearing a guide cannot submit the old AI copy');
assert.match(element('rubricDraftStatus').textContent, /barem/);
vm.runInContext('currentRubricDraft = "draft-2"', context);
row.querySelector = selector => ({ value: selector === '.rubric-guide' ? 'Edited barem' : selector === '.rubric-clo' ? 'CLO1' : 'Edited question' });
const edited = context.approveLcmsRubricDraft();
assert.equal(JSON.parse(pending.at(-1).options.body).questions[0].rubric, 'Edited barem');
pending.at(-1).resolve({ message: 'Approved' });
await edited;
console.log('PASS: approval rejects a cleared guide and sends an edited guide');

const parser = flows.slice(flows.indexOf('function parseLcmsRubricCriteria('), flows.indexOf('async function generateStudioDocumentQuestions()'));
const generator = flows.slice(flows.indexOf('async function generateLcmsRubricDraft()'), flows.indexOf('async function approveLcmsRubricDraft()'));
vm.runInContext(parser + generator, context);
element('docSubjectSelect').value = '2';
element('rubricDocumentSelect').value = '7';
element('rubricTargetSelect').value = 'exam:22';
element('rubricTargetKind').value = 'assessment';
element('rubricCriteriaInput').value = 'First | 2,5\nSecond | 7.5';
const generatedDraft = context.generateLcmsRubricDraft();
assert.deepEqual(JSON.parse(pending.at(-1).options.body).criteria,
  [{ title: 'First', points: 2.5 }, { title: 'Second', points: 7.5 }]);
pending.at(-1).resolve({ draftId: 'draft-3', questions: [] });
await generatedDraft;
assert.ok(Number.isNaN(context.parseLcmsRubricCriteria('Invalid | 1,2,3')[0].points));
assert.ok(Number.isNaN(context.parseLcmsRubricCriteria('Invalid | 2,5 | extra')[0].points));
console.log('PASS: two decimal separators in real draft generation; malformed criteria rejected');
