const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),fs=require('node:fs'),fixture=require('./Fixtures/demo-v2.json');
const base=process.argv[3],dir='uat-results/V5_B3_ACTUAL';fs.mkdirSync(dir,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
for(const width of [1366,1920,768,360]){
 await p.setViewportSize({width,height:width===360?800:width===1366?768:width===1920?1080:900});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});if(width<1024)await p.click('#sidebarOpen');await p.click('#sidebarNav button[onclick="switchTab(\'exam-creator\')"]');await p.waitForTimeout(250);
 await p.locator('.studio-steps button').nth(1).click();
 await p.evaluate(()=>{tempGeneratedQuestions=[{type:'mcq',question:'Phân tích sự khác biệt giữa khóa chính và khóa ngoại trong cơ sở dữ liệu quan hệ',options:['Định danh bản ghi','Tạo quan hệ','Cả hai','Không đáp án nào'],correctAnswer:'A',clo_Code:'CLO1'},{type:'essay',question:'Giải thích nguyên tắc chuẩn hóa dữ liệu và minh họa với một ví dụ thực tế trong hệ thống quản lý đào tạo.',rubric:'Nêu nguyên tắc 4 điểm; ví dụ 6 điểm',clo_Code:'CLO1'},{type:'code',question:'Viết hàm tính tổng số nguyên trong danh sách và kiểm thử với danh sách rỗng.',rubric:'Đúng thuật toán 6; kiểm thử 4',clo_Code:'CLO1'}];renderGeneratedQuestions(tempGeneratedQuestions)});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.ok(await p.locator('.studio-editor').isVisible());assert.ok(await p.locator('.studio-config').isHidden());
 await p.screenshot({path:dir+'/studio-'+width+'.png',mask:[p.locator('#sidebarUserEmail')],maskColor:'#e2e8f0'});
 await p.locator('.studio-steps button').first().click();await p.locator('#studioConfigPanel > summary').click();assert.ok(!await p.locator('#studioConfigPanel').evaluate(e=>e.open));await p.locator('#studioConfigPanel > summary').click();assert.ok(await p.locator('#studioConfigPanel').evaluate(e=>e.open));
 console.log(width,'PASS three editor types, width, order, configuration disclosure');
 if(width<1024)await p.click('#sidebarOpen');
 await p.click('#sidebarNav button[onclick="switchTab(\'question-bank\')"]');await p.waitForSelector('[data-bank-type]');await p.waitForTimeout(250);
 const disclosure=p.locator('.bank-disclosure').first();
 assert.ok(!await disclosure.evaluate(e=>e.open));
 await disclosure.locator('summary').focus();await p.keyboard.press('Enter');
 assert.ok(await disclosure.evaluate(e=>e.open));
 await p.screenshot({path:dir+'/expanded-'+width+'.png'});
 await disclosure.locator('summary').click();
 await p.locator('.q-checkbox').first().check();
 assert.ok(await p.locator('#btnOpenCopyModal').isEnabled());
 await p.click('#btnOpenCopyModal');
 assert.ok(await p.locator('#copyTargetClassSelect option').count()>0);
 if(width===1366){
  const response=p.waitForResponse(r=>r.url().endsWith('/copy-questions-to-class')&&r.request().method()==='POST');
  await p.evaluate(()=>executeCopyQuestions());
  assert.ok((await response).ok());
  await p.waitForTimeout(300);
  const grouped=await(await p.request.get(base+'/api/lecturer/question-bank-grouped')).json();
  assert.ok(grouped.some(s=>s.classBanks.some(c=>c.questions.length>0)));
  console.log('PASS copy POST and grouped API readback');
  await p.evaluate(()=>openImportQuestionsModal());
  await p.fill('#importRawText','Câu 1: Câu hỏi nhập kiểm thử B3 là gì?\nA. Một\nB. Hai\nC. Ba\nD. Bốn\nĐáp án: B');
  const imported=p.waitForResponse(r=>r.url().endsWith('/import-questions')&&r.request().method()==='POST');
  await p.click('#btnSubmitImport');assert.ok((await imported).ok());
  await p.waitForSelector('#modal-import-questions',{state:'hidden'});
  console.log('PASS real import text');

 }else await p.evaluate(()=>closeCopyToClassModal());
 await p.fill('#bankTextFilter','a-question-that-does-not-exist');assert.equal(await p.locator('[data-bank-type]:visible').count(),0);assert.ok(await p.locator('#btnOpenCopyModal').isDisabled());
 await p.fill('#bankTextFilter','');assert.ok(await p.locator('[data-bank-type]:visible').count()>0);
 await p.selectOption('#bankTypeFilter','mcq');assert.equal(await p.locator('[data-bank-type]:visible').evaluateAll(rows=>rows.every(e=>e.dataset.bankType==='mcq')),true);
 await p.selectOption('#bankTypeFilter','');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.evaluate(()=>document.activeElement.blur());await p.waitForTimeout(4500);await p.locator('#floatingToastContainer button').evaluateAll(nodes=>nodes.forEach(b=>b.click()));
 await p.screenshot({path:dir+'/bank-'+width+'.png',mask:[p.locator('#sidebarUserEmail')],maskColor:'#e2e8f0'});
 console.log(width,'PASS real bank filters and width');
}
}finally{await b.close()}})().catch(e=>{console.error(e.message);process.exitCode=1});
