const $=s=>document.querySelector(s),app=$('#app'),modalRoot=$('#modal-root');
const icons={home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',book:'<path d="M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3zM12 6v16"/>',chart:'<path d="M4 20h17M7 16v-5m5 5V5m5 11V8"/>',plus:'<path d="M12 5v14M5 12h14"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',bell:'<path d="M6 9a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9M10 21h4"/>',save:'<path d="M6 3h12v19l-6-4-6 4z"/>',users:'<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m3 11v-3a6 6 0 0 0-3-5"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2l-2 2m0 4h.01"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',bolt:'<path d="m14 2-9 12h6l-1 8 9-13h-6z"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${icons[n]||icons.bolt}</svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}};
const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{toast('Trình duyệt chưa cho phép lưu dữ liệu.');return false}};
const q=(text,answers,correct,explanation)=>({text,answers,correct,explanation});
const brand=()=>'<a href="#" class="brand" data-action="home"><span class="brand-mark">q</span>quizzo<i>✦</i></a>';
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');setTimeout(()=>$('#toast').classList.remove('show'),3000)}
function closeModal(){modalRoot.innerHTML=''}
function modal(content,wide=false){modalRoot.innerHTML=`<div class="modal-backdrop"><section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">${content}</section></div>`;modalRoot.querySelector('input,button')?.focus()}
const modalHead=t=>`<div class="modal-head"><h2 id="modal-title">${t}</h2><button class="icon-btn" data-action="close" aria-label="Đóng">${icon('close')}</button></div>`;
