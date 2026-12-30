const {chromium}=require(process.argv[2]),fs=require('node:fs'),assert=require('node:assert/strict'),fixture=require('./Fixtures/demo-v2.json');
const base=process.argv[3],dir=process.env.ICTU_DASH_RESULTS||'uat-results/V5_C1_ACTUAL';fs.mkdirSync(dir,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(6000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
const ids=[];
for(let i=0;i<4;i++){
 const r=await p.request.post(base+'/api/lecturer/create-exam',{data:{subjectId:fixture.subjectId,courseClassId:fixture.courseClassId,title:'Kiểm tra thực hành hệ thống thông tin · Đợt '+(i+1),durationMinutes:45,examMode:i%2?'monitoring':'kiosk',newQuestions:[{type:'mcq',questionText:'Câu hỏi thử '+i,optionA:'A',optionB:'B',optionC:'C',optionD:'D',correctOption:'A'}]}});
 assert.ok(r.ok(),await r.text());ids.push((await r.json()).examId);
}
for(const id of ids.slice(0,2))assert.ok((await p.request.post(base+'/api/lecturer/exams/'+id+'/toggle-status?otpMinutes=10')).ok());
for(const width of [1366,1920,768,360]){
 await p.setViewportSize({width,height:width===360?800:width===1366?768:width===1920?1080:900});await p.goto(base+'/');await p.waitForSelector('#deskExamSelect');
 assert.ok(!/\b\d{6}\b/.test(await p.locator('#deskExams').textContent()));
 if(width===1366){
   const time=await p.locator('#liveClock time').getAttribute('datetime');
   await p.waitForTimeout(1100);
   assert.notEqual(await p.locator('#liveClock time').getAttribute('datetime'),time);
   assert.ok((await p.locator('#liveClock small').textContent()).includes('tháng'));
   assert.equal(await p.locator('#liveClock[aria-live]').count(),0);
 }
 await p.selectOption('#deskExamSelect',String(ids[1]));assert.equal(await p.inputValue('#deskExamSelect'),String(ids[1]));
 await p.evaluate(()=>document.activeElement?.blur());
 await p.screenshot({path:dir+'/overview-'+width+'.png',mask:[p.locator('#sidebarUserEmail')],maskColor:'#e2e8f0'});
 if(width<1024)await p.click('#sidebarOpen');
 await p.click('#sidebarNav button[onclick="switchTab(\'exams\')"]');
 await p.waitForTimeout(350);
 await p.waitForSelector('.exam-line');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.screenshot({path:dir+'/exams-'+width+'.png',mask:[p.locator('[data-otp-secret],#openExamRows .font-mono,#examsListContainer .font-mono,#sidebarUserEmail')],maskColor:'#e2e8f0'});
 console.log(width,'PASS four real exams, active focus, dashboard no OTP, operations width');
}
const actual=await (await p.request.get(base+'/api/lecturer/exams')).json();
for(const e of actual.filter(e=>e.isActive))assert.ok((await p.request.post(base+'/api/lecturer/exams/'+e.id+'/toggle-status?otpMinutes=10')).ok());
await p.evaluate(()=>loadExams());
assert.ok((await p.locator('#deskExams').textContent()).includes('Chưa có ca thi'));
assert.ok((await p.request.post(base+'/api/lecturer/exams/'+ids[0]+'/toggle-status?otpMinutes=10')).ok());
await p.evaluate(()=>loadExams());
assert.equal(await p.locator('#deskExamSelect').count(),0);
assert.ok((await p.locator('#deskExams').textContent()).includes('Đợt 1'));
for(let i=0;i<2;i++)assert.ok((await p.request.post(base+'/api/lecturer/classes',{data:{classCode:'V5-A1-'+i,className:'Lớp thử V5 học phần '+i,subjectId:fixture.subjectId}})).ok());
await p.evaluate(()=>loadClasses());assert.equal(await p.locator('#statClasses').textContent(),'3');
console.log('PASS real API zero/single exam and three classes');
await p.request.post(base+'/api/auth/logout');
assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturerUnassigned}})).ok());
await p.goto(base+'/');await p.waitForLoadState('networkidle');assert.equal(await p.locator('#statClasses').textContent(),'0');
console.log('PASS real unassigned lecturer zero classes');
await p.route('**/api/lecturer/exams',r=>r.fulfill({json:[]}));
await p.evaluate(()=>loadExams());
assert.ok((await p.locator('#deskExams').textContent()).includes('Chưa có ca thi'));
await p.unroute('**/api/lecturer/exams');
await p.route('**/api/lecturer/exams',r=>r.fulfill({status:503,json:{success:false}}));
await p.evaluate(()=>loadExams());
assert.ok((await p.locator('#deskExams').textContent()).includes('Không tải được'));
console.log('PASS mocked empty and 503 overview states');
}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
