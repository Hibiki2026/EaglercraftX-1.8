// Use the platform IME only while the game's own chat screen is open.
(() => {
  'use strict';
  const controls = new URLSearchParams(location.search).get('controls');
  const touch = controls === 'on' || (controls !== 'off' &&
    (navigator.maxTouchPoints > 0 || window.matchMedia?.('(any-pointer: coarse)').matches));
  let view = 'menu', chat = null, bar, input, open, send;
  let composing = false, pending = false, closing = false, last = '', committed = -Infinity;
  let syncTimer, openTimer, closeTimer, closeChat;
  const keys = {t:['KeyT',84],Enter:['Enter',13],
    ArrowUp:['ArrowUp',38],ArrowDown:['ArrowDown',40],Tab:['Tab',9]};
  function key(name) {
    const [code, n] = keys[name];
    for (const type of ['keydown','keyup']) {
      const e = new KeyboardEvent(type,{key:name,code,keyCode:n,which:n,bubbles:true,cancelable:true});
      for (const k of ['keyCode','which']) if (e[k] !== n) Object.defineProperty(e,k,{value:n});
      window.dispatchEvent(e);
    }
  }
  function position() {
    const v = window.visualViewport;
    if (!bar || bar.hidden || !v) return;
    bar.style.bottom = Math.max(0,window.innerHeight-v.height-v.offsetTop) + 'px';
    bar.style.left = v.offsetLeft + 'px';
    bar.style.width = v.width + 'px';
  }
  function focus() {
    input.focus({preventScroll:true});
    position();
  }
  function hide() {
    clearInterval(syncTimer);
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    pending = composing = closing = false;
    committed = -Infinity;
    chat = closeChat = null;
    bar.hidden = true;
    input.blur();
    input.value = last = '';
    open.hidden = !touch || view !== 'play';
  }
  function clean(s) {
    return s.replace(/[\x00-\x1f\x7f§]/g,'').slice(0,input.maxLength).replace(/[\ud800-\udbff]$/,'');
  }
  function write() {
    if (composing || !chat || closing) return false;
    const text = clean(input.value), cursor = clean(input.value.slice(0,input.selectionStart)).length;
    if (text !== input.value) {
      input.value = text;
      input.setSelectionRange(cursor,cursor);
    }
    if (!chat.write(text,cursor)) return false;
    last = text;
    return true;
  }
  // History, tab completion and clickable messages can change the game field.
  function sync() {
    if (composing || closing || !chat) return;
    const text = chat.read();
    if (text !== null && text !== last) input.value = last = text;
  }
  function finish(name) {
    if (closing || !chat || composing || chat.read() === null) return;
    if (name === 'Enter' && !write()) return;
    closing = true;
    if (name === 'Escape') closeChat();
    else key('Enter');
    // A blocked key (e.g. a lost game focus) must never retry on its own.
    closeTimer = setTimeout(() => { closing = false; }, 900);
  }
  function mount() {
    const style = document.createElement('style');
    style.textContent = [
      '#lb-chat[hidden],#lb-chat-open[hidden]{display:none!important}',
      '#lb-chat,#lb-chat-open{position:fixed;z-index:2147483001;box-sizing:border-box;color:white;font:600 15px/1.3 system-ui,sans-serif}',
      '#lb-chat{display:flex;align-items:center;gap:6px;bottom:0;left:0;width:100%;padding:6px max(8px,env(safe-area-inset-right)) max(6px,env(safe-area-inset-bottom)) max(8px,env(safe-area-inset-left));background:#071521f7}',
      '#lb-chat input{box-sizing:border-box;min-width:0;flex:1;height:44px;border:1px solid #77b7da;border-radius:9px;color:white;caret-color:#92dfff;background:#10263a;padding:0 10px;font:17px system-ui,sans-serif;user-select:text;-webkit-user-select:text;touch-action:auto}',
      '#lb-chat input::placeholder{color:#bfcede}',
      '#lb-chat button,#lb-chat-open{border:1px solid #527a98;min-height:44px;min-width:44px;touch-action:manipulation;background:#10243bee;color:white;border-radius:12px;padding:5px 11px;font:600 14px system-ui,sans-serif}',
      '#lb-chat #lb-send{background:#94dbff;color:#06233a;border-color:#c4e9ff}',
      '#lb-chat-open{top:calc(env(safe-area-inset-top,0px) + 7px);left:max(8px,env(safe-area-inset-left))}',
      '#lb-chat-open:focus-visible,#lb-chat button:focus-visible{outline:2px solid white}'
    ].join('\n');
    document.head.append(style);
    bar = document.createElement('div');
    bar.id = 'lb-chat';
    bar.lang = 'ja';
    bar.hidden = true;
    bar.innerHTML = '<input type="text" lang="ja" inputmode="text" enterkeyhint="send" maxlength="100" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="ゲーム内チャット" placeholder="メッセージを入力">'+
      '<button type="button" id="lb-send">送信</button><button type="button" aria-label="チャットを閉じる">✕</button>';
    input = bar.querySelector('input');
    send = bar.querySelector('#lb-send');
    open = document.createElement('button');
    open.id = 'lb-chat-open';
    open.hidden = true;
    open.type = 'button';
    open.textContent = 'チャット';
    document.body.append(bar,open);
    for (const element of [bar,open]) {
      for (const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchmove','touchend','click','keydown','keyup','keypress','paste','copy','cut','wheel']) {
        element.addEventListener(type,e => e.stopPropagation());
      }
    }
    open.onclick = () => {
      if (view !== 'play' || pending) return;
      // iOS needs focus within the user's tap, before the game processes T.
      pending = true;
      open.hidden = true;
      bar.hidden = false;
      focus();
      key('t');
      openTimer = setTimeout(() => { if (pending) hide(); },1800);
    };
    input.addEventListener('compositionstart',() => { composing = true; });
    input.addEventListener('compositionend',() => {
      composing = false;
      committed = performance.now();
      write();
    });
    input.oninput = e => { if (!e.isComposing) write(); };
    // Safari may report compositionend just before the confirming Enter.
    const justCommitted = () => performance.now() - committed < 90;
    input.onkeydown = e => {
      if (composing || e.isComposing || e.keyCode === 229 || e.which === 229) return;
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat && !justCommitted()) finish(e.key);
      } else if (['ArrowUp','ArrowDown','Tab'].includes(e.key)) {
        e.preventDefault();
        if (!justCommitted() && write()) key(e.key);
      }
    };
    input.onbeforeinput = e => {
      if (e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph') return;
      if (composing || e.isComposing) return;
      e.preventDefault();
      if (!justCommitted()) finish('Enter');
    };
    send.onclick = () => finish('Enter');
    bar.lastElementChild.onclick = () => { composing = false; finish('Escape'); };
    window.visualViewport?.addEventListener('resize',position);
    window.visualViewport?.addEventListener('scroll',position);
    window.addEventListener('resize',position);
  }
  window.addEventListener('lb-game-view',({detail}) => {
    view = detail.view;
    if (!bar && view !== 'play' && view !== 'chat') return;
    if (!bar) mount();
    if (view !== 'chat' || !detail.chat) { hide(); return; }
    clearTimeout(openTimer);
    clearInterval(syncTimer);
    const keepDraft = pending || chat?.read() != null;
    chat = detail.chat;
    closeChat = detail.close;
    pending = closing = false;
    open.hidden = true;
    bar.hidden = false;
    input.maxLength = chat.limit;
    if (keepDraft) write();
    else input.value = last = chat.read() || '';
    focus();
    syncTimer = setInterval(sync,100);
  });
})();
