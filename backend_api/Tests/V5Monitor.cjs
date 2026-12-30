const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),fs=require('node:fs'),f=require('./Fixtures/demo-v2.json');
const base=process.argv[3],out='uat-results/V5_C2_ACTUAL';fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome'});try{
 const p=await b.newPage();p.setDefaultTimeout(6000);
 await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturer}})).ok());
 for(const mode of ['monitoring','kiosk'])assert.ok((await p.request.post(base+'/api/lecturer/create-exam',{data:{subjectId:f.subjectId,courseClassId:f.courseClassId,title:'C2 · '+mode,durationMinutes:30,examMode:mode,newQuestions:[{type:'essay',questionText:'Giải thích dữ liệu tổng hợp',keyPoints:'Tiêu chí 10'}]}})).ok());

 await p.goto(base+'/');await p.waitForLoadState('networkidle');
 await p.route('**/api/lecturer/violations/999999/timeline',r=>r.fulfill({status:403,json:[]}));
 await p.route('**/api/lecturer/sessions/999999/history?observationsOnly=true',r=>r.fulfill({status:403,json:[]}));
 await p.evaluate(()=>openViolationsTimeline(999999,'UAT'));
 assert.match(await p.innerText('#timelineTableBody'),/403/);
 await p.waitForFunction(()=>document.querySelector('#unknownAppHistory').textContent.includes('403'));
 await p.evaluate(()=>closeViolationsTimeline());
 await p.unroute('**/api/lecturer/violations/999999/timeline');
 let release;const delayed=new Promise(r=>release=r);let count=0;
 await p.route('**/api/lecturer/violations/999999/timeline',async r=>{if(++count===1){await delayed;await r.fulfill({json:[{violationType:'OLD',details:'stale'}]})}else await r.fulfill({json:[]})});
 await p.evaluate(()=>{openViolationsTimeline(999999,'UAT')});
 await p.waitForTimeout(50);await p.evaluate(()=>{closeViolationsTimeline();openViolationsTimeline(999999,'UAT')});
 await p.waitForFunction(()=>document.querySelector('#timelineTableBody').textContent.includes('Không có vi phạm'));
 release();await p.waitForTimeout(150);assert.ok(!(await p.innerText('#timelineTableBody')).includes('stale'));
 await p.evaluate(()=>closeViolationsTimeline());
 await p.evaluate(async()=>{
  window.c2Handlers={};
  class Hub{
   on(name,fn){c2Handlers[name]=fn}
   onreconnecting(fn){c2Handlers.reconnecting=fn}
   onreconnected(fn){c2Handlers.reconnected=fn}
   onclose(fn){c2Handlers.closed=fn}
   start(){return Promise.resolve()}
   invoke(){return Promise.resolve()}
  }
  window.signalR={HubConnectionBuilder:class{withUrl(){return this}withAutomaticReconnect(){return this}build(){return new Hub()}}};
  initSignalR();await new Promise(r=>setTimeout(r,20));
 });
 assert.match(await p.innerText('#monitorConnectionStatus'),/trực tiếp/);
 await p.evaluate(()=>{for(let i=0;i<2;i++)c2Handlers.OnViolationAlert({studentCode:'SYN-'+i,studentName:'<img src=x onerror=alert(1)>',violationType:'MonitoringBlockedApp',details:'<script>synthetic</script>',timestamp:'12:00'})});
 assert.equal(await p.locator('#violationTableBody tr').count(),2);
 assert.equal(await p.locator('#violationTableBody img,#violationTableBody script').count(),0);
 await p.evaluate(()=>c2Handlers.reconnecting());assert.match(await p.innerText('#monitorConnectionStatus'),/lại/);
 await p.evaluate(()=>c2Handlers.reconnected());assert.match(await p.innerText('#monitorConnectionStatus'),/trực tiếp/);
 await p.evaluate(()=>{c2Handlers.closed();clearViolationLogs()});
 assert.match(await p.innerText('#emptyViolationRow'),/chưa đầy đủ/);
 assert.ok(await p.locator('#monitorViolationScroll').isHidden());
 console.log('PASS controlled SignalR callbacks2 events, escaping, reconnect/close/clear (double)');
 console.log('PASS403 timeline/history and same-ID close-reopen stale response');
 for(const width of [1366,1920,768,360]){
  await p.setViewportSize({width,height:width===1366?768:width===1920?1080:width===768?900:800});
  await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});
  if(width<1024)await p.click('#sidebarOpen');
  await p.locator('#sidebarNav button[onclick*="monitoring"]').click();
  await p.waitForLoadState('networkidle');
  assert.ok(await p.locator('#monitorExamSelect option').count()>2);
  assert.ok((await p.innerText('#monitorConnectionStatus')).includes('Không tải'));
  assert.match(await p.innerText('#activeExamineesList'),/Chưa xác nhận/);
  await p.selectOption('#monitorExamSelect','');assert.ok(await p.locator('[data-requires-exam]').first().isDisabled());
  const opts=await p.locator('#monitorExamSelect option').evaluateAll(nodes=>nodes.map(n=>n.value).filter(Boolean));
  await p.selectOption('#monitorExamSelect',opts[0]);assert.ok(await p.locator('[data-requires-exam]').first().isEnabled());
  await p.selectOption('#monitorExamSelect',opts[1]);
  await p.selectOption('#monitorRoomSessionSelect','');
  assert.ok(await p.locator('#lcmsCloseRoomButton').isDisabled());
  await p.route('**/api/lecturer/exam-room-sessions',r=>r.fulfill({status:503,json:{message:'Synthetic unavailable'}}));
  await p.evaluate(()=>loadLcmsRoomSessions());
  assert.match(await p.innerText('#lcmsRoomState'),/Không tải/);
  await p.unroute('**/api/lecturer/exam-room-sessions');
  await p.evaluate(()=>loadLcmsRoomSessions());
  assert.ok(!/Không tải/.test(await p.innerText('#lcmsRoomState')));
  await p.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0)});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.screenshot({path:out+'/actual-'+width+'.png',mask:[p.locator('[data-otp-secret],#sidebarUserEmail')],maskColor:'#e2e8f0'});
  console.log(width,'PASS mixed modes, exam/LCMS separate, controls,503 recovery,width');
 }
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
