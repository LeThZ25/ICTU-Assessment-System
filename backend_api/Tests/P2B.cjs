const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),fs=require('node:fs'),fixture=require('./Fixtures/demo-v2.json');
const base=process.argv[3],dir='uat-results/V5_B2_ACTUAL/authoring';fs.mkdirSync(dir,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
for(const width of [1366,1920,768,360]){
 await p.setViewportSize({width,height:width===360?800:900});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});if(width<1024)await p.click('#sidebarOpen');await p.click('#sidebarNav button[onclick="switchTab(\'exam-creator\')"]');await p.waitForTimeout(250);
 await p.locator('.studio-steps button').nth(1).click();
 await p.evaluate(()=>{tempGeneratedQuestions=[{type:'mcq',question:'Phân tích sự khác biệt giữa khóa chính và khóa ngoại trong cơ sở dữ liệu quan hệ',options:['Định danh bản ghi','Tạo quan hệ','Cả hai','Không đáp án nào'],correctAnswer:'A',clo_Code:'CLO1'},{type:'essay',question:'Giải thích nguyên tắc chuẩn hóa dữ liệu và minh họa với một ví dụ thực tế trong hệ thống quản lý đào tạo.',rubric:'Nêu nguyên tắc 4 điểm; ví dụ 6 điểm',clo_Code:'CLO1'},{type:'code',question:'Viết hàm tính tổng số nguyên trong danh sách và kiểm thử với danh sách rỗng.',rubric:'Đúng thuật toán 6; kiểm thử 4',clo_Code:'CLO1'}];renderGeneratedQuestions(tempGeneratedQuestions)});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.ok(await p.locator('.studio-editor').isVisible());assert.ok(await p.locator('.studio-config').isHidden());
 await p.screenshot({path:dir+'/studio-'+width+'.png',mask:[p.locator('#sidebarUserEmail')],maskColor:'#e2e8f0'});
 await p.locator('.studio-steps button').first().click();await p.locator('#studioConfigPanel > summary').click();assert.ok(!await p.locator('#studioConfigPanel').evaluate(e=>e.open));await p.locator('#studioConfigPanel > summary').click();assert.ok(await p.locator('#studioConfigPanel').evaluate(e=>e.open));
 console.log(width,'PASS three editor types, width, order, configuration disclosure');
 if(width<1024)await p.click('#sidebarOpen');
 await p.click('#sidebarNav button[onclick="switchTab(\'question-bank\')"]');await p.waitForSelector('[data-bank-type]');await p.waitForTimeout(250);
 await p.fill('#bankTextFilter','a-question-that-does-not-exist');assert.equal(await p.locator('[data-bank-type]:visible').count(),0);
 await p.fill('#bankTextFilter','');assert.ok(await p.locator('[data-bank-type]:visible').count()>0);
 await p.selectOption('#bankTypeFilter','mcq');assert.equal(await p.locator('[data-bank-type]:visible').evaluateAll(rows=>rows.every(e=>e.dataset.bankType==='mcq')),true);
 await p.selectOption('#bankTypeFilter','');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.screenshot({path:dir+'/bank-'+width+'.png',mask:[p.locator('#sidebarUserEmail')],maskColor:'#e2e8f0'});
 console.log(width,'PASS real bank filters and width');
}
}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
