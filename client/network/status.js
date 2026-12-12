function check() {
  const status = byId('status'), light = byId('light'), retry = byId('retry');
  light.className = '';
  retry.hidden = true;
  status.textContent = '中継先を確認中…';
  if (!window.RTCPeerConnection) {
    status.textContent = 'WebRTCを使えるブラウザで開いてください';
    return;
  }
  let done = false, ws, timer;
  function finish(ok) {
    if (done) return;
    done = true;
    clearTimeout(timer);
    light.className = ok ? 'online' : '';
    retry.hidden = ok;
    status.textContent = ok ? '中継先に接続OK' : '中継先が応答しません';
    ws?.close();
  }
  try {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/relay/');
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(Uint8Array.of(0,3,1,0));
    ws.onmessage = e => {
      const data = new Uint8Array(e.data);
      finish(data[0] === 0x69 && data[1] === 1);
    };
    ws.onclose = ws.onerror = () => finish(false);
    timer = setTimeout(() => finish(false), 6000);
  } catch { finish(false); }
}
