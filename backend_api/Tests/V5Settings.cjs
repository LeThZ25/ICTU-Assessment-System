const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),f=require('./Fixtures/demo-v2.json');const base=process.argv[3],out='uat-results/V5_D_ACTUAL';
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(6000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturer}})).ok());
for(const width of [1366,1920,768,360]){
await p.setViewportSize({width,height:width===1366?768:width===1920?1080:width===768?900:800});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});if(width<1024)await p.click('#sidebarOpen');await p.locator('#sidebarNav button[onclick*="settings"]').click();await p.waitForTimeout(400);
assert.equal(await p.inputValue('#settingLecturerEmail'),f.accounts.lecturer);assert.equal(await p.inputValue('#settingLecturerPhone'),'');
for(const name of ['Appearance','Policy','Advanced','Account']){
await p.click('#setTabBtn'+name);assert.equal(await p.getAttribute('#setTabBtn'+name,'aria-pressed'),'true');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
await p.evaluate(()=>document.activeElement.blur());await p.screenshot({path:out+'/settings-'+width+'.png'});
await p.click('#setTabBtnAppearance');await p.uncheck('#settingShowSeconds');await p.locator('button[onclick="saveSystemSettings()"]').click();
await p.reload();await p.waitForLoadState('networkidle');await p.evaluate(()=>switchTab('settings'));await p.click('#setTabBtnAppearance');assert.ok(!await p.isChecked('#settingShowSeconds'));
await p.evaluate(()=>switchTab('help'));await p.waitForTimeout(400);await p.locator('#floatingToastContainer button').evaluateAll(nodes=>nodes.forEach(n=>n.click()));assert.equal(await p.locator('.help-steps button').count(),6);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.screenshot({path:out+'/help-'+width+'.png'});
for(let i=0;i<6;i++){await p.locator('.help-steps button').nth(i).click();assert.ok(await p.locator('#tab-'+['classes','documents','question-bank','schedule','exams','reports'][i]).isVisible());await p.evaluate(()=>switchTab('help'))}
console.log(width,'PASS4 tabs,prefs reload,6 help routes,width');
}
await p.request.post(base+'/api/auth/logout');await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturerUnassigned}});await p.goto(base+'/');await p.waitForLoadState('networkidle');await p.evaluate(()=>switchTab('settings'));assert.equal(await p.inputValue('#settingLecturerEmail'),f.accounts.lecturerUnassigned);assert.ok(await p.isChecked('#settingShowSeconds'));console.log('PASS account isolation');
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
