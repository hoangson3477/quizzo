async function handleAction(button) {
  if(draftSaving && $('#editor-form'))return;
  const action = button?.dataset?.action || button?.action;
  const id = button?.dataset?.id || button?.id;
  if(action.startsWith('study-'))return studyAction(action,id,button);
  if(action.startsWith('document-'))return handleDocumentAction(action,id);
  if(action.startsWith('teacher-'))return teacherAction(action,button);
  switch (action) {
    case 'close': if ($('#editor-form')) { collectDraft(); backupDraft(); } closeModal(); break;
    case 'home': if (room || game?.selected === null) askExit(); else await leave(); break;
    case 'exit': askExit(); break;
    case 'confirm-exit': case 'leave-closed': await leave(); break;
    case 'nav': if(id==='study')return loadStudy(); page = id; category = 'Tất cả'; search = ''; render(); if (window.quizzoSmooth) window.quizzoSmooth.scrollTo(0, false); else if (window.scrollTo) window.scrollTo(0, 0); if(id==='library') await refreshLibrary(true); if(id==='documents')await loadDocuments(); break;
    case 'detail': detail(id); break;
    case 'save':
      saved = saved.includes(id) ? saved.filter(value => value !== id) : [...saved, id];
      write('quizzo-saved', saved); render(); toast(saved.includes(id) ? 'Đã thêm vào thư viện' : 'Đã bỏ lưu bộ quiz'); break;
    case 'category':
      category = id;
      renderCards(); break;
    case 'view-all':
      page = 'discover'; category = 'Tất cả'; render();
      if (window.quizzoSmooth) window.quizzoSmooth.scrollTo('#quiz-grid', true);
      else $('#quiz-grid').scrollIntoView({ behavior: 'smooth', block: 'center' });
      break;
    case 'random': detail(quizzes[Math.floor(Math.random() * quizzes.length)]?.id); break;
    case 'play': await startGame(id); break;
    case 'answer': answer(Number(id)); break;
    case 'toggle-answer': toggleAnswerChoice(Number(id)); break;
    case 'submit-answer': await submitTypedOrMultiple(); break;
    case 'reorder-answer':reorderPuzzleAnswer(Number(id),Number(button.dataset.direction));break;
    case 'move-puzzle-item':movePuzzleEditor(Number(id),Number(button.dataset.direction));break;
    case 'select-mode':
      if(!Object.hasOwn(hostingModes,id))break;$('#hosting-mode').value=id;
      modalRoot.querySelectorAll('.mode-card').forEach(b=>{b.classList.toggle('active',b.dataset.id===id);b.setAttribute('aria-pressed',String(b.dataset.id===id));});break;
    case 'arcade-reward':await liveAction('arcade-reward',{choice:Number(id),...(liveRoom.settings.mode==='cipher'?{targetId:$('#hack-target')?.value||''}:{})});break;
    case 'next':
      if (!game || game.selected === null) break;
      game.index++;
      if (game.index < game.quiz.questions.length) showQuestion(); else finish();
      break;
    case 'sound':
      sound = !sound; button.textContent = sound ? 'Âm thanh bật' : 'Âm thanh tắt'; beep(true); break;
    case 'create': await createQuiz(); break;
    case 'edit': closeModal(); await createQuiz(id); break;
    case 'forgot-password': recoveryDialog(); break;
    case 'login': authDialog(); break;
    case 'register': authDialog(true); break;
    case 'account': accountPanel(); break;
    case 'logout': await logoutAccount(); break;
    case 'refresh-library': await refreshLibrary(true); break;
    case 'library-filter': libraryFilter=id; render(); break;
    case 'duplicate-quiz': case 'restore-quiz': await libraryOperation(action,id); break;
    case 'export-quiz': await exportQuiz(id); break;
    case 'import-json': $('#quiz-import-file').click(); break;
    case 'migrate-local': migrateLocalDialog(); break;
    case 'legacy-account': legacyAccountDialog(); break;
    case 'resume-draft': resumeDraft(); break;
    case 'recover-draft': resumeDraft(id); break;
    case 'save-draft': await saveQuiz('draft'); break;
    case 'save-copy': await saveQuiz('draft',true); break;
    case 'select-question': collectDraft(); backupDraft(); draftIndex=Number(id); renderEditor(); break;
    case 'duplicate-question':
      collectDraft(); if(draft.questions.length>=30)return toast('Tối đa 30 câu hỏi.');
      draft.questions.splice(draftIndex+1,0,structuredClone(draft.questions[draftIndex])); draftIndex++; backupDraft(); renderEditor(); break;
    case 'delete': deleteQuiz(id); break;
    case 'confirm-delete': await confirmDeleteQuiz(id); break;
    case 'add-question':
      collectDraft();
      if (draft.questions.length >= 30) return toast('Tối đa 30 câu hỏi cho mỗi bộ quiz.');
      showQuestionTypePicker(); break;
    case 'add-question-type':
      collectDraft();if(draft.questions.length>=30||!Object.hasOwn(QuizzoQuestions.labels,id))break;
      draft.questions.splice(++draftIndex,0,emptyQuestion(id));backupDraft();renderEditor();break;
    case 'add-answer':case 'remove-answer':case 'add-accepted':case 'remove-accepted':editAnswerList(action,Number(id));break;
    case 'preview-question':previewQuestion();break;
    case 'remove-question': collectDraft(); draft.questions.splice(Number(id), 1); backupDraft(); renderEditor(); break;
    case 'move-question': changeQuestion(Number(id), Number(button.dataset.direction)); break;
    case 'join': joinDialog(); break;
    case 'join-pin': {
      const pin = $('#home-pin').value;
      if (!/^\d{6}$/.test(pin)) return toast('Nhập mã PIN gồm 6 chữ số nhé.');
      joinDialog(pin); break;
    }
    case 'host': await hostSettings(id); break;
    case 'create-room': await host(id); break;
    case 'fullscreen': await togglePresentation(); break;
    case 'live-sound': await toggleLiveSound(); break;
    case 'live-answer': if (!liveRoom?.myAnswer && !connectionLost && Number(id)<liveRoom.question.answers.length) await liveAction('answer', { choice: Number(id) }); break;
    case 'live-control': await liveAction(id); break;
    case 'kick': await liveAction('kick', { playerId: id }); break;
    case 'copy-link': await copyRoomLink(); break;
    case 'select-address': selectRoomAddress(id); break;
    case 'retry-init': await initialize(); break;
    case 'notifications': toast('Phòng chơi nhiều thiết bị đã sẵn sàng. Tạo một phòng và mời bạn bè nhé!'); break;
    case 'help':
      modal(`${modalHead('Sẵn sàng khám phá?')}
        <p><strong>Chơi solo</strong><br>Chọn bộ quiz rồi bấm “Chơi một mình”. Đúng và nhanh nhận tối đa 1.000 điểm mỗi câu.</p>
        <p><strong>Chơi cùng nhau</strong><br>Máy tính chọn “Tạo phòng”. Điện thoại mở đường dẫn trong phòng chờ và nhập biệt danh. Người dẫn điều khiển bắt đầu, công bố kết quả và chuyển câu.</p>
        <p><strong>Chạy local</strong><br>Các thiết bị cần cùng Wi-Fi. Dùng địa chỉ mạng hiển thị trong phòng chờ; localhost chỉ mở được trên máy chủ. Nếu Windows hỏi quyền mạng, chọn mạng riêng bạn đang dùng.</p>
        <p><strong>Mất kết nối</strong><br>Ứng dụng tự thử kết nối lại. Tải lại đúng tab để trở lại phiên đang chơi. Phòng tồn tại tối đa 4 giờ và được giữ khi khởi động lại máy chủ.</p>
        <p><strong>Quiz của bạn</strong><br>Đăng nhập để quản lý thư viện riêng. Lưu bản nháp nếu đang soạn; chọn “Lưu và sẵn sàng” khi đủ câu hỏi. Quiz lưu trong cơ sở dữ liệu và đồng bộ theo tài khoản. Xóa đưa quiz vào thùng rác để có thể khôi phục.</p>`); break;
    case 'privacy':
      modal(`${modalHead('Dữ liệu của bạn')}
        <p>Quiz đã lưu trong tài khoản nằm trên máy chủ, riêng theo chủ sở hữu. Mật khẩu được băm có muối; phiên đăng nhập dùng cookie HttpOnly. Bản soạn dự phòng, quiz phiên bản cũ, mục yêu thích và lịch sử chơi vẫn nằm trên thiết bị này.</p>
        <p>Khi tạo phòng, bộ câu hỏi được gửi đến máy chủ. Biệt danh, đáp án và điểm được lưu cùng phòng. Khi chạy local, dữ liệu phòng nằm trong cơ sở dữ liệu trên máy chủ của bạn. Phòng có thời hạn 4 giờ.</p>
        <p>Phiên tham gia được giữ riêng trong từng tab. Đóng tab có thể làm mất quyền khôi phục phiên đó. Phông chữ được tải từ Google Fonts; ảnh bạn thêm được tải từ địa chỉ ảnh tương ứng.</p>`); break;
    case 'about':
      modal(`${modalHead('Một chút tò mò. Vô vàn niềm vui.')}
        <p>Quizzo là trải nghiệm quiz tiếng Việt lấy cảm hứng từ việc học qua trò chơi, có chơi solo và phòng nhiều người do máy chủ điều khiển.</p>
        <p>Các bộ quiz có sẵn là nội dung mẫu. Tên tác giả là minh họa; lịch sử của bạn và điểm trong phòng là dữ liệu chơi thực tế.</p>
        <p>Đây là sản phẩm độc lập, không liên kết với Kahoot.</p>`); break;
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  if (button.tagName === 'A') event.preventDefault();
  // Nested controls on a card must not trigger the card's detail action as well.
  try { await handleAction(button); } catch (error) { toast(error.message || 'Có lỗi xảy ra. Hãy thử lại.'); }
});

document.addEventListener('input', event => {
  if(event.target.id==='typed-answer')answerDraft.text=event.target.value;
  if(['range-answer','numeric-answer'].includes(event.target.id)){answerDraft.value=Number(event.target.value);const other=$('#'+(event.target.id==='range-answer'?'numeric-answer':'range-answer'));if(other)other.value=event.target.value;}
  if(['pin-answer-x','pin-answer-y'].includes(event.target.id)){
    answerDraft[event.target.id.endsWith('x')?'x':'y']=Math.max(0,Math.min(100,Number(event.target.value)))/100;answerDraft.pinSet=true;
    const controls=$('#answer-controls'),surface=controls.querySelector('.pin-surface');let marker=surface.querySelector('.pin-marker');
    if(!marker){marker=document.createElement('span');marker.className='pin-marker';marker.textContent='';surface.append(marker);}
    marker.style.left=answerDraft.x*100+'%';marker.style.top=answerDraft.y*100+'%';controls.querySelector('[data-action="submit-answer"]').disabled=false;
  }
  if(event.target.id==='hack-target')arcadeTarget=event.target.value;
  if (event.target.id === 'search-input') { search = event.target.value; if(page==='library' && $('#library-grid'))$('#library-grid').innerHTML=libraryCards(); else renderCards(); }
  if(event.target.closest('#editor-form')) {
    collectDraft(); backupDraft();
    if(['question-text','question-duration'].includes(event.target.id)) {
      const outline=modalRoot.querySelector('.outline-item.active>div');
      if(outline)outline.innerHTML=`${esc(draft.questions[draftIndex].text || 'Câu hỏi chưa có nội dung')}<small>${esc(QuizzoQuestions.labels[QuizzoQuestions.typeOf(draft.questions[draftIndex])])} · ${esc(draft.questions[draftIndex].duration)} giây</small>`;
    }
  }
  if (['home-pin', 'join-pin'].includes(event.target.id)) event.target.value = event.target.value.replace(/\D/g, '');
});

document.addEventListener('submit', async event => {
  if (!['editor-form', 'join-form', 'pin-form','auth-form','migration-form','legacy-account-form','typed-answer-form'].includes(event.target.id)) return;
  event.preventDefault();
  try {
    if (event.target.id === 'typed-answer-form') await submitTypedOrMultiple();
    else if (event.target.id === 'editor-form') await saveQuiz();
    else if (event.target.id === 'auth-form') await submitAuth();
    else if (event.target.id === 'migration-form') await migrateSelected();
    else if (event.target.id === 'legacy-account-form') await transferLegacyAccount();
    else if (event.target.id === 'join-form') await joinRoom();
    else joinDialog($('#home-pin').value);
  } catch (error) { toast(error.message); }
});

document.addEventListener('keydown', event => {
  if(draftSaving && $('#editor-form')){if(event.key==='Escape')event.preventDefault();return;}
  if (event.key === 'Escape' && modalRoot.innerHTML) { if($('#editor-form')){collectDraft();backupDraft();} closeModal(); return; }
  if (modalRoot.innerHTML) {
    if (event.key === 'Tab') {
      const elements = [...modalRoot.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')];
      if (event.shiftKey && document.activeElement === elements[0]) { event.preventDefault(); elements.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === elements.at(-1)) { event.preventDefault(); elements[0].focus(); }
    }
    return;
  }
  if (event.target.matches('input,textarea,select')) return;
  if(event.target.matches('.profile') && ['Enter',' '].includes(event.key)){event.preventDefault();accountPanel();return;}
  if (/^[1-6]$/.test(event.key)) {
    const question=room?liveRoom?.question:game?.quiz.questions[game.index],index=Number(event.key)-1;
    if(!question||!['single','true_false','multiple','poll'].includes(QuizzoQuestions.typeOf(question))||index>=question.answers.length)return;
    if(QuizzoQuestions.typeOf(question)==='multiple'){toggleAnswerChoice(index);return;}
    if (room && (liveRoom?.status === 'question'||(activeArcade()&&liveRoom.status==='arcade'&&liveRoom.arcade.phase==='question')) && room.role === 'player' && !liveRoom.myAnswer && !connectionLost) {
      liveAction('answer', { choice: Number(event.key) - 1 }).catch(error => toast(error.message));
    } else if (game && game.selected === null) answer(Number(event.key) - 1);
  }
  if (event.target.matches('.quiz-card') && ['Enter', ' '].includes(event.key)) { event.preventDefault(); detail(event.target.dataset.id); }
});

async function initialize() {
  const started = performance.now();
  try {
    const [catalog, health] = await Promise.all([api('/api/quizzes', undefined, null), api('/api/health', undefined, null)]);
    quizzes = catalog; networkAddresses = health.network || [];
    authProvider=health.authProvider||'legacy';
    legacySource=health.legacySource||'online';
    if(authProvider==='supabase'&&location.hash.includes('access_token=')){window.history.replaceState(null,'',location.pathname+location.search);toast('Đã quay lại từ xác nhận email. Hãy đăng nhập để tiếp tục.');}
    setCurrentUser(await confirmSession());
    await refreshLibrary();
    const restored = await restoreRoom();
    console.info("[Loading] Success (" + Math.round(performance.now() - started) + "ms)");
    if (restored) return;
    render();
    const homework=new URL(location.href).searchParams.get('homework');
    if(homework){await openHomework(homework);return;}
    const pin = new URL(location.href).searchParams.get('pin');
    if (/^\d{6}$/.test(pin || '')) joinDialog(pin);
  } catch (error) {
    console.warn("[Loading] Error - " + quizzoLogCode(error?.code, "INITIALIZATION_FAILED") + " (" + Math.round(performance.now() - started) + "ms)");
    app.innerHTML = `<div class="boot-message"><strong>Chưa kết nối được Quizzo</strong><span>${esc(error.message)}</span><button class="btn" data-action="retry-init">Kết nối lại</button><small>Chạy npm run dev trong thư mục quizzo rồi mở http://localhost:4173</small></div>`;
  }
}

openRecoveryCallback();
initialize();

document.addEventListener('change',event=>{
  if(event.target.id==='question-type')switchQuestionType(event.target.value);
  if(event.target.id==='question-image'&&draft?.questions[draftIndex].type==='pin'){collectDraft();backupDraft();renderEditor();}
});

document.addEventListener('click',event=>{
  const surface=event.target.closest('[data-pin-surface],[data-pin-editor]');if(!surface)return;
  const bounds=surface.getBoundingClientRect();if(!bounds.width||!bounds.height)return;
  const point={x:Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width)),y:Math.max(0,Math.min(1,(event.clientY-bounds.top)/bounds.height))};
  if(surface.hasAttribute('data-pin-editor')){collectDraft();draft.questions[draftIndex].target={...draft.questions[draftIndex].target,...point};backupDraft();renderEditor();return;}
  if(surface.closest('.is-locked'))return;
  Object.assign(answerDraft,point,{pinSet:true});const q=room?liveRoom.question:game.quiz.questions[game.index];$('#answer-controls').outerHTML=questionControls(q,{live:!!room});
});

document.addEventListener('change',async event=>{
  const radio = event.target.closest('.uv-tab');
  if(radio){ try{await handleAction({dataset:{action:radio.dataset.action,id:radio.dataset.id}})}catch(e){toast(e.message||'Có lỗi xảy ra. Hãy thử lại.');} return; }
  if(event.target.id==='library-sort'){librarySort=event.target.value;$('#library-grid').innerHTML=libraryCards();}
  if(event.target.id==='quiz-import-file'){
    try{await importQuizFile(event.target.files[0]);}catch(error){toast(error.message);}finally{event.target.value='';}
  }
});
