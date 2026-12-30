const {chromium}=require(process.argv[2]),fs=require('node:fs'),assert=require('node:assert/strict'),fixture=require('./Fixtures/demo-v2.json');
const base=process.argv[3],out='uat-results/V5_2_BATCH_D2/progress/after';fs.mkdirSync(out,{recursive:true});
const metrics=[];
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(6000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
for(const width of [1366,1920,768,360]){
await p.setViewportSize({width,height:width===1366?768:width===1920?1080:width===360?800:900});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});if(width<1024)await p.click('#sidebarOpen');await p.click('#sidebarNav button[onclick="switchTab(\'schedule\')"]');await p.waitForSelector('[data-eligibility-index]');await p.waitForTimeout(250);
assert.equal(await p.locator('#eligibilityTableBody').evaluate(e=>e.closest('table').querySelectorAll('thead th').length),9);
assert.equal(await p.locator('#eligibilitySummaryStats progress').count(),0); assert.ok((await p.locator('.eligibility-evidence').textContent()).includes('Chưa có bài'));
assert.equal(await p.locator('#tab-schedule button[onclick="openCreateHomeAssignmentModal()"]').count(),1);
assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
const region=p.locator('#tab-schedule .ui-table-wrap');
const geometry=await region.evaluate(w=>{const a=w.querySelector('tbody tr button').getBoundingClientRect(),b=w.getBoundingClientRect();return {client:w.clientWidth,scroll:w.scrollWidth,overflow:w.scrollWidth-w.clientWidth,actionClip:Math.max(0,Math.round(a.right-b.right))}});
metrics.push({width,...geometry});
if(width>=1024){assert.ok(geometry.overflow<=1);assert.equal(geometry.actionClip,0)}
else{
 assert.ok(geometry.overflow>0);
 assert.ok((await region.evaluate(e=>getComputedStyle(e,'::before').content)).includes('Xét duyệt'));
 await region.evaluate(e=>e.scrollLeft=e.scrollWidth);
}
const action=p.locator('[data-eligibility-index]').first();
await action.scrollIntoViewIfNeeded();
assert.ok(await action.evaluate(e=>{const a=e.getBoundingClientRect(),b=e.closest('.ui-table-wrap').getBoundingClientRect(),hit=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);return a.left>=b.left&&a.right<=b.right+1&&e.contains(hit)}));
await action.focus();assert.ok(await action.evaluate(e=>e===document.activeElement));
await p.keyboard.press('Enter');await p.waitForSelector('#overrideEligibilityModal:not(.hidden)');
await p.evaluate(()=>closeOverrideEligibilityModal());
if(width<1024)await region.screenshot({path:out+'/table-right-'+width+'.png'});
await region.evaluate(e=>e.scrollLeft=0);
console.log('GEOMETRY',width,JSON.stringify(geometry),'PASS action hit/focus/Enter');
await p.evaluate(()=>document.activeElement?.blur());await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:out+'/actual-'+width+'.png',mask:[p.locator('#sidebarUserEmail')],maskColor:'#e2e8f0'});
if(width===1366){
 const path=base+'/api/lecturer/classes/'+fixture.courseClassId+'/home-assignments';
 assert.equal((await (await p.request.get(path)).json()).length,0);
 for(let i=0;i<2;i++){const r=await p.request.post(path,{data:{...fixture.homeAssignments.grading,title:'Bài tập A3 '+i,deadlineUtc:new Date(Date.now()+86400000).toISOString(),isActive:true}});assert.ok(r.ok(),await r.text());await p.evaluate(()=>loadSchedule());assert.equal(await p.locator('#homeAssignmentsListContainer [data-home-assignment]').count(),i+1)}
 const reason='Kiểm thử ngoại lệ A3 trên lớp tổng hợp. Sinh viên đã bổ sung minh chứng theo yêu cầu của giảng viên, hoàn thành nhiệm vụ học tập và được xét dự thi trong phạm vi ca thử nghiệm này. Nội dung giải trình được giữ đầy đủ để đối chiếu lịch sử quyết định.';
 await p.locator('[data-eligibility-index]').first().click();await p.check('input[name=overrideDecisionRadio][value=Allow]');await p.fill('#overrideReasonText',reason);await p.click('#btnSaveOverride');await p.waitForSelector('#overrideEligibilityModal',{state:'hidden'});
 await p.waitForFunction(text=>document.querySelector('#eligibilityTableBody').textContent.includes(text),reason);
 const note=p.locator('#eligibilityTableBody tr').first().locator('td').nth(7);
 assert.ok(await note.evaluate(e=>getComputedStyle(e).whiteSpace==='normal'&&e.scrollHeight<=e.clientHeight+1));
 await region.screenshot({path:out+'/table-long-note-1366.png'});
 const d=await (await p.request.get(base+'/api/lecturer/classes/'+fixture.courseClassId+'/exam-eligibility')).json();assert.ok(d.students.some(s=>s.overrideDecision==='Allow'));
 console.log('PASS zero/one/two homework via real API and UI Allow exception/readback');
}
console.log(width,'PASS nine columns, one CTA, API progress, width');
}
for(const status of [403,503]){await p.route('**/exam-eligibility',r=>r.fulfill({status,json:[]}));await p.evaluate(()=>loadClassProgressAndEligibility(currentProgressClassId));assert.equal(await p.locator('#eligibilitySummaryStats progress').count(),0);assert.ok((await p.locator('#eligibilitySummaryStats').textContent()).includes(status===403?'Không có quyền':'Không tải được'));await p.unroute('**/exam-eligibility');await p.evaluate(()=>loadClassProgressAndEligibility(currentProgressClassId));assert.ok(await p.locator('.eligibility-evidence').count())}console.log('PASS controlled403/503 and recovery');
const path=require('node:path'),profile=path.join(process.argv[5]||require('node:os').tmpdir(),'progress-zoom-'+Date.now());fs.mkdirSync(path.join(profile,'Default'),{recursive:true});fs.writeFileSync(path.join(profile,'Default','Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));const zc=await chromium.launchPersistentContext(profile,{channel:'chrome',viewport:null,args:['--window-size=1366,1000']});try{const z=zc.pages()[0];await z.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());await z.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}});await z.goto(base+'/');await z.waitForSelector('#loginGateOverlay',{state:'hidden'});await z.evaluate(()=>switchTab('schedule'));await z.waitForSelector('.eligibility-evidence');assert.equal(await z.evaluate(()=>devicePixelRatio),2);assert.ok(await z.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await z.screenshot({path:out+'/zoom200.png'});console.log('PASS true Chrome200% no body overflow')}finally{await zc.close()}
let eligibilityCalls=0;await p.route('**/exam-eligibility',async r=>{if(++eligibilityCalls===1){await new Promise(resolve=>setTimeout(resolve,700));await r.fulfill({status:503,json:[]})}else await r.continue()});await p.evaluate(()=>{window.olderProgress=loadClassProgressAndEligibility(currentProgressClassId)});await p.waitForFunction(()=>document.querySelector('#eligibilitySummaryStats').textContent.includes('Đang tải'));await p.waitForTimeout(150);await p.evaluate(()=>loadClassProgressAndEligibility(currentProgressClassId));await p.evaluate(()=>window.olderProgress);assert.ok(await p.locator('.eligibility-evidence').count());await p.unroute('**/exam-eligibility');console.log('PASS same-ID old503 cannot overwrite newer success');
await p.request.post(base+'/api/auth/logout');await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturerUnassigned}});await p.goto(base+'/');await p.waitForLoadState('networkidle');await p.evaluate(()=>switchTab('schedule'));await p.waitForLoadState('networkidle');assert.equal(await p.locator('#eligibilitySummaryStats progress').count(),0);assert.ok((await p.locator('#eligibilitySummaryStats').textContent()).includes('Chưa có dữ liệu'));
console.log('PASS zero class/zero summary no false progress');
}finally{fs.writeFileSync(out+'/metrics.json',JSON.stringify(metrics,null,2));await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});





