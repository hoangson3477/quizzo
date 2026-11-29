const $=s=>document.querySelector(s),app=$('#app'),modalRoot=$('#modal-root');
const icons={home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-3 5-5 3 3-5z"/>',book:'<path d="M3 4h7l2 2 2-2h7v16h-7l-2 2-2-2H3zM12 6v16"/>',chart:'<path d="M4 20h17M7 16v-5m5 5V5m5 11V8"/>',plus:'<path d="M12 5v14M5 12h14"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',bell:'<path d="M6 9a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9M10 21h4"/>',save:'<path d="M6 3h12v19l-6-4-6 4z"/>',users:'<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m3 11v-3a6 6 0 0 0-3-5"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 5 2l-2 2m0 4h.01"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',bolt:'<path d="m14 2-9 12h6l-1 8 9-13h-6z"/>',check:'<path d="m5 12 4 4L19 6"/>',edit:'<path d="m3 17 1-7 7-7 1 7zM13 2l6 6M4 18l6-6"/>',trash:'<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 21h16"/>',refresh:'<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',sound:'<path d="M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 0 1 0 6"/>',fullscreen:'<path d="M8 3H3v5m13-5h5v5M8 21H3v-5m13 5h5v-5"/>',trophy:'<path d="M8 21h8m-4-4v4M7 4h10v4a5 5 0 0 1-10 0zM7 5H4v2a3 3 0 0 0 3 3m10-5h3v2a3 3 0 0 1-3 3"/>',mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',chest:'<path d="M4 9h16v11H4zM3 9l2-4h14l2 4M4 13h16M12 9v4"/>',fish:'<path d="M3 12s4-5 9-5 8 5 8 5-3 5-8 5-9-5-9-5zM16 9l4-3v12l-4-3M8 12h.01"/>',flag:'<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>',code:'<path d="m8 8-4 4 4 4m8-8 4 4-4 4M14 4l-4 16"/>',lock:'<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',play:'<path d="m8 5 11 7-11 7z"/>',copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>'};
const icon=n=>`<svg viewBox="0 0 24 24" aria-hidden="true">${icons[n]||icons.bolt}</svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const read=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}};
const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch{toast('Trình duyệt chưa cho phép lưu dữ liệu.');return false}};
const q=(text,answers,correct,explanation)=>({text,answers,correct,explanation});
const brand=()=>'<a href="#" class="brand" data-action="home" aria-label="Quizzo"><img class="brand-logo" src="/img/quizzo-logo.svg" alt="Quizzo" width="137" height="36" decoding="async"></a>';
function toast(t){$('#toast').textContent=t;$('#toast').classList.add('show');setTimeout(()=>$('#toast').classList.remove('show'),3000)}
function closeModal(){modalRoot.innerHTML=''}
function modal(content,wide=false){modalRoot.innerHTML=`<div class="modal-backdrop"><section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">${content}</section></div>`;modalRoot.querySelector('input,button')?.focus()}
const modalHead=t=>`<div class="modal-head"><h2 id="modal-title">${t}</h2><button class="icon-btn" data-action="close" aria-label="Đóng">${icon('close')}</button></div>`;

/* ---------- Sliding indicator for .uv-tab-group (sidebar, category filter, teacher tabs) ----------
   render() rebuilds these groups, which destroys their indicator element. A freshly created element
   has no previous position, so its CSS transition never runs and the highlight simply jumps.
   To keep the slide, rememberUvIndicators() (called at the top of render()) records where each
   indicator currently is on screen; initUvTabGroups() then starts the new indicator there, with
   transitions off, and moves it to the selected tab with transitions on. */
const uvLast = new Map();        // data-group -> indicator style captured just before a re-render
const uvApplied = new WeakMap(); // indicator element -> position it was last given (JSON)
let uvObserver = null, uvSyncQueued = false, uvBound = false;

// Vertical groups slide with translateY (left/right come from CSS); horizontal ones use left/width.
const uvVertical = group => group.classList.contains('uv-tab-group--vertical');
const uvProps = group => uvVertical(group) ? ['height', 'transform'] : ['left', 'width'];

function uvTarget(group) {
  const label = group.querySelector('.uv-tab:checked')?.labels?.[0];
  if (!label || !label.getClientRects().length) return null; // nothing selected, or group is hidden
  if (uvVertical(group)) {
    const groupRect = group.getBoundingClientRect(), labelRect = label.getBoundingClientRect();
    return { height: labelRect.height + 'px', transform: 'translateY(' + (labelRect.top - groupRect.top) + 'px)' };
  }
  return { left: (label.offsetLeft + 2) + 'px', width: label.offsetWidth + 'px' };
}

// Move the indicator instantly, then switch transitions back on.
function uvSnap(indicator, props) {
  indicator.style.transition = 'none';
  Object.assign(indicator.style, props);
  void indicator.offsetWidth; // commit this as the "before" state of the next change
  indicator.style.transition = '';
}

// mode 'init'   - group was just (re)built by render(): continue from the remembered position
//      'change' - tab picked in a group that stays in the DOM: let the CSS transition slide it
//      'sync'   - layout changed (resize, fonts, group became visible): jump, never animate
function uvPlace(group, mode) {
  const indicator = group.querySelector('.uv-tab-indicator');
  const target = indicator && uvTarget(group);
  if (!target) return;
  const key = JSON.stringify(target);
  if (uvApplied.get(indicator) === key) return; // already there; don't cut a running slide short
  const placed = uvApplied.has(indicator);
  uvApplied.set(indicator, key);
  if (mode === 'change' && placed) { Object.assign(indicator.style, target); return; }
  const from = mode === 'init' ? uvLast.get(group.dataset.group) : null;
  uvSnap(indicator, from || target);
  if (from) Object.assign(indicator.style, target); // transition runs from -> target
}

// Call before render() replaces the DOM. Computed style is the on-screen position, even mid-slide.
function rememberUvIndicators() {
  uvLast.clear();
  document.querySelectorAll('.uv-tab-group').forEach(group => {
    const indicator = group.querySelector('.uv-tab-indicator'), name = group.dataset.group;
    if (!name || !indicator || !uvApplied.has(indicator)) return;
    const style = getComputedStyle(indicator);
    uvLast.set(name, Object.fromEntries(uvProps(group).map(prop => [prop, style[prop]])));
  });
}

function uvQueueSync() {
  if (uvSyncQueued) return;
  uvSyncQueued = true;
  requestAnimationFrame(() => {
    uvSyncQueued = false;
    document.querySelectorAll('.uv-tab-group').forEach(group => uvPlace(group, 'sync'));
  });
}

function initUvTabGroups() {
  document.querySelectorAll('.uv-tab-group').forEach(group => uvPlace(group, 'init'));
  uvLast.clear();

  if (typeof ResizeObserver !== 'undefined') {
    uvObserver ??= new ResizeObserver(uvQueueSync);
    uvObserver.disconnect(); // drops the nodes render() removed, so nothing leaks
    document.querySelectorAll('.uv-tab-group').forEach(group => {
      uvObserver.observe(group);
      group.querySelectorAll('.uv-tab-label').forEach(label => uvObserver.observe(label));
    });
  }

  if (uvBound) return; // the listeners below are document/window level: attach them once
  uvBound = true;
  document.addEventListener('change', event => {
    const group = event.target.closest?.('.uv-tab-group');
    if (group && event.target.matches('.uv-tab')) uvPlace(group, 'change');
  });
  window.addEventListener('resize', uvQueueSync);
}
