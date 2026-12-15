// Render locally so the browser's script shaping and installed fonts work for all three languages.
export async function downloadSummary(text) {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1240;
  canvas.height = 1754;
  const ctx = canvas.getContext("2d");
  const encoder = new TextEncoder(),
    chunks = [],
    offsets = [0];
  let size = 0,
    y = 0;
  function add(data) {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    chunks.push(bytes);
    size += bytes.length;
  }
  function object(n, body) {
    offsets[n] = size;
    add(n + " 0 obj\n" + body + "\nendobj\n");
  }
  const pages = [];
  add("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  function begin() {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 1240, 1754);
    ctx.fillStyle = "#087f83";
    ctx.font = "bold 39px system-ui";
    ctx.fillText("Medicare   /   Report summary", 76, 100);
    ctx.font = "24px system-ui";
    ctx.fillText(String(pages.length + 1), 1100, 100);
    ctx.fillStyle = "#142c35";
    ctx.font = "26px system-ui";
    y = 180;
  }
  function finish() {
    const n = 3 + pages.length * 3;
    pages.push(n + " 0 R");
    object(
      n,
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img " +
        (n + 2) +
        " 0 R >> >> /Contents " +
        (n + 1) +
        " 0 R >>",
    );
    const stream = "q 595 0 0 842 0 0 cm /Img Do Q\n";
    object(n + 1, "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream");
    const jpg = Uint8Array.from(atob(canvas.toDataURL("image/jpeg", 0.93).split(",")[1]), (c) =>
      c.charCodeAt(0),
    );
    offsets[n + 2] = size;
    add(
      n +
        2 +
        " 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
        jpg.length +
        " >>\nstream\n",
    );
    add(jpg);
    add("\nendstream\nendobj\n");
  }
  function line(value) {
    if (y > 1650) {
      finish();
      begin();
    }
    ctx.fillText(value, 76, y);
    y += 42;
  }
  begin();
  for (const paragraph of text.split("\n")) {
    let row = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (ctx.measureText(row + word).width > 1088) {
        line(row);
        row = "";
      }
      if (ctx.measureText(word).width > 1088) {
        for (const { segment } of new Intl.Segmenter().segment(word)) {
          if (ctx.measureText(row + segment).width > 1088) {
            line(row);
            row = "";
          }
          row += segment;
        }
      } else row += word;
    }
    line(row);
  }
  finish();
  object(2, "<< /Type /Pages /Count " + pages.length + " /Kids [" + pages.join(" ") + "] >>");
  const start = size;
  add("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  for (const n of offsets.slice(1)) add(String(n).padStart(10, "0") + " 00000 n \n");
  add("trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + start + "\n%%EOF");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(chunks, { type: "application/pdf" }));
  a.download = "Medicare-summary.pdf";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
