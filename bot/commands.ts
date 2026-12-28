import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';

export function buildViennaSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName('ping')
      .setDescription('Cek latensi gateway dan uptime 24/7 bot'),
    new SlashCommandBuilder()
      .setName('help')
      .setDescription('Lihat daftar lengkap perintah Guard Sistem Linux Store'),
    new SlashCommandBuilder()
      .setName('serverinfo')
      .setDescription('Tampilkan statistik ringkas server Discord ini'),
    new SlashCommandBuilder()
      .setName('userinfo')
      .setDescription('Tampilkan informasi akun member')
      .addUserOption((opt) =>
        opt.setName('target').setDescription('Member yang ingin dicek').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('poll')
      .setDescription('Buat voting cepat dengan reaksi 1️⃣ dan 2️⃣')
      .addStringOption((opt) =>
        opt.setName('pertanyaan').setDescription('Pertanyaan voting').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('opsi1').setDescription('Pilihan pertama').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('opsi2').setDescription('Pilihan kedua').setRequired(true)
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
    new SlashCommandBuilder()
      .setName('say')
      .setDescription('Kirim pesan atas nama bot (khusus moderator)')
      .addStringOption((opt) =>
        opt.setName('pesan').setDescription('Isi pesan yang dikirim').setRequired(true)
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    new SlashCommandBuilder()
      .setName('set')
      .setDescription('Konfigurasi panel dan channel utama Guard Sistem Linux Store')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('welcome')
          .setDescription('Atur channel dan pesan welcome member baru')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel welcome')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(true)
          )
          .addStringOption((opt) =>
            opt.setName('judul').setDescription('Judul welcome (opsional)').setRequired(false)
          )
          .addStringOption((opt) =>
            opt.setName('deskripsi').setDescription('Deskripsi welcome, gunakan {user} (opsional)').setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('ticket')
          .setDescription('Atur panel tiket, kategori, Member role, dan Purchase Log')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel tujuan panel tiket')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('verify')
          .setDescription('Pasang panel verifikasi & atur role verifikasi')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel panel verifikasi')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(true)
          )
          .addRoleOption((opt) =>
            opt.setName('role').setDescription('Role yang diberikan setelah verifikasi').setRequired(true)
          )
          .addRoleOption((opt) =>
            opt.setName('reset_role').setDescription('Role yang diizinkan memakai /reset verif').setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('order')
          .setDescription('Pilih channel tujuan tombol ORDER pada pricelist')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel pemesanan / tiket')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(true)
          )
      ),

    new SlashCommandBuilder()
      .setName('panel')
      .setDescription('Kirim ulang panel tersimpan')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub.setName('verif').setDescription('Kirim ulang panel verifikasi dari pengaturan tersimpan')
      )
      .addSubcommand((sub) =>
        sub.setName('ticket').setDescription('Kirim ulang panel Ticket Center dari pengaturan tersimpan')
      ),

    new SlashCommandBuilder()
      .setName('reset')
      .setDescription('Reset status member')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
      .addSubcommand((sub) =>
        sub
          .setName('verif')
          .setDescription('Hapus status verifikasi dan cooldown member')
          .addUserOption((opt) =>
            opt.setName('anggota').setDescription('Member manusia yang akan direset').setRequired(true)
          )
      ),

    new SlashCommandBuilder()
      .setName('inviter')
      .setDescription('Atur channel dan template pesan inviter')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel log undangan')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true)
      ),

    new SlashCommandBuilder()
      .setName('welcome')
      .setDescription('Uji coba atau aktif/nonaktifkan kartu Welcome member baru (Manage Server)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand((sub) =>
        sub
          .setName('test')
          .setDescription('Kirim pratinjau pesan & banner Welcome sekarang')
          .addUserOption((opt) =>
            opt.setName('anggota').setDescription('Member contoh (opsional)').setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('toggle')
          .setDescription('Aktifkan atau matikan fitur Welcome otomatis')
          .addBooleanOption((opt) =>
            opt.setName('aktif').setDescription('Status aktif Welcome').setRequired(true)
          )
      ),

    new SlashCommandBuilder()
      .setName('invites')
      .setDescription('Cek jumlah invite member atau leaderboard top inviter server')
      .addUserOption((opt) =>
        opt.setName('anggota').setDescription('Member yang ingin dicek (kosongkan untuk leaderboard)').setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('inviter-test')
      .setDescription('Kirim contoh log undangan ke channel Inviter Log tersimpan (Manage Server)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addUserOption((opt) =>
        opt.setName('anggota').setDescription('Member yang bergabung (opsional)').setRequired(false)
      )
      .addUserOption((opt) =>
        opt.setName('pengundang').setDescription('Member pengundang (opsional)').setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('announcement')
      .setDescription('Buat pengumuman dengan pratinjau kartu')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel tujuan pengumuman')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true)
      ),

    new SlashCommandBuilder()
      .setName('edit-pesan')
      .setDescription('Ubah template pesan Payment Log (Manage Server)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('pricelist')
      .setDescription('Buat & kirim kartu pricelist dengan tombol Buy otomatis buka tiket (Manage Server)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('qrist')
      .setDescription('Buat invoice pembayaran QRIS manual di channel ini'),

    new SlashCommandBuilder()
      .setName('acc')
      .setDescription('Persetujuan admin')
      .addSubcommand((sub) =>
        sub.setName('payment').setDescription('Setujui 1 transaksi QRIS pending di channel ini')
      ),

    new SlashCommandBuilder()
      .setName('paymentlog')
      .setDescription('Kirim kartu Purchase Log resmi ke channel Payment Log (Manage Server)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addUserOption((opt) =>
        opt.setName('pembeli').setDescription('Member pembeli').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('item').setDescription('Nama produk / layanan').setRequired(true)
      )
      .addIntegerOption((opt) =>
        opt
          .setName('total')
          .setDescription('Total harga dalam Rupiah (contoh: 40000)')
          .setMinValue(0)
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('kode').setDescription('Kode tiket/order (opsional, misal DWGBM)').setRequired(false)
      )
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel tujuan (kosongkan untuk memakai channel Purchase Log tersimpan)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('hapus')
      .setDescription('Hapus pesan di channel ini')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addSubcommand((sub) =>
        sub
          .setName('chat')
          .setDescription('Hapus pesan (kosongkan jumlah untuk seluruh riwayat channel)')
          .addIntegerOption((opt) =>
            opt
              .setName('jumlah')
              .setDescription('Jumlah pesan yang dihapus (kosongkan untuk semua)')
              .setMinValue(1)
              .setMaxValue(2147483647)
              .setRequired(false)
          )
      ),

    new SlashCommandBuilder()
      .setName('set-modrole')
      .setDescription('Atur role moderator untuk perintah moderasi & pengecualian AutoMod')
      .addRoleOption((opt) => opt.setName('role').setDescription('Role moderator').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('set-modlog')
      .setDescription('Atur channel log kasus moderasi & AutoMod')
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel modlog')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(true)
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('mod-config')
      .setDescription('Aktifkan atau nonaktifkan filter AutoMod')
      .addStringOption((opt) =>
        opt
          .setName('filter')
          .setDescription('Filter AutoMod')
          .setRequired(true)
          .addChoices(
            { name: 'Anti-Spam (4 pesan / 5 detik)', value: 'antiSpam' },
            { name: 'Anti-Phishing / Scam & Malware', value: 'antiPhishing' },
            { name: 'Anti-Porn / NSFW Link & Image', value: 'antiPorn' },
            { name: 'Anti-Image Spam (Flood Media)', value: 'antiImageSpam' },
            { name: 'Anti-Link (http/https/www)', value: 'antiLink' },
            { name: 'Mention Spam (5+ mention)', value: 'mentionSpam' },
            { name: 'Discord Invite Link', value: 'inviteFilter' }
          )
      )
      .addBooleanOption((opt) => opt.setName('aktif').setDescription('Status aktif').setRequired(true))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('set-punishment')
      .setDescription('Atur hukuman AutoMod per aturan')
      .addStringOption((opt) =>
        opt
          .setName('filter')
          .setDescription('Aturan AutoMod')
          .setRequired(true)
          .addChoices(
            { name: 'Anti-Spam', value: 'antiSpam' },
            { name: 'Anti-Phishing / Scam', value: 'antiPhishing' },
            { name: 'Anti-Porn / NSFW Link & Image', value: 'antiPorn' },
            { name: 'Anti-Image Spam', value: 'antiImageSpam' },
            { name: 'Anti-Link', value: 'antiLink' },
            { name: 'Mention Spam', value: 'mentionSpam' },
            { name: 'Discord Invite', value: 'inviteFilter' }
          )
      )
      .addStringOption((opt) =>
        opt
          .setName('hukuman')
          .setDescription('Jenis hukuman')
          .setRequired(true)
          .addChoices(
            { name: 'Warning', value: 'warn' },
            { name: 'Timeout (10 menit)', value: 'timeout' },
            { name: 'Kick', value: 'kick' },
            { name: 'Ban', value: 'ban' }
          )
      )
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('server-scan')
      .setDescription('Pindai otomatis struktur kategori, channel, dan role server ini')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Berikan peringatan ke member')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true))
      .addStringOption((opt) => opt.setName('alasan').setDescription('Alasan peringatan').setRequired(true)),

    new SlashCommandBuilder()
      .setName('warnings')
      .setDescription('Lihat daftar peringatan milik member')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true)),

    new SlashCommandBuilder()
      .setName('clear-warnings')
      .setDescription('Bersihkan daftar peringatan aktif milik member')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true)),

    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Timeout member dalam durasi menit')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true))
      .addIntegerOption((opt) =>
        opt
          .setName('menit')
          .setDescription('Durasi menit (1–40320)')
          .setMinValue(1)
          .setMaxValue(40320)
          .setRequired(true)
      )
      .addStringOption((opt) => opt.setName('alasan').setDescription('Alasan timeout').setRequired(false)),

    new SlashCommandBuilder()
      .setName('untimeout')
      .setDescription('Cabut timeout member')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true))
      .addStringOption((opt) => opt.setName('alasan').setDescription('Alasan').setRequired(false)),

    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Keluarkan member dari server')
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true))
      .addStringOption((opt) => opt.setName('alasan').setDescription('Alasan kick').setRequired(false)),

    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Ban member dari server')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Target member').setRequired(true))
      .addStringOption((opt) => opt.setName('alasan').setDescription('Alasan ban').setRequired(false)),

    new SlashCommandBuilder()
      .setName('unban')
      .setDescription('Cabut ban berdasarkan User ID')
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((opt) => opt.setName('user_id').setDescription('Discord User ID').setRequired(true))
      .addStringOption((opt) => opt.setName('alasan').setDescription('Alasan unban').setRequired(false)),

    new SlashCommandBuilder()
      .setName('modlogs')
      .setDescription('Lihat kasus moderasi terbaru di server')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) => opt.setName('anggota').setDescription('Filter member tertentu').setRequired(false)),

    new SlashCommandBuilder()
      .setName('case')
      .setDescription('Lihat detail satu nomor kasus moderasi')
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addIntegerOption((opt) => opt.setName('nomor').setDescription('Nomor kasus').setMinValue(1).setRequired(true)),

    // Voice & Music Player commands
    new SlashCommandBuilder()
      .setName('join')
      .setDescription('Ajak bot masuk ke voice channel tempat kamu berada atau yang dipilih')
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Voice channel tujuan (opsional)')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
          .setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('leave')
      .setDescription('Hentikan musik dan keluarkan bot dari voice channel'),

    new SlashCommandBuilder()
      .setName('play')
      .setDescription('Putar lagu dari YouTube, Spotify, SoundCloud, link audio, atau judul lagu')
      .addStringOption((opt) =>
        opt
          .setName('lagu')
          .setDescription('Link YouTube/Spotify/SoundCloud/MP3 atau ketik judul lagu')
          .setRequired(true)
      ),

    new SlashCommandBuilder()
      .setName('pause')
      .setDescription('Jeda lagu yang sedang diputar'),

    new SlashCommandBuilder()
      .setName('resume')
      .setDescription('Lanjutkan pemutaran lagu yang dijeda'),

    new SlashCommandBuilder()
      .setName('skip')
      .setDescription('Lewati ke lagu berikutnya di antrean'),

    new SlashCommandBuilder()
      .setName('stop')
      .setDescription('Hentikan lagu dan kosongkan antrean (bot tetap di voice channel)'),

    new SlashCommandBuilder()
      .setName('queue')
      .setDescription('Lihat lagu yang sedang diputar dan daftar antrean'),

    new SlashCommandBuilder()
      .setName('nowplaying')
      .setDescription('Tampilkan info lagu yang sedang diputar dengan tombol kontrol'),

    new SlashCommandBuilder()
      .setName('volume')
      .setDescription('Atur volume musik bot (1–150%)')
      .addIntegerOption((opt) =>
        opt
          .setName('persen')
          .setDescription('Level volume (1–150)')
          .setMinValue(1)
          .setMaxValue(150)
          .setRequired(true)
      ),

    new SlashCommandBuilder()
      .setName('loop')
      .setDescription('Atur mode pengulangan lagu atau antrean')
      .addStringOption((opt) =>
        opt
          .setName('mode')
          .setDescription('Pilih mode loop')
          .setRequired(true)
          .addChoices(
            { name: 'Mati (Off)', value: 'off' },
            { name: 'Ulangi 1 Lagu', value: 'track' },
            { name: 'Ulangi Semua Antrean', value: 'queue' }
          )
      ),

    new SlashCommandBuilder()
      .setName('shuffle')
      .setDescription('Acak urutan lagu di antrean'),

    new SlashCommandBuilder()
      .setName('autoplay')
      .setDescription('Otomatis putar lagu random/terkait saat antrean habis')
      .addStringOption((opt) =>
        opt
          .setName('mode')
          .setDescription('Pilih on/off (kosongkan untuk toggle)')
          .setRequired(false)
          .addChoices(
            { name: 'Aktif (ON)', value: 'on' },
            { name: 'Mati (OFF)', value: 'off' }
          )
      ),

    new SlashCommandBuilder()
      .setName('247')
      .setDescription('Aktifkan/matikan mode musik 24 jam nonstop (Admin / Manage Server)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((opt) =>
        opt
          .setName('mode')
          .setDescription('Pilih on/off (kosongkan untuk toggle)')
          .setRequired(false)
          .addChoices(
            { name: 'Aktif (ON)', value: 'on' },
            { name: 'Mati (OFF)', value: 'off' }
          )
      ),

    new SlashCommandBuilder()
      .setName('rekap')
      .setDescription('Lihat rekap omset, produk terlaris, dan penjualan per penjual/PJ')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    new SlashCommandBuilder()
      .setName('toko')
      .setDescription('Atur atau cek status toko (Buka / Tutup)')
      .addSubcommand((sub) =>
        sub.setName('buka').setDescription('Tandai toko sedang BUKA dan perbarui channel status')
      )
      .addSubcommand((sub) =>
        sub
          .setName('tutup')
          .setDescription('Tandai toko sedang TUTUP dan perbarui channel status')
          .addStringOption((opt) =>
            opt
              .setName('pesan')
              .setDescription('Pesan penutupan toko (opsional)')
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub.setName('status').setDescription('Cek status toko saat ini')
      ),

    new SlashCommandBuilder()
      .setName('promo')
      .setDescription('Kelola atau pakai kode promo / kupon diskon toko')
      .addSubcommand((sub) =>
        sub.setName('list').setDescription('Lihat daftar kode promo yang sedang aktif')
      )
      .addSubcommand((sub) =>
        sub
          .setName('pakai')
          .setDescription('Terapkan kode promo ke invoice tiket pembelian ini')
          .addStringOption((opt) =>
            opt.setName('kode').setDescription('Kode promo (misal: HEMAT10)').setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('buat')
          .setDescription('Buat kode promo baru (khusus Admin)')
          .addStringOption((opt) =>
            opt.setName('kode').setDescription('Kode unik 3-24 huruf/angka').setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName('tipe')
              .setDescription('Jenis potongan')
              .setRequired(true)
              .addChoices(
                { name: 'Persen (%)', value: 'percent' },
                { name: 'Nominal Tetap (Rp)', value: 'fixed' }
              )
          )
          .addIntegerOption((opt) =>
            opt.setName('nilai').setDescription('Besaran diskon (% atau Rupiah)').setMinValue(1).setRequired(true)
          )
          .addIntegerOption((opt) =>
            opt.setName('min_belanja').setDescription('Minimal belanja dalam Rupiah (opsional)').setMinValue(0).setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('kuota').setDescription('Batas pemakaian, 0 = tanpa batas').setMinValue(0).setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('hari_berlaku').setDescription('Masa aktif dalam hari (opsional)').setMinValue(1).setMaxValue(365).setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('hapus')
          .setDescription('Hapus kode promo (khusus Admin)')
          .addStringOption((opt) =>
            opt.setName('kode').setDescription('Kode promo yang akan dihapus').setRequired(true)
          )
      ),

    new SlashCommandBuilder()
      .setName('poin')
      .setDescription('Cek poin loyalitas dan pelanggan setia (VIP)')
      .addSubcommand((sub) =>
        sub
          .setName('cek')
          .setDescription('Cek poin dan tier loyalitas pembeli')
          .addUserOption((opt) =>
            opt.setName('user').setDescription('Member yang ingin dicek (opsional)').setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub.setName('top').setDescription('Lihat leaderboard pelanggan setia')
      ),

    new SlashCommandBuilder()
      .setName('level')
      .setDescription('Sistem Level, XP, Poin & Tukar Hadiah Diskon Robux / Role')
      .addSubcommand((sub) =>
        sub
          .setName('cek')
          .setDescription('Cek level, XP, progres, dan saldo poin kamu atau member lain')
          .addUserOption((opt) =>
            opt.setName('user').setDescription('Member yang ingin dicek (opsional)').setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub.setName('top').setDescription('Lihat leaderboard XP & Level server')
      )
      .addSubcommand((sub) =>
        sub.setName('info').setDescription('Lihat cara mendapatkan XP, daftar role level, dan katalog tukar poin')
      )
      .addSubcommand((sub) =>
        sub.setName('tukar').setDescription('Tukar poin Level menjadi diskon Robux (voucher) atau role')
      )
      .addSubcommand((sub) =>
        sub.setName('setup-roles').setDescription('Buat otomatis 5 role reward Level di server ini (khusus Admin)')
      )
      .addSubcommand((sub) =>
        sub
          .setName('panel')
          .setDescription('Kirim panel info Cara Dapat XP & Daftar Role Level ke channel (khusus Admin)')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel tujuan panel')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('log-channel')
          .setDescription('Atur channel tujuan Level Log (khusus Admin)')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel Level Log')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('add-xp')
          .setDescription('Tambah atau kurangi XP/poin member (khusus Admin)')
          .addUserOption((opt) => opt.setName('user').setDescription('Member target').setRequired(true))
          .addIntegerOption((opt) => opt.setName('xp').setDescription('Jumlah XP (+/-)').setRequired(true))
          .addIntegerOption((opt) =>
            opt.setName('poin').setDescription('Jumlah poin (+/-), kosongkan = ikut XP').setRequired(false)
          )
          .addStringOption((opt) => opt.setName('alasan').setDescription('Catatan log').setRequired(false))
      )
      .addSubcommand((sub) =>
        sub
          .setName('reset')
          .setDescription('Reset XP & poin member atau seluruh data level server (khusus Admin)')
          .addUserOption((opt) =>
            opt.setName('user').setDescription('Member yang di-reset (kosongkan jika reset semua)').setRequired(false)
          )
          .addBooleanOption((opt) =>
            opt.setName('semua').setDescription('Centang true untuk reset semua member di server ini').setRequired(false)
          )
      ),

    new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription('Giveaway Weighted Fair-Draw (Bonus Role Level, Invite & Pembeli Setia)')
      .addSubcommand((sub) =>
        sub
          .setName('buat')
          .setDescription('Buat giveaway baru dengan bonus tiket & auto-undian (khusus Admin)')
          .addStringOption((opt) =>
            opt.setName('hadiah').setDescription('Nama hadiah giveaway (mis: 200 Robux / Voucher)').setRequired(true)
          )
          .addIntegerOption((opt) =>
            opt.setName('durasi_menit').setDescription('Durasi dalam menit (1 - 43200)').setMinValue(1).setMaxValue(43200).setRequired(true)
          )
          .addIntegerOption((opt) =>
            opt.setName('pemenang').setDescription('Jumlah pemenang (default 1)').setMinValue(1).setMaxValue(20).setRequired(false)
          )
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Channel tempat kartu giveaway dikirim (default channel ini)')
              .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
              .setRequired(false)
          )
          .addStringOption((opt) =>
            opt
              .setName('mode_hadiah')
              .setDescription('Jenis pengiriman hadiah otomatis')
              .setRequired(false)
              .addChoices(
                { name: 'Custom / Klaim Tiket', value: 'custom' },
                { name: 'Auto DM Voucher Diskon Robux', value: 'robux_voucher' },
                { name: 'Auto Berikan Role', value: 'role' }
              )
          )
          .addIntegerOption((opt) =>
            opt.setName('nominal_voucher').setDescription('Potongan Rupiah jika mode voucher (default 5000)').setMinValue(100).setRequired(false)
          )
          .addRoleOption((opt) =>
            opt.setName('role_hadiah').setDescription('Role yang diberikan jika mode Auto Role').setRequired(false)
          )
          .addRoleOption((opt) =>
            opt.setName('role_wajib').setDescription('Role wajib untuk ikut giveaway (opsional)').setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('min_level').setDescription('Syarat minimal Level XP (opsional)').setMinValue(0).setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('min_invite').setDescription('Syarat minimal jumlah invite (opsional)').setMinValue(0).setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('min_order').setDescription('Syarat minimal transaksi ACC (opsional)').setMinValue(0).setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('bonus_pembeli').setDescription('Bonus tiket untuk pembeli setia (default 2)').setMinValue(0).setMaxValue(20).setRequired(false)
          )
          .addIntegerOption((opt) =>
            opt.setName('klaim_menit').setDescription('Batas waktu klaim hadiah dalam menit (default 30)').setMinValue(0).setMaxValue(2880).setRequired(false)
          )
          .addStringOption((opt) =>
            opt.setName('banner').setDescription('URL gambar banner hadiah https:// (opsional)').setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub.setName('list').setDescription('Lihat daftar giveaway aktif & selesai di server ini')
      )
      .addSubcommand((sub) =>
        sub
          .setName('end')
          .setDescription('Akhiri giveaway lebih awal & undi pemenang sekarang (khusus Admin)')
          .addStringOption((opt) => opt.setName('id').setDescription('ID giveaway (mis: a1b2c3d4)').setRequired(true))
      )
      .addSubcommand((sub) =>
        sub
          .setName('reroll')
          .setDescription('Undi ulang pemenang giveaway yang sudah selesai (khusus Admin)')
          .addStringOption((opt) => opt.setName('id').setDescription('ID giveaway').setRequired(true))
      )
      .addSubcommand((sub) =>
        sub
          .setName('batal')
          .setDescription('Batalkan giveaway aktif (khusus Admin)')
          .addStringOption((opt) => opt.setName('id').setDescription('ID giveaway').setRequired(true))
      ),

    new SlashCommandBuilder()
      .setName('setup-toko')
      .setDescription('1-klik buat otomatis kategori, channel toko & role notifikasi')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addBooleanOption((opt) =>
        opt
          .setName('buat_role_notif')
          .setDescription('Buat otomatis role @Notif-Restock & @Notif-Promo (default ya)')
          .setRequired(false)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('kirim_panel')
          .setDescription('Sekaligus kirim Panel Order ke #panel-order (default ya)')
          .setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('hitung-robux')
      .setDescription('Kalkulator pajak Gamepass Roblox 30% (terima bersih / harga pasang)')
      .addIntegerOption((opt) =>
        opt.setName('jumlah').setDescription('Jumlah Robux').setMinValue(1).setMaxValue(10_000_000).setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName('mode')
          .setDescription('Mode perhitungan (default: terima bersih)')
          .setRequired(false)
          .addChoices(
            { name: 'Terima Bersih (hitung harga Gamepass)', value: 'net' },
            { name: 'Dari Harga Gamepass (hitung diterima bersih)', value: 'gross' }
          )
      ),

    new SlashCommandBuilder()
      .setName('qris-nominal')
      .setDescription('Buat gambar QRIS dinamis otomatis sesuai nominal tagihan')
      .addIntegerOption((opt) =>
        opt.setName('nominal').setDescription('Total Rupiah').setMinValue(1).setMaxValue(100_000_000).setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('kode_tiket').setDescription('Kode tiket opsional').setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('mode')
          .setDescription('Mode kompatibilitas QRIS (default: Dinamis 010212)')
          .addChoices(
            { name: 'Dinamis (010212)', value: 'dynamic' },
            { name: 'Statis + Nominal (010211)', value: 'static_amount' }
          )
          .setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('antrean')
      .setDescription('Lihat status antrean order dan estimasi waktu tunggu real-time'),

    new SlashCommandBuilder()
      .setName('saldo')
      .setDescription('Cek saldo deposit member, status reseller, atau kelola saldo (Admin)')
      .addSubcommand((sub) =>
        sub
          .setName('cek')
          .setDescription('Cek saldo deposit dan diskon reseller')
          .addUserOption((opt) =>
            opt.setName('member').setDescription('Member lain (khusus Admin)').setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName('tambah')
          .setDescription('Tambah saldo deposit member (khusus Admin)')
          .addUserOption((opt) => opt.setName('member').setDescription('Target member').setRequired(true))
          .addIntegerOption((opt) =>
            opt.setName('jumlah').setDescription('Nominal Rupiah').setMinValue(1).setMaxValue(100_000_000).setRequired(true)
          )
          .addStringOption((opt) => opt.setName('catatan').setDescription('Catatan deposit').setRequired(false))
      )
      .addSubcommand((sub) =>
        sub
          .setName('kurang')
          .setDescription('Kurangi saldo member (khusus Admin)')
          .addUserOption((opt) => opt.setName('member').setDescription('Target member').setRequired(true))
          .addIntegerOption((opt) =>
            opt.setName('jumlah').setDescription('Nominal Rupiah').setMinValue(1).setMaxValue(100_000_000).setRequired(true)
          )
          .addStringOption((opt) => opt.setName('catatan').setDescription('Catatan transaksi').setRequired(false))
      )
      .addSubcommand((sub) =>
        sub
          .setName('reseller')
          .setDescription('Aktifkan atau nonaktifkan status harga reseller (khusus Admin)')
          .addUserOption((opt) => opt.setName('member').setDescription('Target member').setRequired(true))
          .addBooleanOption((opt) => opt.setName('aktif').setDescription('Status reseller').setRequired(true))
      )
      .addSubcommand((sub) =>
        sub
          .setName('bayar')
          .setDescription('Bayar pesanan menggunakan saldo deposit milik sendiri')
          .addIntegerOption((opt) =>
            opt.setName('nominal').setDescription('Nominal Rupiah').setMinValue(1).setMaxValue(100_000_000).setRequired(true)
          )
          .addStringOption((opt) => opt.setName('catatan').setDescription('Nama produk / kode tiket').setRequired(false))
      ),

    new SlashCommandBuilder()
      .setName('notif-panel')
      .setDescription('Kirim panel tombol pilih role @Notif-Restock & @Notif-Promo (khusus Admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel tujuan (default channel saat ini)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      ),

    new SlashCommandBuilder()
      .setName('restock')
      .setDescription('Kirim pengumuman restock otomatis ping @Notif-Restock (khusus Admin)')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption((opt) => opt.setName('produk').setDescription('Nama produk yang restock').setRequired(true))
      .addStringOption((opt) => opt.setName('catatan').setDescription('Info stok / harga spesial').setRequired(false))
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Channel tujuan (opsional)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
          .setRequired(false)
      ),
  ];
}
