// Presentation-only tabs retain the original form nodes and unsaved values.
(() => {
  const page=document.getElementById('tab-documents');
  if(!page)return;
  const nodes=[...page.children];
  const names=['Kho tài liệu','Biên soạn bài giảng','Tạo câu hỏi từ tài liệu','Rubric AI chấm bài'];
  const shortNames=['Kho tài liệu','Bài giảng','Câu hỏi','Rubric AI'];
  const heading=document.createElement('header');
  heading.className='materials-heading';
  heading.innerHTML='<h2>Học liệu &amp; Bài giảng</h2><p>Quản lý tài liệu học tập và phiên bản bài học theo học phần.</p>';
  const tabs=document.createElement('div');tabs.className='materials-tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Luồng học liệu');
  const scope=document.createElement('div');scope.className='materials-scope';
  const subject=document.getElementById('docSubjectSelect');
  scope.append(subject.parentElement);
  page.prepend(heading,tabs,scope);
  const headingCopy = [
    ['Học liệu & Bài giảng','Quản lý tài liệu học tập theo học phần.'],
    ['Bài giảng','Soạn bài học và quản lý các phiên bản theo lớp.'],
    ['Tạo câu hỏi từ tài liệu','Chọn nguồn và tiêu chí. Kiểm tra câu hỏi trước khi duyệt.'],
    ['Rubric AI để chấm bài','Soạn tiêu chí và kiểm tra các mức điểm trước khi duyệt.']
  ];
  function activate(index,focus=false){
    heading.querySelector('h2').textContent = headingCopy[index][0];
    heading.querySelector('p').textContent = headingCopy[index][1];
    nodes.forEach((node,i)=>{node.hidden=i!==index});
    [...tabs.children].forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1});
    if(focus){tabs.children[index].focus();tabs.children[index].scrollIntoView({block:'nearest',inline:'nearest'});}
  }
  nodes.forEach((node,i)=>{
    node.id ||= 'materials-panel-'+i;
    node.setAttribute('role','tabpanel');
    node.setAttribute('aria-labelledby','materials-tab-'+i);
    const button=document.createElement('button');button.type='button';button.id='materials-tab-'+i;button.textContent=shortNames[i]||'Học liệu';button.setAttribute('aria-label',names[i]||'Học liệu');button.setAttribute('role','tab');button.setAttribute('aria-controls',node.id);button.onclick=()=>activate(i);
    tabs.append(button);
  });
  tabs.onkeydown=e=>{
    const index=[...tabs.children].indexOf(document.activeElement);
    const next=e.key==='Home'?0:e.key==='End'?nodes.length-1:e.key==='ArrowRight'?(index+1)%nodes.length:e.key==='ArrowLeft'?(index+nodes.length-1)%nodes.length:-1;
    if(next>=0){e.preventDefault();activate(next,true)}
  };
  const lesson=document.getElementById('lessonTitle').closest('[role=tabpanel]');
  const library=document.getElementById('uploadedDocumentsList').parentElement;
  const upload=document.getElementById('uploadDocForm').parentElement;
  nodes[0].classList.add('materials-library');
  nodes[0].append(library,upload);
  library.classList.add('materials-library-list');
  upload.classList.add('materials-upload');
  const file=document.getElementById('docFileInput');
  const filename=document.getElementById('docFileName');
  file.addEventListener('change',()=>{filename.textContent=file.files[0]?.name||'Chưa chọn tệp.'});
  lesson.classList.add('materials-lesson');
  const controls=document.createElement('div');controls.className='lesson-context';
  const editor=document.createElement('div');editor.className='lesson-composition';
  const content=document.createElement('section');content.className='lesson-main';
  const reference=document.createElement('aside');reference.className='lesson-reference';
  const referenceTitle=document.createElement('h3');referenceTitle.textContent='Tài liệu và phiên bản';reference.append(referenceTitle);
  controls.append(document.getElementById('lessonClassSelect').parentElement,document.getElementById('lessonSelect').parentElement,lesson.querySelector('button[onclick="loadClassLessons()"]'));
  const oldGrid=document.getElementById('lessonTitle').parentElement.parentElement;
  content.append(document.getElementById('lessonTitle').parentElement,document.getElementById('lessonContent').parentElement);
  reference.append(document.getElementById('lessonDocumentSelect').parentElement,document.getElementById('lessonRevisionSelect').parentElement);
  const saveActions=document.getElementById('lessonSaveButton').closest('.ui-toolbar');
  const oldActionsParent=saveActions.parentElement;
  lesson.querySelector('.ui-card-header').append(saveActions);
  if(!oldActionsParent.children.length)oldActionsParent.remove();
  const note=document.createElement('p');note.textContent='Mỗi lần lưu tạo một phiên bản mới. Sinh viên chỉ thấy phiên bản đã xuất bản.';reference.append(note);
  oldGrid.remove();
  editor.append(content,reference);
  lesson.querySelector('.ui-card-header').after(controls,editor);
  const versionState=document.createElement('p');versionState.id='lessonVersionState';versionState.setAttribute('role','status');
  lesson.querySelector('.ui-card-header').after(versionState);
  function updateVersionState(){
    const revision=document.getElementById('lessonRevisionSelect');
    const revisionLabel=revision.selectedOptions[0]?.textContent||'';
    const current=revision.value?revisionLabel+(revisionLabel.includes('Đã xuất bản')?'':' · Bản nháp đã lưu'):'Bài học mới chưa lưu';
    versionState.textContent=[document.getElementById('lessonClassSelect').selectedOptions[0]?.textContent,
      lessonReadPending?'Đang tải bài học…':current,
      lessonHasUnsavedChanges()?'Có chỉnh sửa chưa lưu. Lưu sẽ tạo phiên bản mới.':''].filter(Boolean).join(' · ');
  }
  page.addEventListener('input',updateVersionState);
  page.addEventListener('change',()=>queueMicrotask(updateVersionState));
  new MutationObserver(updateVersionState).observe(document.getElementById('lessonStatus'),{childList:true,subtree:true,characterData:true});
  for(const id of ['lessonSaveButton','lessonPublishButton'])new MutationObserver(updateVersionState).observe(document.getElementById(id),{attributes:true,attributeFilter:['disabled']});
  updateVersionState();
  activate(0);
})();

// Keep draft content tied to its source until a deliberate scope change.
(() => {
  const page = document.getElementById('tab-documents');
  const editor = document.getElementById('aiRubricEditor');
  editor.addEventListener('input',()=>{aiEditorDirty=true});
  editor.addEventListener('click',event=>{
    const action=event.target.closest('button')?.getAttribute('onclick') || '';
    if (/^aiRubric(Add|Remove)(Criterion|Level)/.test(action)) aiEditorDirty=true;
  },true);
  const previous = new Map();
  const scopeFields = ['docSubjectSelect','rubricTargetKind','rubricTargetSelect','rubricDocumentSelect','aiRubricTargetKind','aiRubricTargetSelect'];
  for (const id of scopeFields) {
    const input = document.getElementById(id);
    const remember = () => previous.set(id,input.value);
    remember();
    input.addEventListener('focus',remember);
    new MutationObserver(remember).observe(input,{childList:true});
  }
  page.addEventListener('change',event=>{
    const input=event.target, id=input.id;
    if (!previous.has(id)) return;
    const subject=id==='docSubjectSelect';
    const question=subject || id.startsWith('rubric');
    const ai=subject || id.startsWith('aiRubric');
    const next=input.value;
    if ((question && rubricBusy) || (ai && aiRubricGenerating)) {
      input.value=previous.get(id);
      event.stopImmediatePropagation();
      showFloatingToast('Hãy đợi tác vụ đang xử lý hoàn tất.');
      return;
    }
    const changed=()=>{
      previous.set(id,next);
      if(question){++rubricInputVersion;clearRubricDraftUi()}
      if(ai)aiRubricCloseEditor();
    };
    if (!(question && currentRubricDraft || ai && aiEditorDirty)) { changed();return; }
    event.stopImmediatePropagation();
    input.value=previous.get(id);
    if(subject && lessonWritePending)return;
    confirmStaffAction('Đổi phạm vi biên soạn?',subject ?
      'Các chỉnh sửa bài học, câu hỏi và rubric chưa lưu của học phần hiện tại sẽ bị bỏ.' :
      'Các chỉnh sửa chưa lưu của bản nháp hiện tại sẽ bị bỏ.', 'Bỏ thay đổi',()=>{
        if(subject && lessonHasUnsavedChanges()){++lessonReadVersion;markLessonEditorClean()}
        changed();
        input.value=next;
        input.onchange?.();
      });
  },true);
  page.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    const replaceQuestions=button.id==='rubricGenerateButton' && currentRubricDraft;
    const replaceRubric=aiEditorDirty && (button.id==='aiRubricGenerateBtn' ||
      /aiRubric(Open|CloseEditor)\(/.test(button.getAttribute('onclick')||''));
    if(!replaceQuestions&&!replaceRubric)return;
    event.preventDefault();event.stopImmediatePropagation();
    confirmStaffAction('Thay bản nháp hiện tại?','Các chỉnh sửa chưa lưu sẽ bị bỏ.','Tiếp tục',()=>{
      if(replaceQuestions)clearRubricDraftUi();
      if(replaceRubric)aiRubricCloseEditor();
      button.click();
    });
  },true);
})();
