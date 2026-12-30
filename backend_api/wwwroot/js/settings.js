// ==============================================================
// 4. SYSTEM SETTINGS & ACADEMIC CLEAN THEME ENGINE
// ==============================================================
    function applyTheme(theme) {
      sessionStorage.setItem('ictu_theme', 'ictu');
      let styleEl = document.getElementById('dynamicThemeStyles');
      if (styleEl) styleEl.remove();
    }


    function settingsStorageKey(){
      return 'ictu_display_preferences:'+String(currentUser?.email||'').trim().toLowerCase();
    }
    document.getElementById('compactMenu').addEventListener('click',()=>{
      if (!currentUser?.email) return;
      const checkbox = document.getElementById('settingSidebarCompact');
      checkbox.checked = !document.getElementById('mainSidebar').classList.contains('w-20');
      toggleCompactSidebar(checkbox.checked);
      try {
        const key = settingsStorageKey();
        const saved = JSON.parse(sessionStorage.getItem(key) || '{}');
        sessionStorage.setItem(key, JSON.stringify({...saved,sidebarCompact:checkbox.checked}));
      } catch {
        showFloatingToast('Menu đã đổi trong trang này. Không thể lưu tùy chọn.', 'danger');
      }
    });
    function saveSystemSettings(){
      if(!currentUser?.email)return;
      try{
        sessionStorage.setItem(settingsStorageKey(),JSON.stringify({
          fontSize:document.getElementById('settingFontSize').value,
          sidebarCompact:document.getElementById('settingSidebarCompact').checked,
          showSeconds:document.getElementById('settingShowSeconds').checked
        }));
        document.getElementById('settingsPreferenceStatus').textContent='Đã lưu cho tài khoản hiện tại trong tab này.';
        showFloatingToast('Đã lưu tùy chọn hiển thị cho tài khoản trong tab này.','success');
      }catch{
        document.getElementById('settingsPreferenceStatus').textContent='Không lưu được tùy chọn. Thay đổi hiện tại chỉ đang được xem thử.';
        showFloatingToast('Không lưu được tùy chọn trên trình duyệt này.','danger');
      }
    }
    function loadSystemSettings(){
      if(!currentUser?.email)return;
      let value={};
      try{value=JSON.parse(sessionStorage.getItem(settingsStorageKey())||'{}')||{}}catch{}
      const user=currentUser||{};
      const fields={Name:user.fullName||'',Email:user.email||'',Title:user.title||'',Dept:'',Subject:'',Phone:''};
      for(const [field,text]of Object.entries(fields)){
        const input=document.getElementById('settingLecturer'+field);
        if(input)input.value=text||'Chưa có thông tin xác minh';
      }
      const fontSelect=document.getElementById('settingFontSize');
      fontSelect.value=[...fontSelect.options].some(o=>o.value===value.fontSize)?value.fontSize:fontSelect.options[1]?.value||fontSelect.options[0].value;
      document.getElementById('settingSidebarCompact').checked=value.sidebarCompact===true;
      document.getElementById('settingShowSeconds').checked=value.showSeconds!==false;
      applyFontSizePreference(fontSelect.value);
      toggleCompactSidebar(value.sidebarCompact===true);
      toggleShowSeconds(value.showSeconds!==false);
      document.getElementById('settingsSessionRole').textContent = user.role === 'Lecturer' ? 'Giảng viên (Lecturer)' : user.role || 'Chưa xác minh';
      document.getElementById('settingsPreferenceStatus').textContent='Chưa thay đổi tùy chọn đã lưu.';
      let identity=document.getElementById('settingsIdentity');
      if(!identity){identity=document.createElement('div');identity.id='settingsIdentity';document.getElementById('setSubTabAccount').firstElementChild.prepend(identity)}
      identity.replaceChildren();
      const name=document.createElement('strong'),email=document.createElement('span');
      name.textContent=user.fullName||'Giảng viên';email.textContent=user.email;
      identity.append(name,email);
      for(const id of ['setSubTabExamPolicy','setSubTabAdvanced']){
        document.querySelectorAll('#'+id+' input,#'+id+' select,#'+id+' button').forEach(el=>el.disabled=true);
      }
    }

    function resetDisplayPreferences(){
      if(!currentUser?.email)return;
      document.getElementById('settingFontSize').value='text-base';
      document.getElementById('settingSidebarCompact').checked=false;
      document.getElementById('settingShowSeconds').checked=true;
      applyFontSizePreference('text-base');
      toggleCompactSidebar(false);
      toggleShowSeconds(true);
      document.getElementById('settingsPreferenceStatus').textContent='Đã xem thử mặc định. Bấm Lưu để giữ thay đổi.';
    }

    document.getElementById('setSubTabAppearance')?.addEventListener('change',()=>{
      document.getElementById('settingsPreferenceStatus').textContent='Thay đổi đang được xem thử, chưa lưu. Tải lại sẽ dùng tùy chọn đã lưu.';
    });


(() => {
  document.querySelectorAll('#tab-help [data-help-route]').forEach(button => {
    button.addEventListener('click', () => switchTab(button.dataset.helpRoute));
  });
  const button = document.getElementById('helpCopySample');
  const sample = document.getElementById('helpImportSample');
  const status = document.getElementById('helpCopyStatus');
  document.getElementById('importSample').textContent=sample.textContent;
  document.getElementById('copyImportExample').onclick=async()=>{
    const feedback=document.getElementById('importCopyState');
    try{await navigator.clipboard.writeText(sample.textContent);feedback.textContent='Đã sao chép mẫu.'}
    catch{feedback.textContent='Chọn nội dung mẫu để sao chép thủ công.'}
  };
  let copyVersion = 0;
  async function copySample(){
    const version = ++copyVersion;
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(sample.textContent);
      if(version === copyVersion) status.textContent = 'Đã sao chép mẫu trắc nghiệm.';
    } catch {
      if(version !== copyVersion) return;
      status.textContent = 'Không sao chép được. Chọn văn bản mẫu và sao chép thủ công.';
      const range = document.createRange();range.selectNodeContents(sample);
      const selection = window.getSelection();selection.removeAllRanges();selection.addRange(range);
      sample.parentElement.focus({preventScroll:true});
    }
  }
  if('CommandEvent' in window){
    sample.addEventListener('command', event => {
      if(event.command === '--copy' && event.source === button) copySample();
    });
  } else button.addEventListener('click', copySample);
})();
