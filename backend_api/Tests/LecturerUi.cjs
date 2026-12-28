const {chromium}=require(process.argv[2]);
const [base,phase,tmp]=process.argv.slice(3);
const fixture=require('./Fixtures/demo-v2.json');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const dir=(process.env.ICTU_UI_RESULTS||'uat-results/UI_LECTURER_20261228')+'/'+phase;
fs.mkdirSync(dir,{recursive:true});
const results=[];
async function visit(p,zoom){
  p.setDefaultTimeout(6000);
  await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:fixture.accounts.lecturer}})).ok());
  await p.goto(base+'/');
  await p.waitForSelector('#loginGateOverlay',{state:'hidden'});
  const tabs=await p.locator('#sidebarNav .side-nav-btn').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('onclick').split("'")[1]));
  assert.equal(tabs.length,11);
  for(const width of zoom?[0]:[1366,1920,360]){
    if(width)await p.setViewportSize({width,height:width===1366?768:width===360?800:1080});
    else assert.equal(await p.evaluate(()=>devicePixelRatio),2);
    for(const tab of tabs){
      const nav=p.locator('#sidebarNav .side-nav-btn[onclick*="'+tab+'"]').first();
      if(await p.locator('#sidebarOpen').isVisible()&&!await p.locator('body.nav-open').count())await p.click('#sidebarOpen');
      if(await p.locator('.workspace-rail').isVisible() && !await nav.isVisible()) {
        const group=await nav.getAttribute('data-group');
        await p.locator('[data-rail-group="'+group+'"]').click();
      }
      if(phase==='lecturer-before' && width===360)await nav.evaluate(e=>e.click());
      else await nav.click();
      await p.waitForSelector('#tab-'+tab);
      await p.waitForTimeout(280);
      if(phase==='lecturer-after'){
        assert.equal(await p.locator('.tab-content:visible').count(),1);
        if(tab==='dashboard'){
          await p.focus('#btnNotificationBell');
          await p.keyboard.press('Enter');
          await p.waitForSelector('#notificationDropdown');
          await p.keyboard.press('Escape');
          assert.ok(await p.locator('#btnNotificationBell:focus[aria-expanded=false]').count());
        }
        if(tab==='exams' && width===1366){
          await p.route('**/api/lecturer/exams',r=>r.fulfill({status:503,json:{}}),{times:1});
          await p.click('#tab-exams button[onclick="loadExams()"]');
          await p.waitForSelector('#examLoadStatus[aria-busy=false]');
          await p.click('#tab-exams button[onclick="loadExams()"]');
          await p.waitForSelector('#examLoadStatus',{state:'hidden'});
        }
      }
      const data=await p.evaluate(id=>{
        const s=document.querySelector('#tab-'+id);
        const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible';
        const outside=[...s.querySelectorAll('*')].filter(e=>visible(e)&&e.getBoundingClientRect().right>innerWidth+2&&!e.closest('table')).slice(0,3);
        const unnamed=[...s.querySelectorAll('button,input,select,textarea')].filter(e=>visible(e)&&!(e.innerText?.trim()||e.labels?.length||e.title||e.getAttribute('aria-label')||e.getAttribute('aria-labelledby')));
        const lum=color=>color.match(/\d+/g).slice(0,3).map(v=>v/255).reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
        const contrast=[...s.querySelectorAll('.ui-btn-primary:not(:disabled),.ui-card-title')].filter(visible).map(e=>{
          let bg=e;
          while(bg.parentElement&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
          const a=lum(getComputedStyle(e).color),b=lum(getComputedStyle(bg).backgroundColor);
          return +((Math.max(a,b)+.05)/(Math.min(a,b)+.05)).toFixed(2);
        });
        return {contrast,overflow:Math.max(document.documentElement.scrollWidth-innerWidth,s.scrollWidth-s.clientWidth),outside:outside.map(e=>e.id||e.className?.baseVal||String(e.className).slice(0,30)),unnamed:unnamed.map(e=>e.id||e.tagName)};
      },tab);
      results.push({tab,width:width||'zoom',...data});
      await p.screenshot({path:dir+'/'+tab+'-'+(width||'zoom')+'.png',maskColor:'#dbe2ea',
        mask:[p.locator('#sidebarUserEmail,[data-otp-secret],#openExamRows .font-mono,#examsListContainer .font-mono,input[type=password]')]});
      if(phase!=='lecturer-after')continue;
      async function detail(selector,name){
        const box=p.locator(selector);
        await box.scrollIntoViewIfNeeded();
        assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1),name+' overflow '+width);
        await box.screenshot({path:dir+'/'+name+'-'+(width||'zoom')+'.png'});
      }
      if(tab==='dashboard'){
        await p.focus('#groupSubTabs [aria-selected=true]');
        await p.keyboard.press('ArrowRight');
        await p.waitForSelector('#tab-schedule:not(.hidden)');
        await p.keyboard.press('ArrowLeft');
        await p.waitForSelector('#tab-dashboard:not(.hidden)');
      }
      if(tab==='documents')await detail('#aiRubricCard','rubric');
      if(tab==='exam-creator'){
        await p.click('#btnToggleMatrix');
        await detail('#studioMatrixDrawer','clo');
        await p.click('#btnToggleMatrix');
      }
      if(tab==='reports'){
        await p.evaluate(()=>{
          document.getElementById('modal-submission-detail').classList.remove('hidden');
          renderSubmissionAnswers([{answerId:901,questionType:'essay',clo:'CLO1',maxScore:10,
            questionText:'Nêu mục đích của khóa chính.',studentAnswer:'Xác định duy nhất từng bản ghi.',
            correctAnswer:'Duy nhất và không rỗng.',aiScore:6,gradingStatus:'PendingReview'}]);
        });
        assert.equal(await p.inputValue('#qScore_901'),'');
        await detail('#submAnswersContainer','review-fixture');
        await p.click('[aria-label="Đóng chi tiết bài làm"]');
      }
      if(tab==='settings'){
        await p.click('#setTabBtnPolicy');
        await p.waitForSelector('#setSubTabExamPolicy:not(.hidden)');
        await p.click('#setTabBtnAccount');
      }
    }
  }
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{await visit(await browser.newPage(),false)}finally{await browser.close()}
  if(phase==='lecturer-after'){
    const profile=tmp+'/zoom';
    fs.mkdirSync(profile+'/Default',{recursive:true});
    fs.writeFileSync(profile+'/Default/Preferences',JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));
    const zoom=await chromium.launchPersistentContext(profile,{channel:'chrome',viewport:null,args:['--window-size=1366,900']});
    try {await visit(zoom.pages()[0],true)}finally{await zoom.close()}
  }
  console.log('screens',results.length,'overflow',results.filter(x=>x.overflow>1).length);
  if(phase==='lecturer-after')assert.ok(results.every(x=>x.overflow<=1));
})().catch(e=>{console.error(e.message.slice(0,180));process.exitCode=1})
  .finally(()=>fs.writeFileSync(dir+'/audit.json',JSON.stringify(results,null,2)));
