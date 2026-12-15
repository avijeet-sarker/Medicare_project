const sharp = require("sharp");
const { check } = require("../middleware/security");
module.exports = async function image(value, size) {
  check(
    typeof value === "string" && /^data:image\/(jpeg|png);base64,/.test(value),
    "Choose a JPEG or PNG image",
    400,
  );
  const bytes = Buffer.from(value.split(",")[1], "base64");
  check(bytes.length <= 3 * 1024 * 1024, "Maximum file size is 3 MB", 400);
  try {
    const img = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
    if (!["jpeg", "png"].includes((await img.metadata()).format)) throw Error();
    return await img
      .rotate()
      .resize(size, size, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg({ quality: 92 })
      .toBuffer();
  } catch {
    check(false, "Invalid or oversized image", 400);
  }
};
