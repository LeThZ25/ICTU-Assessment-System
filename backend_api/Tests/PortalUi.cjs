const {chromium}=require(process.argv[2]);
const [base,phase]=process.argv.slice(3);
const accounts=require('./Fixtures/demo-v2.json').accounts;
const assert=require('node:assert/strict');
const dir=(process.env.ICTU_UI_RESULTS||'uat-results/UI_PORTALS_20261228')+'/'+phase;
const fs=require('node:fs');
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
 const p=await browser.newPage();
 p.setDefaultTimeout(4500);
 await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const sign=async role=>assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:accounts[role]}})).ok());
 async function capture(name){
   for(const [width,height] of [[1366,768],[1920,1080],[768,900],[360,800],[683,384]]){
     await p.setViewportSize({width,height});
     if(name==='selected')await p.locator('#subjectsHeading').scrollIntoViewIfNeeded();
     await p.screenshot({path:dir+'/'+name+width+'.png',maskColor:'#e2e8f0',mask:[p.locator('#signedInAs,#demoEmail,#usersBody small')]});
     const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
     if(overflow>1) console.log(name,width,'overflow',overflow);
     if(phase==='after')assert.ok(overflow<=1);
     if(await p.locator('#adminWorkspace:visible').count()){
       assert.equal(await p.locator('.tabs button[aria-current=page]').count(),1);
       assert.equal(await p.locator('.topbar').evaluate(e=>e.getBoundingClientRect().height),72);
     }
   }
   await p.setViewportSize({width:1366,height:768});
 }
 await p.goto(base+'/?signedIn=google');
 await p.waitForSelector('#loginGateError:not(.hidden)');
 await p.goto(base+'/');
 await p.waitForSelector('#lecturerLoginEmail');
 await capture('login');
 if(phase==='after'){
   assert.ok(!await p.isVisible('#mainSidebar'));
   await p.keyboard.press('Tab');
   assert.ok(await p.locator('#lecturerLoginEmail').evaluate(el=>el===document.activeElement));
   await p.goto(base+'/admin.html');
   await capture('admin-login');
 }
 await sign('admin');
 await p.goto(base+'/admin.html');
 await p.waitForSelector('#usersBody tr');
 await capture('users');
 await p.click('[data-panel=classesPanel]');
 await p.waitForSelector('#classesBody tr');
 await capture('classes');
 if(phase==='before')return;
 await p.waitForSelector('#subjectsBody tr');
 await p.click('#subjectsBody button');
 assert.ok(await p.inputValue('#subjectToDelete'));
 await capture('selected');
 console.log('PASS portal layouts');
 const email='portalqa@ictu.edu.vn';
 const secret=require('node:crypto').randomUUID()+'Z!';
 await p.click('[data-panel=usersPanel]');
 await p.click('#newUserButton');
 await p.fill('#userFullName','QA Portal');
 await p.fill('#userEmail',email);
 await p.selectOption('#userRole','Lecturer');
 await p.fill('#userPassword',secret);
 const created=p.waitForResponse(r=>r.url().endsWith('/admin/users')&&r.request().method()==='POST');
 await p.click('#userForm button[type=submit]');
 assert.ok((await created).ok(),'create');
 await p.waitForSelector('#userEditor',{state:'hidden'});
 await p.click('[data-role=Lecturer]');
 await p.fill('#userSearch','QA Portal');
 await p.waitForSelector('#usersBody tr:has-text("QA Portal")');
 assert.ok(await p.locator('#usersBody td').first().getAttribute('data-heading'));
 await p.click('#usersBody button');
 await p.click('#cancelEditButton');
 await p.click('[data-panel=classesPanel]');
 const pick=p.locator('#classesBody select').first();
 const who=await pick.locator('option').filter({hasText:'QA Portal'}).first().getAttribute('value');
 await pick.selectOption(who);
 const assigned=p.waitForResponse(r=>r.url().endsWith('/lecturer')&&r.request().method()==='PUT');
 await p.locator('#classesBody button').first().click();
 assert.ok((await assigned).ok(),'assign');
 await p.click('[data-panel=auditPanel]');
 await p.waitForSelector('#auditBody tr');
 await p.locator('#auditBody summary').first().click();
 await p.click('#logoutButton');
 await p.waitForSelector('#loginPanel');
 await sign('admin');
 await p.route('**/api/admin/subjects',r=>r.fulfill({status:503,json:{message:'Fixture'}}),{times:1});
 await p.goto(base+'/admin.html');
 await p.waitForSelector('#statusToast.error');
 await p.click('#statusToast button');
 await p.click('#reloadButton');
 await p.waitForSelector('#usersBody tr');
 await p.click('#logoutButton');
 await p.waitForSelector('#loginPanel');
 console.log('PASS create role search edit cancel assignment audit logout');
 await sign('student');
 await p.goto(base+'/admin.html');
 assert.equal((await p.request.get(base+'/api/admin/users')).status(),403);
 await p.goto(base+'/?signedIn=google');
 await p.waitForSelector('#loginGateError:not(.hidden)');
 assert.ok(!await p.isVisible('#mainSidebar'));
 await p.request.post(base+'/api/auth/logout');
 await p.goto(base+'/');
 await p.fill('#lecturerLoginEmail',email);
 await p.fill('#lecturerLoginPassword',require('node:crypto').randomUUID());
 await p.click('#lecturerPasswordForm button');
 await p.waitForSelector('#loginGateError:not(.hidden)');
 assert.ok(!await p.isVisible('#mainSidebar'));
 await p.fill('#lecturerLoginPassword',secret);
 await Promise.all([p.waitForEvent('load'),p.click('#lecturerPasswordForm button')]);
 await p.waitForSelector('#loginGateOverlay',{state:'hidden'});
 assert.equal((await p.request.get(base+'/api/admin/users')).status(),403);
 await p.reload();
 await p.waitForSelector('#loginGateOverlay',{state:'hidden'});
 await p.locator('button[onclick="logoutLecturer()"]:visible').first().click();
 await p.waitForSelector('#staffCancel:focus');
 await p.click('#staffAccept');
 await p.waitForSelector('#lecturerLoginEmail');
 assert.equal((await p.request.get(base+'/api/auth/session')).status(),401);
 console.log('PASS forbidden wrong-password sign-in reload logout');
 const profile=process.argv[5]+'/zoom';
 fs.mkdirSync(profile+'/Default',{recursive:true});
 fs.writeFileSync(profile+'/Default/Preferences',JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));
 const zoom=await chromium.launchPersistentContext(profile,{channel:'chrome',viewport:null,args:['--window-size=1366,900']});
 try {
   const z=zoom.pages()[0];
   await z.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
   await z.goto(base+'/');
   console.log('Zoom metrics',await z.evaluate(()=>[devicePixelRatio,innerWidth,outerWidth]));
   assert.equal(await z.evaluate(()=>devicePixelRatio),2);
   assert.ok(await z.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await z.request.post(base+'/api/auth/login',{data:{email:accounts.admin}});
   await z.goto(base+'/admin.html');
   await z.click('[data-panel=classesPanel]',{timeout:5000});
   await z.locator('#subjectsBody button').first().click({timeout:5000});
   assert.ok(await z.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log('PASS zoom');
 } finally {await zoom.close()}
 } finally {await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,220));process.exitCode=1});
