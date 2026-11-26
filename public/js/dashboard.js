function card(quiz) {
  const own = custom.some(item => item.id === quiz.id);
  return `<article class="quiz-card" tabindex="0" role="button" aria-label="Chơi ${esc(quiz.title)}" data-action="detail" data-id="${esc(quiz.id)}">
    <div class="cover ${esc(quiz.theme)}"><span class="orb"></span><span class="art">${esc(quiz.emoji)}</span>
      <span class="question-count">${quiz.questions.length} câu hỏi</span>
      <button class="save-btn ${saved.includes(quiz.id) ? 'saved' : ''}" data-action="save" data-id="${esc(quiz.id)}" aria-label="${saved.includes(quiz.id) ? 'Bỏ lưu' : 'Lưu bộ câu hỏi'}" aria-pressed="${saved.includes(quiz.id)}">${icon('save')}</button>
    </div>
    <div class="quiz-info"><span class="category-label">${esc(quiz.label)}</span><h3>${esc(quiz.title)}</h3>
      <div class="creator"><span>${esc(quiz.avatar)}</span>${own ? 'Bạn' : 'Quizzo Studio · Nội dung mẫu'}</div>
      <div class="card-footer"><span>${icon('users')}${own ? 'Bộ quiz cá nhân' : 'Sẵn sàng chơi cùng bạn bè'}</span><span class="rating">${own ? '✨' : '⚡'}</span></div>
      ${own ? `<div class="quiz-owner-actions"><button data-action="edit" data-id="${esc(quiz.id)}">Chỉnh sửa</button><button data-action="delete" data-id="${esc(quiz.id)}">Xóa</button></div>` : ''}
    </div>
  </article>`;
}

function sidebar() {
  const count = new Set([...custom.map(quiz => quiz.id), ...saved]).size;
  return `<aside class="sidebar">${brand()}<div class="side-label">KHÔNG GIAN CỦA BẠN</div>
    ${[['home', 'home', 'Tổng quan'], ['discover', 'compass', 'Khám phá'], ['library', 'book', 'Thư viện của tôi'], ['reports', 'chart', 'Báo cáo']].map(([id, symbol, label]) => `
      <button class="nav-item ${page === id ? 'active' : ''}" data-action="nav" data-id="${id}">${icon(symbol)}${label}${id === 'library' ? `<span class="count">${count}</span>` : ''}</button>
    `).join('')}
    <button class="nav-item" data-action="teacher-open">${icon('users')}Không gian giáo viên</button>
    <div class="sidebar-bottom"><div class="upgrade"><span class="spark">✨</span><h4>Ý tưởng hay, quiz chất!</h4><p>Biến kiến thức của bạn thành<br>cuộc vui cho tất cả mọi người.</p><button data-action="create">Tạo quiz của bạn ${icon('arrow')}</button></div>
      <button class="nav-item" data-action="help">${icon('help')}Trợ giúp & hướng dẫn</button>
      <div class="profile" role="button" tabindex="0" data-action="account"><span class="avatar">🧑🏻‍🚀</span><div><strong>${esc(currentUser?.displayName || 'Nhà thám hiểm')}</strong><small>${currentUser ? (authProvider==='supabase'?'':'@')+esc(currentUser.username) : 'Đăng nhập để lưu quiz'}</small></div></div>
    </div>
  </aside>`;
}

function hero() {
  return `<div class="hero-row"><section class="hero"><div class="tag">✦ HỌC VUI HƠN, NHỚ LÂU HƠN</div>
    <h2>Kiến thức là một cuộc chơi.<br><span>Và bạn là người dẫn đầu.</span></h2>
    <p>Mở phòng trên máy tính, tham gia bằng điện thoại.<br>Sẵn sàng cho một thử thách cùng nhau chứ?</p>
    <button class="btn" data-action="random">Khám phá ngay ${icon('arrow')}</button>
    <div class="hero-art" aria-hidden="true"><span class="star s1">✦</span><div class="art-card"></div><div class="bubble one">ϟ</div><div class="bubble two">✓</div><span class="star s2">✧</span></div>
    </section><section class="join-card"><div class="join-icon">${icon('users')}</div><h3>Có hẹn cùng đồng đội?</h3>
    <p>Nhập mã PIN để bước vào<br>cuộc vui cùng mọi người.</p>
    <form class="pin-row" id="pin-form"><input id="home-pin" aria-label="Mã PIN phòng" placeholder="000 000" maxlength="6" inputmode="numeric" pattern="[0-9]{6}" required></form>
    <button class="btn" data-action="join-pin">Tham gia ngay ${icon('arrow')}</button></section></div>`;
}

function recentActivity() {
  const last = history[0];
  return `<div class="bottom-row"><section><div class="section-heading"><h2>Tiếp tục cuộc vui</h2><button class="text-link" data-action="nav" data-id="reports">Lịch sử ${icon('arrow')}</button></div>
    <div class="activity-card"><div class="activity"><span class="activity-icon">${getQuiz(last?.id)?.emoji || '🚀'}</span>
      <div>${last ? `<strong>${esc(last.title)}</strong><p>${last.correct}/${last.total} câu đúng · ${last.score.toLocaleString('vi-VN')} ${last.mode==='arcade'?hostingModes[last.gameMode]?.unit||'điểm':'điểm'}</p>` : '<div class="empty-activity">Hành trình mới đang chờ bạn.<br>Chọn một bộ quiz để bắt đầu nhé!</div>'}</div>
      ${last && getQuiz(last.id) ? `<button class="btn secondary" data-action="play" data-id="${esc(last.id)}">Chơi lại ${icon('arrow')}</button>` : '<button class="btn secondary" data-action="random">Chơi thử</button>'}
    </div></div></section>
    <section><div class="section-heading"><h2>Một chút cảm hứng ✨</h2></div><div class="tip-card"><span class="bulb">💡</span><div><h4>Càng tò mò, càng khám phá!</h4><p>Mỗi câu trả lời sai là một điều mới được học.<br>Cứ chơi hết mình, kiến thức sẽ theo bạn.</p></div></div></section>
  </div>`;
}

function render() {
  clearInterval(timer);
  const library = page === 'library', reports = page === 'reports';
  const title = page==='teacher'?'Không gian giáo viên':library ? 'Thư viện của tôi' : reports ? 'Báo cáo' : page === 'discover' ? 'Khám phá' : 'Tổng quan';
  app.innerHTML = `<div class="app-shell">${sidebar()}<main class="main">
    <header class="topbar"><div class="breadcrumb">Không gian của bạn <span>›</span><strong>${title}</strong></div>
      <div class="mobile-brand">${brand()}</div><div class="top-actions"><button class="btn secondary" data-action="join">${icon('users')}Tham gia trò chơi</button><button class="btn" data-action="create">${icon('plus')}Tạo quiz</button><button class="icon-btn" data-action="notifications" aria-label="Thông báo">${icon('bell')}<i class="notification-dot"></i></button></div>
    </header>
    <div class="content"><div class="welcome"><div><div class="eyebrow">LET’S MAKE LEARNING FUN</div>
      <h1>${library ? 'Góc sáng tạo của bạn 📚' : reports ? 'Mỗi lần chơi, một bước tiến 📈' : 'Hôm nay, mình chơi gì? 👋'}</h1>
      <p>${library ? 'Những ý tưởng của bạn và các bộ quiz đáng lưu giữ.' : reports ? 'Nhìn lại hành trình khám phá kiến thức của bạn.' : 'Một chút tò mò, một chút thử thách. Thật nhiều niềm vui.'}</p></div>
      <span class="date">${icon('calendar')}${new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'long' }).format(new Date())}</span></div>
      ${page==='teacher'?teacherPage():reports ? renderReports() : library ? libraryPage() : `
        ${library ? '' : hero()}
        <div class="section-heading"><h2>${library ? 'Bộ sưu tập của bạn' : 'Khám phá điều thú vị'} <small>${library ? new Set([...custom.map(q => q.id), ...saved]).size : quizzes.length} bộ quiz</small></h2>
          <button class="text-link" data-action="${library ? 'create' : 'view-all'}">${library ? 'Tạo bộ quiz mới' : 'Xem tất cả'} ${icon('arrow')}</button></div>
        <div class="discover-tools"><div class="chips">${['Tất cả', 'Khoa học', 'Văn hóa', 'Công nghệ', 'Toán học'].map((value, index) => `<button class="chip ${category === value ? 'active' : ''}" data-action="category" data-id="${value}"><span>${['✦', '🧪', '🌏', '💻', '🧩'][index]}</span>${value}</button>`).join('')}</div>
          <label class="search">${icon('search')}<input id="search-input" placeholder="Tìm quiz bạn yêu thích…" aria-label="Tìm bộ câu hỏi" value="${esc(search)}"></label></div>
        <div class="quiz-grid" id="quiz-grid"></div>${library ? '<p class="sample-note">Bộ quiz tự tạo và yêu thích được lưu trên trình duyệt này.</p>' : recentActivity()}
      `}
      <footer class="footer"><span>© 2026 Quizzo. Made for curious minds.</span><span><a href="#" data-action="about">Về Quizzo</a><a href="#" data-action="privacy">Quyền riêng tư</a><span>Tiếng Việt</span></span></footer>
    </div></main></div>`;
  if (!reports && !library && page!=='teacher') renderCards();
}

function renderCards() {
  let items = all().filter(quiz => page !== 'library' || custom.some(item => item.id === quiz.id) || saved.includes(quiz.id));
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLocaleLowerCase('vi');
  items = items.filter(quiz => (category === 'Tất cả' || quiz.category === category) && normalize(quiz.title).includes(normalize(search)));
  if (page === 'home' && category === 'Tất cả' && !search) items = items.slice(0, 4);
  $('#quiz-grid').innerHTML = items.length ? items.map(card).join('') : '<div class="empty">Chưa tìm thấy bộ quiz nào. Hãy thử chủ đề khác hoặc tạo bộ quiz của bạn ✨</div>';
}

function renderReports() {
  if (!history.length) return '<div class="empty">Báo cáo sẽ xuất hiện sau khi bạn hoàn thành một lượt chơi.<br><br><button class="btn" data-action="random">Bắt đầu thử thách</button></div>';
  return `<div class="stats"><div class="stat"><strong>${history.length}</strong><small>Lượt chơi hoàn thành</small></div><div class="stat"><strong>${Math.max(0,...history.filter(item=>item.mode!=='arcade').map(item => item.score)).toLocaleString('vi-VN')}</strong><small>Điểm cao nhất</small></div><div class="stat"><strong>${Math.round(history.reduce((sum, item) => sum + item.correct, 0) / Math.max(1,history.reduce((sum, item) => sum + item.total, 0)) * 100)}%</strong><small>Tỷ lệ trả lời đúng</small></div></div>
    <div class="review"><h3>Lịch sử chơi của bạn</h3>${history.map(item => `<div class="activity review-line"><span class="activity-icon">${item.mode === 'multiplayer' ? '🏆' : getQuiz(item.id)?.emoji || '🌟'}</span><div><strong>${esc(item.title)}</strong><p>${new Date(item.date).toLocaleDateString('vi-VN')} · ${item.correct}/${item.total} câu đúng · ${item.score.toLocaleString('vi-VN')} ${item.mode==='arcade'?hostingModes[item.gameMode]?.unit||'điểm':'điểm'}${item.mode === 'multiplayer' ? ' · Chơi cùng nhau' : ''}</p></div>${getQuiz(item.id) ? `<button class="btn secondary" data-action="play" data-id="${esc(item.id)}">Chơi lại</button>` : ''}</div>`).join('')}</div>`;
}

function detail(id) {
  const quiz = getQuiz(id);
  if (!quiz) return;
  const own = custom.some(item => item.id === id);
  modal(`${modalHead(esc(quiz.title))}<div class="cover ${esc(quiz.theme)}"><span class="art">${esc(quiz.emoji)}</span></div>
    <p>${esc(quiz.desc)}</p><p>${quiz.questions.length} câu hỏi · Tối đa 1.000 điểm / câu</p>
    <div class="modal-actions"><button ${quiz.status === 'draft' ? 'disabled' : ''} class="btn secondary" data-action="host" data-id="${esc(id)}">${icon('users')}Tạo phòng</button><button ${quiz.status === 'draft' ? 'disabled' : ''} class="btn" data-action="play" data-id="${esc(id)}">${icon('bolt')}Chơi một mình</button></div>
    <p class="mode-note">Phòng chơi kết nối nhiều thiết bị. Người dẫn điều khiển câu hỏi, máy chủ chấm điểm và đồng bộ kết quả.</p>
    ${own ? `<div class="quiz-owner-actions"><button data-action="edit" data-id="${esc(id)}">Chỉnh sửa bộ quiz</button><button data-action="delete" data-id="${esc(id)}">Xóa bộ quiz</button></div>` : ''}`);
}


