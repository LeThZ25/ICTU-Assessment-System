const {chromium}=require(process.argv[2]);
const [base,,tmp]=process.argv.slice(3);
const fs=require('node:fs');
const assert=require('node:assert/strict');
let b;
const fixture=require('./Fixtures/demo-v2.json');
async function check(page,width) {
  page.setDefaultTimeout(5000);
  let native=0;
  page.on('dialog',d=>{native++;d.dismiss()});
  const posts=[];
  let release;
  const held=new Promise(resolve=>release=resolve);
  await page.route('**/*',async r=>{
    const req=r.request(), url=new URL(req.url());
    if(url.origin!==base)return r.abort();
    if(req.method()==='POST'&&url.pathname.endsWith('/close')){
      posts.push(url.pathname);
      if(posts.length===1){
        await held;
        return r.fulfill({status:503,json:{success:false}});
      }
    }
    return r.continue();
  });
  async function api(path,data){
    const res=await page.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',data});
    assert.ok(res.ok(),path+' '+res.status());
    return res.json();
  }
  await api('auth/login',{email:fixture.accounts.lecturer});
  await page.goto(base+'/');
  await page.waitForSelector('#loginGateOverlay',{state:'hidden'});
  if(await page.isVisible('#sidebarOpen'))await page.click('#sidebarOpen');
  if(await page.locator('.workspace-rail').isVisible() && !await page.locator('#sidebarNav [data-group=monitoring]').isVisible()) await page.locator('[data-rail-group=monitoring]').click();
  await page.click('#sidebarNav button[onclick*="monitoring"]');
  const select=page.locator('#monitorRoomSessionSelect');
  const close=page.locator('button[onclick="forceCloseEntireRoom()"]');
  await page.waitForLoadState('networkidle');
  await select.selectOption('');
  if(await close.isEnabled())await close.click();
  assert.ok(await close.isDisabled()&&native===0,'empty selection must disable close, native dialogs='+native);
  const path='lecturer/subjects/'+fixture.subjectId+'/in-class-assessments';
  const {assessments,totalCredits}=await api(path);
  if(!assessments.length){
    const weight=Math.floor(1000/totalCredits)/10;
    for(let i=0;i<totalCredits;i++){
      const data=await api(path,{title:'QA Room '+(i+1),assessmentType:'CodingPractice',durationMinutes:30,
        weightPercentage:i===totalCredits-1?100-weight*i:weight,isActive:true});
      assessments.push(data.assessment);
    }
  }
  const publish=async index=> (await api('lecturer/in-class-assessments/'+assessments[index].id+'/sessions',
    {courseClassId:fixture.courseClassId,ipPolicy:'any'})).session;
  const a=await publish(0);
  b ??= await publish(1);
  await page.evaluate(()=>loadLcmsRoomSessions());
  await select.selectOption(String(a.id));
  await page.evaluate(async()=>{
    await loadLcmsCodeSubmissions();
    const draft=document.createElement('textarea');
    draft.id='qaUnsaved';
    draft.value='Nhận xét thử';
    document.querySelector('#lcmsCodeSubmissionList').append(draft);
  });
  await page.click('#lcmsReissueRoomOtpButton');
  await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/'+a.id+'/reissue-otp')&&r.ok()),
    page.click('#staffAccept')
  ]);
  await page.waitForSelector('#lcmsCloseRoomButton:enabled');
  assert.ok(await page.evaluate(()=>document.querySelector('#qaUnsaved')?.value==='Nhận xét thử'),'draft lost on reissue');
  const rotated=(await api('lecturer/exam-room-sessions/'+a.id)).session;
  assert.ok(rotated.sessionOtp!==a.sessionOtp&&(await page.textContent('#lcmsRoomOtpStatus')).includes(rotated.sessionOtp));
  const dialog=page.locator('#staffConfirm');
  await close.click();
  assert.ok(await page.isVisible('#staffCancel:focus'));
  assert.ok((await dialog.textContent()).includes('#'+a.id));
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().width<=innerWidth));
  await dialog.screenshot({path:'uat-results/UI_ROOM_20261228_'+width+'.png'});
  await page.keyboard.press('Escape');
  await page.waitForSelector('#staffConfirm',{state:'hidden'});
  assert.ok(await close.evaluate(el=>el===document.activeElement));
  await close.click();
  await page.click('#staffCancel');
  assert.equal(posts.length,0);
  await close.click();
  await page.click('#staffAccept');
  await page.waitForSelector('#lcmsCloseRoomButton:disabled');
  assert.ok(await select.isDisabled()&&await page.isDisabled('#lcmsReissueRoomOtpButton'));
  release();
  await page.waitForSelector('#floatingToastContainer [data-toast-type=danger]');
  assert.equal(posts.length,1);
  await close.click();
  await page.evaluate(()=>{const accept=document.querySelector('#staffAccept');accept.click();accept.click()});
  await page.waitForFunction(()=>document.querySelector('#lcmsRoomOtpStatus').textContent.includes('Closed'));
  assert.ok(await close.isDisabled());
  assert.deepEqual(posts,Array(2).fill('/api/lecturer/exam-room-sessions/'+a.id+'/close'));
  const read=async id=>(await api('lecturer/exam-room-sessions/'+id)).session;
  assert.equal((await read(a.id)).status,'Closed');
  const other=await read(b.id);
  assert.ok(other.status===b.status&&other.sessionOtp===b.sessionOtp);
  assert.ok(!/\d{6}/.test(await page.locator('#floatingToastContainer').textContent()));
  assert.equal(native,0);
  console.log(width,'PASS empty, escape, focus, cancel, 503, retry, one close, B unchanged');
}
(async()=>{
  for(const width of [1366,360,'zoom']){
    const profile=tmp+'/'+width;
    fs.mkdirSync(profile+'/Default',{recursive:true});
    if(width==='zoom')fs.writeFileSync(profile+'/Default/Preferences',JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));
    const ctx=await chromium.launchPersistentContext(profile,{channel:'chrome',viewport:width==='zoom'?null:{width,height:800},args:['--window-size=1366,900']});
    try{
      if(width==='zoom')assert.equal(await ctx.pages()[0].evaluate(()=>devicePixelRatio),2);
      await check(ctx.pages()[0],width);
    }finally{await ctx.close()}
  }
})().catch(e=>{console.error(e.message.split('\n')[0].slice(0,140),e.stack.split('\n').find(x=>x.includes('RoomDialog.cjs:')));process.exitCode=1});
