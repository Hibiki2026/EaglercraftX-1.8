  function readPayload(id) {
    var element = document.getElementById(id);
    if (!element) throw new Error("埋め込みデータが見つかりません: " + id);
    var value = element.textContent.trim();
    if (value.indexOf("data:application/octet-stream;base64,") !== 0) throw new Error("埋め込みデータの形式が不正です: " + id);
    element.parentNode.removeChild(element);
    return value;
  }
  function decodePayload(value) {
    var encoded = value.slice(value.indexOf(",") + 1);
    if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(encoded);
    var padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
    if (encoded.length % 4 !== 0) throw new Error("Base64データが途中で切れています");
    var result = new Uint8Array(encoded.length / 4 * 3 - padding);
    var offset = 0, chunkSize = 32768;
    for (var i = 0; i < encoded.length; i += chunkSize) {
      var chunk = atob(encoded.slice(i, i + chunkSize));
      for (var j = 0; j < chunk.length; j++) result[offset++] = chunk.charCodeAt(j);
    }
    return result;
  }
  async function decompress(bytes) {
    if (typeof DecompressionStream === "function") {
      try {
        var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        return await new Response(stream).blob();
      } catch (e) { console.warn("Native decompression failed; using embedded pako", e); }
    }
    if (!window.pako || typeof window.pako.inflate !== "function") throw new Error("圧縮データを展開できません");
    return new Blob([window.pako.inflate(bytes)]);
  }
  async function prepare() {
    window.eaglercraftXClientSignature = readPayload("eaglercraftXClientSignature");
    window.eaglercraftXClientBundle = readPayload("eaglercraftXClientBundle");
    var bytes = decodePayload(window.eaglercraftXClientBundle);
    if (bytes.length < 2 || bytes[0] !== 31 || bytes[1] !== 139) throw new Error("GZIPデータが破損しています");
    var scriptBlob = await decompress(bytes);
    if (!scriptBlob.size) throw new Error("展開されたゲームデータが空です");
    return scriptBlob.slice(0, scriptBlob.size, "text/javascript;charset=utf-8");
  }
