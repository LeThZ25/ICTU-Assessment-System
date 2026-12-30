// Guard user-driven context changes. No drafts or credentials leave this tab.
(() => {
  const page=document.getElementById('tab-documents');
  if(!page)return;
  const actions={
    docSubjectSelect:onLessonSubjectChanged,
    lessonClassSelect:()=>loadClassLessons(),
    lessonSelect:onLessonSelected,
    lessonRevisionSelect:onLessonRevisionChanged
  };
  page.addEventListener('input',e=>{
    if(['lessonTitle','lessonContent','lessonDocumentSelect'].includes(e.target.id))++lessonDraftEditVersion;
  });
  page.addEventListener('change',e=>{
    if(e.target.id==='lessonDocumentSelect'){++lessonDraftEditVersion;return}
    const action=actions[e.target.id];
    if(!action || !lessonEditorBaseline)return;
    if(!lessonHasUnsavedChanges()&&!lessonWritePending)return;
    e.stopImmediatePropagation();
    const next=e.target.value, previous=lessonEditorBaseline[e.target.id];
    e.target.value=previous;
    if(lessonWritePending)return;
    confirmStaffAction('Bỏ thay đổi chưa lưu?',
      'Tiêu đề, nội dung và tài liệu đính kèm chưa lưu sẽ bị bỏ khi đổi ngữ cảnh.',
      'Bỏ thay đổi',async()=>{
        ++lessonReadVersion;
        markLessonEditorClean();
        e.target.value=next;
        await action();
      });
  },true);
  document.addEventListener('click',e=>{
    const button=e.target.closest('button,a');
    if(!button||button.closest('#staffConfirm'))return;
    const handler=button.getAttribute('onclick')||'';
    const leavesPage=!!button.closest('#sidebarNav,.sidebar-footer') || /^switchTab\(/.test(handler) || /logoutLecturer|openLoginModal|useStudioDocument/.test(handler) || button.matches('a[href]:not([download]):not([href$="/download"])');
    const resetsLesson=/^(loadClassLessons|onLessonSubjectChanged|loadLessonClasses|publishLesson)\(/.test(handler);
    if(!(leavesPage||resetsLesson)||(!lessonHasUnsavedChanges()&&!lessonWritePending))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(lessonWritePending)return;
    confirmStaffAction('Bỏ thay đổi chưa lưu?',
      'Lưu bản nháp trước nếu bạn muốn giữ tiêu đề, nội dung và tài liệu đính kèm.',
      'Bỏ thay đổi',()=>{
        ++lessonReadVersion;
        markLessonEditorClean();
        if(/logoutLecturer/.test(handler))return endLecturerSession();
        button.click();
      });
  },true);
  window.addEventListener('beforeunload',e=>{
    if(lessonHasUnsavedChanges()||lessonWritePending){e.preventDefault();e.returnValue=''}
  });
})();
