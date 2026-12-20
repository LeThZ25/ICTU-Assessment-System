// Only enhance the signed-in WebView layout. Keep portal handlers and message storage intact.
(() => {
  if (!window.chrome?.webview || !document.documentElement.classList.contains('ictu-desktop')) return;
  const byId = id => document.getElementById(id);
  const sidebar = byId('lmsSidebar');
  const profile = byId('sidebarStudentName').closest('[onclick]');
  const head = byId('topHeaderBar');
  const title = byId('headerExamTitle');
  const chat = byId('qaForumChatBox');
  const input = byId('qaForumInput');
  const subject = byId('aiChatSubjectSelect');
  const history = byId('aiHistoryDropdownWrapper');
  const historyButton = byId('btnToggleAiHistory');
  const panel = byId('aiHistoryDropdownPanel');
  const list = byId('aiHistoryListContainer');
  const newChat = document.querySelector('[onclick="startNewAiChatSession()"]');
  const badge = byId('activeAiTopicBadge');
  const pageTitles = {
    timetable: 'Thời khóa biểu', classes: 'Lớp học phần', 'regular-test': 'Kiểm tra ở nhà',
    'classroom-test': 'Kiểm tra trên lớp', 'qa-lecturer': 'Hỏi đáp AI', scores: 'Tra cứu điểm',
    settings: 'Cài đặt', profile: 'Hồ sơ sinh viên', support: 'Trợ giúp kỹ thuật'
  };
  sidebar.setAttribute('aria-label', 'Điều hướng sinh viên');
  sidebar.querySelector('img').nextElementSibling.querySelector('span').textContent = 'ICTU';
  sidebar.querySelector('img').nextElementSibling.querySelector('p').textContent = 'Cổng sinh viên';
  profile.classList.add('workspace-profile');
  profile.tabIndex = 0;
  profile.setAttribute('role', 'button');
  profile.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      profile.click();
    }
  });
  head.append(profile);
  const oralLabel = document.querySelector('#stepExam .text-emerald-600.font-medium');
  if (oralLabel?.textContent.includes('Streaming')) oralLabel.textContent = 'Hỏi đáp trong ca thi';

  const frame = chat.parentElement;
  frame.classList.add('study-frame');
  const tools = document.createElement('aside');
  tools.className = 'study-tools';
  tools.setAttribute('aria-label', 'Công cụ hội thoại');
  const label = document.createElement('label');
  label.htmlFor = subject.id;
  label.textContent = 'Học phần tra cứu';
  newChat.append(' Trò chuyện mới');
  historyButton.append(' Lịch sử');
  historyButton.setAttribute('aria-controls', panel.id);
  panel.querySelector('h4').textContent = 'Lịch sử hội thoại';
  byId('inpSearchAiHistory').placeholder = 'Tìm trong lịch sử';
  byId('inpSearchAiHistory').setAttribute('aria-label', 'Tìm trong lịch sử');
  tools.append(label, subject, newChat, history);
  const heading = document.createElement('div');
  heading.className = 'study-topic';
  heading.append(badge);
  frame.firstElementChild.replaceWith(heading);
  frame.prepend(tools);
  input.placeholder = 'Đặt câu hỏi về học phần…';
  input.setAttribute('aria-label', 'Câu hỏi cho trợ lý AI');
  chat.setAttribute('role', 'log');
  chat.setAttribute('aria-label', 'Nội dung hội thoại');
  chat.tabIndex = 0;
  chat.nextElementSibling.classList.add('study-prompts');
  input.parentElement.classList.add('study-compose');
  let followLatest = true;
  chat.addEventListener('scroll', () => {
    followLatest = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 12;
  });
  new ResizeObserver(() => {
    if (followLatest && chat.clientHeight) chat.scrollTop = chat.scrollHeight;
  }).observe(chat);

  const compact = matchMedia('(max-width: 1120px)');
  const updateHistory = () => historyButton.setAttribute('aria-expanded', String(!panel.classList.contains('hidden')));
  new MutationObserver(updateHistory).observe(panel, { attributes: true, attributeFilter: ['class'] });
  updateHistory();
  history.addEventListener('keydown', e => {
    if (compact.matches && e.key === 'Escape') {
      closeAiHistoryDropdown();
      historyButton.focus();
    }
  });
  list.addEventListener('keydown', e => {
    if (e.target.matches('[role="button"]') && ['Enter',' '].includes(e.key)) {
      e.preventDefault();
      e.target.click();
    }
  });

  // Existing history stores the source alongside the topic in meta. Render it as text, never HTML.
  function formatReply(meta, state) {
    if (!meta) return;
    const row = meta.parentElement.parentElement;
    const parts = meta.textContent.split(' • Nguồn: ');
    const missing = parts[0].startsWith('Thông báo tra cứu tài liệu');
    row.dataset.reply = missing ? 'missing' : state;
    if (state === 'loading') meta.textContent = 'Đang tra cứu tài liệu…';
    else if (missing) meta.textContent = 'Chưa có nguồn tài liệu cho câu trả lời này';
    else if (state === 'error') meta.textContent = 'Tra cứu không thành công';
    else meta.textContent = parts[0];
    if (parts.length > 1) {
      const source = document.createElement('footer');
      const reference = parts.slice(1).join(' • Nguồn: ');
      const pages = reference.match(/ \(Trang ([0-9, ]+)\)$/);
      source.textContent = 'Nguồn: ' + (pages ? reference.slice(0, -pages[0].length) : reference);
      if (pages) {
        const page = document.createElement('span');
        page.textContent = 'Trang ' + pages[1];
        source.append(page);
      }
      row.append(source);
    }
  }
  function show(key) {
    head.dataset.section = key;
    if (pageTitles[key]) title.textContent = pageTitles[key];
    sidebar.querySelectorAll('.lms-nav-item').forEach(item => {
      if (item.classList.contains('active')) item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    });
    if (key === 'qa-lecturer') chat.scrollTop = chat.scrollHeight;
    if (key === 'support') {
      byId('systemInfoContent').innerHTML = `
        <div class="workspace-help">
          <section><h3>Kết nối và nộp bài</h3>
            <p>Khi chưa có xác nhận từ máy chủ, hãy kiểm tra kết nối và trạng thái bài nộp. Nếu chưa nhận được bài, hãy thử nộp lại.</p>
            <p>Nếu đang thi, hãy báo giám thị tại phòng máy. Sau khi máy chủ nhận bài thi, bạn có thể tải biên nhận ở màn hình kết quả.</p>
          </section>
          <section><h3>Chế độ phòng thi</h3>
            <p><strong>Monitoring</strong> ghi nhận hoạt động trong ca thi và cho phép chuyển cửa sổ.</p>
            <p><strong>Kiosk</strong> mở toàn màn hình và hạn chế chuyển cửa sổ. Ứng dụng nhả khóa sau khi máy chủ xác nhận nộp bài hoặc giám thị thu bài.</p>
            <p><kbd>Ctrl + Shift + F12</kbd> chỉ hiện hướng dẫn liên hệ giám thị.</p>
          </section>
        </div>`;
    }
  }
  window.studentWorkspace = {
    show, formatReply,
    formatHistory(box) {
      box.querySelectorAll(':scope > div > div > span:last-child').forEach(meta => formatReply(meta, 'complete'));
    }
  };
  show('timetable');
})();
