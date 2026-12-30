const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.argv[3],out='uat-results/V4_P1B_ACTUAL';fs.mkdirSync(out,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(5000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
await p.addInitScript(()=>localStorage.setItem('ictu_lecturer_quick_login',JSON.stringify([{email:'gv_longname_khoacongnghethongtin@ictu.edu.vn',method:'password'}])));
for(const role of ['lecturer','admin'])for(const width of [1366,1920,768,360]){
await p.setViewportSize({width,height:width===360?800:900});await p.goto(base+(role==='admin'?'/admin.html':'/'));await p.waitForLoadState('networkidle');
const prefix=role==='admin'?'admin':'lecturer';
assert.ok(await p.locator('.academic-brand>div img').evaluate(e=>e.naturalWidth>0));
assert.ok(await p.locator('.login-blueprint').evaluate(e=>e.naturalWidth===1000));
const password=p.locator('#'+prefix+'LoginPassword');await password.fill('local-fixture');
await p.check('#'+prefix+'ShowPassword');assert.equal(await password.getAttribute('type'),'text');await p.uncheck('#'+prefix+'ShowPassword');assert.equal(await password.getAttribute('type'),'password');await password.fill('');
assert.equal(await p.locator('a[href="/api/auth/sso/google?portal='+role+'"]').count(),1);
assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
if(role==='lecturer')assert.equal(await p.locator('[data-remove-saved-login]').count(),1);
await p.screenshot({path:out+'/'+role+'-'+width+'.png',fullPage:true});
console.log(role,width,'PASS assets, password, SSO, overflow');
}
await p.goto(base+'/');await p.waitForLoadState('networkidle');await p.click('[data-remove-saved-login]');assert.equal(await p.locator('[data-remove-saved-login]').count(),0);
}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
