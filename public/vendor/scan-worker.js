/*
 * Web Worker อ่าน QR + บาร์โค้ด (ZXing WebAssembly) — แยกจากเธรดหลัก กล้องจึงไม่กระตุก
 * เป็นสคริปต์ธรรมดาใน /public (ไม่ผ่าน bundler) จึงทำงานเหมือนกันทั้ง dev และ production
 * ไลบรารีและไฟล์ .wasm เสิร์ฟจากโดเมนเราเอง ไม่พึ่ง CDN ภายนอก (zxing-wasm 3.1.9, MIT)
 */
/* global ZXingWASM */
importScripts('/vendor/zxing-reader-3.1.9.js');

ZXingWASM.prepareZXingModule({
  overrides: {
    locateFile: function (path, prefix) {
      return path.endsWith('.wasm') ? self.location.origin + '/vendor/zxing-reader-3.1.9.wasm' : prefix + path;
    },
  },
  fireImmediately: true,
});

self.onmessage = async function (e) {
  var data = e.data || {};
  if (data.ping) {
    // ทดสอบว่าโหลด wasm ได้จริง
    try {
      await ZXingWASM.readBarcodes(new ImageData(8, 8), { formats: ['QRCode'], maxNumberOfSymbols: 1 });
      self.postMessage({ ready: true });
    } catch (err) {
      self.postMessage({ ready: false, error: String(err) });
    }
    return;
  }
  try {
    var results = await ZXingWASM.readBarcodes(data.image, {
      formats: data.formats,
      tryHarder: true,
      tryRotate: true,
      tryInvert: true,
      maxNumberOfSymbols: 1,
    });
    var hit = null;
    for (var i = 0; i < results.length; i++) {
      if (results[i].isValid && results[i].text) {
        hit = results[i];
        break;
      }
    }
    self.postMessage({ id: data.id, text: hit ? hit.text : null, format: hit ? hit.format : null });
  } catch (err) {
    self.postMessage({ id: data.id, text: null, format: null, error: String(err) });
  }
};
