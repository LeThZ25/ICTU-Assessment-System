const {chromium}=require(process.argv[2]);
const [base,,tmp]=process.argv.slice(3);
const {accounts}=require('./Fixtures/demo-v2.json');
const fs=require('node:fs'),assert=require('node:assert/strict');
const out='uat-results/ACADEMIC_20261228';
fs.mkdirSync(out,{recursive:true});
async function run(ctx,zoom){
 const p=ctx.pages()[0];
 p.setDefaultTimeout(5000);
 if(zoom)assert.equal(await p.evaluate(()=>devicePixelRatio),2);
 await p.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!==base)return r.abort();
   if(url.pathname==='/api/admin/classes'){
     const rows=await (await r.fetch()).json();
     return r.fulfill({json:Array.from({length:6},(_,i)=>({...rows[0],id:450+i,classCode:'CNTT-K23-TH-0'+i,className:'Phát triển ứng dụng trên nền tảng di động nhóm '+(i+1)}))});
   }
   if(url.pathname==='/api/lecturer/exams')return r.fulfill({json:Array.from({length:6},(_,i)=>({
     id:800+i,subjectName:'Lập trình ứng dụng',subjectId:1,courseClassCode:'CNTT-K23-TH-01',courseClassName:'Lập trình ứng dụng',
     title:'Kiểm tra thực hành số '+(i+1)+' · Phân tích và thiết kế cơ sở dữ liệu quan hệ',isActive:i<2,requiresOtp:true,durationMinutes:60,totalQuestions:15,totalSubmissions:4+i
   }))});
   return r.continue();
 });
 async function capture(name,selector,parent){
   await p.waitForLoadState('networkidle');
   for(const w of zoom?['zoom']:[1366,997,360,768,1920]){
     if(!zoom)await p.setViewportSize({width:w,height:w===360?820:900});
     const el=p.locator(selector).first();
     await el.waitFor();
     if(name==='exams')await p.locator('#tab-exams').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));
     await el.scrollIntoViewIfNeeded();
     await p.waitForTimeout(200);
     const result=await el.evaluate((e,parent)=>{
       const a=e.getBoundingClientRect(), b=e.closest(parent).getBoundingClientRect();
       const hit=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);
       return [Math.round(a.width),a.left>=b.left-1&&a.right<=b.right+1,e.contains(hit),document.documentElement.scrollWidth<=innerWidth+1,e.contains(hit)?'ok':hit?.tagName,Math.round(b.height)];
     },parent);
     console.log(name,w,result);
     await p.screenshot({path:out+'/'+name+w+'.png',maskColor:'#e2e8f0',mask:[p.locator('#signedInAs,#sidebarUserEmail,[data-otp-secret]')]});
     assert.ok(result[0]>=(name==='admin'?190:32)&&result.slice(1,4).every(Boolean));
   }
 }
 if(process.argv[4]==='academic-production'){
   await p.goto(base+'/admin.html',{waitUntil:'networkidle'});
   assert.equal((await p.request.get(base+'/api/auth/lecturer-demo-accounts')).status(),404);
   assert.ok(await p.isHidden('#demoLoginForm')&&await p.isVisible('#adminLoginEmail'));
   await capture('production','#adminLoginEmail','.staff-login');
   return;
 }
 await p.addInitScript(()=>localStorage.setItem('ictu_lecturer_quick_login',JSON.stringify([{email:'gv_nguyenvanthanhlong_bomoncongnghephanmemkhoacntt@ictu.edu.vn',method:'password'}])));
 await p.goto(base+'/');
 await capture('saved','[data-remove-saved-login]','.staff-login');
 await p.goto(base+'/admin.html');
 await capture('admin','#demoEmail','.staff-login');
 const sign=async role=>assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:accounts[role]}})).ok());
 await sign('admin');
 await p.goto(base+'/admin.html');
 await p.click('[data-panel=classesPanel]');
 await p.waitForSelector('#classesBody tr:nth-child(6)');
 await capture('assign','#classesBody select','td');
 await ctx.clearCookies();
 await sign('lecturer');
 await p.goto(base+'/');
 await p.waitForSelector('#deskExams strong');
 await capture('desk','#deskClasses button','li');
 await p.locator('#deskExams button').first().click();
 await p.waitForSelector('#tab-reports:visible');
 assert.equal(await p.inputValue('#reportExamSelect'),'800');
 if(await p.isVisible('#sidebarOpen'))await p.click('#sidebarOpen');
 if(await p.locator('.workspace-rail').isVisible() && !await p.locator('#sidebarNav [data-group=assessments]').first().isVisible()) await p.locator('[data-rail-group=assessments]').click();
 await p.click('#sidebarNav button[onclick*="\'exams\'"]');
 await p.waitForSelector('.exam-line:nth-of-type(5)');
 await capture('exams','.exam-line button:enabled','.exam-line');
}
(async()=>{
 for(const zoom of [false,true]){
  const dir=tmp+'/profile'+zoom;
  fs.mkdirSync(dir+'/Default',{recursive:true});
  if(zoom)fs.writeFileSync(dir+'/Default/Preferences',JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));
  const ctx=await chromium.launchPersistentContext(dir,{channel:'chrome',viewport:null,args:['--window-size=1366,900']});
  try{await run(ctx,zoom)}finally{await ctx.close()}
 }
})().catch(e=>{console.error(e.message.split('\n')[0],e.stack.split('\n').find(x=>x.includes('Academic.cjs:')));process.exitCode=1});
