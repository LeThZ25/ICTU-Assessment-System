const {chromium}=require(process.argv[2]),assert=require('node:assert/strict'),f=require('./Fixtures/demo-v2.json');const base=process.argv[3],out='uat-results/V5_E_ACTUAL';
(async()=>{const b=await chromium.launch({channel:'chrome'});try{const p=await b.newPage();p.setDefaultTimeout(6000);await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());assert.ok((await p.request.post(base+'/api/auth/login',{data:{email:f.accounts.admin}})).ok());
await p.goto(base+'/admin.html');await p.waitForSelector('#usersBody tr');
await p.click('#newUserButton');await p.fill('#userFullName','Tài khoản tổng hợp kiểm thử E tên dài');await p.fill('#userEmail','uat_e_synthetic@ictu.edu.vn');await p.selectOption('#userRole','Lecturer');await p.locator('#userForm button[type=submit]').click();await p.waitForSelector('#userEditor',{state:'hidden'});
let users=await(await p.request.get(base+'/api/admin/users')).json();const created=users.find(u=>u.email==='uat_e_synthetic@ictu.edu.vn');assert.ok(created);
await p.fill('#userSearch','uat_e_synthetic');await p.locator('#usersBody button').click();await p.fill('#userFullName','Giảng viên E đã cập nhật');await p.uncheck('#userActive');await p.locator('#userForm button[type=submit]').click();await p.waitForSelector('#userEditor',{state:'hidden'});users=await(await p.request.get(base+'/api/admin/users')).json();assert.equal(users.find(u=>u.id===created.id).isActive,false);await p.fill('#userSearch','');
await p.locator('button[data-panel="classesPanel"]').click();
const courseRow=p.locator('#classesBody tr').first();
const options=await courseRow.locator('select option').evaluateAll(nodes=>nodes.map(n=>n.value));
assert.ok(!options.includes(String(created.id)));
const allClasses=await(await p.request.get(base+'/api/admin/classes')).json();
const selectedCourse=allClasses[0];
const beforeOther=allClasses[1];
const teacher=users.find(u=>u.role==='Lecturer'&&u.isActive&&u.email!==selectedCourse.lecturerEmail);
assert.ok(teacher);
const targetRow=p.locator('#classesBody tr').filter({hasText:selectedCourse.classCode}).first();
await targetRow.locator('select').selectOption(String(teacher.id));
const assigned=p.waitForResponse(r=>r.url().endsWith('/classes/'+selectedCourse.id+'/lecturer')&&r.request().method()==='PUT');
await targetRow.locator('button').click();assert.ok((await assigned).ok());
const changed=await(await p.request.get(base+'/api/admin/classes')).json();
assert.equal(changed.find(c=>c.id===selectedCourse.id).lecturerEmail,teacher.email);
assert.equal(changed.find(c=>c.id===beforeOther.id).lecturerEmail,beforeOther.lecturerEmail);
const denied=await p.request.put(base+'/api/admin/classes/'+selectedCourse.id+'/lecturer',{data:{lecturerUserId:created.id}});assert.ok(!denied.ok());
console.log('PASS exact class assignment,other unchanged,inactive rejected');
for(const width of [1366,1920,768,360]){
await p.setViewportSize({width,height:width===1366?768:width===1920?1080:width===768?900:800});
for(const panel of ['usersPanel','classesPanel','auditPanel']){
 await p.locator('button[data-panel="'+panel+'"]').click();await p.waitForTimeout(350);await p.locator('#statusToast').evaluate(e=>e.hidden=true);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),panel+' overflow');
 await p.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0)});
 await p.screenshot({path:out+'/'+panel+'-'+width+'.png'});
}
}
await p.locator('button[data-panel="auditPanel"]').click();assert.ok(await p.locator('#auditBody tr').count()>0);
await p.route('**/api/admin/audit?limit=100',r=>r.fulfill({status:503,json:[]}));
await p.click('#reloadButton');await p.waitForFunction(()=>document.querySelector('#adminDataState').textContent.includes('Không tải'));assert.ok(await p.locator('#auditBody tr').count()>0);
await p.unroute('**/api/admin/audit?limit=100');await p.click('#reloadButton');await p.waitForFunction(()=>document.querySelector('#adminDataState').textContent==='');
const ctx=await b.newContext();await ctx.request.post(base+'/api/auth/login',{data:{email:f.accounts.lecturer}});assert.equal((await ctx.request.get(base+'/api/admin/users')).status(),403);await ctx.close();
console.log('PASS 12 panel/viewport, UI create/edit/disable API readback, audit503/retry, lecturer403');
}finally{await b.close()}})().catch(e=>{console.error(e.stack);process.exitCode=1});
