// node ExamOtpSmoke.cjs [path to playwright-core]
const { chromium } = require(process.argv[2] || 'playwright-core');
const fs = require('node:fs');
const root = __dirname + '/../wwwroot/';
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const width of [1366, 360]) {
      const page = await browser.newPage({ viewport: { width, height: 760 }, timezoneId: 'Asia/Ho_Chi_Minh' });
      let dialogs = 0;
      page.on('dialog', d => { dialogs++; d.dismiss(); });
      await page.route('**/*', r => r.abort());
      await page.setContent(fs.readFileSync(root+'index.html','utf8').replace(/<link[^>]*>/gi,'').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
      await page.addStyleTag({content:fs.readFileSync(root+'css/lecturer.css','utf8').replace(/@import.*;/g,'')});
      for (const file of ['app-state','exams','studio-creator','studio-steps'])
        await page.addScriptTag({path:root+'js/'+file+'.js'});
      await page.evaluate(async () => {
        const check = (ok, step) => { if (!ok) throw Error(step); };
        const list = document.querySelector('#examsListContainer');
        const bar = document.getElementById('openExams');
        check(bar?.hidden && bar.previousElementSibling.matches('search'),'initial bar');
        document.body.prepend(bar,list);
        const legacy = {id:2,title:'Legacy',requiresOtp:false,isActive:false,accessCode:'0'.repeat(6)};
        const exam = {id:1,title:'UAT',courseClassCode:'C01',examMode:'monitoring',requiresOtp:true,isActive:false};
        let failure, copied, reject, payload;
        Object.defineProperty(navigator,'clipboard',{value:{async writeText(value){
          if (reject) throw Error();
          copied = value;
        }}});
        let sequence = 0;
        const code = () => String(++sequence).padStart(6,'0');
        window.fetch = async (url, options) => {
          if (options?.body) {
            payload = JSON.parse(options.body);
            return Response.json({success:true,examId:2,questionCount:1});
          }
          if (!options) return Response.json([exam,legacy]);
          if (failure === 'network') throw Error();
          if (failure === 'empty403') return new Response(null,{status:403});
          if (failure) return Response.json({success:false,message:code()},{status:failure});
          if (url.includes('/2/')) {
            legacy.isActive = !legacy.isActive;
            return Response.json({...legacy,success:true});
          }
          if (url.includes('toggle-status')) exam.isActive = !exam.isActive;
          exam.accessCode = exam.isActive ? code() : null;
          exam.otpExpiresAtUtc = new Date(Date.now()+(url.includes('reissue') ? 120000 : 60000)).toISOString().slice(0,-1);
          return Response.json({...exam,success:true,message:code()});
        };
        await loadExams();
        const copy = () => list.querySelector('[data-copy-otp]');
        const region = document.querySelector('#examToastRegion');
        await changeExamOtp(1);
        check(copy() && list.textContent.includes(exam.accessCode),'open');
        check(!/\d{6}/.test(region.textContent),'open toast');
        check(!bar.hidden && ['UAT','C01','Monitoring','Ca thi đang mở (1)',exam.accessCode].every(v=>bar.textContent.includes(v)),'open bar');
        check(bar.scrollWidth <= bar.clientWidth,'bar width');
        bar.querySelector('[data-copy-otp]').click();
        check(copied === exam.accessCode,'bar copy');
        const box = region.firstElementChild.getBoundingClientRect();
        check(box.top < 40 && box.left >= 0 && innerWidth-box.right < 40 && box.right <= innerWidth,'position');
        await new Promise(r=>setTimeout(r,50));
        check(copied === exam.accessCode && region.textContent.includes('Đã sao chép OTP'),'copy');
        await changeExamOtp(1,true);
        check(list.textContent.includes(exam.accessCode) && !list.textContent.includes(copied),'reissue');
        check(!/\d{6}/.test(region.textContent),'reissue toast');
        await new Promise(r=>setTimeout(r,5000));
        check(!region.textContent.trim(),'auto hide');
        check(bar.textContent.includes(exam.accessCode) && !bar.textContent.includes(copied) &&
          bar.querySelector('[data-exam-otp-expires]').dataset.examOtpExpires === exam.otpExpiresAtUtc,'persistent reissue');
        reject = true;
        copy().click();
        await new Promise(r=>setTimeout(r,30));
        check(region.textContent.includes('thủ công') && !region.textContent.includes('Đã sao chép'),'denied');
        region.querySelector('button').click();
        for (failure of [400,401,403,'empty403',404,409,500,200,'network']) {
          check(!await changeExamOtp(1) && copy() && list.textContent.includes(exam.accessCode),'failed request');
          const expected = failure === 'network' ? /lỗi kết nối/ : failure === 'empty403' ? /\(403\)/ :
            failure === 200 ? /Không thể cập nhật/ : new RegExp('\\(' + failure + '\\)');
          check(!/\d{6}/.test(region.textContent) && expected.test(region.textContent),'safe differentiated error ' + failure);
        }
        await new Promise(r=>setTimeout(r,5000));
        check(region.querySelector('button'),'persistent');
        region.querySelectorAll('button').forEach(b=>b.click());
        reject = false;
        copied = null;
        document.querySelectorAll('[data-exam-otp-expires]').forEach(el=>el.dataset.examOtpExpires = new Date(0).toISOString());
        copy().click();
        check(!copied && !copy() && !list.textContent.includes(exam.accessCode),'expiry guard');
        check(bar.textContent.includes('OTP đã hết hạn') && !bar.querySelector('[data-copy-otp]') && !bar.textContent.includes(exam.accessCode),'expired bar');
        failure = null;
        await changeExamOtp(1,true);
        const last = exam.accessCode;
        await changeExamOtp(1);
        check(!copy() && !list.textContent.includes(last) && !/\d{6}/.test(region.textContent),'close');
        check(bar.hidden && !bar.querySelector('li'),'hide bar');
        await changeExamOtp(2);
        check(bar.textContent.includes('Mã phòng (cố định)') && list.textContent.includes('Mã phòng (cố định)') && !list.textContent.includes('Cấp lại OTP') && bar.textContent.includes(legacy.accessCode) && !bar.querySelector('[data-exam-otp-expires]'),'legacy');
        await changeExamOtp(1);
        await changeExamOtp(2);
        check(!bar.hidden && bar.textContent.includes(exam.accessCode),'close other');
        await changeExamOtp(1);
        await changeExamOtp(1);
        const stub = window.fetch;
        let release;
        window.fetch = (url, opts) => opts ? stub(url, opts) : new Promise(resolve => {
          const stale = Response.json([exam,legacy]);
          release = () => resolve(stale);
        });
        const delayed = loadExams();
        await Promise.all([changeExamOtp(1,true),changeExamOtp(1,true)]);
        release();
        await delayed;
        check(bar.textContent.includes(exam.accessCode) && list.textContent.includes(exam.accessCode),'stale GET');
        let releaseA;
        window.fetch = async (url,options) => {
          const result = await stub(url,options);
          if (url.includes('/1/')) await new Promise(resolve=>{ releaseA = resolve; });
          return result;
        };
        const rotation = changeExamOtp(1,true);
        await changeExamOtp(2);
        releaseA();
        await rotation;
        check(bar.querySelector('[data-exam-id="1"]').textContent.includes(exam.accessCode) &&
          bar.querySelector('[data-exam-id="2"]').textContent.includes(legacy.accessCode),'reverse writes');
        window.fetch = async () => Response.json([1,2,3,4].map(id=>({...exam,id})));
        await loadExams();
        const toggle = bar.querySelector('button');
        check(bar.querySelectorAll('li').length===3 && !toggle.hidden,'limit');
        toggle.click();
        check(bar.querySelectorAll('li').length===4 && toggle.ariaExpanded==='true','expand');
        toggle.click();
        check(bar.querySelectorAll('li').length===3,'collapse');
        window.fetch = stub;
        for (const grid of document.querySelectorAll('.exam-policy-grid')) {
          document.body.append(grid);
          const [duration,mode] = Array.from(grid.children, el=>el.getBoundingClientRect());
          const help = grid.querySelector(':scope > p').getBoundingClientRect();
          check(innerWidth<640 ? mode.top>=duration.bottom : Math.abs(mode.width/duration.width-2)<0.02,'grid');
          check(help.top>=mode.bottom,'help');
        }
        let target;
        window.switchTab = tab => { target = tab; };
        const notices = document.getElementById('floatingToastContainer');
        document.getElementById('pkgAutoVariants').checked = false;
        currentClassesList = [{id:1,subjectId:1}];
        tempGeneratedQuestions = [{type:'essay',question:'UAT',rubric:'UAT'}];
        for (const id of ['examSubjectSelect','examClassSelect','matrixSubjectSelect','pkgExamClass'])
          document.getElementById(id).replaceChildren(new Option('UAT','1'));
        for (const id of ['examTitle','pkgExamTitle']) document.getElementById(id).value='UAT';
        document.getElementById('examDuration').value='30';
        for (const submit of [submitPackageExam,publishStudioExamNow]) {
          target = payload = null;
          notices.replaceChildren();
          await submit({preventDefault(){}});
          check(notices.querySelector('[data-toast-type=success]')?.textContent.trim().startsWith('Đã ') &&
            !notices.querySelector('[data-toast-type=danger]'),'creation error');
          check(target === "exams" && payload?.durationMinutes && !('accessCode' in payload),submit.name);
        }
      });
      if (dialogs) throw Error('Native OTP popup');
      console.log(width,'PASS');
      await page.close();
    }
  } finally { await browser.close(); }
})()
