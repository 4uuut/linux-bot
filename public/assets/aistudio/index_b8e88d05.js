const { client, startBot } = require("./src/index.js");

const shutdown = () => {
  console.log("Menutup bot...");
  client.destroy();
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

startBot().catch((error) => {
  console.error("Startup bot gagal:", error.message);
  process.exitCode = 1;
});
