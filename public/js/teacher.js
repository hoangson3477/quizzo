let teacherReportOffset=0;
let historyFilters={name:'',topic:'',class:'',offset:0},historyMore=false,historyRead=0;
function historyControls(){
 const classes=teacherState.workspace.classes.map(c=>'<option value="'+esc(c.id)+'" '+(historyFilters.class===c.id?'selected':'')+'>'+esc(c.name)+'</option>').join('');
 return '<form id="assignment-history"><label>Tên bài<input class="field" name="name" maxlength="100" value="'+esc(historyFilters.name)+'"></label><label>Chủ đề<input class="field" name="topic" maxlength="100" value="'+esc(historyFilters.topic)+'"></label><label>Lớp<select class="field" name="class"><option value="">Tất cả lớp</option>'+classes+'</select></label><button class="btn" type="submit">Tìm bài</button></form><div class="modal-actions">'+(historyFilters.offset?teacherButton('history-prev','Trang trước'):'')+(historyMore?teacherButton('history-next','Trang sau'):'')+'</div>';
}
document.addEventListener('submit',event=>{
 if(event.target.id!=='assignment-history')return;
 event.preventDefault();
 historyFilters={...Object.fromEntries(new FormData(event.target)),offset:0};
 loadTeacher().catch(e=>toast(e.message));
});
let teacherState=null,teacherOwner=null,teacherTab='classes',teacherReports=[],teacherCollection=null,teacherReport=null,teacherBusy=false,homeworkState=null;
const teacherPro=()=>teacherOwner===currentUser?.id&&teacherState?.plan==='pro';
const teacherButton=(action,label,id='',style='secondary')=>`<button class="btn ${style}" data-action="teacher-${action}" data-id="${esc(id)}">${label}</button>`;
const teacherDate=value=>new Date(value).toLocaleString('vi-VN');
async function loadTeacher(){
 const owner=currentUser?.id;if(!owner){teacherState=null;return;}
 if(teacherOwner!==owner)historyFilters={name:'',topic:'',class:'',offset:0};
 const read=++historyRead;
 const [data,ai]=await Promise.all([accountApi('/api/teacher'),accountApi('/api/teacher/ai/status').catch(()=>({enabled:false,reason:'unavailable'}))]);if(currentUser?.id!==owner)return;
 if(teacherTab==='assignments'){
   const list=await accountApi('/api/teacher/assignment-history',historyFilters);
   if(currentUser?.id!==owner||read!==historyRead)return;
   data.assignments=list.items;historyMore=list.more;
 }
 data.ai=ai;
 teacherState=data;teacherOwner=owner;
 if(teacherTab==='reports')teacherReports=await accountApi('/api/teacher/reports?offset='+teacherReportOffset);
 if(teacherTab==='shared')teacherCollection=await accountApi('/api/teacher/collections');
 if(page==='teacher')render();
}
function teacherPage(){
 if(!currentUser)return `<div class="empty"><h2>Bàn giáo viên</h2><p>Đăng nhập để quản lý lớp, giao bài và lưu báo cáo.</p>${teacherButton('login','Đăng nhập')}</div>`;
 if(!teacherState||teacherOwner!==currentUser.id)return `<div class="empty">Chưa tải không gian giáo viên.${teacherButton('refresh','Tải dữ liệu')}</div>`;
 const s=teacherState;
 return `<section class="teacher-banner"><div><span class="plan-badge">${teacherPro()?'Teacher Pro':'Quizzo Free'}</span><h2>Dạy vui hơn. Hiểu lớp rõ hơn.</h2><p>${teacherPro()?'Pro đến '+teacherDate(s.proUntil):'Một lớp miễn phí · 50 người/phòng · Đủ 10 dạng câu hỏi và 5 chế độ chơi'}</p></div>${teacherButton('tab','Xem gói & nâng cấp','billing')}</section>
 <nav class="teacher-tabs" aria-label="Không gian giáo viên"><div class="uv-tab-group" data-group="teacher-tabs">
${[['classes','Lớp học'],['assignments','Bài tập'],['reports','Báo cáo lớp'],['folders','Thư mục'],['shared','Thư viện chung'],['ai','Trợ lý AI'],['billing','Free / Pro'],...(s.admin?[['admin','Duyệt Pro']]:[])].map(([key,label])=>`<input type="radio" name="uv-teacher-tab" id="uv-teacher-${key}" class="uv-tab" value="${key}" ${teacherTab===key?'checked':''} data-action="teacher-tab" data-id="${key}" /><label class="uv-tab-label" for="uv-teacher-${key}">${label}</label>`).join('')}
<div class="uv-tab-indicator"></div>
</div></nav>
 <div class="teacher-content">${({classes:teacherClasses,assignments:teacherAssignments,reports:teacherReportList,folders:teacherFolders,shared:teacherShared,ai:teacherAI,billing:teacherBilling,admin:teacherAdmin})[teacherTab]?.()||''}</div>`;
}
function teacherClasses(){
 const classes=teacherState.workspace.classes;
 return `<div class="section-heading"><h2>Lớp của bạn · ${classes.length}/${teacherState.limits.classes}</h2>${teacherButton('new-class','Thêm lớp')}</div><p>Mã học sinh dùng để tham gia phòng theo lớp và nộp bài. Chỉ gửi mã riêng cho đúng học sinh; không công khai danh sách mã.</p>
 <div class="teacher-grid">${classes.map((c,i)=>`<article class="teacher-card"><h3>${esc(c.name)}</h3><p>${c.students.length}/50 học sinh ${!teacherPro()&&i>0?'· Đang lưu trữ khi hết Pro':''}</p>${teacherButton('class',i>0&&!teacherPro()?'Xem lớp lưu trữ':'Danh sách & mã',c.id)}${teacherButton('progress','Theo dõi tiến bộ',c.id)}${i===0||teacherPro()?'<button class="btn secondary" data-action="study-class" data-id="'+esc(c.id)+'">Chủ đề ôn của lớp</button>':''}</article>`).join('')||'<div class="empty">Tạo lớp đầu tiên rồi thêm học sinh, mỗi tên một dòng.</div>'}</div>`;
}
function teacherAssignments(){return `<div class="section-heading"><h2>Bài tập về nhà</h2>${teacherButton('new-assignment','Giao bài')}</div><p>Học sinh không cần tài khoản. Mỗi mã học sinh nộp một lần; hệ thống chấm câu có đáp án và giữ nguyên đề khi bạn chỉnh quiz gốc.</p>${historyControls()}<div class="teacher-grid">${teacherState.assignments.map(a=>`<article class="teacher-card"><h3>${esc(a.title)}</h3><p>${esc(teacherState.workspace.classes.find(c=>c.id===a.class_id)?.name||'Lớp đã lưu trữ')} · ${a.closed||Date.parse(a.deadline)<=Date.now()?'Đã đóng':'Đang mở'}</p><p>Hạn: ${teacherDate(a.deadline)}</p><input class="field" readonly aria-label="Đường dẫn bài tập" value="${esc(location.origin+'/?homework='+a.id)}">${teacherButton('assignment-report','Kết quả',a.id)}${teacherPro()?teacherButton('review-pick','Giao lại',a.id):''}${a.group_id&&teacherPro()?teacherButton('group-report','So sánh các lớp',a.group_id):''}${!a.closed?teacherButton('close-assignment','Đóng bài',a.id):''}</article>`).join('')||'<div class="empty">Chưa có bài tập. Free có một bài đang mở, Pro có tối đa 20 bài.</div>'}</div>`;}
function teacherReportList(){return `${teacherReportOffset?teacherButton('report-prev','Trang trước'):''}${teacherReports.length===200?teacherButton('report-next','Trang tiếp theo'):''}<div class="section-heading"><h2>Báo cáo phòng đã dẫn</h2>${teacherButton('refresh','Làm mới')}</div><p>Đăng nhập trước khi tạo phòng để lưu báo cáo. Free xem 30 ngày gần nhất; Pro xem lịch sử và phân tích từng học sinh. Điểm kiến thức được tính từ đáp án, tách khỏi tài nguyên trong game.</p><div class="teacher-grid">${teacherReports.map(r=>`<article class="teacher-card"><h3>${esc(r.title)}</h3><p>${esc(hostingModes[r.mode]?.name||r.mode)} · ${teacherDate(r.created_at)}</p>${teacherButton('report','Mở báo cáo',r.id)}</article>`).join('')||'<div class="empty">Chưa có báo cáo phòng. Bạn cũng có thể xem kết quả trong mục Bài tập.</div>'}</div>`;}
function teacherFolders(){return `<div class="section-heading"><h2>Thư mục theo môn · lớp · chương</h2>${teacherButton('new-folder','Tạo thư mục')}</div><p>Teacher Pro giúp tổ chức các quiz hiện có. Khi hết Pro, các thư mục và quiz vẫn được giữ.</p><div class="teacher-grid">${teacherState.workspace.folders.map(f=>`<article class="teacher-card"><h3>${esc(f.name)}</h3><p>${f.quizIds.length} bộ quiz</p>${teacherButton('folder','Mở thư mục',f.id)}</article>`).join('')||'<div class="empty">Chưa có thư mục.</div>'}</div>`;}
function teacherShared(){return `<div class="section-heading"><h2>Thư viện riêng cho đồng nghiệp</h2>${teacherButton('new-shared','Tạo thư viện')}</div><p>Chủ thư viện mời bằng email Quizzo và chọn quyền xem/chỉnh sửa. Nội dung chia sẻ là bản sao, thư viện cá nhân được giữ riêng.</p><div class="teacher-grid">${(Array.isArray(teacherCollection)?teacherCollection:[]).map(c=>`<article class="teacher-card"><h3>${esc(c.title)}</h3><p>${c.owner_id===currentUser.id?'Bạn là chủ thư viện':'Được chia sẻ với bạn'}</p>${teacherButton('shared','Mở thư viện',c.id)}</article>`).join('')||'<div class="empty">Chưa có thư viện chung.</div>'}</div>`;}
function teacherAISetupNotice(){return '<div class="library-notice" role="status">'+(teacherState?.ai?.enabled?(teacherState.ai.freeOnly?'AI đã cấu hình dùng mô hình miễn phí qua OpenRouter. Dịch vụ có hạn mức dùng chung; Quizzo không tự chuyển sang mô hình trả phí.':'AI đã được cấu hình. Nội dung bạn chọn sẽ được gửi đến dịch vụ AI sau khi bạn xác nhận.'):'AI chưa kích hoạt: chủ dự án cần thêm khóa kết nối trên máy chủ. Phân tích thống kê vẫn miễn phí. Đăng ký Pro không kích hoạt AI đám mây.')+'</div>';}
function teacherAI(){const u=teacherState.aiUsage,enabled=teacherState.ai?.enabled;return `${teacherAISetupNotice()}<section class="teacher-card ai-card"><span class="plan-badge">Từ tài liệu đến bộ câu hỏi</span><h2>Đưa tài liệu vào. Nhận bản nháp quiz.</h2><p>Chọn PDF có chữ, Word (.docx), Excel (.xlsx), CSV hoặc TXT. AI dựa vào nội dung tài liệu để đề xuất 1–20 câu trắc nghiệm, đáp án và giải thích bằng tiếng Việt.</p><ol class="teacher-ai-steps"><li>Chọn file hoặc dán nội dung bài học.</li><li>Chọn số câu và xác nhận gửi nội dung đến AI.</li><li>Kiểm tra câu hỏi, đáp án rồi lưu vào thư viện.</li></ol><p class="sample-note">File tối đa 2 MB · PDF tối đa 10 trang · Phân tích tối đa 24.000 ký tự. Chưa hỗ trợ ảnh chụp và PDF scan.</p>${teacherButton('generate',enabled?'Tạo quiz từ tài liệu':'Xem cách chọn tài liệu')}${!enabled?'<button class="btn secondary" disabled>Chờ kết nối AI</button>':''}<p>Hạn mức Quizzo: ${teacherPro()?`tạo quiz ${u.generate}/${u.limit}, phân tích ${u.analyze}/${u.limit} mỗi tháng (UTC)`:`${u.generate}/${u.limit} lượt dùng thử chung, tính toàn thời gian`}. Lượt lỗi không tính; khả năng phục vụ còn phụ thuộc hạn mức nhà cung cấp.</p>${!enabled&&teacherState.admin?'<details class="teacher-ai-setup"><summary>Kích hoạt OpenRouter miễn phí cho dự án</summary><ol><li>Tạo khóa tại <a class="text-link" href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer">OpenRouter</a>. Chủ tài khoản cần đủ 18 tuổi theo điều khoản dịch vụ.</li><li>Mở <a class="text-link" href="https://vercel.com/lths110311-7256s-projects/quizzo/settings/environment-variables" target="_blank" rel="noopener noreferrer">cấu hình dự án trên Vercel</a>, thêm biến <code>OPENROUTER_API_KEY</code> ở Production, chọn loại Secret rồi dán khóa ở đó.</li><li>Triển khai lại dự án rồi bấm Làm mới kết nối. Không gửi khóa vào chat hay đưa vào mã giao diện.</li></ol></details>':''}${teacherButton('refresh','Làm mới kết nối')}<hr><h3>Phân tích kết quả lớp</h3><p>Phân tích thống kê có sẵn trong mọi báo cáo và không cần tài khoản AI.</p>${teacherButton('tab','Mở báo cáo','reports')}</section>`;}
function teacherBilling(){const s=teacherState;return `${teacherAISetupNotice()}<div class="teacher-grid pricing-grid"><article class="teacher-card"><h2>Quizzo Free</h2><strong class="plan-price">0đ</strong><ul><li>500 quiz, đủ 10 dạng câu hỏi</li><li>Cả 5 chế độ, 50 người/phòng</li><li>1 lớp, 50 học sinh, 1 bài đang mở</li><li>Báo cáo cơ bản trong 30 ngày</li><li>Phân tích tự động miễn phí từ kết quả</li><li>3 lượt AI dùng thử chung${s.ai?.enabled?'':' — chờ kết nối'}</li><li>Nhập/xuất JSON và học sinh tham gia miễn phí</li></ul></article><article class="teacher-card pro-card"><span class="plan-badge">Teacher Pro</span><h2>Soạn nhanh, hiểu lớp rõ</h2><strong class="plan-price">75.000đ<small>/tháng</small></strong><p>Hoặc 780.000đ/năm · Gia hạn thủ công, không tự trừ tiền</p><ul><li>20 lớp, 1.000 học sinh, 20 bài đang mở</li><li>Tiến bộ nhiều buổi, chi tiết từng học sinh</li><li>Bài ôn tự gom từ câu làm sai</li><li>Giao bài nhiều lớp và so sánh kết quả từng câu</li><li>Ngân hàng câu hỏi dùng chung theo môn, khối, chương</li><li>Nhập bài giảng PDF và chèn câu hỏi giữa các trang</li><li>Thư mục và thư viện chung có phân quyền</li><li>Hạn mức AI: 30 tạo quiz + 30 phân tích/tháng${s.ai?.enabled?'':' — chờ kết nối'}</li><li>Xuất CSV mở bằng Excel, in/lưu PDF</li></ul><div class="pro-subscribe-actions">${teacherButton('buy','Đăng ký tháng','month','')}${teacherButton('buy','Đăng ký năm','year')}</div></article></div><section class="teacher-card"><h3>Đơn nâng cấp của bạn</h3><p>Chuyển khoản đúng số tiền và nội dung đơn. Quản trị viên đối chiếu giao dịch thực tế rồi mới mở Pro. Khi hết hạn, dữ liệu vẫn được giữ; phần vượt gói chuyển sang chỉ xem.</p>${s.orders.map(o=>`<div class="teacher-row"><span>${esc(o.reference)} · ${o.amount.toLocaleString('vi-VN')}đ · ${({pending:'Chờ đối chiếu',approved:'Đã duyệt',rejected:'Không duyệt'})[o.status]}</span>${teacherButton('order','Xem hướng dẫn',o.id)}</div>`).join('')||'<p>Chưa có đơn.</p>'}</section>`;}
function teacherAdmin(){return `<section class="teacher-card"><h2>Duyệt nâng cấp thủ công</h2><p>Chỉ duyệt sau khi đối chiếu đúng số tiền và mã đơn trong tài khoản ngân hàng. Bấm lại một đơn đã duyệt sẽ không gia hạn hai lần.</p>${teacherButton('admin-load','Tải danh sách đơn')}<div id="teacher-admin-orders"></div></section>`;}
function teacherRequirePro(){if(teacherPro())return true;teacherTab='billing';closeModal();render();toast('Tính năng này thuộc Teacher Pro.');return false;}
function teacherClassDialog(classId){const index=teacherState.workspace.classes.findIndex(c=>c.id===classId),c=teacherState.workspace.classes[index],archived=!teacherPro()&&index>0;
 modal(`${modalHead(esc(c.name))}<form id="teacher-form" data-kind="class" data-id="${c.id}"><label for="teacher-class-name">Tên lớp</label><input class="field" id="teacher-class-name" maxlength="60" value="${esc(c.name)}" ${archived?'disabled':''}><label for="teacher-students">Học sinh — mỗi dòng một tên, tối đa 50</label><textarea class="field" id="teacher-students" rows="8" ${archived?'disabled':''}>${esc(c.students.map(s=>s.name).join('\n'))}</textarea><p>Giữ nguyên tên để giữ mã. Đổi tên sẽ tạo mã học sinh mới; học sinh có tên trùng cần thêm số hoặc ký hiệu.</p>${!archived?'<button class="btn" type="submit">Lưu danh sách</button>':''}<p class="error" id="teacher-error" role="alert"></p></form><details><summary>Mã riêng từng học sinh</summary><div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>Học sinh</th><th>Mã riêng</th></tr></thead><tbody>${c.students.map(s=>`<tr><td>${esc(s.name)}</td><td><code>${esc(s.code)}</code></td></tr>`).join('')}</tbody></table></div></details>`);}
function teacherQuestionResult(q,index){
 const accuracy=q.graded&&q.attempts?Math.round(q.correct/q.attempts*100):null;
 const tone=accuracy===null?'neutral':accuracy>=80?'good':accuracy<60?'review':'medium';
 return `<li class="report-question"><div class="report-question-copy"><span class="report-question-number">${index+1}</span><p>${esc(q.text)}</p></div><div class="report-question-score"><span class="report-score report-tone-${tone}">${accuracy===null?(q.graded?'Chưa trả lời':'Hoạt động'):accuracy+'%'}</span><small>${q.graded?q.correct+'/'+q.attempts+' lượt đúng':'Không chấm điểm'}</small>${accuracy!==null?`<progress class="report-meter report-tone-${tone}" value="${accuracy}" max="100" aria-label="Câu ${index+1}: ${accuracy}% lượt trả lời đúng"></progress>`:''}</div></li>`;
}
function teacherLearnerResult(p,r){
 return `<article class="report-learner"><h4>${esc(p.name)}</h4><dl><div><dt>Kiến thức</dt><dd>${p.correct}/${p.attempts}<span>${p.accuracy===null||p.accuracy===undefined?'Chưa có dữ liệu':p.accuracy+'% đúng'}</span></dd></div><div><dt>Thành tích game</dt><dd>${p.gameScore} <span>${hostingModes[r.mode]?.unit||'điểm'}</span></dd></div></dl>${r.detailed&&p.results?`<details><summary>Câu cần ôn</summary><p>${p.results.filter(v=>v.attempts&&v.correct/v.attempts<.6).map(v=>esc(r.questions[v.index]?.text||'')).join('<br>')||'Chưa có câu dưới 60%.'}</p></details>`:''}${r.detailed&&p.studentId?teacherButton('remedial-student','Tạo bài ôn riêng',p.studentId):''}</article>`;
}
function teacherReportDialog(r,source){
 teacherReport={...r,source};
 const graded=r.questions.filter(q=>q.graded),attempts=graded.reduce((sum,q)=>sum+q.attempts,0),correct=graded.reduce((sum,q)=>sum+q.correct,0);
 modal(`${modalHead('Báo cáo kết quả')}<div class="teacher-report-print"><header class="report-intro"><span class="report-eyebrow">${source==='homework'?'Bài tập về nhà':'Buổi chơi của lớp'}</span><h2>${esc(r.title)}</h2><p>Kết quả học tập và gợi ý cho buổi học tiếp theo.</p></header><dl class="report-overview"><div><dt>Đã tham gia</dt><dd>${r.players.length}<span> học sinh</span></dd></div><div><dt>Câu có điểm</dt><dd>${graded.length}<span> câu hỏi</span></dd></div><div><dt>Độ chính xác</dt><dd>${attempts?Math.round(correct/attempts*100)+'%':'—'}<span>${attempts?' theo lượt trả lời':' chưa có lượt'}</span></dd></div></dl><section class="report-section"><h3>Kết quả từng câu</h3><p class="report-section-note">Xem nhanh câu đã nắm vững và nội dung cần ôn lại.</p><ol class="report-questions">${r.questions.map(teacherQuestionResult).join('')}</ol></section><section class="report-section"><h3>Học sinh</h3><p class="report-section-note">Độ chính xác tính từ đáp án. Thành tích trong game được hiển thị riêng.</p><div class="report-learners">${r.players.map(p=>teacherLearnerResult(p,r)).join('')||'<p>Chưa có học sinh tham gia.</p>'}</div>${r.roster?`<p class="report-roster">Chưa nộp: ${esc(r.roster.filter(s=>!s.submitted).map(s=>s.name).join(', ')||'Không có')}</p>`:''}</section>${r.comparison?`<section><h3>Trước và sau ôn tập</h3><p>${r.comparison.students} học sinh có kết quả ở cả hai bài. Lượt đúng trước ôn ${r.comparison.before}/${r.comparison.attempts}, sau ôn ${r.comparison.after}/${r.comparison.attempts}.</p></section>`:''}${r.insights?teacherInsightsMarkup(r.insights,false):''}<div id="teacher-ai-result"></div></div><div class="modal-actions report-actions">${teacherState?.ai?.enabled?teacherButton('analyze','Phân tích AI'):''}${teacherButton('remedial',teacherPro()?'Tạo bài ôn':'Tạo bài ôn · Pro')}${source==='homework'&&teacherPro()?teacherButton('review-pick','Chọn câu giao lại',r.id):''}${teacherButton('csv','Xuất CSV')}${teacherButton('print','In / lưu PDF')}</div>`,true);
}
function teacherAIMarkup(result){return teacherInsightsMarkup(result,true);}
function teacherInsightsMarkup(result,ai=false){return `<div class="teacher-card"><span class="plan-badge">${ai?'Gợi ý từ AI · cần giáo viên duyệt':'Phân tích tự động · không dùng AI · miễn phí'}</span><h3>Nhìn lại buổi học</h3><p>${esc(result.summary)}</p><h4>Điểm làm tốt</h4><ul>${result.strengths.map(t=>`<li>${esc(t)}</li>`).join('')}</ul><h4>Nội dung cần ôn</h4>${result.gaps.map(g=>`<p><strong>Câu ${g.questionIndex+1}:</strong> ${esc(g.reason)}<br>${esc(g.suggestion)}</p>`).join('')}<h4>Gợi ý tiết ôn</h4><ol>${result.lessonPlan.map(t=>`<li>${esc(t)}</li>`).join('')}</ol><p class="sample-note">${esc(result.caution)}</p></div>`;}
function teacherDraft(quiz){if(!currentUser)return authDialog();closeModal();draft={...quiz,id:newQuizId(),status:'draft',serverStored:false,version:undefined};draftIndex=0;backupDraft();renderEditor();$('#editor-note').textContent='Bản nháp cần bạn kiểm tra câu hỏi, đáp án và giải thích trước khi lưu.';}
function teacherCSVCell(v){let s=String(v??'');if(/^[\s]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function teacherExportCSV(rows,name){const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(teacherCSVCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function teacherAction(action,button){
 const key=button.dataset.id;
 if(action==='teacher-login')return authDialog();
 if(action==='teacher-open'){page='teacher';render();await loadTeacher();return;}
 if(!currentUser)return authDialog();
 if(['teacher-bank','teacher-bank-open','teacher-bank-save','teacher-bank-add','teacher-pdf','teacher-pdf-add'].includes(action))return studioTool(action,button);
 if(action==='teacher-history-prev'||action==='teacher-history-next'){
   historyFilters.offset=Math.max(0,historyFilters.offset+(action.endsWith('next')?20:-20));return loadTeacher();
 }
 if(action==='teacher-review-pick'){
   if(!teacherRequirePro())return;
   const r=await accountApi('/api/teacher/report',{source:'homework',id:key});
   teacherReport={...r,source:'homework'};
   const options=r.questions.map((q,i)=>'<label class="teacher-consent"><input type="checkbox" name="review-index" value="'+i+'" checked> '+esc(q.text)+'</label>').join('');
   modal(modalHead('Chọn câu giao lại')+options+teacherButton('review-preview','Xem trước',key));return;
 }
 if(action==='teacher-review-preview'){
   const indices=Array.from(document.querySelectorAll('[name="review-index"]:checked'),el=>Number(el.value));
   if(!indices.length)return toast('Chọn ít nhất một câu.');
   const r=teacherReport;
   const items=indices.map(i=>'<li>'+esc(r.questions[i].text)+' · '+esc(r.questions[i].correctLabel||'Không chấm điểm')+'</li>').join('');
   const className=teacherState.workspace.classes.find(c=>c.id===r.classId)?.name||'Lớp ban đầu';
   modal(modalHead('Xem trước bài ôn')+'<p>Lớp nhận bài · '+esc(className)+'</p><ol>'+items+'</ol><form id="teacher-form" data-kind="review-assignment" data-indices="'+indices.join(',')+'"><label>Tên bài<input class="field" id="teacher-title" maxlength="80" value="'+esc(('Ôn · '+r.title).slice(0,80))+'" required></label><label>Hạn nộp<input class="field" id="teacher-deadline" type="datetime-local" required></label><p id="teacher-error" role="alert"></p><button class="btn" type="submit">Giao cho lớp</button></form>');return;
 }
 if(action==='teacher-group-report')return showGroupReport(key);
 if(action==='teacher-tab'){teacherTab=key;await loadTeacher();return;}
 if(action==='teacher-report-prev'||action==='teacher-report-next'){teacherReportOffset=Math.max(0,teacherReportOffset+(action.endsWith('next')?200:-200));return loadTeacher();}
 if(action==='teacher-refresh')return loadTeacher();
 if(action==='teacher-new-class'){modal(`${modalHead('Thêm lớp học')}<form id="teacher-form" data-kind="new-class"><label for="teacher-name">Tên lớp</label><input class="field" id="teacher-name" maxlength="60" required placeholder="Ví dụ: 10A1"><p class="error" id="teacher-error" role="alert"></p><button class="btn" type="submit">Tạo lớp</button></form>`);return;}
 if(action==='teacher-class')return teacherClassDialog(key);
 if(action==='teacher-new-assignment'){
  if(!teacherState.workspace.classes.length)return toast('Tạo lớp và thêm học sinh trước.');
  modal(`${modalHead('Giao bài về nhà')}<form id="teacher-form" data-kind="assignment"><label for="teacher-title">Tên bài</label><input class="field" id="teacher-title" maxlength="80" required><label for="assignment-topic">Chủ đề ôn tập (nếu có)</label><input class="field" id="assignment-topic" maxlength="100"><label for="teacher-quiz">Bộ quiz</label><select class="field" id="teacher-quiz">${[...quizzes,...custom.filter(q=>q.status==='ready'&&!q.deletedAt)].map(q=>`<option value="${q.id}">${esc(q.title)}</option>`).join('')}</select><label for="teacher-class">Lớp nhận bài</label><select class="field" id="teacher-class" required ${teacherPro()?'multiple size="4"':''}>${teacherState.workspace.classes.filter((_,i)=>teacherPro()||i===0).map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><label for="teacher-deadline">Hạn nộp</label><input class="field" id="teacher-deadline" type="datetime-local" required><p class="error" id="teacher-error" role="alert"></p><button class="btn" type="submit">Tạo bài tập</button></form>`);return;
 }
 if(action==='teacher-close-assignment'){await accountApi('/api/teacher/assignments/'+key+'/close',{});await loadTeacher();return;}
 if(action==='teacher-report'||action==='teacher-assignment-report'){const source=action==='teacher-report'?'room':'homework';const r=await accountApi('/api/teacher/report',{id:key,source});teacherReportDialog(r,source);return;}
 if(action==='teacher-progress'){
  if(!teacherRequirePro())return;const r=await accountApi('/api/teacher/progress',{classId:key});modal(`${modalHead(esc('Tiến bộ · '+r.className))}<p>Hiển thị tối đa 200 phòng và 100 bài tập gần nhất. Chỉ ghép các lượt có mã học sinh đã xác thực. Biệt danh tự do không dùng để ghép danh tính.</p>${r.students.map(s=>`<section class="teacher-card"><h3>${esc(s.name)}</h3>${s.sessions.map(v=>`<p>${teacherDate(v.date)} · ${esc(v.title)}: ${v.correct}/${v.attempts} · ${v.accuracy??'—'}%</p>`).join('')||'Chưa có dữ liệu.'}</section>`).join('')}`);return;
 }
 if(action==='teacher-remedial'||action==='teacher-remedial-student'){
  if(!teacherRequirePro())return;const r=await accountApi('/api/teacher/remedial',{id:teacherReport.id,source:teacherReport.source,...(action.endsWith('student')?{studentId:key}:{})});teacherDraft(r);return;
 }
 if(action==='teacher-csv'){if(!teacherRequirePro())return;teacherExportCSV([['Quiz',teacherReport.title],['Học sinh','Số đúng','Lượt có điểm','Độ chính xác %','Thành tích trò chơi'],...teacherReport.players.map(p=>[p.name,p.correct,p.attempts,p.accuracy,p.gameScore]),[],['Câu hỏi','Số đúng','Lượt trả lời'],...teacherReport.questions.map(q=>[q.text,q.correct,q.attempts])],'quizzo-report');return;}
 if(action==='teacher-print'){if(teacherRequirePro())window.print();return;}
 if(action==='teacher-generate'){
  modal(`${modalHead('Tạo quiz với AI')}<form id="teacher-form" data-kind="generate"><label for="teacher-file">Tài liệu (tối đa 2 MB, PDF tối đa 10 trang)</label><input class="field" id="teacher-file" type="file" accept=".pdf,.docx,.xlsx,.csv,.txt"><label for="teacher-source">Hoặc dán nội dung</label><textarea class="field" id="teacher-source" rows="6" maxlength="24000" placeholder="Dán đoạn bài học muốn tạo câu hỏi..."></textarea><label for="teacher-count">Số câu (1–20)</label><input class="field" id="teacher-count" type="number" min="1" max="20" value="10"><label class="teacher-consent"><input type="checkbox" id="teacher-consent" required> Tôi đồng ý gửi phần chữ trong tài liệu/nội dung đã chọn đến dịch vụ AI để tạo quiz. Tôi sẽ kiểm tra bản nháp trước khi dùng.</label><p class="sample-note">Chưa hỗ trợ PDF scan. Bạn sẽ kiểm tra và sửa bản nháp trước khi lưu.</p>${!teacherState?.ai?.enabled?teacherAISetupNotice():''}<p class="error" id="teacher-error" role="alert"></p><button class="btn" type="submit" ${teacherState?.ai?.enabled?'':'disabled'}>${teacherState?.ai?.enabled?'Tạo bản nháp':'Chờ kết nối AI'}</button></form>`);return;
 }
 if(action==='teacher-analyze'){
  if(!teacherReport)return;modalRoot.querySelector('#teacher-ai-result').innerHTML=`<p>AI chỉ nhận câu hỏi và thống kê với nhãn học sinh ẩn danh, không nhận danh sách tên, email hoặc mã học sinh.</p><label class="teacher-consent"><input type="checkbox" id="teacher-analysis-consent"> Tôi đồng ý gửi dữ liệu phân tích đã mô tả đến dịch vụ AI.</label>${teacherButton('run-analysis','Bắt đầu phân tích')}`;return;
 }
 if(action==='teacher-run-analysis'){
  if(!$('#teacher-analysis-consent')?.checked)return toast('Xác nhận trước khi gửi dữ liệu đến AI.');button.disabled=true;button.textContent='Đang phân tích…';
  try{const r=await accountApi('/api/teacher/ai/analyze',{requestId:crypto.randomUUID(),id:teacherReport.id,source:teacherReport.source,consent:true});$('#teacher-ai-result').innerHTML=teacherAIMarkup(r.result);}catch(e){$('#teacher-ai-result').innerHTML=`<p class="error">${esc(e.message)}</p>${teacherButton('analyze','Thử lại')}`;}return;
 }
 if(action==='teacher-buy'){const order=await accountApi('/api/teacher/orders',{period:key});await loadTeacher();teacherOrder(order);return;}
 if(action==='teacher-order'){teacherOrder(teacherState.orders.find(o=>o.id===key));return;}
 if(action==='teacher-admin-load'){
  const orders=await accountApi('/api/teacher/admin/orders');$('#teacher-admin-orders').innerHTML=orders.map(o=>`<article class="teacher-card"><h3>${esc(o.reference)}</h3><p>${o.amount.toLocaleString('vi-VN')}đ · ${o.period==='year'?'1 năm':'1 tháng'} · ${teacherDate(o.created_at)}</p><p>Tài khoản: ${esc(o.owner_id)} · ${esc(o.status)}</p>${o.status==='pending'?teacherButton('review-order','Đối chiếu giao dịch',o.id):''}</article>`).join('')||'<p>Chưa có đơn.</p>';return;
 }
 if(action==='teacher-review-order'){
  modal(`${modalHead('Đối chiếu chuyển khoản')}<form id="teacher-form" data-kind="review" data-id="${esc(key)}"><label for="teacher-transfer">Mã giao dịch ngân hàng thực tế</label><input class="field" id="teacher-transfer" minlength="6" maxlength="100" required><label class="teacher-consent"><input type="checkbox" id="teacher-confirm-bank" required> Tôi đã đối chiếu số tiền và mã đơn trong tài khoản nhận tiền.</label><select class="field" id="teacher-review-status" aria-label="Quyết định duyệt"><option value="approved">Duyệt và kích hoạt Pro</option><option value="rejected">Không duyệt</option></select><p class="error" id="teacher-error" role="alert"></p><button class="btn" type="submit">Lưu kết quả đối chiếu</button></form>`);return;
 }
 if(action==='teacher-new-folder'){if(!teacherRequirePro())return;modal(`${modalHead('Tạo thư mục')}<form id="teacher-form" data-kind="folder"><label for="teacher-name">Tên thư mục</label><input class="field" id="teacher-name" required maxlength="60" placeholder="Toán · 10A1 · Chương 2"><p class="error" id="teacher-error"></p><button class="btn" type="submit">Tạo thư mục</button></form>`);return;}
 if(action==='teacher-folder'){
  const f=teacherState.workspace.folders.find(f=>f.id===key);modal(`${modalHead(esc(f.name))}<form id="teacher-form" data-kind="folder-update" data-id="${f.id}">${custom.filter(q=>!q.deletedAt).map(q=>`<label class="teacher-consent"><input type="checkbox" name="teacher-folder-quiz" value="${q.id}" ${f.quizIds.includes(q.id)?'checked':''}> ${esc(q.title)}</label>`).join('')}${teacherPro()?'<button class="btn" type="submit">Lưu quiz trong thư mục</button>':''}<p class="error" id="teacher-error"></p></form>`);return;
 }
 if(action==='teacher-new-shared'){if(!teacherRequirePro())return;modal(`${modalHead('Tạo thư viện chung')}<form id="teacher-form" data-kind="shared-create"><label for="teacher-name">Tên thư viện</label><input class="field" id="teacher-name" required maxlength="80"><p class="error" id="teacher-error"></p><button class="btn" type="submit">Tạo thư viện</button></form>`);return;}
 if(action==='teacher-shared'){const c=await accountApi('/api/teacher/collections/'+key);teacherSharedDialog(c);return;}
 if(action==='teacher-shared-copy'){const item=teacherCollection.items.find(i=>i.id===key);teacherDraft(item.quiz);return;}
 if(action==='teacher-shared-edit'){
  const item=teacherCollection.items.find(i=>i.id===key),target={id:teacherCollection.id,itemId:item.id,version:teacherCollection.version};teacherDraft(item.quiz);draft.sharedTarget=target;backupDraft();return;
 }
}
function teacherVietQR({bankBin,account,amount,reference}){
 if(!/^\d{6}$/.test(bankBin)||!/^\d{6,19}$/.test(account)||!Number.isSafeInteger(amount)||amount<=0||String(amount).length>13||typeof reference!=='string'||!/^[A-Za-z0-9 ]{1,25}$/.test(reference)||!reference.trim())throw new Error('Thông tin chuyển khoản không hợp lệ.');
 const field=(id,value)=>id+String(value.length).padStart(2,'0')+value;
 const recipient=field('00',bankBin)+field('01',account);
 const napas=field('00','A000000727')+field('01',recipient)+field('02','QRIBFTTA');
 const payload=field('00','01')+field('01','12')+field('38',napas)+field('53','704')+field('54',String(amount))+field('58','VN')+field('62',field('08',reference))+'6304';
 let crc=0xffff;
 for(let i=0;i<payload.length;i++){crc^=payload.charCodeAt(i)<<8;for(let bit=0;bit<8;bit++)crc=crc&0x8000?(crc<<1)^0x1021:crc<<1;crc&=0xffff;}
 return payload+crc.toString(16).toUpperCase().padStart(4,'0');
}
function teacherPaymentQR(o,b){
 if(o.status!=='pending')return `<aside class="bank-qr bank-qr-inactive"><h3>${o.status==='approved'?'Đơn đã được duyệt':'Đơn không được duyệt'}</h3><p>Mã chuyển khoản chỉ hiển thị cho đơn đang chờ đối chiếu.</p></aside>`;
 try{
  // Vietcombank's NAPAS BIN is 970436. Generate locally; never send orders to a QR image service.
  const bankBin=b.bank==='Vietcombank'?'970436':'';
  const code=qrcode(0,'M');code.addData(teacherVietQR({bankBin,account:b.account,amount:o.amount,reference:o.reference}));code.make();
  return `<aside class="bank-qr"><span class="bank-qr-label">QUÉT ĐỂ CHUYỂN KHOẢN</span><div class="bank-qr-image" role="img" aria-label="Mã QR chuyển khoản cho đơn ${esc(o.reference)}">${code.createSvgTag({cellSize:5,margin:20,scalable:true})}</div><strong>${o.amount.toLocaleString('vi-VN')}đ</strong><p>Mở ứng dụng ngân hàng để quét.<br>Số tiền và nội dung đã điền sẵn.</p></aside>`;
 }catch{return '<aside class="bank-qr bank-qr-inactive"><h3>Chưa hiển thị được QR</h3><p>Bạn có thể chuyển khoản bằng thông tin bên cạnh.</p></aside>';}
}
function teacherOrder(o){
 if(!o)return;const b=teacherState.bank,status={pending:'Chờ đối chiếu',approved:'Đã duyệt',rejected:'Không duyệt'}[o.status]||o.status;
 modal(`${modalHead('Chuyển khoản nâng cấp Pro')}<p>Đơn: <strong>${esc(o.reference)}</strong> · ${esc(status)}</p><div class="bank-payment-layout"><div class="bank-details"><dl class="bank-info"><div><dt>Ngân hàng</dt><dd>${esc(b.bank)}</dd></div><div><dt>Số tài khoản</dt><dd>${esc(b.account)}</dd></div><div><dt>Chủ tài khoản</dt><dd>${esc(b.holder)}</dd></div><div><dt>Số tiền</dt><dd class="bank-amount">${o.amount.toLocaleString('vi-VN')}đ</dd></div><div><dt>Nội dung chuyển khoản</dt><dd>${esc(o.reference)}</dd></div></dl></div>${teacherPaymentQR(o,b)}</div><p class="bank-payment-note">Chuyển khoản đúng nội dung để đối chiếu. Pro chỉ mở sau khi quản trị viên kiểm tra giao dịch. Bạn có thể xem lại đơn ở Free / Pro.</p>`,true);
}
function teacherSharedDialog(c){teacherCollection=c;const own=c.owner_id===currentUser.id,edit=own||c.members.some(m=>m.email===currentUser.email.toLowerCase()&&m.role==='edit');modal(`${modalHead(esc(c.title))}<p>${own?'Bạn quản lý thư viện này.':edit?'Bạn có quyền chỉnh sửa.':'Bạn có quyền xem.'} · v${c.version}</p>${c.items.map(i=>`<section class="teacher-card"><h3>${esc(i.quiz.title)}</h3><p>${i.quiz.questions.length} câu · ${esc(i.updatedBy)}</p>${teacherButton('shared-copy','Mở bản sao cá nhân',i.id)}${edit?teacherButton('shared-edit','Chỉnh sửa bản chung',i.id):''}</section>`).join('')||'<p>Thư viện chưa có quiz.</p>'}${edit&&teacherPro()?`<form id="teacher-form" data-kind="publish-shared"><label for="teacher-quiz">Đưa quiz sẵn sàng vào thư viện</label><select class="field" id="teacher-quiz">${custom.filter(q=>q.status==='ready'&&!q.deletedAt).map(q=>`<option value="${q.id}">${esc(q.title)}</option>`).join('')}</select><button class="btn" type="submit">Chia sẻ bản sao quiz</button><p class="error" id="teacher-error"></p></form>`:''}${own&&teacherPro()?`<form id="teacher-form" data-kind="members"><label for="teacher-members">Đồng nghiệp — mỗi dòng email,view hoặc email,edit</label><textarea class="field" id="teacher-members" rows="4">${esc(c.members.map(m=>m.email+','+m.role).join('\n'))}</textarea><button class="btn secondary" type="submit">Lưu quyền chia sẻ</button><p class="error" id="teacher-error"></p></form>`:''}`);}
async function submitTeacherForm(form){
 if(teacherBusy)return;teacherBusy=true;const button=form.querySelector('button[type="submit"]');if(button)button.disabled=true;
 const kind=form.dataset.kind,v=id=>form.querySelector('#'+id)?.value;
 try{
  if(kind==='generate'&&!teacherState?.ai?.enabled)throw new Error('Chủ dự án cần hoàn tất kết nối AI trước khi tạo bản nháp.');
  if(kind==='new-class'||kind==='class'||kind==='folder'||kind==='folder-update'){
   let body={version:teacherState.version,operation:kind==='new-class'?'create-class':kind==='class'?'update-class':kind,id:form.dataset.id,name:v(kind==='class'?'teacher-class-name':'teacher-name')};
   if(kind==='class'){const c=teacherState.workspace.classes.find(c=>c.id===form.dataset.id);body.students=v('teacher-students').split('\n').map(t=>t.trim()).filter(Boolean).map(name=>({name,id:c.students.find(s=>s.name===name)?.id}));}
   if(kind==='folder-update')body.quizIds=[...form.querySelectorAll('[name="teacher-folder-quiz"]:checked')].map(e=>e.value);
   await accountApi('/api/teacher/workspace',body);
  }else if(kind==='review-assignment'){
    await accountApi('/api/teacher/assignments',{id:form.dataset.requestId||=crypto.randomUUID(),sourceAssignmentId:teacherReport.id,classId:teacherReport.classId,questionIndices:form.dataset.indices.split(',').map(Number),title:v('teacher-title'),deadline:new Date(v('teacher-deadline')).toISOString()});
  }else if(kind==='assignment')await accountApi('/api/teacher/assignments',{id:form.dataset.requestId||=crypto.randomUUID(),title:v('teacher-title'),quizId:v('teacher-quiz'),studyTopic:v('assignment-topic'),...(form.querySelector('#teacher-class').selectedOptions.length>1?{classIds:Array.from(form.querySelector('#teacher-class').selectedOptions,o=>o.value)}:{classId:v('teacher-class')}),deadline:new Date(v('teacher-deadline')).toISOString()});
  else if(kind==='review'){if(v('teacher-review-status')==='approved'&&!form.querySelector('#teacher-confirm-bank').checked)throw new Error('Cần xác nhận đã đối chiếu giao dịch.');await accountApi('/api/teacher/admin/orders',{id:form.dataset.id,status:v('teacher-review-status'),transferReference:v('teacher-transfer')});}
  else if(kind==='generate'){
   const file=form.querySelector('#teacher-file').files[0];let data;
   if(file){if(file.size>2*1024*1024)throw new Error('Tệp tối đa 2 MB.');const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));data={name:file.name,base64:btoa(binary)};}
   if(button)button.textContent='Đang tạo bản nháp…';
   const r=await accountApi('/api/teacher/ai/generate',{requestId:crypto.randomUUID(),file:data,text:v('teacher-source'),count:Number(v('teacher-count')),consent:form.querySelector('#teacher-consent').checked});teacherDraft(r.result);return;
  }else if(kind==='shared-create')await accountApi('/api/teacher/collections',{operation:'create',title:v('teacher-name')});
  else if(kind==='publish-shared'||kind==='members'){
   const c=teacherCollection,body={id:c.id,version:c.version,operation:kind==='members'?'members':'publish'};
   if(kind==='members')body.members=v('teacher-members').split('\n').map(t=>t.trim()).filter(Boolean).map(t=>{const [email,role]=t.split(',');return {email:email?.trim(),role:role?.trim()};});else body.quizId=v('teacher-quiz');
   teacherSharedDialog(await accountApi('/api/teacher/collections',body));return;
  }
  closeModal();await loadTeacher();toast('Đã lưu.');
 }catch(e){const error=form.querySelector('#teacher-error');if(error)error.textContent=e.message;else toast(e.message);}
 finally{teacherBusy=false;if(button?.isConnected){button.disabled=kind==='generate'&&!teacherState?.ai?.enabled;if(kind==='generate')button.textContent=teacherState?.ai?.enabled?'Tạo bản nháp':'Chờ kết nối AI';}}
}
document.addEventListener('submit',event=>{if(event.target.id==='teacher-form'){event.preventDefault();submitTeacherForm(event.target);}});

async function openHomework(assignmentId){
 const info=await accountApi('/api/homework/'+assignmentId);homeworkState={id:assignmentId,active:true,info,answers:[]};
 app.innerHTML=`<div class="game-shell">${gameHeader('Bài tập về nhà')}<main class="game-main"><h1>${esc(info.title)}</h1><p>${info.total} câu · Hạn ${teacherDate(info.deadline)} · Mỗi học sinh nộp một lần</p>${info.closed?'<p>Bài đã đóng hoặc hết hạn.</p>':`<form id="homework-form"><label for="homework-code">Mã học sinh do giáo viên cấp</label><input class="field" id="homework-code" required maxlength="20" autocomplete="off"><button class="btn" type="submit">Mở bài tập</button><p class="error" id="homework-error" role="alert"></p></form>`}</main></div>`;
}
function showHomeworkQuestion(){
 const h=homeworkState,q=h.questions[game.index];prepareAnswerDraft('homework:'+h.id+':'+game.index);
 app.innerHTML=`<div class="game-shell">${gameHeader('Bài tập · '+h.student)}<main class="game-main"><p>Câu ${game.index+1}/${h.questions.length} · Bài chỉ được nộp sau khi hoàn tất</p><h1>${esc(q.text)}</h1>${q.image&&q.type!=='pin'?`<img class="question-image" src="${esc(q.image)}" alt="Ảnh câu hỏi">`:''}${game.index===h.questions.length-1 && currentUser?'<label><input type="checkbox" id="homework-study"> Lưu kết quả vào tiến độ cá nhân bằng tài khoản đã liên kết với lớp.</label>':''}${questionControls(q)}<p>${questionInstruction(q)}</p><p class="error" id="homework-error" role="alert"></p></main></div>`;
}
function showHomeworkResult(result){homeworkState.active=false;game=null;app.innerHTML=`<div class="game-shell">${gameHeader('Đã nộp bài')}<main class="result"><h1>Bài làm đã được lưu!</h1><p>${result.correct}/${result.total} câu đúng · ${result.accuracy??'—'}% · ${result.score} điểm kiến thức</p><div class="review">${result.review.map(r=>`<div class="review-line">${r.graded?(r.correct?'<span class="review-mark correct">Đúng</span>':'<span class="review-mark review">Ôn</span>'):'<span class="review-mark neutral">Hoạt động</span>'} ${r.index+1}. ${esc(r.text)}<br><small>${esc(r.correctLabel)}</small></div>`).join('')}</div></main></div>`;}
async function homeworkAnswer(index=null){
 const h=homeworkState;if(!h?.active||h.busy)return;const q=h.questions[game.index],type=QuizzoQuestions.typeOf(q);
 const value=index!==null?{choice:index}:type==='multiple'?{choices:answerDraft.choices}:type==='puzzle'?{order:answerDraft.order}:type==='slider'?{value:Number($('#numeric-answer').value)}:type==='pin'?{x:answerDraft.x,y:answerDraft.y}:type==='slide'?{ack:true}:{textAnswer:$('#typed-answer').value};
 try{h.answers[game.index]=QuizzoQuestions.submission(q,value);if(game.index<h.questions.length-1){game.index++;showHomeworkQuestion();return;}
  h.busy=true;document.querySelectorAll('#answer-controls button').forEach(b=>b.disabled=true);const r=await accountApi('/api/homework/'+h.id+'/submit',{code:h.code,answers:h.answers,trackStudy:!!$('#homework-study')?.checked});showHomeworkResult(r.result);
 }catch(e){if($('#homework-error'))$('#homework-error').textContent=e.message;document.querySelectorAll('#answer-controls button').forEach(b=>b.disabled=false);}finally{h.busy=false;}
}
document.addEventListener('submit',async event=>{
 if(event.target.id!=='homework-form')return;event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;
 try{const h=homeworkState;h.code=$('#homework-code').value;const r=await accountApi('/api/homework/'+h.id+'/open',{code:h.code});if(r.submitted){showHomeworkResult(r.result);return;}Object.assign(h,r);game={quiz:{questions:r.questions},index:0,selected:null};showHomeworkQuestion();}
 catch(e){if($('#homework-error'))$('#homework-error').textContent=e.message;button.disabled=false;}
});

document.addEventListener('change',event=>{if(event.target.id==='teacher-review-status'){const approve=event.target.value==='approved';const form=event.target.closest('form');form.querySelector('#teacher-transfer').required=approve;form.querySelector('#teacher-confirm-bank').required=approve;}});
async function showGroupReport(id){
 const reports=await accountApi('/api/teacher/group-report',{id});
 const header=reports.map(r=>'<th scope="col">'+esc(teacherState.workspace.classes.find(c=>c.id===r.classId)?.name||'Lớp đã lưu trữ')+' '+teacherButton('review-pick','Giao ôn',r.assignmentId)+'</th>').join('');
 const rows=reports[0].questions.map((q,i)=>{
  const cells=reports.map(r=>{
   const result=r.questions[i];
   const value=!result.graded?'Không chấm điểm':result.attempts?Math.round(100*result.correct/result.attempts)+'% ('+result.correct+'/'+result.attempts+')':'Chưa trả lời';
   return '<td>'+value+'</td>';
  }).join('');
  return '<tr><th scope="row">'+esc(q.text)+'</th>'+cells+'</tr>';
 }).join('');
 modal(modalHead('So sánh kết quả giữa các lớp')+'<h3>'+esc(reports[0].title)+'</h3><div class="teacher-table-wrap"><table class="teacher-table"><thead><tr><th>Câu hỏi</th>'+header+'</tr></thead><tbody>'+rows+'</tbody></table></div>',true);
}
let studioCollection=null;
function studioButton(action,label,id=''){
 return '<button type="button" class="btn secondary" data-action="teacher-'+action+'" data-id="'+esc(id)+'">'+label+'</button>';
}
function studioBankItems(filter){
 const query=filter.trim().toLocaleLowerCase('vi');
 return studioCollection.items.filter(item=>item.bankTags&&(item.bankTags+' '+item.quiz.questions[0].text).toLocaleLowerCase('vi').includes(query)).map(item=>'<article><strong>'+esc(item.quiz.questions[0].text)+'</strong><p>'+esc(item.bankTags)+'</p>'+studioButton('bank-add','Chèn sau câu hiện tại',item.id)+'</article>').join('')||'<p>Chưa có câu phù hợp.</p>';
}
async function studioTool(action,button){
 const panel=$('#studio-tools'),editing=draft,owner=currentUser.id;
 if(!panel||!editing||button.disabled)return;
 const current=()=>panel.isConnected&&draft===editing&&currentUser?.id===owner;
 collectDraft();backupDraft();button.disabled=true;
 try{
  if(teacherOwner!==owner||!teacherState)await loadTeacher();
  if(!current())return;
  if(!teacherPro()){panel.textContent='Công cụ này thuộc Teacher Pro.';return;}
  if(action==='teacher-bank'){
   const libs=await accountApi('/api/teacher/collections');
   if(current())panel.innerHTML='<h3>Chọn thư viện của tổ</h3>'+ (libs.map(c=>studioButton('bank-open',esc(c.title),c.id)).join('')||'<p>Tạo thư viện trong Không gian giáo viên → Thư viện chung, rồi mời đồng nghiệp.</p>');
  }else if(action==='teacher-bank-open'){
   const c=await accountApi('/api/teacher/collections/'+encodeURIComponent(button.dataset.id));if(!current())return;studioCollection=c;
   const edit=c.owner_id===owner||c.members.some(m=>m.email===currentUser.email.toLowerCase()&&m.role==='edit');
   panel.innerHTML='<h3>'+esc(c.title)+'</h3>'+(edit?'<label>Môn · khối · chương<input class="field" id="bank-tags" maxlength="120" placeholder="Toán · 10 · Hàm số"></label>'+studioButton('bank-save','Lưu câu hiện tại vào ngân hàng'):'')+'<label>Tìm theo nhãn hoặc nội dung<input class="field" id="bank-search"></label><div id="bank-items">'+studioBankItems('')+'</div>';
   $('#bank-search').oninput=e=>{$('#bank-items').innerHTML=studioBankItems(e.target.value);};
  }else if(action==='teacher-bank-save'){
   const tags=$('#bank-tags').value.trim();if(!tags)throw Error('Nhập môn, khối hoặc chương.');
   const question=QuizzoQuestions.normalizeQuestion(draft.questions[draftIndex]);
   const c=await accountApi('/api/teacher/collections',{id:studioCollection.id,version:studioCollection.version,operation:'publish',bankTags:tags,quiz:{title:question.text.slice(0,80),questions:[question]}});
   if(current()){studioCollection=c;$('#bank-items').innerHTML=studioBankItems($('#bank-search').value);toast('Đã lưu câu cho tổ bộ môn.');}
  }else if(action==='teacher-bank-add'){
   if(draft.questions.length>=30)throw Error('Quiz đã đủ 30 câu.');
   const item=studioCollection.items.find(i=>i.id===button.dataset.id);
   draft.questions.splice(++draftIndex,0,structuredClone(item.quiz.questions[0]));backupDraft();renderEditor();
  }else if(action==='teacher-pdf'){
   panel.innerHTML='<label>Chọn PDF tối đa 2 MB, 30 trang<input class="field" type="file" accept="application/pdf" id="lecture-file"></label><p>Người có đường dẫn có thể mở toàn bộ PDF. Mỗi trang sẽ thành một slide trong quiz.</p>'+studioButton('pdf-add','Nhập các trang');
  }else if(action==='teacher-pdf-add'){
   const file=$('#lecture-file').files[0];if(!file||file.size>2097152)throw Error('Chọn PDF tối đa 2 MB.');
   const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
   for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   const {pages}=await accountApi('/api/teacher/pdf-import',{base64:btoa(binary)});
   if(!current())return;
   const blank=draft.questions.length===1&&!draft.questions[0].text&&!draft.questions[0].answers.some(Boolean);
   if(pages+draft.questions.length-(blank?1:0)>30)throw Error('Tổng số trang và câu hỏi vượt 30. Chọn một PDF ngắn hơn.');
   const target=await accountApi('/api/teacher/pdf-upload',{});
   if(!current())return;
   const sent=await fetch(target.upload,{method:'PUT',headers:{'Content-Type':'application/pdf'},body:file});
   if(!sent.ok)throw Error('Tải PDF chưa thành công.');
   if(!current())return;
   const slides=Array.from({length:pages},(_,i)=>({...emptyQuestion('slide'),text:file.name.replace(/\.pdf$/i,'').slice(0,160)+' · Trang '+(i+1),pdfPage:target.document+'#page='+(i+1)}));
   const start=blank?0:draftIndex+1;draft.questions.splice(start,blank?1:0,...slides);draftIndex=start;backupDraft();renderEditor();toast('Đã nhập '+pages+' trang. Chọn một trang rồi bấm Thêm câu hỏi để chèn sau trang đó.');
  }
 }catch(error){toast(error.message);}finally{button.disabled=false;}
}
