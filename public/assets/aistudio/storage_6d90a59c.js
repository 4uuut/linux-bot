const fs = require("node:fs/promises");
const path = require("node:path");

function createStore(filePath = path.resolve(process.cwd(), "data", "guilds.json")) {
  let state = { guilds: {} };
  let writeQueue = Promise.resolve();

  async function load() {
    try {
      const contents = await fs.readFile(filePath, "utf8");
      const parsed = JSON.parse(contents);
      if (!parsed || !parsed.guilds || typeof parsed.guilds !== "object" || Array.isArray(parsed.guilds)) {
        throw new Error("Bentuk data penyimpanan guild tidak valid.");
      }
      state = parsed;
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
  }

  function getGuild(guildId) {
    return state.guilds[guildId] || {};
  }

  function persist() {
    const contents = JSON.stringify(state, null, 2);
    const directory = path.dirname(filePath);
    const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const write = async () => {
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(temporaryPath, contents, { encoding: "utf8", flag: "wx" });
      await fs.rename(temporaryPath, filePath);
    };
    const pending = writeQueue.then(write);
    writeQueue = pending.catch((error) => {
      console.error("Gagal menyimpan konfigurasi bot:", error);
    });
    return pending;
  }

  async function updateGuild(guildId, patch) {
    state.guilds[guildId] = { ...getGuild(guildId), ...patch };
    await persist();
    return getGuild(guildId);
  }

  return { getGuild, load, updateGuild };
}

module.exports = { createStore };
