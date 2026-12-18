// Run: node backend_api/Tests/GradesAndExportRegression.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const table = {};
const html = readFileSync(new URL('../wwwroot/student_web.html', import.meta.url), 'utf8');
const start = html.indexOf('    function renderHistoryTable(');
const end = html.indexOf('    function renderSystemSection(', start);
assert.ok(start >= 0 && end > start);
const scoreContext = vm.createContext({
  document: { getElementById: () => table },
  escapeHtmlText: value => String(value ?? '').replaceAll('<', '&lt;'),
});
vm.runInContext(html.slice(start, end), scoreContext);
const base = { examTitle: 'UAT', subjectName: 'Fixture', violationsCount: 0,
  aiFeedback: 'AI chưa chấm được bài này, chờ giảng viên chấm.' };
scoreContext.renderHistoryTable([{...base, score: 8.5, gradingStatus: 'Final', lecturerFeedback: '<Nhận xét của GV>'}]);
assert.match(table.innerHTML, /8\.5 \/ 10/);
assert.match(table.innerHTML, /&lt;Nhận xét của GV>/);
assert.doesNotMatch(table.innerHTML, /AI chưa chấm/);
scoreContext.renderHistoryTable([{...base, score: 8.5, gradingStatus: 'Final'}]);
assert.match(table.innerHTML, /Đã hoàn tất chấm điểm/);
assert.doesNotMatch(table.innerHTML, /AI chưa chấm/);
scoreContext.renderHistoryTable([{...base, score: null, gradingStatus: 'PendingReview', lecturerFeedback: 'Không công bố'}]);
assert.match(table.innerHTML, /Chờ chấm/);
assert.doesNotMatch(table.innerHTML, /Không công bố/);

const requests = [], actions = [], alerts = [], cleanups = [];
const csv = new Blob(['MSSV,Diem\nDTC-UAT,8.5\n'], {type:'text/csv'});
let status = 200, csvType = true, contentDisposition = '';
const context = vm.createContext({
  async fetch(path, options) {
    requests.push({path, options});
    return {
      ok: status === 200, status,
      headers: new Headers({'Content-Type': csvType ? 'text/csv; charset=utf-8' : 'text/html',
        'Content-Disposition': contentDisposition}),
      blob: async () => csv,
    };
  },
  alert: message => alerts.push(message),
  URL: { createObjectURL(blob) {assert.equal(blob,csv);return 'blob:fixture';},
    revokeObjectURL: url => cleanups.push(url) },
  setTimeout(cb) { cb(); },
  document: {
    body: { append(a) { a.added = true; } },
    createElement(tag) {
      assert.equal(tag, 'a');
      return { click() { assert.equal(this.added, true); actions.push([this.href, this.download]); },
        remove() { this.added = false; } };
    },
  },
});
vm.runInContext(readFileSync(new URL('../wwwroot/js/reports.js', import.meta.url), 'utf8'), context);
contentDisposition = "attachment; filename=default.csv; filename*=UTF-8''B%E1%BA%A3ng_%C4%91i%E1%BB%83m.csv";
await context.exportExcelScores('3');
contentDisposition = 'attachment; filename="CLO-server.csv"';
await context.exportCloReport(3);
assert.deepEqual(actions, [['blob:fixture', 'Bảng_điểm.csv'], ['blob:fixture', 'CLO-server.csv']]);
assert.deepEqual(requests.map(r => r.path), ['/api/lecturer/export-scores/3', '/api/lecturer/export-clo-report/3']);
assert.ok(requests.every(r => r.options.credentials === 'same-origin'));
assert.deepEqual(cleanups, ['blob:fixture', 'blob:fixture']);
status = 401;
await context.exportExcelScores(3);
assert.match(alerts.at(-1), /401/);
status = 200; csvType = false;
await context.exportCloReport(3);
assert.match(alerts.at(-1), /CSV/);
await context.exportCloReport(0);
assert.equal(actions.length, 2);
assert.equal(requests.length, 4);
console.log('PASS: final/pending Student comments; CSV and CLO download names, authentication and errors.');
