const lecturerTourUI = (() => {
  const byId = id => document.getElementById(id);
  const dialog = byId('lecturerTour');
  const replay = byId('tourReplay');
  const coach = byId('tourCoach');
  const spot = byId('tourSpot');
  const steps = [
    ['dashboard','#featureAnchor','search','Tìm chức năng','Gõ “chấm bài” để tìm theo công việc. Trên màn hình nhỏ, mở kính lúp trước khi nhập.','Phím tắt tìm kiếm là Ctrl K.','Về Tổng quan'],
    ['classes','#classWorkspaceSearch','users','Lớp học phần','Nhập tên hoặc mã lớp vào ô này. Chọn lớp trong danh sách để kiểm tra sinh viên ghi danh.','Kiểm tra đúng lớp trước khi giao bài.','Mở Lớp học phần'],
    ['documents','#docSubjectSelect','book-open','Chọn học phần','Chọn học phần tại đây trước khi tải tài liệu. Dùng các thẻ bên dưới để soạn bài học, câu hỏi hoặc rubric.','Khi công bố bài học, kiểm tra lại lớp nhận bài.','Đến Học liệu'],
    ['exam-creator','#examSubjectSelect, #examClassSelect','edit','Thiết lập bài đánh giá','Chọn học phần rồi chọn lớp tương ứng. Ở bước Nội dung, tự nhập câu hỏi hoặc chọn từ ngân hàng.','Câu hỏi AI là bản nháp. Kiểm tra đáp án và thang điểm trước khi phát hành.','Mở Soạn bài'],
    ['monitoring','#monitorExamSelect','lock','Chọn ca giám sát','Chọn đúng ca ở đây trước khi gia hạn, khóa hoặc mở phòng. Trạng thái kết nối khác với trạng thái phòng.','Trong Quản lý đề & Ca thi, kiểm tra hạn OTP trước khi chia sẻ mã.','Mở Giám sát'],
    ['reports','#reportExamSelect','bar-chart','Chấm bài & kết quả','Chọn ca rồi mở Chờ chấm để xem từng bài. Đối chiếu câu trả lời trước khi xác nhận điểm.','Báo cáo CLO chỉ tính điểm chính thức. Gợi ý AI cần được duyệt.','Đến Chấm bài'],
    ['help','#tourReplay','help-circle','Xem lại hướng dẫn','Nút này mở lại chuyến tham quan. Các mục bên dưới đưa bạn đến từng công việc cụ thể.','Bạn có thể quay lại Hướng dẫn vận hành từ menu.','Mở Hướng dẫn']
  ];
  let key, step, manual, target, frame;
  const studio = byId('tab-exam-creator');
  const edits = new Map();
  const value = el => el.matches('[type=checkbox],[type=radio]') ? el.checked : el.value;
  studio.addEventListener('focusin', e => {
    if (e.target.matches('input,textarea,select')) e.target.dataset.tourInitial = value(e.target);
  });
  function trackEdit(e) {
    if (e.isTrusted && !edits.has(e.target)) edits.set(e.target,e.target.dataset.tourInitial);
  }
  studio.addEventListener('input',trackEdit);
  studio.addEventListener('change',trackEdit);
  function busy() {
    return lessonHasUnsavedChanges() || lessonWritePending || currentRubricDraft ||
      aiEditorDirty || rubricBusy || aiRubricGenerating || tempGeneratedQuestions.length ||
      byId('examTitle').value.trim() || [...edits].some(([el,before]) =>
        el.isConnected && String(value(el)) !== before);
  }
  function ready() {
    return key && currentUser?.role === 'Lecturer' && lecturerSessionActive &&
      byId('loginGateOverlay').hidden && byId('featureDialog').hidden &&
      !document.querySelector('dialog[open],.modal-surface:not(.hidden),body.nav-open');
  }
  function route(id) {
    const page = byId('tab-'+id);
    if (page.classList.contains('hidden')) {
      const link = [...document.querySelectorAll('#sidebarNav button')].find(el =>
        el.getAttribute('onclick') === "switchTab('"+id+"')");
      link?.click();
    }
    return ready() && !page.classList.contains('hidden');
  }
  function position() {
    if (!dialog.open) return;
    const w = dialog.clientWidth, h = dialog.clientHeight;
    const rect = target.getBoundingClientRect();
    const fallback = byId('currentPageHeading').getBoundingClientRect();
    const r = rect.width && rect.height && rect.top >= 0 && rect.bottom <= h ? rect : fallback;
    const x = Math.max(4,r.left-4), y = Math.max(4,r.top-4);
    const right = Math.min(w-4,r.right+4), bottom = Math.min(h-4,r.bottom+4);
    Object.assign(spot.style,{left:x+'px',top:y+'px',width:(right-x)+'px',height:(bottom-y)+'px'});
    const width = coach.offsetWidth;
    const below = h-bottom >= y;
    const side = Math.max(x,w-right) >= width+24 && Math.max(y,h-bottom)<300;
    const room = side ? h : below ? h-bottom : y;
    coach.style.maxHeight = (room-22)+'px';
    const height = coach.offsetHeight;
    const left = side ? (x>w-right ? x-width-12 : right+12) : (x+right-width)/2;
    const top = side ? (y+bottom-height)/2 : below ? bottom+12 : y-height-12;
    coach.style.left = Math.max(10,Math.min(left,w-width-10))+'px';
    coach.style.top = Math.max(10,Math.min(top,h-height-10))+'px';
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(position);
  }
  const observer = new ResizeObserver(schedule);
  window.addEventListener('resize',schedule);
  window.addEventListener('scroll',schedule,true);
  function close() {
    observer.disconnect();
    dialog.close();
  }
  function move(index) {
    if (dialog.open) close();
    if (!ready()) return;
    if (busy()) {
      if (manual) showFloatingToast('Hãy lưu hoặc đóng bản đang soạn trước khi xem hướng dẫn.');
      return;
    }
    const [id,selector,icon,title,body,tip] = steps[index];
    if (!route(id)) return;
    step = index;
    target = document.querySelector(selector) || byId('currentPageHeading');
    target.scrollIntoView({block:innerHeight < 500 ? 'start' : 'center',behavior:'instant'});
    byId('tourStep').textContent = (index+1)+' / '+steps.length;
    dialog.querySelector('progress').value = index+1;
    dialog.querySelector('use').setAttribute('href','#ic-'+icon);
    byId('tourTitle').textContent = title;
    byId('tourBody').textContent = body;
    byId('tourTip').textContent = tip;
    byId('tourBack').disabled = index === 0;
    byId('tourNext').textContent = steps[index+1]?.[6] || 'Hoàn tất';
    dialog.showModal();
    if (id === 'dashboard') window.scrollTo({top:0,behavior:'instant'});
    dialog.querySelector('.tour-page').scrollTop = 0;
    observer.observe(target);
    observer.observe(coach);
    position();
    schedule();
  }
  let returnY;
  function open(replaying) {
    if (!ready()) return;
    if (!replaying) {
      try {
        if (localStorage.getItem(key)) return;
        localStorage.setItem(key+':probe','1');
        localStorage.removeItem(key+':probe');
      } catch { return; }
    }
    manual = replaying;
    returnY = window.scrollY;
    move(0);
    if (!manual && dialog.open) mark('seen');
  }
  function finish(skipped) {
    if (!dialog.open) return;
    mark(skipped ? 'skipped' : 'completed');
    close();
    if (manual && ready() && !busy() && route('help')) {
      window.scrollTo({top:returnY,behavior:'instant'});
      replay.focus({preventScroll:true});
    } else {
      const heading = byId('currentPageHeading');
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
    }
    if (skipped) showFloatingToast('Bạn có thể xem lại hướng dẫn trong Hướng dẫn vận hành');
  }
  byId('tourSkip').onclick = () => finish(true);
  byId('tourBack').onclick = () => move(step-1);
  byId('tourNext').onclick = () => step === steps.length-1 ? finish(false) : move(step+1);
  dialog.oncancel = event => { event.preventDefault(); finish(true); };
  replay.onclick = () => open(true);
  function mark(value) {
    try {
      if (localStorage.getItem(key) !== 'completed') localStorage.setItem(key,value);
    } catch { /* Replay is available without browser storage. */ }
  }
  return {
    start(user) {
      if (user !== currentUser || user.role !== 'Lecturer') return;
      const identity = user.id ?? user.userId ?? user.email?.trim().toLowerCase();
      if (!identity) return;
      key = 'ictu:lecturer:tour:v1:'+identity;
      requestAnimationFrame(() => open(false));
    },
    reset() {
      key = null;
      if (dialog.open) close();
    }
  };
})();


