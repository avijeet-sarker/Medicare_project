// One disposable, time-limited process per untrusted document. No file cache.
const sharp = require("sharp");
async function scan({ bytes, mime, language }) {
  let worker,
    ocr = false,
    uncertain = false;
  const lines = [];
  function add(text) {
    lines.push(
      ...text
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean),
    );
  }
  async function recognize(buffer) {
    ocr = true;
    if (!worker) {
      const code = { en: "eng", bn: "ben", hi: "hin" }[language];
      const { langPath } = require("@tesseract.js-data/" + code);
      worker = await require("tesseract.js").createWorker(code, 1, {
        langPath,
        cacheMethod: "none",
      });
    }
    const { data } = await worker.recognize(buffer);
    if (data.confidence < 85 || !data.text.trim()) uncertain = true;
    add(data.text);
  }
  if (mime === "application/pdf") {
    if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) throw Error();
    const canvas = require("@napi-rs/canvas");
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdf.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: true,
      maxImageSize: 16000000,
      verbosity: 0,
    }).promise;
    if (doc.numPages > 4) throw Error();
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      let str = "",
        y;
      for (const item of text.items) {
        if (!item.str) continue;
        if (y !== undefined && Math.abs(item.transform[5] - y) > 3) str += "\n";
        str += item.str + " ";
        y = item.transform[5];
        if (item.hasEOL) str += "\n";
      }
      if (str.trim().length >= 15 && /\d/.test(str)) add(str);
      else {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(3, 2400 / Math.max(base.width, base.height)),
        });
        const c = canvas.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvasContext: c.getContext("2d"), viewport }).promise;
        await recognize(c.toBuffer("image/png"));
      }
      page.cleanup();
    }
  } else {
    const img = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
    if ("image/" + (await img.metadata()).format !== mime) throw Error();
    await recognize(
      await img
        .rotate()
        .resize(2600, 2600, { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" })
        .greyscale()
        .png()
        .toBuffer(),
    );
  }
  if (worker) await worker.terminate();
  return {
    lines: lines.slice(0, 80).map((x) => x.slice(0, 250)),
    ocr,
    uncertain,
    truncated: lines.length > 80 || lines.some((x) => x.length > 250),
  };
}
process.once("message", async (input) => {
  try {
    process.send(await scan(input));
  } catch {
    process.send({});
  }
});
