const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),fs=require('node:fs'),fixture=require('./Fixtures/demo-v2.json');
const base=process.argv[3],dir='uat-results/V5_1_G3_ACTUAL';fs.mkdirSync(dir,{recursive:true});
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
for(const width of [1366,1920,768,360]){
 await p.setViewportSize({width,height:width===360?800:width===1366?768:width===1920?915:900});await p.goto(base+'/');await p.waitForSelector('#loginGateOverlay',{state:'hidden'});if(width<1024)await p.click('#sidebarOpen');await p.click('#sidebarNav button[onclick="switchTab(\'exam-creator\')"]');await p.waitForTimeout(250);
 p.setDefaultTimeout(5000);
 const steps=p.locator('.studio-steps button');
 const shot=async name=>{
   await p.evaluate(()=>window.scrollTo(0,0));
   await p.screenshot({path:dir+'/'+name+'-'+width+'.png'});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow '+width);
 };
 await steps.first().click();
 await p.fill('#examTitle','Kiểm tra học phần cơ sở dữ liệu và giao dịch phân tán');
 await p.selectOption('#examExecutionMode','monitoring');
 await p.click('#studioMonitoringCSharp');
 await p.click('#studioMonitoringSql');
 assert.ok(await p.locator('#studioMonitoringPolicy').evaluate(el=>el.parentElement.id==='createExamForm'));
 assert.ok(await p.locator('#studioMonitoringAllowedApps button').count());
 await p.locator('#studioMonitoringAllowedApps button').first().click();
 await p.selectOption('#studioMonitoringAllowedPick',{index:1});
 await p.click('#studioMonitoringAllowedAdd');
 await p.click('#studioMonitoringSql');
 await p.selectOption('#studioMonitoringBlockedPick','calculator');
 await p.click('#studioMonitoringBlockedAdd');
 await p.locator('#studioMonitoringBlockedApps button').first().click();
 await p.click('#studioMonitoringAdvanced summary');
 assert.ok(await p.locator('#studioMonitoringAllowed').isVisible());
 await p.click('#studioMonitoringAdvanced summary');
 await shot('settings-monitoring');
 await p.selectOption('#examExecutionMode','kiosk');await shot('settings-kiosk');
 await p.selectOption('#studioAssessmentCategory','home');await shot('settings-home');
 await p.selectOption('#studioAssessmentCategory','in_class');await p.selectOption('#examExecutionMode','monitoring');
 assert.ok((await p.innerText('.studio-summary')).includes('Monitoring'));

 await steps.nth(1).focus();await p.keyboard.press('Enter');
 await p.click('#btnToggleMatrix');await p.waitForTimeout(300);
 await shot('matrix');
 if(width===1366){
   for(const id of ['Mcq','Essay','Code'])await p.fill('#matrixNum'+id,'0');
   await p.click('#btnGenAI');assert.match(await p.innerText('#matrixGenerationStatus'),/ít nhất/);
   await p.click('#btnToggleMatrix');
   const url='**/api/lecturer/subjects/'+fixture.subjectId+'/documents';
   await p.route(url,r=>r.fulfill({status:503,json:{}}));
   await p.click('#btnToggleMatrix');
   await p.waitForFunction(()=>document.querySelector('#matrixDocBox').textContent.includes('HTTP 503'));
   await p.unroute(url);await p.click('#btnToggleMatrix');
   await p.locator('#sidebarNav button[onclick*=documents]').click();
   await p.waitForLoadState('networkidle');
   await p.waitForFunction(()=>Number(document.querySelector('#docSubjectSelect').value)>0);
   await p.setInputFiles('#docFileInput',{name:'Tai_lieu_B2.txt',mimeType:'text/plain',buffer:Buffer.from('Kiến thức cơ sở dữ liệu. Giao dịch gồm nguyên tử, nhất quán, cô lập và bền vững.')});
   await p.locator('#uploadDocForm button[type=submit]').click();
   await p.waitForTimeout(500);console.log(await p.innerText('#uploadStatusBox'));
   await p.waitForFunction(()=>document.querySelector('#uploadedDocumentsList').textContent.includes('Tai_lieu_B2'));
   await p.locator('#uploadedDocumentsList button[onclick*="useStudioDocument"]').first().click();
   await p.waitForSelector('#matrixDocBox .matrix-doc:checked');
   assert.ok(await p.locator('#studioMatrixDrawer').isVisible());
   await p.click('#btnToggleMatrix');await p.click('#btnToggleMatrix');
   await p.waitForSelector('#matrixDocBox .matrix-doc:checked');

   console.log('PASS zero counts, B1 upload to checked Matrix reference');
 }
  await p.evaluate(()=>{tempGeneratedQuestions=[{type:'mcq',question:'Phân tích sự khác biệt giữa khóa chính và khóa ngoại trong cơ sở dữ liệu quan hệ',options:['Định danh bản ghi','Tạo quan hệ','Cả hai','Không đáp án nào'],correct_Option:'A',clo_code:'CLO1'},{type:'essay',question:'Giải thích nguyên tắc chuẩn hóa dữ liệu và minh họa với một ví dụ thực tế trong hệ thống quản lý đào tạo.',rubric:'Nêu nguyên tắc 4 điểm; ví dụ 6 điểm',clo_code:'CLO1'},{type:'code',question:'Viết hàm tính tổng số nguyên trong danh sách và kiểm thử với danh sách rỗng.',rubric:'Đúng thuật toán 6; kiểm thử 4',clo_code:'CLO1'}];renderGeneratedQuestions(tempGeneratedQuestions)});
 if(await p.locator('#studioMatrixDrawer').isVisible())await p.click('#btnToggleMatrix');
 await shot('content');
 await steps.last().click();await shot('review');
 assert.equal(await p.locator('.studio-review li').count(),3);
 await p.click('button[onclick="previewStudioExam()"]');
 await p.waitForSelector('#studioPreviewDialog[open]');await p.screenshot({path:dir+'/preview-'+width+'.png'});
 await p.keyboard.press('Escape');
 await steps.first().click();assert.ok((await p.inputValue('#examTitle')).startsWith('Kiểm tra'));
 if(width===1366){
   const old=await p.inputValue('#examClassSelect');
   await p.selectOption('#examClassSelect','');await p.click('#staffCancel');assert.equal(await p.inputValue('#examClassSelect'),old);
   await p.selectOption('#examSubjectSelect','');await p.click('#staffCancel');assert.equal(await p.inputValue('#examSubjectSelect'),String(fixture.subjectId));
   for(const mode of ['monitoring','kiosk','home']){
     await steps.first().click();
     await p.fill('#examTitle','B2 '+mode);
     if(mode==='home'){
       await p.selectOption('#studioAssessmentCategory','home');
       await p.fill('#studioHomeDeadline','2035-01-01T12:00');
     }else await p.selectOption('#examExecutionMode',mode);
     if(mode!=='monitoring')await p.evaluate(()=>{tempGeneratedQuestions=[{type:'essay',question:'Phân tích giao dịch',rubric:'Kiến thức 10',clo_code:'CLO1'}];renderGeneratedQuestions(tempGeneratedQuestions)});
     await steps.last().click();
     const suffix=mode==='home'?'/home-assignments':'/create-exam';
     const response=p.waitForResponse(r=>r.url().endsWith(suffix)&&r.request().method()==='POST');
     await p.click('#btnStudioPublish');
     const res=await response;
     const payload=res.request().postDataJSON();
     assert.equal(payload.courseClassId,Number(old));assert.ok(!('accessCode' in payload));
     assert.equal(payload.newQuestions.length,mode==='monitoring'?3:1);
     if(mode!=='home')assert.equal(payload.examMode,mode);
     assert.ok(res.ok(),String(res.status()));
     await p.waitForSelector('#tab-exam-creator',{state:'hidden'});
     const rows=await(await p.request.get(base+'/api/lecturer/'+(mode==='home'?'classes/'+old+'/home-assignments':'exams'))).json();
     assert.ok(rows.some(row=>row.title==='B2 '+mode));
     console.log('PASS publish and readback',mode);
     await p.locator('#sidebarNav button[onclick*=exam-creator]').click();
   }
 }
 assert.equal(await steps.first().getAttribute('data-complete'),width===1366?'false':'true');
 if(width===1366) assert.equal(await p.inputValue('#examTitle'),'');
 console.log('PASS',width);
 await p.evaluate(()=>{tempGeneratedQuestions=[];renderGeneratedQuestions([])});
}
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
