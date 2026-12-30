/* Marks repeat the adjacent text. All numerical inputs must be validated first. */
const staffCharts = (() => {
  const count = n => Number.isSafeInteger(n) && n >= 0;
  function node(tag, name, text) {
    const el = document.createElement(tag);
    el.className = name;
    if (text != null) el.textContent = text;
    return el;
  }

  function ring(value, total) {
    const percent = value / total * 100;
    const label = percent > 0 && percent < 1 ? '<1' : percent > 99 && percent < 100 ? '>99' : Math.round(percent);
    const el = node('span','share-ring',label + '%');
    el.setAttribute('aria-hidden','true');
    el.style.setProperty('--share', percent + '%');
    return el;
  }

  function cloStatus(c, graded) {
    if (c?.passRate === null) return {label:'Chờ chấm',tone:'pending',passRate:null};
    if (!count(graded) || !graded || !Number.isFinite(c?.passRate) || c.passRate < 0 || c.passRate > 100 ||
        !count(c.passCount) || c.passCount > graded || typeof c.meetsStandard !== 'boolean' ||
        (!c.passCount && (c.passRate !== 0 || c.meetsStandard))) {
      return {label:'Chưa có dữ liệu',tone:'unknown',passRate:undefined};
    }
    if (!c.passCount) return {label:'Chưa có bài đạt',tone:'none'};
    return c.meetsStandard ? {label:'Đạt chuẩn',tone:'met'} : {label:'Cần củng cố',tone:'below'};
  }

  function report(host, data, clos) {
    const {totalSubmissions:total, gradedSubmissions:graded, pendingReviewCount:pending} = data;
    const valid = [total,graded,pending].every(count) && graded + pending === total &&
      data.sessions.length === total &&
      data.sessions.filter(s => s.gradingStatus === 'PendingReview').length === pending &&
      data.sessions.filter(s => s.gradingStatus !== 'PendingReview' && Number.isFinite(s.score)).length === graded;
    const panel = node('section','grading-share');
    panel.append(node('h4','','Tiến độ chấm'));
    panel.setAttribute('aria-label','Tiến độ chấm');
    const summary = node('div','share-body');
    if (valid && total) summary.append(ring(graded,total));
    const labels = node('div','share-labels');
    if (valid && !total) labels.append(node('strong','','Chưa có bài nộp (0 bài)'));
    else {
      const number = n => count(n) ? n : '—';
      labels.append(node('strong','',number(graded)+' / '+number(total)+' bài có điểm chính thức'),
        node('span','',number(pending)+' bài chờ chấm'));
      if (!valid) labels.append(node('small','','Chưa đủ dữ liệu nhất quán để tính tỷ lệ.'));
    }
    summary.append(labels);
    panel.append(summary);
    const bars = node('section','clo-bars');
    bars.setAttribute('aria-label','Tỷ lệ đạt theo CLO');
    const heading = node('h4','','Tỷ lệ đạt theo CLO');
    const threshold = data.cloStandardThreshold;
    if (Number.isFinite(threshold) && threshold > 0 && threshold <= 100)
      heading.append(node('small','','Ngưỡng ' + threshold + '%'));
    bars.append(heading);
    if (!clos.length) bars.append(node('p','','Chưa có dữ liệu CLO.'));
    for (const c of clos) {
      const row = node('div','clo-measure');
      const track = node('span','measure-track');
      track.setAttribute('aria-hidden','true');
      const rate = c.passRate;
      const known = Number.isFinite(rate) && rate >= 0 && rate <= 100 && count(graded) && graded > 0;
      if (known) {
        const fill = node('span','measure-fill');
        fill.style.width = rate + '%';
        track.append(fill);
      } else track.classList.add('unmeasured');
      row.dataset.tone = c.tone;
      row.append(node('strong','',c.cloCode || '—'),node('span','clo-status',c.label),
        track,node('span','measure-value',known ? rate+'%' : '—'));
      bars.append(row);
    }
    host.replaceChildren(panel,bars);
  }
  return {count,ring,report,cloStatus};
})();
