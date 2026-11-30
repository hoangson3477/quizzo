const recoveryStorageKey = 'quizzo:password-recovery:v1';

async function recoveryRequest(path, body, accessToken) {
  const configResponse = await fetch('/api/auth/recovery-config', {cache:'no-store'});
  if (!configResponse.ok) throw new Error('Chưa kết nối được dịch vụ tài khoản.');
  const {url, key} = await configResponse.json();
  const response = await fetch(url + '/auth/v1/' + path, {
    method: accessToken ? 'PUT' : 'POST',
    headers: {'Content-Type':'application/json', apikey:key, ...(accessToken ? {Authorization:'Bearer '+accessToken} : {})},
    body: JSON.stringify(body), referrerPolicy:'no-referrer', credentials:'omit'
  });
  if (response.status === 429) throw new Error('Đã gửi quá nhiều yêu cầu. Hãy chờ một lúc rồi thử lại.');
  if (!response.ok) {
    const {error_code} = await response.json().catch(()=>({}));
    if (error_code === 'same_password') throw new Error('Hãy chọn mật khẩu khác mật khẩu cũ.');
    if (error_code === 'weak_password') throw new Error('Mật khẩu quá dễ đoán. Hãy chọn mật khẩu mạnh hơn.');
    throw new Error(response.status >= 500 ? 'Dịch vụ tài khoản đang bận. Hãy thử lại.' :
      path.startsWith('recover?') ? 'Chưa gửi được email khôi phục. Hãy kiểm tra địa chỉ và thử lại.' : 'Liên kết hết hạn hoặc không hợp lệ. Hãy yêu cầu email mới.');
  }
  return response.json();
}

function recoveryDialog(token = null, message = '') {
  const email = document.getElementById('auth-email')?.value || '';
  modal(modalHead(token ? 'Đặt mật khẩu mới' : 'Quên mật khẩu?') +
    '<form id="recovery-form">' + (token ?
      '<label for="recovery-password">Mật khẩu mới (ít nhất 12 ký tự)</label><input class="field" id="recovery-password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required><label for="recovery-confirm">Nhập lại mật khẩu mới</label><input class="field" id="recovery-confirm" type="password" autocomplete="new-password" required>' :
      '<p>Nhập email đã dùng để đăng ký Quizzo. Khi nhận được thư, hãy mở liên kết bằng cùng trình duyệt trên thiết bị này.</p><label for="recovery-email">Email tài khoản</label><input class="field" id="recovery-email" type="email" maxlength="254" autocomplete="email" required>') +
    '<p id="recovery-status" role="status"></p><button class="btn auth-submit" type="submit">'+(token?'Lưu mật khẩu mới':'Gửi email khôi phục')+'</button></form><p class="auth-alternate"><button class="text-link" data-action="login">Quay lại đăng nhập</button></p>');
  const form = document.getElementById('recovery-form'), status = form.querySelector('[role=status]');
  status.textContent = message;
  if (!token) form.querySelector('input').value = email;
  form.querySelector('input').focus();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button');
    if(button.disabled)return;
    button.disabled=true;
    try {
      if(token){
        const password=form.querySelector('#recovery-password').value;
        if(password!==form.querySelector('#recovery-confirm').value)throw new Error('Hai lần nhập mật khẩu chưa khớp.');
        await recoveryRequest('user',{password},token);
        if(form.isConnected){authDialog();toast('Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');}
      }else{
        const bytes=crypto.getRandomValues(new Uint8Array(48));
        const encode=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
        const verifier=encode(bytes);
        const challenge=encode(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
        // Keep previous successful request usable if the resend is rate-limited.
        const previous=localStorage.getItem(recoveryStorageKey);
        localStorage.setItem(recoveryStorageKey,verifier);
        try {
          await recoveryRequest('recover?redirect_to='+encodeURIComponent(location.origin+'/'),{email:form.querySelector('input').value.trim(),code_challenge:challenge,code_challenge_method:'s256'});
        }catch(error){
          if(localStorage.getItem(recoveryStorageKey)===verifier){
            if(previous)localStorage.setItem(recoveryStorageKey,previous);else localStorage.removeItem(recoveryStorageKey);
          }
          throw error;
        }
        status.textContent='Nếu email này có tài khoản, bạn sẽ nhận được liên kết đặt lại mật khẩu. Kiểm tra cả mục Spam và mở thư mới nhất.';
        button.textContent='Gửi lại email';
      }
    }catch(error){status.textContent=error instanceof TypeError?'Chưa kết nối được. Kiểm tra mạng rồi thử lại.':error.message;}
    finally{button.disabled=false;}
  });
}

async function openRecoveryCallback(){
  const url=new URL(location.href),code=url.searchParams.get('code');
  const hash=new URLSearchParams(url.hash.slice(1));
  const expired=hash.get('error_code')==='otp_expired'||url.searchParams.get('error_code')==='otp_expired';
  if(!code&&!expired)return;
  url.searchParams.delete('code');url.searchParams.delete('error_code');url.searchParams.delete('error');url.searchParams.delete('error_description');
  url.hash='';window.history.replaceState(null,'',url.pathname+url.search);
  try{
    const verifier=localStorage.getItem(recoveryStorageKey);
    if(expired)throw new Error('Liên kết đã hết hạn. Bạn có thể yêu cầu email mới.');
    if(!verifier)throw new Error('Hãy mở liên kết bằng trình duyệt đã yêu cầu email, hoặc yêu cầu email mới trên thiết bị này.');
    const session=await recoveryRequest('token?grant_type=pkce',{auth_code:code,code_verifier:verifier});
    if(!session.access_token)throw new Error('Liên kết không hợp lệ. Hãy yêu cầu email mới.');
    if(localStorage.getItem(recoveryStorageKey)===verifier)localStorage.removeItem(recoveryStorageKey);
    recoveryDialog(session.access_token);
  }catch(error){recoveryDialog(null,error.message);}
}
