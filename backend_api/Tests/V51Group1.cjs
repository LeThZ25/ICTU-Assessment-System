const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),f=require('./Fixtures/demo-v2.json');
const base=process.argv[3],out='uat-results/V5_1_G1_ACTUAL';
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage({viewport:{width:1920,height:915}});p.setDefaultTimeout(6000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
await p.addInitScript(()=>localStorage.setItem('ictu_lecturer_quick_login',JSON.stringify([{email:'synthetic_long_account_for_layout@ictu.edu.vn',method:'password'}])));
for(const page of ['/','/admin.html']){
 await p.goto(base+page);await p.waitForLoadState('networkidle');
 assert.equal(await p.locator('.academic-brand').evaluate(e=>getComputedStyle(e,'::before').content),'none');
 await p.screenshot({path:out+(page==='/'?'/login-after-1920.png':'/admin-login-after-1920.png')});await p.reload();await p.waitForLoadState('networkidle');
 assert.equal(await p.locator('.academic-brand').evaluate(e=>getComputedStyle(e,'::before').content),'none');
}
await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturer}});
await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});
const initial=await(await p.request.get(base+'/api/lecturer/exams')).json();
for(const e of initial.filter(e=>e.isActive))await p.request.post(base+'/api/lecturer/exams/'+e.id+'/toggle-status?otpMinutes=10');
const ids=[];
for(let i=0;i<2;i++){const res=await p.request.post(base+'/api/lecturer/create-exam',{data:{subjectId:f.subjectId,courseClassId:f.courseClassId,title:'V5.1 thử tổng hợp '+i,durationMinutes:30,examMode:i?'monitoring':'kiosk',newQuestions:[{type:'essay',questionText:'Nội dung tổng hợp',keyPoints:'Tiêu chí10'}]}});assert.ok(res.ok());ids.push((await res.json()).examId)}
for(const width of [1920,1366,768,360]){
 await p.setViewportSize({width,height:width===1920?915:width===1366?768:width===768?900:800});
 for(let n=0;n<3;n++){
  const exams=await(await p.request.get(base+'/api/lecturer/exams')).json();
  for(const e of exams){const want=ids.slice(0,n).includes(e.id);if(e.isActive!==want)assert.ok((await p.request.post(base+'/api/lecturer/exams/'+e.id+'/toggle-status?otpMinutes=10')).ok())}
  await p.evaluate(()=>loadExams());assert.equal(await p.locator('#deskExams .desk-hero').count(),1);
  assert.equal(await p.locator('#deskExams .desk-blueprint img').count(),1);
  assert.ok(await p.locator('#deskExams .desk-blueprint img').evaluate(e=>e.naturalWidth>0));
  assert.ok(!/\b\d{6}\b/.test(await p.innerText('#deskExams')));
  await p.evaluate(()=>document.activeElement.blur());await p.waitForTimeout(350);await p.screenshot({path:out+'/dashboard-'+n+'-'+width+'.png'});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }
 if(width<1024){await p.click('#sidebarOpen');await p.waitForTimeout(350)}
 const metrics=await p.locator('.sidebar-footer button').evaluateAll(buttons=>buttons.map(button=>{
  const r=button.getBoundingClientRect(),parts=[...button.children].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.getBoundingClientRect());
  const l=Math.min(...parts.map(p=>p.left)),rr=Math.max(...parts.map(p=>p.right)),t=Math.min(...parts.map(p=>p.top)),b=Math.max(...parts.map(p=>p.bottom));
  return {dx:Math.abs((l+rr)/2-(r.left+r.right)/2),dy:Math.abs((t+b)/2-(r.top+r.bottom)/2)};
 }));
 assert.ok(metrics.every(m=>m.dx<=2&&m.dy<=2),JSON.stringify(metrics));
 console.log(width,'PASS0/1/2 real exams,art,center',JSON.stringify(metrics));

 await p.evaluate(()=>document.activeElement.blur());
 await p.screenshot({path:out+'/sidebar-expanded-'+width+'.png'});
 if(width>=1024){
  assert.equal(await p.locator('#mainSidebar').evaluate(e=>e.getBoundingClientRect().width),228);
  await p.evaluate(()=>toggleCompactSidebar(true));await p.waitForTimeout(350);
  assert.equal(await p.locator('#mainSidebar').evaluate(e=>e.getBoundingClientRect().width),80);
  const centered=await p.locator('.sidebar-footer button').evaluateAll(buttons=>buttons.every(b=>{const r=b.getBoundingClientRect(),i=b.querySelector('svg').getBoundingClientRect();return Math.abs((r.left+r.right-i.left-i.right)/2)<=2&&Math.abs((r.top+r.bottom-i.top-i.bottom)/2)<=2}));
  assert.ok(centered);await p.screenshot({path:out+'/sidebar-compact-'+width+'.png'});await p.evaluate(()=>toggleCompactSidebar(false));
 }else await p.keyboard.press('Escape');

}
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
