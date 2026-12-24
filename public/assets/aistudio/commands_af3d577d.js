const {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require("discord.js");

function buildCommands() {
  return [
    new SlashCommandBuilder()
      .setName("warn")
      .setDescription("Berikan warning kepada anggota")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Anggota yang menerima warning")
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan warning")
        .setMaxLength(500)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("warnings")
      .setDescription("Lihat warning aktif seorang anggota")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Anggota yang riwayat warning-nya dilihat")
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("clear-warnings")
      .setDescription("Hapus semua warning aktif seorang anggota")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Anggota yang warning aktifnya dihapus")
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan menghapus warning")
        .setMaxLength(500)
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("timeout")
      .setDescription("Beri timeout kepada anggota")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Anggota yang diberi timeout")
        .setRequired(true))
      .addIntegerOption((option) => option
        .setName("durasi")
        .setDescription("Durasi timeout dalam menit (1-40320)")
        .setMinValue(1)
        .setMaxValue(40320)
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan timeout")
        .setMaxLength(500)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("untimeout")
      .setDescription("Hapus timeout anggota")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Anggota yang timeout-nya dihapus")
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan menghapus timeout")
        .setMaxLength(500)
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("kick")
      .setDescription("Keluarkan anggota dari server")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Anggota yang dikeluarkan")
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan kick")
        .setMaxLength(500)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("ban")
      .setDescription("Ban pengguna dari server")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Pengguna yang di-ban")
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan ban")
        .setMaxLength(500)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("unban")
      .setDescription("Unban pengguna dari server")
      .setDefaultMemberPermissions(null)
      .addStringOption((option) => option
        .setName("user_id")
        .setDescription("Discord ID pengguna yang di-unban")
        .setRequired(true))
      .addStringOption((option) => option
        .setName("alasan")
        .setDescription("Alasan unban")
        .setMaxLength(500)
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("set-modlog")
      .setDescription("Atur channel log moderasi")
      .setDefaultMemberPermissions(null)
      .addChannelOption((option) => option
        .setName("channel")
        .setDescription("Channel log; kosongkan untuk menonaktifkan")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("modlogs")
      .setDescription("Lihat riwayat moderasi")
      .setDefaultMemberPermissions(null)
      .addUserOption((option) => option
        .setName("anggota")
        .setDescription("Filter berdasarkan anggota (opsional)")
        .setRequired(false))
      .addIntegerOption((option) => option
        .setName("jumlah")
        .setDescription("Jumlah case terbaru (1-10)")
        .setMinValue(1)
        .setMaxValue(10)
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("case")
      .setDescription("Lihat detail case moderasi")
      .setDefaultMemberPermissions(null)
      .addIntegerOption((option) => option
        .setName("id")
        .setDescription("Nomor case")
        .setMinValue(1)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("mod-config")
      .setDescription("Lihat atau atur filter AutoMod")
      .setDefaultMemberPermissions(null)
      .addBooleanOption((option) => option
        .setName("anti_spam")
        .setDescription("Deteksi spam (4 pesan dalam 5 detik)")
        .setRequired(false))
      .addBooleanOption((option) => option
        .setName("anti_link")
        .setDescription("Deteksi dan hapus tautan")
        .setRequired(false))
      .addBooleanOption((option) => option
        .setName("anti_mention")
        .setDescription("Deteksi spam mention (5 mention per pesan)")
        .setRequired(false))
      .addBooleanOption((option) => option
        .setName("anti_invite")
        .setDescription("Deteksi dan hapus undangan Discord")
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("set-modrole")
      .setDescription("Atur role moderator server")
      .setDefaultMemberPermissions(null)
      .addRoleOption((option) => option
        .setName("role")
        .setDescription("Role moderator; kosongkan untuk menghapus")
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("set-punishment")
      .setDescription("Atur hukuman untuk pelanggaran AutoMod")
      .setDefaultMemberPermissions(null)
      .addStringOption((option) => option
        .setName("aturan")
        .setDescription("Jenis pelanggaran")
        .setRequired(true)
        .addChoices(
          { name: "Spam", value: "spam" },
          { name: "Tautan", value: "link" },
          { name: "Spam mention", value: "mention" },
          { name: "Undangan Discord", value: "invite" },
        ))
      .addStringOption((option) => option
        .setName("hukuman")
        .setDescription("Tindakan otomatis")
        .setRequired(true)
        .addChoices(
          { name: "Warning", value: "warn" },
          { name: "Timeout", value: "timeout" },
          { name: "Kick", value: "kick" },
          { name: "Ban", value: "ban" },
        ))
      .addIntegerOption((option) => option
        .setName("durasi")
        .setDescription("Durasi timeout dalam menit (default 10)")
        .setMinValue(1)
        .setMaxValue(40320)
        .setRequired(false)),
    new SlashCommandBuilder()
      .setName("set")
      .setDescription("Atur konfigurasi server")
      .setDefaultMemberPermissions(null)
      .addSubcommand((subcommand) => subcommand
        .setName("welcome")
        .setDescription("Atur channel dan pesan untuk member baru")
        .addChannelOption((option) => option
          .setName("channel")
          .setDescription("Channel tempat pesan member baru dikirim")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true))
        .addStringOption((option) => option
          .setName("judul")
          .setDescription("Judul, {user}; emoji :nama: atau <:nama:id>")
          .setMaxLength(256)
          .setRequired(false))
        .addStringOption((option) => option
          .setName("deskripsi")
          .setDescription("Deskripsi, {user}; emoji :nama: atau <:nama:id>")
          .setMaxLength(1500)
          .setRequired(false)))
      .addSubcommand((subcommand) => subcommand
        .setName("ticket")
        .setDescription("Atur panel ticket, kategori, role, dan channel log pembayaran")
        .addChannelOption((option) => option
          .setName("channel")
          .setDescription("Channel teks tempat panel ticket dikirim")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true)))
      .addSubcommand((subcommand) => subcommand
        .setName("verify")
        .setDescription("Atur panel, role verifikasi, dan role yang dapat mereset verifikasi")
        .addChannelOption((option) => option
          .setName("channel")
          .setDescription("Channel teks tempat panel verifikasi dikirim")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true))
        .addRoleOption((option) => option
          .setName("role")
          .setDescription("Role yang diberikan setelah verifikasi")
          .setRequired(true))
        .addRoleOption((option) => option
          .setName("reset_role")
          .setDescription("Role yang diizinkan menggunakan /reset verif")
          .setRequired(true)))
      .addSubcommand((subcommand) => subcommand
        .setName("order")
        .setDescription("Atur channel tujuan tombol ORDER pada pricelist")
        .addChannelOption((option) => option
          .setName("channel")
          .setDescription("Channel teks tujuan pelanggan untuk melakukan pemesanan")
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true))),
    new SlashCommandBuilder()
      .setName("inviter")
      .setDescription("Atur pesan informasi inviter untuk member baru")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption((option) => option
        .setName("channel")
        .setDescription("Pilih channel untuk pesan inviter")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("panel")
      .setDescription("Atur panel server")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((subcommand) => subcommand
        .setName("verif")
        .setDescription("Kirim ulang panel verifikasi dengan pengaturan tersimpan")),
    new SlashCommandBuilder()
      .setName("reset")
      .setDescription("Reset data verifikasi anggota")
      .setDefaultMemberPermissions(null)
      .addSubcommand((subcommand) => subcommand
        .setName("verif")
        .setDescription("Hapus data verifikasi dan role dari satu anggota")
        .addUserOption((option) => option
          .setName("anggota")
          .setDescription("Anggota yang verifikasinya akan di-reset")
          .setRequired(true))),
    new SlashCommandBuilder()
      .setName("announcement")
      .setDescription("Buat pengumuman dengan atau tanpa embed")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption((option) => option
        .setName("channel")
        .setDescription("Channel tujuan pengumuman")
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)),
    new SlashCommandBuilder()
      .setName("pricelist")
      .setDescription("Buat dan kirim pricelist toko")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
    new SlashCommandBuilder()
      .setName("qrist")
      .setDescription("Buat tagihan QRIS")
      .setDefaultMemberPermissions(null),
    new SlashCommandBuilder()
      .setName("acc")
      .setDescription("Setujui pembayaran dengan bukti yang sudah dikirim")
      .setDefaultMemberPermissions(null)
      .addSubcommand((subcommand) => subcommand
        .setName("payment")
        .setDescription("Setujui pembayaran QRIS di channel ini")),
    new SlashCommandBuilder()
      .setName("hapus")
      .setDescription("Hapus pesan dari channel (juga tersedia sebagai !hapus[:jumlah])")
      .setDefaultMemberPermissions(null)
      .addSubcommand((subcommand) => subcommand
        .setName("chat")
        .setDescription("Hapus sejumlah pesan atau seluruh riwayat channel ini")
        .addIntegerOption((option) => option
          .setName("jumlah")
          .setDescription("Jumlah pesan; kosongkan untuk menghapus seluruh riwayat")
          .setMinValue(1)
          .setMaxValue(2147483647)
          .setRequired(false))),
    new SlashCommandBuilder()
      .setName("edit-pesan")
      .setDescription("Atur template pesan Components V2 yang dibuat bot")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),
  ];
}

module.exports = { buildCommands };