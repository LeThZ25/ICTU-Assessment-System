(() => {
  const trigger = document.getElementById('featureSearch');
  const dialog = document.getElementById('featureDialog');
  const query = document.getElementById('featureQuery');
  const list = document.getElementById('featureResults');
  const anchor = document.getElementById('featureAnchor');
  let opened = false;
  let restoring = false;
  function dismiss(restore = false) {
    if (!opened) return;
    opened = false;
    dialog.hidden = true;
    anchor.classList.remove('search-open');
    query.setAttribute('aria-expanded','false');
    trigger.setAttribute('aria-expanded','false');
    query.removeAttribute('aria-activedescendant');
    query.value = '';
    if (restore) {
      restoring = true;
      (trigger.offsetWidth ? trigger : query).focus();
      restoring = false;
    }
  }

  const header = anchor.closest('.portal-topbar');
  const start = header.querySelector('.portal-topbar-start');
  const actions = header.querySelector('.portal-topbar-actions');
  function layout() {
    const bounds = header.getBoundingClientRect();
    const range = document.createRange();
    const text = document.createTreeWalker(start,NodeFilter.SHOW_TEXT);
    let left = bounds.left;
    while (text.nextNode()) {
      if (!text.currentNode.data.trim()) continue;
      range.selectNodeContents(text.currentNode);
      for (const rect of range.getClientRects()) left = Math.max(left,rect.right);
    }
    const right = Math.min(...Array.from(actions.children)
      .filter(el => el.offsetWidth).map(el => el.getBoundingClientRect().left));
    const center = innerWidth / 2;
    const width = Math.min(400, Math.max(360, innerWidth * .21), 2 * (Math.min(center-left,right-center)-12));
    anchor.classList.toggle('search-compact',innerWidth < 1280 || width < 200);
    anchor.style.setProperty('--search-width',Math.max(200,width)+'px');
    anchor.style.setProperty('--search-top',bounds.bottom+'px');
    anchor.style.setProperty('--search-left',bounds.left+12+'px');
    anchor.style.setProperty('--search-middle',bounds.top+bounds.height/2+'px');
  }
  const resize = new ResizeObserver(layout);
  [header,start,actions,...actions.children].forEach(el => resize.observe(el));
  new MutationObserver(layout).observe(start,{subtree:true,childList:true,characterData:true});
  addEventListener('resize',layout);
  layout();
  const normalize = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
    .replaceAll('đ','d').trim().replace(/\s+/g,' ');
  const aliases = {
    schedule:'cham bai dieu kien giao bai ve nha',
    documents:'hoc lieu bai giang tai lieu',
    reports:'cham bai phuc khao diem clo bao cao',
    'exam-creator':'soan de tao de ma tran',
    exams:'otp mo phong thi',
    monitoring:'giam sat phong thi gia han',
    settings:'cai dat giao dien tai khoan',
    help:'tro giup bat dau'
  };
  const nested = ['tai lieu tai len','tao bai hoc moi','tao cau hoi','rubric cham bai'];
  const entries = Object.values(LECTURER_NAV_GROUPS).flatMap(group =>
    group.items.map(item => ({...item,path:group.title,keywords:aliases[item.id] || ''})));
  const docs = entries.find(item => item.id === 'documents');
  nested.forEach((keywords,tab) => {
    const label = document.getElementById('materials-tab-'+tab).getAttribute('aria-label');
    entries.push({id:docs.id,label,tab,path:docs.label,keywords});
  });
  let matches = [], index = -1;
  function highlight(next) {
    if (!matches.length) return;
    index = (next + matches.length) % matches.length;
    Array.from(list.children).forEach((option,i)=>option.setAttribute('aria-selected',String(i===index)));
    query.setAttribute('aria-activedescendant',list.children[index].id);
    list.children[index].scrollIntoView({block:'nearest'});
  }
  function select(item) {
    if (!opened || !item) return;
    dismiss();
    // Route through the same guarded click that owns lesson discard confirmation.
    const route = document.querySelector('#sidebarNav button[onclick="switchTab(\''+item.id+'\')"]');
    if (item.id !== 'documents' || document.getElementById('tab-documents').classList.contains('hidden'))
      route.click();
    if (item.tab != null && !document.getElementById('tab-documents').classList.contains('hidden'))
      document.getElementById('materials-tab-'+item.tab).click();
  }
  function render() {
    const text = normalize(query.value);
    const rank = item => normalize(item.label).includes(text) ? 0 : normalize(item.keywords).includes(text) ? 1 : 2;
    matches = entries.filter(item=>rank(item)<2).sort((a,b)=>rank(a)-rank(b));
    index = -1;
    query.removeAttribute('aria-activedescendant');
    list.replaceChildren(...matches.map((item,i)=>{
      const option = document.createElement('div');
      option.id = 'feature-option-'+i;
      option.setAttribute('role','option');
      const path = document.createElement('small');
      path.textContent = item.path;
      option.append(item.label,path);
      option.onclick = () => select(item);
      return option;
    }));
    document.getElementById('featureStatus').textContent = matches.length ?
      (text ? matches.length+' chức năng phù hợp' : 'Chức năng giảng viên') : 'Không tìm thấy chức năng phù hợp.';
    highlight(0);
  }
  function open() {
    if (!currentUser?.email || document.querySelector('dialog[open],.modal-surface:not(.hidden),body.nav-open') ||
        !document.getElementById('loginGateOverlay').classList.contains('hidden')) return;
    if (!document.getElementById('notificationDropdown').classList.contains('hidden')) toggleNotificationDropdown();
    opened=true;dialog.hidden=false;anchor.classList.add('search-open');query.setAttribute('aria-expanded','true');trigger.setAttribute('aria-expanded','true');
    render();
    query.focus();
  }
  trigger.onclick = () => opened ? dismiss(true) : open();
  query.addEventListener('focus',()=>{if(!opened && !restoring)open()});
  query.onclick = () => { if (!opened) open(); };
  list.addEventListener('mousedown',event => event.preventDefault());
  query.oninput = () => {if(!opened)open();render()};
  anchor.addEventListener('keydown',e=>{
    if (e.isComposing || e.keyCode === 229) return;
    if(e.key==='Escape'){e.preventDefault();dismiss(true);return;}
    if(e.key==='Tab'){dismiss();return;}
    if (e.target !== query) return;
    if (!opened && e.key.startsWith('Arrow')) open();
    if (!opened) return;
    const next = {ArrowUp:index-1,ArrowDown:index+1,Home:0,End:matches.length-1};
    if (Object.hasOwn(next,e.key)) {e.preventDefault();highlight(next[e.key]);}
    if (e.key === 'Enter') {e.preventDefault();select(matches[index]);}
  });
  document.addEventListener('pointerdown',e=>{if(!anchor.contains(e.target))dismiss()});
  anchor.addEventListener('focusout',event => {
    if (event.relatedTarget && !anchor.contains(event.relatedTarget)) dismiss();
  });
  document.addEventListener('keydown',e=>{
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase()==='k' && !e.isComposing) {
      e.preventDefault();
      if (!e.repeat) open();
    }
  });
})();
