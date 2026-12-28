// Build Release first, then node ExamOtpLocal.cjs [path to playwright-core].
const { chromium } = require(process.argv[2] || 'playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const fixture = require('./Fixtures/demo-v2.json');
const root = path.resolve(__dirname, '..');
const check = (ok, step) => { if (!ok) throw Error(step); };

async function run(browser, width) {
  const cwd = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ictu-otp-'));
  const db = path.join(cwd,'fixture.db');
  let server;
  try {
    fs.cpSync(path.join(root,'bin/Release/net10.0'),cwd,{recursive:true,
      filter: file => fs.statSync(file).isDirectory() || /\.(dll|deps\.json|runtimeconfig\.json)$/.test(file)});
    fs.cpSync(path.join(root,'wwwroot'),path.join(cwd,'wwwroot'),{recursive:true});
    server = spawn('dotnet',['backend_api.dll'],{cwd, windowsHide:true, stdio:['ignore','pipe','ignore'],
      env:{...process.env, ASPNETCORE_URLS:'http://127.0.0.1:0',ASPNETCORE_ENVIRONMENT:'Development',
        DOTNET_ENVIRONMENT:'Development',Database__Path:db,ICTU_HTTP_SMOKE:'1',LOCALAPPDATA:cwd}});
    const origin = await new Promise((resolve,reject)=>{
      const timer = setTimeout(()=>reject(Error('startup timeout')),20000);
      server.stdout.on('data',chunk=>{
        const url = chunk.toString().match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)/);
        if(url) { clearTimeout(timer); resolve(url[1]); }
      });
      server.once('exit',()=>{clearTimeout(timer);reject(Error('backend exit'));});
    });
    check(fs.existsSync(db),'isolated SQLite');
    const page = await browser.newPage({viewport:{width,height:800},timezoneId:'Asia/Ho_Chi_Minh'});
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const login = await page.request.post(origin+'/api/Auth/login',{data:{email:fixture.accounts.lecturer,requireLecturer:true}});
    check(login.ok(),'fixture login '+login.status());
    let dialogs = 0;
    page.on('dialog',d=>{dialogs++;d.dismiss();});
    page.setDefaultTimeout(5000);
    await page.goto(origin,{waitUntil:'networkidle'});
    for (const matrix of [false,true]) {
      const result = page.waitForResponse(r=>r.url().endsWith(matrix?'create-exam-from-matrix':'create-exam'),{timeout:5000});
      await page.evaluate(async ({matrix,subjectId,courseClassId})=>{
        currentClassesList=[{id:courseClassId,subjectId}];
        for (const id of ['examSubjectSelect','matrixSubjectSelect','examClassSelect','pkgExamClass'])
          document.getElementById(id).replaceChildren(new Option('UAT',id.includes('Class')?courseClassId:subjectId));
        document.getElementById('pkgAutoVariants').checked=false;
        document.getElementById(matrix?'pkgExamTitle':'examTitle').value=matrix?'UAT B':'UAT A';
        tempGeneratedQuestions=[{type:'essay',question:'Explain a loop',rubric:'Describe iteration',clo_Code:'CLO1'}];
        if(matrix) await submitPackageExam({preventDefault(){}});
        else await publishStudioExamNow();
      },{matrix,subjectId:fixture.subjectId,courseClassId:fixture.courseClassId});
      const response = await result;
      check(response.ok() && !('accessCode' in response.request().postDataJSON()),'create '+matrix+' '+response.status());
    }
    console.log(width,'Studio + Matrix HTTP PASS');
    dialogs=0;
    const read = async () => {
      const res = await page.request.get(origin+'/api/lecturer/exams');
      const exams = await res.json();
      return ['UAT A','UAT B'].map(title=>exams.find(e=>e.title===title));
    };
    const [a,b] = await read();
    check([a,b].every(e=>e.requiresOtp && !e.isActive && !e.accessCode),'new rooms');
    async function refresh(){
      await page.evaluate(async()=>{switchTab('exams');await loadExams();});
    }
    await refresh();
    const change = async (id,minutes,reissue=false)=>{
      await page.selectOption('#examOtpMinutes-'+id,String(minutes));
      return changeSelected(id,minutes,reissue);
    };
    const changeSelected = async (id,minutes,reissue=false)=>{
      const start=Date.now();
      check(await page.evaluate(({id,minutes,reissue})=>{
        if (!document.getElementById('examOtpMinutes-'+id)) throw Error('missing selector');
        return changeExamOtp(id,reissue);
      },{id,minutes,reissue}),'write');
      const room=(await read()).find(e=>e.id===id);
      if(room.isActive){
        const end=Date.parse(room.otpExpiresAtUtc.replace(/Z?$/,'Z'));
        check(/^\d{6}$/.test(room.accessCode) && end>=start+minutes*60000-1000 &&
          end<=Date.now()+minutes*60000+1000,'OTP deadline');
      }
      return room;
    };
    async function verify(...rooms){
      const actual=await read();
      for(const room of rooms){
        const row=page.locator('#openExamRows [data-exam-id="'+room.id+'"]');
        const saved=actual.find(e=>e.id===room.id);
        check(saved.isActive===room.isActive && saved.accessCode===room.accessCode &&
          saved.otpExpiresAtUtc===room.otpExpiresAtUtc,'server isolation');
        if(!room.isActive) {check(!await row.count() && !saved.accessCode,'closed');continue;}
        check(await row.isVisible() && (await row.textContent()).includes(room.accessCode),'summary');
        const card=page.locator('#examsListContainer [data-exam-id="'+room.id+'"] [data-otp-secret] b');
        check(await card.textContent()===room.accessCode,'card');
      }
    }
    await page.selectOption('#examOtpMinutes-'+b.id,'10');
    const A=await change(a.id,5);
    check(await page.inputValue('#examOtpMinutes-'+b.id)==='10','B selection after A');
    await page.evaluate(()=>filterExamsView());
    check(await page.inputValue('#examOtpMinutes-'+b.id)==='10','B selection after filter');
    await verify(A,b);
    const B=await changeSelected(b.id,10);
    await verify(A,B);
    await page.selectOption('[data-open-choice="'+a.id+'"]','5');
    check(await page.inputValue('#examOtpMinutes-'+a.id)==='5','summary sync');
    const posted=page.waitForResponse(r=>r.url().includes('/'+a.id+'/reissue-otp?otpMinutes=5'));
    await page.locator('#openExamRows [data-exam-id="'+a.id+'"] .room-renew button').click();
    check((await posted).ok(),'summary reissue');
    const [updated]=await read();
    check(updated.accessCode!==A.accessCode,'summary rotation');
    await verify(updated,B);
    await page.reload({waitUntil:'networkidle'});
    await refresh();
    await verify(updated,B);
    await page.selectOption('#examOtpMinutes-'+b.id,'10');
    const next=await change(a.id,15,true);
    check(await page.inputValue('#examOtpMinutes-'+b.id)==='10','B after reissue A');
    check(next.accessCode!==updated.accessCode,'rotation');
    await verify(next,B);
    const closed=await change(a.id,5);
    check(!closed.isActive,'close A');
    check(await page.inputValue('#examOtpMinutes-'+b.id)==='10','B after close A');
    await verify(closed,B);
    const nextB=await change(b.id,5,true);
    check(nextB.accessCode!==B.accessCode,'rotation B');
    await verify(closed,nextB);
    check(!dialogs,'unexpected popup');
    await page.evaluate(()=>{currentUser={email:'another-test-account'};filterExamsView();});
    check(await page.inputValue('#examOtpMinutes-'+b.id)==='15','owner reset');
    await page.selectOption('#examOtpMinutes-'+b.id,'10');
    await page.evaluate(()=>{filterExamsView();resetExamOtpChoices();filterExamsView();});
    check(await page.inputValue('#examOtpMinutes-'+b.id)==='15','logout reset');
    console.log(width,'open A/B, reload, reissue A, close A, reissue B PASS',a.id,b.id);
    await page.close();
  } finally {
    if(server && server.exitCode===null) {
      const done = new Promise(resolve=>server.once('exit',resolve));
      server.kill();
      await done;
    }
    fs.rmSync(cwd,{recursive:true,force:true,maxRetries:3});
  }
}
(async()=>{
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for(const width of [1366,360]) {
      try {await run(browser,width);}
      catch(err){console.error(width,err.message.split('\n')[0]);process.exitCode=1;}
    }
  } finally {await browser.close();}
})();
