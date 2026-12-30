const {chromium}=require(process.argv[2]),fs=require('node:fs'),assert=require('node:assert/strict');
const base=process.argv[3],fixture=require('./Fixtures/demo-v2.json');
(async()=>{
const b=await chromium.launch({channel:'chrome'});try{
const p=await b.newPage();p.setDefaultTimeout(6000);
await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();return r.continue()});
assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
const originals=await (await p.request.get(base+'/api/lecturer/classes')).json();
assert.equal(originals.length,1);
const a=originals[0].id, extra=[];
for(let i=0;i<5;i++){
 const response=await p.request.post(base+'/api/lecturer/classes',{data:{classCode:'QA-P1A-'+i,className:'Phân tích thiết kế và phát triển hệ thống thông tin nhóm '+(i+2),subjectId:fixture.subjectId,semester:'Học kỳ 1',academicYear:'2026–2027',room:'C1.30'+i}});
 assert.ok(response.ok(),await response.text());extra.push((await response.json()).classId);
}
const dir=process.env.ICTU_CLASS_RESULTS||'uat-results/V4_P1A_ACTUAL';fs.mkdirSync(dir,{recursive:true});
const trial=extra[1];
assert.ok((await p.request.post(base+'/api/lecturer/classes/'+trial+'/enroll',{data:{studentCode:'QA90001',studentName:'Nguyễn Sinh Viên Thử',studentEmail:'qa90001@ictu.edu.vn',administrativeClass:'QA-K23'}})).ok());
const imported=await p.request.post(base+'/api/lecturer/classes/'+trial+'/import-students',{multipart:{file:{name:'qa.csv',mimeType:'text/csv',buffer:Buffer.from('StudentCode,StudentName,Class,Email\nQA90002,Trần Kiểm Thử,QA-K23,qa90002@ictu.edu.vn')}}});
assert.ok(imported.ok(),await imported.text());
let roster=await (await p.request.get(base+'/api/lecturer/classes/'+trial)).json();
assert.ok(roster.students.some(s=>s.studentCode==='QA90001')&&roster.students.some(s=>s.studentCode==='QA90002'));
assert.ok((await p.request.delete(base+'/api/lecturer/classes/'+trial+'/students/QA90001')).ok());
roster=await (await p.request.get(base+'/api/lecturer/classes/'+trial)).json();
assert.ok(!roster.students.some(s=>s.studentCode==='QA90001'));
console.log('PASS real API create five, enroll, CSV import, delete/readback');
for(const width of [1366,1920,768,360]){
await p.setViewportSize({width,height:width===1366?768:width===1920?1080:width===360?800:900});await p.goto(base+'/');
await p.waitForSelector('#loginGateOverlay',{state:'hidden'});
if(width<1024)await p.click('#sidebarOpen');
if(width<1024){
 await p.keyboard.press('Escape');
 assert.ok(await p.locator('#sidebarOpen').evaluate(e=>e===document.activeElement));
 await p.click('#sidebarOpen');
}
const nav=p.locator('#sidebarNav .side-nav-btn');
assert.equal(await nav.count(),11);
assert.equal(await nav.evaluateAll(nodes=>nodes.filter(e=>e.getClientRects().length>0).length),11);
const alignment=await p.evaluate(()=>{
 const brand=document.querySelector('#mainSidebar .portal-brand').getBoundingClientRect(),head=document.querySelector('.portal-topbar').getBoundingClientRect();
 return {brandBottom:brand.bottom,headerBottom:head.bottom,brandHeight:brand.height,headerHeight:head.height};
});
console.log('alignment',width,JSON.stringify(alignment));
assert.ok(Math.abs(alignment.brandBottom-alignment.headerBottom)<=1);
await p.locator('#sidebarNav button[onclick="switchTab(\'classes\')"]').click();
await p.waitForSelector('.class-workspace-row');
assert.equal(await p.locator('#sidebarNav .side-nav-btn.active').count(),1);
assert.equal(await p.locator('#sidebarNav .side-nav-btn[aria-current=page]').count(),1);
assert.equal(await p.locator('.class-workspace-row').count(),6);
await p.waitForTimeout(200);
await p.evaluate(()=>{window.scrollTo(0,0);document.querySelector('#lecturerMain').scrollTo(0,0)});
await p.screenshot({path:dir+'/list-'+width+'.png'});
await p.screenshot({path:'uat-results/V4_CONVERGENCE/alignment-'+width+'.png'});
await p.locator('[data-class-id="'+a+'"]').click();
await p.waitForSelector('#classDetailsCard:not(.hidden)');
await p.waitForFunction(id=>selectedClassId===id,a);
await p.selectOption('#classContextSelect',String(extra[0]));
await p.waitForFunction(id=>selectedClassId===id,extra[0]);
await p.selectOption('#classContextSelect',String(a));
await p.waitForFunction(id=>selectedClassId===id,a);
assert.equal(await p.locator('#classStudentsTableBody').evaluate(e=>e.closest('table').querySelectorAll('thead th').length),7);
assert.ok(await p.isVisible('button[onclick="openEnrollStudentModal()"]'));
if(width===1366){
 await p.click('button[onclick="openEnrollStudentModal()"]');
 await p.fill('#enrollStudentCode','QA91001');await p.fill('#enrollStudentName','Nguyễn Thử Giao Diện');await p.fill('#enrollStudentEmail','qa91001@ictu.edu.vn');
 await p.locator('#enrollStudentModal button[type=submit]').click();
 await p.waitForSelector('#classStudentsTableBody button[aria-label="Xóa sinh viên QA91001"]');
 await p.setInputFiles('#importStudentsExcelInput',{name:'ui.csv',mimeType:'text/csv',buffer:Buffer.from('StudentCode,StudentName,Class,Email\nQA91002,Trần Import Giao Diện,QA-K23,qa91002@ictu.edu.vn')});
 await p.waitForSelector('#classStudentsTableBody button[aria-label="Xóa sinh viên QA91002"]');
 await p.click('#classStudentsTableBody button[aria-label="Xóa sinh viên QA91001"]');
 await p.click('#staffCancel');
 assert.equal(await p.locator('#classStudentsTableBody button[aria-label="Xóa sinh viên QA91001"]').count(),1);
 await p.click('#classStudentsTableBody button[aria-label="Xóa sinh viên QA91001"]');await p.click('#staffAccept');
 await p.waitForSelector('#classStudentsTableBody button[aria-label="Xóa sinh viên QA91001"]',{state:'detached'});
 console.log('PASS UI enroll, CSV file input, cancel/delete');
}
const before=await p.evaluate(()=>selectedClassId);
let allowSuccess;
const delayedSuccess=new Promise(r=>allowSuccess=r);
await p.route('**/api/lecturer/classes/'+extra[0],async r=>{await delayedSuccess;await r.continue()});
await p.evaluate(id=>{showClassDetail(id)},extra[0]);
assert.equal(await p.evaluate(()=>selectedClassId),before);
allowSuccess();
await p.waitForFunction(id=>selectedClassId===id,extra[0]);
await p.unroute('**/api/lecturer/classes/'+extra[0]);
let resume;
const closing=new Promise(r=>resume=r);
await p.route('**/api/lecturer/classes/'+extra[0],async r=>{await closing;await r.continue()});
await p.evaluate(id=>{showClassDetail(id);closeClassDetails()},extra[0]);
resume();
await p.waitForTimeout(200);
assert.equal(await p.evaluate(()=>selectedClassId),null);
assert.ok(await p.isHidden('#classDetailsCard'));
await p.unroute('**/api/lecturer/classes/'+extra[0]);
await p.evaluate(id=>showClassDetail(id),a);
assert.equal(await p.evaluate(()=>selectedClassId),a);
let release;
const hold=new Promise(r=>release=r);
await p.route('**/api/lecturer/classes/999999',async r=>{await hold;await r.fulfill({status:503,json:{success:false}})});
await p.evaluate(()=>{showClassDetail(999999)});
assert.equal(await p.evaluate(()=>selectedClassId),before);
release();
await p.waitForSelector('#floatingToastContainer [data-toast-type=danger]');
assert.equal(await p.evaluate(()=>selectedClassId),before);
await p.unroute('**/api/lecturer/classes/999999');
await p.locator('#floatingToastContainer [data-toast-type=danger] button').click();
assert.ok(await p.locator('#mainSidebar .portal-brand img').evaluate(e=>e.naturalWidth>0));
assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
assert.ok(await p.locator('#classStudentsTableBody').evaluate(e=>{
 const cells=[...e.closest('table').querySelectorAll('thead th')];
 return cells.every((cell,i)=>i===0||cell.getBoundingClientRect().left>=cells[i-1].getBoundingClientRect().right-1)&&cells.every(cell=>cell.scrollWidth<=cell.clientWidth+1);
}));
await p.locator('#classDetailsCard').evaluate(e=>{e.tabIndex=-1;e.focus({preventScroll:true})});
await p.evaluate(()=>{document.querySelectorAll('.ui-table-wrap').forEach(e=>e.scrollLeft=0);document.querySelectorAll('#floatingToastContainer button').forEach(e=>e.click())});
await p.evaluate(()=>{window.scrollTo(0,0);document.querySelector('#lecturerMain').scrollTo(0,0);document.querySelector('.portal-workspace').scrollTo(0,0)});
await p.screenshot({path:dir+'/classes-'+width+'.png',fullPage:false,maskColor:'#e2e8f0',mask:[p.locator('#sidebarUserEmail')]});
const wrap=p.locator('#classDetailsCard .ui-table-wrap');
await wrap.evaluate(e=>e.scrollLeft=e.scrollWidth);
const remove=p.locator('#classStudentsTableBody button').first();
assert.ok(await remove.evaluate(e=>{const a=e.getBoundingClientRect(),b=e.closest('.ui-table-wrap').getBoundingClientRect();return a.left>=b.left&&a.right<=b.right}));
await p.screenshot({path:dir+'/roster-right-'+width+'.png',fullPage:false});
await p.click('.class-context-bar button');
await p.fill('#classWorkspaceSearch','not-a-real-class');
assert.equal(await p.locator('.class-workspace-row:visible').count(),0);
if(width===1366){
 const targets=await nav.evaluateAll(nodes=>nodes.map(e=>e.getAttribute('onclick').match(/switchTab\('([^']+)'\)/)[1]));
 for(const tab of targets){
   await p.locator('#sidebarNav button[onclick="switchTab(\''+tab+'\')"]').click();
   await p.waitForSelector('#tab-'+tab+':visible');
   assert.equal(await p.locator('.tab-content:visible').count(),1);
 }
 console.log('PASS all eleven navigation tasks visible through click');
}
console.log(width,'PASS sidebar count, roster columns, select, close, filter');
}
await p.request.post(base+'/api/auth/logout');
assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturerUnassigned}})).ok());
await p.goto(base+'/');await p.waitForLoadState('networkidle');
await p.evaluate(()=>switchTab('classes'));await p.waitForLoadState('networkidle');
assert.equal(await p.locator('.class-workspace-row').count(),0);
assert.equal(await p.locator('#classListCount').textContent(),'0 lớp');
console.log('PASS real zero/one/multiple class fixtures');
}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
