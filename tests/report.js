const assert = require("node:assert/strict");
const { extract, parse } = require("../backend/services/report");
function fixture() {
  const content = "BT /F1 18 Tf 30 690 Td (Sample 9 U/L 5 - 10) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + content.length + " >>\nstream\n" + content + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  return Buffer.from(
    pdf + xref + "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + pdf.length + "\n%%EOF\n",
  );
}
async function test() {
  const data = await extract("data:application/pdf;base64," + fixture().toString("base64"), "en");
  assert.equal(data.rows[0].value, "9");
  assert.equal(data.rows[0].outside, false);
  assert.equal(parse(["Unknown 12"])[0].uncertain, true);
  assert.equal(parse(["Sample ১২ U ৫-১০"])[0].outside, true);
  assert.equal(parse(["Sample ६ U ५-१०"])[0].outside, false);
  console.log("PDF text extraction and numeric range checks passed");
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
