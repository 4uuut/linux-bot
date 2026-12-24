require("dotenv").config();

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Variabel ${name} belum diisi.`);
  }
  return value;
}

module.exports = {
  token: required("DISCORD_TOKEN"),
  applicationId: process.env.DISCORD_APPLICATION_ID?.trim(),
  guildId: process.env.DISCORD_GUILD_ID?.trim(),
  adminRoleId: process.env.DISCORD_ADMIN_ROLE_ID?.trim(),
  dataPath: process.env.VIENNA_DATA_PATH?.trim(),
  welcomeBackgroundUrl: process.env.WELCOME_BACKGROUND_URL?.trim(),
  verifyBannerUrl: process.env.VERIFY_BANNER_URL?.trim(),
  paymentLogImageUrl: process.env.PAYMENT_LOG_IMAGE_URL?.trim(),
  paymentLogStoreName: process.env.PAYMENT_LOG_STORE_NAME?.trim() || "Aurevien Store",
  ticketBannerUrl: process.env.TICKET_BANNER_URL?.trim(),
  qrisImageUrl: process.env.QRIS_IMAGE_URL?.trim(),
};
