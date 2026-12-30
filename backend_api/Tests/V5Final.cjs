const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),f=require('./Fixtures/demo-v2.json');const base=process.argv[3],out='uat-results/V5_FINAL_ACTUAL';
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(6000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
for(const url of ['/','/admin.html','/student_web.html'])assert.ok((await p.request.get(base+url)).ok());
await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturer}});
for(const width of [1366,1920,768,360]){
await p.setViewportSize({width,height:width===1366?768:width===1920?1080:width===768?900:800});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});await p.evaluate(()=>{toggleCompactSidebar(true)});
if(width>=1024){assert.equal(await p.locator('#mainSidebar').evaluate(e=>e.getBoundingClientRect().width),80);for(const button of await p.locator('.sidebar-footer button').all()){assert.ok(await button.isVisible());assert.ok(await button.getAttribute('aria-label'));await button.focus();}}
await p.evaluate(()=>showFloatingToast('Lỗi503 tổng hợp, cần xác nhận đọc','danger'));
const nav=p.locator('#sidebarOpen');if(width<1024){await nav.click();await p.keyboard.press('Escape');}
const close=p.locator('#floatingToastContainer button').last();await close.focus();await p.keyboard.press('Enter');assert.equal(await p.locator('#floatingToastContainer>div').count(),0);
assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.waitForTimeout(350);await p.screenshot({path:out+'/shell-'+width+'.png'});
console.log(width,'PASS compact utilities,toast keyboard/hamburger,three local entrypoints');
}
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
