const mail = require("nodemailer"),
  e = process.env;
module.exports = async function send(to, token) {
  const link = e.APP_URL + "/forgot-password.html#" + token;
  const transport = mail.createTransport({
    host: e.SMTP_HOST,
    port: +e.SMTP_PORT || 587,
    secure: e.SMTP_PORT === "465",
    requireTLS: e.NODE_ENV !== "test",
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASSWORD } : undefined,
  });
  await transport.sendMail({
    from: e.SMTP_FROM,
    to,
    subject: "Reset your Medicare password",
    text:
      "This single-use link expires in 15 minutes. Ignore this email if you did not request it.\n" +
      link,
  });
};
