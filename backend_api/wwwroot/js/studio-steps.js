// Keep the original form controls mounted across all three steps.
(() => {
  const root = document.getElementById('tab-exam-creator');
  if (!root) return;
  const byId = id => document.getElementById(id);
  const config = byId('studioConfigPanel');
  const editor = root.querySelector('.studio-editor');
  const form = byId('createExamForm');
  const fields = document.createElement('div');
  fields.className = 'studio-fields';
  const policy = byId('studioMonitoringPolicy');
  const securityHeading=document.createElement('h3');securityHeading.className='studio-section-heading';securityHeading.textContent='Thời lượng và bảo mật';
  const context=form.firstElementChild;context.classList.add('studio-context-fields');
  fields.append(context,securityHeading,byId('studioExamSettings'));

  form.prepend(fields,policy);
  const nav = document.createElement('nav');
  nav.className = 'studio-steps';
  nav.setAttribute('aria-label','Các bước soạn bài đánh giá');
  const review = document.createElement('section');
  review.className = 'studio-review';
  review.innerHTML = '<h2>Xem trước và phát hành</h2><p></p><ol></ol>';
  review.append(byId('btnStudioPublish').parentElement);
  const summary = document.createElement('aside');
  summary.className = 'studio-summary';
  summary.innerHTML = '<h3>Kiểm tra bản soạn</h3><h4>Cấu trúc câu hỏi</h4><dl></dl><p class="studio-guide"></p><h4>Điều kiện phát hành</h4><div class="draft-checks"></div><p class="studio-readiness" role="status"></p>';
  const counts = byId('studioQuestionCount').parentElement.parentElement;
  counts.className = 'studio-counts';
  config.querySelector('.ui-card-header').remove();
  const heading = document.createElement('header');
  heading.className = 'studio-draft';
  heading.innerHTML = '<h2></h2><p></p>';
  summary.querySelector('h3').after(counts);
  counts.querySelector('span').textContent='Câu đã chọn';
  const checks=summary.querySelector('.draft-checks');
  for(const name of ['Thiết lập','Nội dung','Xem trước và phát hành']){
    const row=document.createElement('div');
    row.append(name,document.createElement('strong'));
    checks.append(row);
  }
  root.prepend(heading,nav);
  const titleInput = byId('examTitle');
  const fullTitle = document.createElement('span');
  fullTitle.className = 'studio-full-title';
  fullTitle.setAttribute('aria-hidden','true');
  const titleField = document.createElement('div');
  titleField.className = 'studio-title-field';
  titleInput.before(titleField);
  titleField.append(titleInput,fullTitle);
  function showLongTitle() {
    fullTitle.textContent = titleInput.clientWidth && titleInput.scrollWidth > titleInput.clientWidth + 1 ? titleInput.value : '';
  }
  new ResizeObserver(showLongTitle).observe(titleInput);
  editor.after(summary,review);
  const subject = byId('examSubjectSelect'), course = byId('examClassSelect');
  function refresh() {
    const questions = tempGeneratedQuestions;
    showLongTitle();
    heading.querySelector('h2').textContent=byId('examTitle').value.trim()||'Chưa đặt tiêu đề';
    const category=byId('studioAssessmentCategory').value;
    const mode=byId('examExecutionMode').value;
    const duration=Number(byId('examDuration').value);
    const deadline=byId('studioHomeDeadline').value;
    const deadlineDate = new Date(deadline);
    const pad = value => String(value).padStart(2, '0');
    const deadlineLabel = deadline && Number.isFinite(deadlineDate.getTime())
      ? `${pad(deadlineDate.getDate())}/${pad(deadlineDate.getMonth()+1)}/${deadlineDate.getFullYear()} ${pad(deadlineDate.getHours())}:${pad(deadlineDate.getMinutes())}`
      : 'Chưa chọn';
    const thresholdField=byId('studioHomeThreshold');
    const threshold=Number(thresholdField.value);
    const allowed=mode==='monitoring'?monitoringProcessLines('studioMonitoring','Allowed'):[];
    const blocked=mode==='monitoring'?monitoringProcessLines('studioMonitoring','Blocked'):[];
    const policyReady=allowed.length<=25&&blocked.length<=25&&![...allowed,...blocked].some(id=>!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)||id.endsWith('.exe'))&&!allowed.some(id=>blocked.includes(id));
    const timingReady=category==='home'
      ? !!deadline&&Number.isFinite(new Date(deadline).getTime())&&new Date(deadline).getTime()>Date.now()&&!!thresholdField.value&&Number.isFinite(threshold)&&threshold>=0&&threshold<=100
      : !!byId('examDuration').value&&Number.isInteger(duration)&&duration>=5&&duration<=180&&policyReady;
    const setupReady=!!subject.value&&!!course.value&&!!byId('examTitle').value.trim()&&timingReady;
    const contentReady=questions.length>0&&questions.every(q=>!studioQuestionIssue(q));
    [...nav.children].forEach((button,i)=>{
      button.dataset.complete=String(i===0?setupReady:i===1?contentReady:false);
      button.querySelector('.studio-step-state').textContent=i===0?(setupReady?'Đã có thông tin':'Chọn phạm vi và hình thức'):i===1?(contentReady?'Câu hỏi đã đầy đủ':'Biên soạn và kiểm duyệt'):'Kiểm tra trước khi giao';
    });
    byId('studioQuestionCount').textContent=String(questions.length);
    byId('studioTotalScore').textContent=category==='home'?'Đạt / Không đạt':'10';
    const issue=questions.map(studioQuestionIssue).find(Boolean);
    const reason=!subject.value || !course.value ? 'Chọn học phần và lớp.' :
      !titleInput.value.trim() ? 'Nhập tiêu đề bài đánh giá.' :
      !timingReady ? (category==='home' ?
        (!deadline || !(deadlineDate.getTime()>Date.now()) ? 'Chọn hạn nộp trong tương lai.' : 'Nhập ngưỡng đạt từ 0 đến 100%.') :
        !policyReady ? 'Kiểm tra danh sách ứng dụng Monitoring.' : 'Nhập thời lượng nguyên từ 5 đến 180 phút.') :
      !questions.length ? 'Chưa có câu hỏi. Thêm câu ở bước Nội dung.' :
      issue || 'Đủ thông tin để xem trước. Kiểm tra đề trước khi giao.';
    summary.querySelector('.studio-readiness').textContent=reason;
    const states=[setupReady,contentReady,setupReady && contentReady];
    [...checks.children].forEach((row,i)=>{
      row.dataset.ready=String(states[i]);
      row.lastElementChild.textContent=states[i] ? (i===2?'Có thể xem':'Đầy đủ') :
        i===2?'Chưa sẵn sàng':i===1&&!questions.length?'Chưa có câu':'Cần bổ sung';
    });
    const dl = summary.querySelector('dl');
    dl.replaceChildren();
    const contextRows=[
      ['Lớp',course.selectedOptions[0]?.text||'Chưa chọn'],
      ['Hình thức',byId('studioAssessmentCategory').selectedOptions[0]?.text||'Chưa chọn'],
      ...(byId('studioAssessmentCategory').value==='home'?[['Hạn nộp',deadlineLabel]]:[['Thời lượng',byId('examDuration').value+' phút'],['Bảo mật',byId('examExecutionMode').value==='monitoring'?'Monitoring':'Kiosk']])
    ];
    const subjectName = subject.value ? subject.selectedOptions[0]?.text : '';
    const className = course.value ? course.selectedOptions[0]?.text : '';
    const scope = [subjectName && !className?.includes(subjectName) ? subjectName : '',className].filter(Boolean);
    heading.hidden = root.dataset.step === '0';
    heading.querySelector('p').textContent = scope.join(' · ') || 'Chưa chọn phạm vi';
    summary.querySelector('.studio-guide').textContent = root.dataset.step === '1'
      ? (questions.length ? 'Kiểm tra từng câu và đáp án trước khi giao.' : 'Soạn mới hoặc chọn câu từ ngân hàng. Số câu yêu cầu AI tạo chưa được tính vào đề.')
      : category === 'home' ? 'Hạn nộp: ' + deadlineLabel + '. Kiểm tra ngưỡng đạt trước khi giao.'
      : mode === 'monitoring' ? 'Monitoring: đối chiếu ứng dụng được phép và bị cấm với yêu cầu bài làm.'
      : 'Đối chiếu lớp và thời lượng với kế hoạch kiểm tra.';
    for (const [type,label] of [['mcq','Trắc nghiệm'],['essay','Tự luận'],['code','Lập trình / SQL']]) {
      const term = document.createElement('dt'), number = document.createElement('dd');
      term.textContent = label;
      number.textContent = questions.filter(q=>q.type===type).length;
      dl.append(term,number);
    }
    review.querySelector('p').textContent = contextRows.slice(1).map(([label,value])=>label+': '+value).join(' · ');
    review.querySelector('ol').replaceChildren(...questions.map(q=>{
      const item = document.createElement('li');
      item.textContent = q.question;
      return item;
    }));
    if (!questions.length) review.querySelector('p').append(' · Chưa có câu hỏi. Quay lại bước 2 để thêm câu.');
  }
  for(const node of [subject,course,byId('studioMonitoringAllowedApps'),byId('studioMonitoringBlockedApps')])new MutationObserver(refresh).observe(node,{childList:true});
  root.addEventListener('input',refresh);root.addEventListener('change',()=>queueMicrotask(refresh));
  new MutationObserver(refresh).observe(byId('generatedQuestionsList'),{childList:true});
  function step(index,focus=true) {
    root.dataset.step = index;
    [...nav.children].forEach((button,i)=>{
      if(i===index)button.setAttribute('aria-current','step');
      else button.removeAttribute('aria-current');
    });
    config.hidden=index!==0;
    if(index===0)config.open=true;
    editor.hidden=index!==1;summary.hidden=index===2;
    review.hidden=index!==2;
    refresh();
    if(focus)nav.children[index].focus();
  }
  ['Thiết lập bài đánh giá','Nội dung câu hỏi','Xem trước và phát hành'].forEach((label,i)=>{
    const button=document.createElement('button');
    button.type='button';
    const number=document.createElement('span');number.className='studio-step-number';number.textContent=i+1;
    const copy=document.createElement('span');copy.className='studio-step-copy';
    button.setAttribute('aria-label',label);
    const title=document.createElement('strong');title.textContent=['Thiết lập','Nội dung','Xem trước'][i];
    if(i===2){const suffix=document.createElement('span');suffix.textContent=' và phát hành';title.append(suffix)}
    const state=document.createElement('small');state.className='studio-step-state';
    copy.append(title,state);button.append(number,copy);
    button.onclick=()=>step(i);
    nav.append(button);
  });
  const next=document.createElement('button');
  next.type='button';
  next.className='ui-btn ui-btn-primary studio-next';
  next.onclick=()=>step(Number(root.dataset.step)+1);
  const actionbar=document.createElement('footer');actionbar.className='studio-navigation';
  const back=document.createElement('button');back.type='button';back.className='ui-btn ui-btn-secondary';back.textContent='Quay lại';back.onclick=()=>step(Math.max(0,Number(root.dataset.step)-1));
  actionbar.append(back,next);root.append(actionbar);
  const updateNext=()=>{back.hidden=root.dataset.step==='0';next.hidden=root.dataset.step==='2';next.textContent=root.dataset.step==='0'?'Tiếp tục soạn câu hỏi':'Xem trước và phát hành'};
  new MutationObserver(updateNext).observe(root,{attributes:true,attributeFilter:['data-step']});
  let dirty=false;
  const markDraft=event=>{if(event.isTrusted)dirty=true};
  root.addEventListener('input',markDraft);
  root.addEventListener('change',markDraft);
  policy.addEventListener('click',event=>{if(event.target.closest('button'))dirty=true});
  function resetDraft(course,home) {
    ++studioScopeVersion;
    ++matrixDocumentVersion;
    form.reset();
    byId('aiMatrixForm').reset();
    tempGeneratedQuestions=[];
    renderGeneratedQuestions([]);
    if(course){
      subject.value=String(course.subjectId);
      onStudioSubjectChanged(subject.value);
      byId('examClassSelect').value=String(course.id);
      onStudioClassChanged(String(course.id));
    }
    else {
      subject.value='';
      onStudioSubjectChanged('');
    }
    byId('studioAssessmentCategory').value=home?'home':'in_class';
    onAssessmentCategoryChanged(home?'home':'in_class');
    for(const id of ['studioMonitoringAllowed','studioMonitoringBlocked'])byId(id).dispatchEvent(new Event('input'));
    byId('examExecutionMode').dispatchEvent(new Event('change'));
    if(!byId('studioMatrixDrawer').classList.contains('hidden'))toggleStudioMatrixDrawer();
    step(0,false);
    dirty=false;
  }
  window.finishStudioPublication=()=>{
    const selected=currentClassesList.find(c=>String(c.id)===course.value);
    resetDraft(selected,false);
  };
  window.startNewAssessment=(destination=null)=>{
    const begin=()=>{
      if(byId('btnStudioPublish').disabled || byId('btnGenAI').disabled)return showFloatingToast('Đợi thao tác hiện tại hoàn tất.');
      const target=destination || currentClassesList.find(c=>String(c.id)===course.value);
      if(destination && !currentClassesList.some(c=>c.id===destination.id && c.subjectId===destination.subjectId))return;
      switchTab('exam-creator');
      if(root.classList.contains('hidden'))return;
      resetDraft(target,Boolean(destination));
      titleInput.focus();
    };
    if(dirty||tempGeneratedQuestions.length||titleInput.value.trim())
      return confirmStaffAction('Tạo bài mới?', 'Bản soạn hiện tại sẽ bị bỏ. Chọn Hủy để giữ nguyên bản soạn.', 'Bỏ bản soạn và tạo mới',begin);
    begin();
  };
  step(0,false);
  form.addEventListener('invalid',()=>step(0,false),true);
  root.addEventListener('change',event=>{
    const input=event.target;
    if(input!==subject && input!==course)return;
    const previous=input===subject?studioDraftSubjectId:byId('matrixClassSelect').value;
    const target=input.value;
    if(!tempGeneratedQuestions.length || String(previous)===target)return;
    event.stopImmediatePropagation();
    input.value=previous;
    confirmStaffAction('Đổi phạm vi bài đánh giá?',input===subject?'Các câu hỏi của học phần cũ sẽ bị bỏ khỏi bản nháp.':'Câu ngân hàng chỉ dùng cho lớp cũ sẽ bị bỏ. Các câu khác được giữ lại.','Đổi phạm vi',()=>{
      input.value=target;
      return input.onchange();
    });
  },true);
})();
