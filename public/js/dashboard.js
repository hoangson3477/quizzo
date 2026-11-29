function card(quiz) {
  const own = custom.some(item => item.id === quiz.id);
  return `<article class="quiz-card" tabindex="0" role="button" aria-label="Chơi ${esc(quiz.title)}" data-action="detail" data-id="${esc(quiz.id)}">
    <div class="cover ${esc(quiz.theme)}"><span class="art">${esc(quiz.emoji)}</span>
      <span class="question-count">${quiz.questions.length} câu hỏi</span>
      <button class="save-btn ${saved.includes(quiz.id) ? 'saved' : ''}" data-action="save" data-id="${esc(quiz.id)}" aria-label="${saved.includes(quiz.id) ? 'Bỏ lưu' : 'Lưu bộ câu hỏi'}" aria-pressed="${saved.includes(quiz.id)}">${icon('save')}</button>
    </div>
    <div class="quiz-info"><span class="category-label">${esc(quiz.label)}</span><h3>${esc(quiz.title)}</h3>
      <div class="creator"><span>${esc(quiz.avatar)}</span>${own ? 'Bạn' : 'Quizzo Studio · Nội dung mẫu'}</div>
      <div class="card-footer"><span>${icon('users')}${own ? 'Bộ quiz cá nhân' : 'Sẵn sàng chơi cùng bạn bè'}</span></div>
      ${own ? `<div class="quiz-owner-actions"><button data-action="edit" data-id="${esc(quiz.id)}">Chỉnh sửa</button><button data-action="delete" data-id="${esc(quiz.id)}">Xóa</button></div>` : ''}
    </div>
  </article>`;
}

function sidebar() {
  const count = new Set([...custom.map(quiz => quiz.id), ...saved]).size;
  const name = currentUser?.displayName || 'Người chơi';
  return `<aside class="sidebar">${brand()}<div class="side-label">Bàn chơi</div>
    <nav class="side-nav" aria-label="Điều hướng chính">
      <div class="uv-tab-group uv-tab-group--vertical" data-group="sidebar-nav">
        <input type="radio" name="uv-sidebar-nav" id="uv-nav-home" class="uv-tab" value="home" ${page === 'home' ? 'checked' : ''} data-action="nav" data-id="home" />
        <label class="uv-tab-label" for="uv-nav-home">${icon('home')}Sảnh chơi</label>
        <input type="radio" name="uv-sidebar-nav" id="uv-nav-discover" class="uv-tab" value="discover" ${page === 'discover' ? 'checked' : ''} data-action="nav" data-id="discover" />
        <label class="uv-tab-label" for="uv-nav-discover">${icon('compass')}Kho quiz</label>
        <input type="radio" name="uv-sidebar-nav" id="uv-nav-library" class="uv-tab" value="library" ${page === 'library' ? 'checked' : ''} data-action="nav" data-id="library" />
        <label class="uv-tab-label" for="uv-nav-library">${icon('book')}<span class="library-nav-name">${quizzoVi.myQuizzes}</span>${count ? `<span class="count">${count}</span>` : ''}</label>
        <input type="radio" name="uv-sidebar-nav" id="uv-nav-reports" class="uv-tab" value="reports" ${page === 'reports' ? 'checked' : ''} data-action="nav" data-id="reports" />
        <label class="uv-tab-label" for="uv-nav-reports">${icon('chart')}Sổ điểm</label>
        <input type="radio" name="uv-sidebar-nav" id="uv-nav-teacher" class="uv-tab" value="teacher-open" ${page === 'teacher' ? 'checked' : ''} data-action="teacher-open" />
        <label class="uv-tab-label" for="uv-nav-teacher">${icon('users')}Bàn giáo viên</label>
        ${currentUser && authProvider === 'supabase' ? [
          ['documents', 'book', 'Tài liệu'], ['study', 'chart', 'Tiến độ học tập']
        ].map(([id,symbol,label]) => `<input type="radio" name="uv-sidebar-nav" id="uv-nav-${id}" class="uv-tab" value="${id}" ${page === id ? 'checked' : ''} data-action="nav" data-id="${id}" />
          <label class="uv-tab-label" for="uv-nav-${id}">${icon(symbol)}${label}</label>`).join('') : ''}
        <div class="uv-tab-indicator"></div>
      </div>
    </nav>
    <div class="sidebar-bottom"><div class="upgrade"><h4>Ý tưởng hay, quiz chất</h4><p>Biến kiến thức của bạn thành<br>cuộc vui cho tất cả mọi người.</p><button data-action="create">Tạo quiz của bạn ${icon('arrow')}</button></div>
      <button class="nav-item" data-action="help">${icon('help')}Hướng dẫn</button>
      <div class="profile" role="button" tabindex="0" data-action="account"><span class="avatar">${esc(name.trim().charAt(0).toUpperCase() || 'N')}</span><div><strong>${esc(name)}</strong><small>${currentUser ? (authProvider==='supabase'?'':'@')+esc(currentUser.username) : 'Đăng nhập để lưu quiz'}</small></div></div>
    </div>
  </aside>`;
}

function hero() {
  return `<div class="hero-row"><section class="hero"><div class="hero-copy"><div class="tag">Đêm chơi Quizzo</div>
    <h2>Một bàn chơi.<br><span>Cả lớp cùng hào hứng.</span></h2>
    <p>Mở phòng trên máy tính, tham gia bằng điện thoại. Sẵn sàng cho một thử thách cùng nhau?</p>
    <button class="btn" data-action="random">Khám phá ngay ${icon('arrow')}</button></div>
    <div class="table-preview" aria-hidden="true" data-speed="clamp(0.86)"><div class="table-head"><span>Bàn 04</span><span>Vòng 3 / 5</span></div>
      <div class="board-track">
        <span class="board-space is-start">1</span><span class="board-space">2</span><span class="board-space is-teal">3</span>
        <span class="board-space is-brick">4</span><span class="board-space is-mustard">5</span><span class="board-space">6</span>
        <span class="board-token">4</span>
      </div>
      <div class="table-card-stack" data-lag="0.35"><div class="table-card back"></div>
        <div class="table-card">
          <div class="table-card-top"><span>Câu 3 / 5</span><span>◆</span></div>
          <p>Hành tinh nào được gọi là “hành tinh đỏ”?</p>
          <div class="table-card-options"><span class="is-picked">Sao Hỏa</span><span>Sao Kim</span></div>
        </div>
      </div>
      <div class="score-strip">
        <div class="score-chip"><i class="token"></i><span>Đội Xanh<strong>2.400</strong></span></div>
        <div class="score-chip"><i class="token"></i><span>Đội Đỏ<strong>1.850</strong></span></div>
        <div class="score-chip"><i class="token"></i><span>Bàn 04<strong>—</strong></span></div>
      </div>
    </div>
    </section><section class="join-card" data-lag="0.18"><div class="join-card-top"><span class="join-icon">${icon('users')}</span><span class="seat-label">Bàn trống</span></div>
    <h3>Ngồi vào bàn</h3>
    <p>Nhập mã PIN để bước vào cuộc chơi cùng mọi người.</p>
    <form class="pin-row" id="pin-form"><input id="home-pin" aria-label="Mã PIN phòng" placeholder="000 000" maxlength="6" inputmode="numeric" pattern="[0-9]{6}" required></form>
    <button class="btn" data-action="join-pin">Vào bàn ${icon('arrow')}</button>
    <span class="join-note">Mã PIN gồm 6 chữ số</span>
  </section></div>`;
}

function recentActivity() {
  const last = history[0];
  return `<div class="bottom-row"><section><div class="section-heading"><div class="section-title"><span class="kicker">Hoạt động</span><h2>Tiếp tục cuộc vui</h2></div><button class="text-link" data-action="nav" data-id="reports">Lịch sử ${icon('arrow')}</button></div>
    <div class="activity-card"><div class="activity"><span class="activity-icon">${getQuiz(last?.id)?.emoji || icon('bolt')}</span>
      <div>${last ? `<strong>${esc(last.title)}</strong><p>${last.correct}/${last.total} câu đúng · ${last.score.toLocaleString('vi-VN')} ${last.mode==='arcade'?hostingModes[last.gameMode]?.unit||'điểm':'điểm'}</p>` : '<div class="empty-activity">Hành trình mới đang chờ bạn.<br>Chọn một bộ quiz để bắt đầu.</div>'}</div>
      ${last && getQuiz(last.id) ? `<button class="btn secondary" data-action="play" data-id="${esc(last.id)}">Chơi lại ${icon('arrow')}</button>` : '<button class="btn secondary" data-action="random">Chơi thử</button>'}
    </div></div></section>
    <section><div class="section-heading"><div class="section-title"><span class="kicker">Gợi ý</span><h2>Một chút cảm hứng</h2></div></div><div class="tip-card"><span class="bulb">${icon('bolt')}</span><div><h4>Càng tò mò, càng khám phá</h4><p>Mỗi câu trả lời sai là một điều mới được học.<br>Cứ chơi hết mình, kiến thức sẽ theo bạn.</p></div></div></section>
  </div>`;
}

function render() {
  clearInterval(timer);
  rememberUvIndicators(); // the tab indicators are rebuilt below; remember where they are so they can slide
  const library = page === 'library', reports = page === 'reports', documents = page === 'documents';
  const title = documents?'Tài liệu':page==='study'?'Tiến độ học tập':page==='teacher'?'Bàn giáo viên':library ? quizzoVi.myQuizzes : reports ? 'Sổ điểm' : page === 'discover' ? 'Kho quiz' : 'Sảnh chơi';
  const sidebarRoot = $('#sidebar-root');
  if (sidebarRoot) sidebarRoot.innerHTML = sidebar();
  app.innerHTML = `<div class="app-shell"><main class="main">
    <header class="topbar"><div class="breadcrumb">Sảnh chơi <span>›</span><strong>${title}</strong></div>
      <div class="mobile-brand">${brand()}</div><div class="top-actions"><button class="btn secondary" data-action="join">${icon('users')}Tham gia trò chơi</button><button class="btn" data-action="create">${icon('plus')}Tạo quiz</button><button class="icon-btn" data-action="notifications" aria-label="Thông báo">${icon('bell')}<i class="notification-dot"></i></button></div>
    </header>
    <div class="content"><div class="welcome"><div>
      <h1>${documents?'Tài liệu học tập':page==='study'?'Tiến độ học tập':page==='teacher' ? 'Không gian giáo viên' : library ? quizzoVi.myQuizzes : reports ? 'Sổ điểm của bạn' : 'Bàn chơi đã sẵn sàng'}</h1>
      <p>${documents?'Quản lý tài liệu và sổ học tập.':page==='study'?'Xem kết quả và chọn nội dung ôn tập.':page==='teacher' ? 'Quản lý lớp, giao bài và theo dõi tiến bộ của học sinh.' : library ? 'Những bộ quiz bạn đã tạo và lưu.' : reports ? 'Nhìn lại hành trình khám phá kiến thức của bạn.' : 'Một chút tò mò, một chút thử thách, thật nhiều niềm vui.'}</p></div>
      <span class="date">${icon('calendar')}${new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'long' }).format(new Date())}</span></div>
      ${page==='study'?studyPage():page==='teacher'?teacherPage():documents ? documentsPage() : reports ? renderReports() : library ? libraryPage() : `
        ${library ? '' : hero()}
        <div class="section-heading"><div class="section-title"><span class="kicker">${library ? 'Thư viện của bạn' : 'Bộ sưu tập'}</span><h2>${library ? 'Bộ sưu tập của bạn' : 'Khám phá điều thú vị'} <small>${library ? new Set([...custom.map(q => q.id), ...saved]).size : quizzes.length} bộ quiz</small></h2></div>
          <button class="text-link" data-action="${library ? 'create' : 'view-all'}">${library ? 'Tạo bộ quiz mới' : 'Xem tất cả'} ${icon('arrow')}</button></div>
        <div class="discover-tools"><div class="uv-tab-group" data-group="category-filter">
${['Tất cả', 'Khoa học', 'Văn hóa', 'Công nghệ', 'Toán học'].map(value => `<input type="radio" name="uv-category" id="uv-cat-${value.toLowerCase().replace(/\s+/g,'-')}" class="uv-tab" value="${value}" ${category === value ? 'checked' : ''} data-action="category" data-id="${value}" /><label class="uv-tab-label" for="uv-cat-${value.toLowerCase().replace(/\s+/g,'-')}">${value}</label>`).join('')}
<div class="uv-tab-indicator"></div>
</div>
          <label class="search">${icon('search')}<input id="search-input" placeholder="Tìm quiz bạn yêu thích…" aria-label="Tìm bộ câu hỏi" value="${esc(search)}"></label></div>
        <div class="quiz-grid" id="quiz-grid"></div>${library ? '<p class="sample-note">Bộ quiz tự tạo và yêu thích được lưu trên trình duyệt này.</p>' : recentActivity()}
      `}
      <footer class="footer"><span>© 2026 Quizzo · Made for curious minds</span><span><a href="#" data-action="about">Về Quizzo</a><a href="#" data-action="privacy">Quyền riêng tư</a><span>Tiếng Việt</span></span></footer>
    </div></main></div>`;
  if (!reports && !library && !documents && page!=='teacher' && page!=='study') renderCards();
  initUvTabGroups();
  window.quizzoScroll?.sync({ reveal: true }); // dựng lại hiệu ứng cuộn + refresh ScrollTrigger sau khi DOM đổi
}

function renderCards() {
  let items = all().filter(quiz => page !== 'library' || custom.some(item => item.id === quiz.id) || saved.includes(quiz.id));
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLocaleLowerCase('vi');
  items = items.filter(quiz => (category === 'Tất cả' || quiz.category === category) && normalize(quiz.title).includes(normalize(search)));
  if (page === 'home' && category === 'Tất cả' && !search) items = items.slice(0, 4);
  $('#quiz-grid').innerHTML = items.length ? items.map(card).join('') : '<div class="empty">Chưa tìm thấy bộ quiz nào. Hãy thử chủ đề khác hoặc tạo bộ quiz của bạn.</div>';
  window.quizzoScroll?.refresh(); // lọc/tìm kiếm đổi chiều cao trang
}

function renderReports() {
  if (!history.length) return '<div class="empty">Báo cáo sẽ xuất hiện sau khi bạn hoàn thành một lượt chơi.<br><br><button class="btn" data-action="random">Bắt đầu thử thách</button></div>';
  return `<div class="stats"><div class="stat"><strong>${history.length}</strong><small>Lượt chơi hoàn thành</small></div><div class="stat"><strong>${Math.max(0,...history.filter(item=>item.mode!=='arcade').map(item => item.score)).toLocaleString('vi-VN')}</strong><small>Điểm cao nhất</small></div><div class="stat"><strong>${Math.round(history.reduce((sum, item) => sum + item.correct, 0) / Math.max(1,history.reduce((sum, item) => sum + item.total, 0)) * 100)}%</strong><small>Tỷ lệ trả lời đúng</small></div></div>
    <div class="review"><h3>Lịch sử chơi của bạn</h3>${history.map(item => `<div class="activity review-line"><span class="activity-icon">${getQuiz(item.id)?.emoji || icon('bolt')}</span><div><strong>${esc(item.title)}</strong><p>${new Date(item.date).toLocaleDateString('vi-VN')} · ${item.correct}/${item.total} câu đúng · ${item.score.toLocaleString('vi-VN')} ${item.mode==='arcade'?hostingModes[item.gameMode]?.unit||'điểm':'điểm'}${item.mode === 'multiplayer' ? ' · Chơi cùng nhau' : ''}</p></div>${getQuiz(item.id) ? `<button class="btn secondary" data-action="play" data-id="${esc(item.id)}">Chơi lại</button>` : ''}</div>`).join('')}</div>`;
}

function detail(id) {
  const quiz = getQuiz(id);
  if (!quiz) return;
  const own = custom.some(item => item.id === id);
  modal(`${modalHead(esc(quiz.title))}<div class="cover ${esc(quiz.theme)}"><span class="art">${esc(quiz.emoji)}</span></div>
    <p>${esc(quiz.desc)}</p><p>${quiz.questions.length} câu hỏi · Tối đa 1.000 điểm / câu</p>
    <div class="modal-actions"><button ${quiz.status === 'draft' ? 'disabled' : ''} class="btn secondary" data-action="host" data-id="${esc(id)}">${icon('users')}Tạo phòng</button><button ${quiz.status === 'draft' ? 'disabled' : ''} class="btn" data-action="play" data-id="${esc(id)}">${icon('bolt')}Chơi một mình</button></div>
    <p class="mode-note">Phòng chơi kết nối nhiều thiết bị. Người dẫn điều khiển câu hỏi, máy chủ chấm điểm và đồng bộ kết quả.</p>
    ${own ? `<div class="quiz-owner-actions"><button data-action="edit" data-id="${esc(quiz.id)}">Chỉnh sửa bộ quiz</button><button data-action="delete" data-id="${esc(quiz.id)}">Xóa bộ quiz</button></div>` : ''}`);
}
