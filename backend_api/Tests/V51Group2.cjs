const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),f=require('./Fixtures/demo-v2.json');const base=process.argv[3],out='uat-results/V5_1_G2_ACTUAL';
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(8000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturer}});
const admin=await b.newContext();await admin.request.post(base+'/api/auth/login',{data:{email:f.accounts.admin}});
const users=await(await admin.request.get(base+'/api/admin/users')).json(),teacher=users.find(u=>u.email===f.accounts.lecturer);
assert.ok((await admin.request.put(base+'/api/admin/classes/'+f.scopes.otherOwnerClassId+'/lecturer',{data:{lecturerUserId:teacher.id}})).ok());
const longStudent=users.find(u=>u.studentCode===f.accounts.studentCode);
assert.ok((await admin.request.put(base+'/api/admin/users/'+longStudent.id,{data:{...longStudent,fullName:'Sinh viên tổng hợp có họ tên dài kiểm tra căn cột roster'}})).ok());await admin.close();
const allClasses=await(await p.request.get(base+'/api/lecturer/classes')).json(),otherSubject=allClasses.find(c=>c.subjectId!==f.subjectId).subjectId;
for(let i=0;i<4;i++)assert.ok((await p.request.post(base+'/api/lecturer/classes',{data:{subjectId:i%2?otherSubject:f.subjectId,classCode:'G2-'+i,className:'Lớp tổng hợp tên dài kiểm tra nhóm2 số '+i}})).ok());
assert.ok((await p.request.post(base+'/api/lecturer/create-question',{data:{subjectId:otherSubject,type:'essay',questionText:'Học phần thứ hai kiểm thử G2',keyPoints:'Barem10'}})).ok());
for(let i=0;i<99;i++){const type=['mcq','essay','code'][i%3];const r=await p.request.post(base+'/api/lecturer/create-question',{data:{subjectId:f.subjectId,type,questionText:'G2 câu '+i+' · '+(i===5?'Nội dung tên rất dài để kiểm tra hiển thị xuống dòng theo độ rộng ngân hàng câu hỏi và không mất hành động. '.repeat(3):'Phân tích dữ liệu tổng hợp'),optionA:'A',optionB:'B',optionC:'C',optionD:'D',correctOption:'A',keyPoints:'Barem tổng hợp 10 điểm',programmingLanguage:'sql',starterCode:'SELECT 1;',cloCode:'CLO1',bloomLevel:'Vận dụng'}});assert.ok(r.ok())}
for(const width of [1920,1366,768,360]){
await p.setViewportSize({width,height:width===1920?915:width===1366?768:width===768?900:800});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});if(width<1024)await p.click('#sidebarOpen');await p.locator('#sidebarNav button[onclick*="question-bank"]').click();await p.waitForSelector('.bank-row-summary');
if(width>=1366){const positions=await p.locator('.bank-question-title').evaluateAll(nodes=>nodes.slice(0,8).map(n=>n.getBoundingClientRect().left));assert.ok(Math.max(...positions)-Math.min(...positions)<=2,JSON.stringify(positions));console.log(width,'bank text x',positions)}
await p.waitForTimeout(350);await p.evaluate(()=>document.activeElement.blur());await p.screenshot({path:out+'/bank-'+width+'.png'});
await p.locator('.bank-disclosure summary').first().click();await p.screenshot({path:out+'/bank-expanded-'+width+'.png'});
if(width<1024)await p.click('#sidebarOpen');await p.locator('#sidebarNav button[onclick*="classes"]').click();await p.waitForSelector('.class-workspace-row');await p.evaluate(id=>showClassDetail(id),f.courseClassId);await p.waitForSelector('#classDetailsCard:not(.hidden)');
const metric=await p.evaluate(()=>{const table=document.querySelector('#classDetailsCard table'),heads=table.querySelectorAll('th'),row=table.querySelector('tbody tr'),cells=row.querySelectorAll('td'),button=cells[6]?.querySelector('button');if(!button)return null;const h=heads[6].getBoundingClientRect(),r=button.getBoundingClientRect();return {dx:Math.abs((h.left+h.right-r.left-r.right)/2),body:document.documentElement.scrollWidth,width:innerWidth}});
assert.ok(metric&&metric.dx<=2,JSON.stringify(metric));assert.ok(metric.body<=width+1);
await p.waitForTimeout(350);await p.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0)});await p.screenshot({path:out+'/roster-'+width+'.png'});
if(width<1024)await p.click('#sidebarOpen');await p.locator('#sidebarNav button[onclick*="exams"]').click();await p.waitForLoadState('networkidle');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.screenshot({path:out+'/exams-'+width+'.png',mask:[p.locator('[data-otp-secret],#openExamRows .font-mono,#examsListContainer .font-mono')],maskColor:'#e2e8f0'});
console.log(width,'PASS bank99+ roster center',JSON.stringify(metric));
}
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
