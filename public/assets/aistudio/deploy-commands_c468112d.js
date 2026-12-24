const { REST, Routes } = require("discord.js");
const config = require("./config");
const { buildCommands } = require("./commands");

async function deployCommands(rest = new REST({ version: "10" }).setToken(config.token)) {
  if (!config.applicationId || !config.guildId) {
    throw new Error("DISCORD_APPLICATION_ID dan DISCORD_GUILD_ID wajib diisi untuk deploy command guild.");
  }

  await rest.put(
    Routes.applicationGuildCommands(config.applicationId, config.guildId),
    { body: buildCommands().map((command) => command.toJSON()) },
  );
  console.log("Slash command guild berhasil didaftarkan.");
}

if (require.main === module) {
  deployCommands().catch((error) => {
    console.error("Pendaftaran slash command gagal:", error.message);
    process.exitCode = 1;
  });
}

module.exports = { deployCommands };
