import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { Download, FileCode2, Upload } from 'lucide-react';

interface UpdateBundlePanelProps {
  onRefresh: () => Promise<void>;
}

interface ImportSummary {
  format: 'env' | 'json' | 'command_script';
  updatedSettingsCount: number;
  updatedGuildFieldsCount: number;
  upsertedCommandsCount: number;
  upsertedRespondersCount: number;
  skippedSecretKeys: string[];
  warnings: string[];
}

const PRESET_SCRIPTS: Array<{
  id: string;
  label: string;
  fileName: string;
  content: string;
}> = [
  {
    id: 'vienna-asli',
    label: 'Template Script Guard Sistem Linux Store',
    fileName: 'vienna-script-asli.txt',
    content: `# Preset Resmi Script Guard Sistem Linux Store (Welcome, Ticket Center, Payment Log & AutoMod)
set: storeName = Linux Store
set: prefix = !
set: activity = Watching | Linux Store 24/7

# 1. Welcome Banner & Pesan
set: welcomeTitle = 𝑾𝒆𝒍𝒄𝒐𝒎𝒆, {user}!\\nTo the Royal House Vallencourt.

# 2. Inviter Log
set: inviterTemplate = ୨୧ · ❀ **Welcome to {server}** ❀ · ୨୧\\n⌘ **Welcome :** {user}\\n☸ **Invited by :** {userinvite}\\n✿ **Total Invite :** {total}

# 3. Ticket Center Panel (Components V2)
set: ticketTitle = ୨୧ 𝐓𝐢𝐜𝐤𝐞𝐭 𝐂𝐞𝐧𝐭𝐞𝐫
set: ticketDescription = **Choose a button below:**\\n * <:purn:>  Buy — Purchase products or services.\\n * <:warn:>  Report — Submit a report or complaint.\\n * <:asking:>  Ask — Ask questions or get help.
set: ticketFooter = © Guard Sistem Linux Store — We Appreciate Your Support!

# 4. Purchase / Payment Log (/acc payment)
set: paymentLogTitle = {store} — {ticket}
set: paymentLogBody = **User**\\n└ » {user}\\n\\n**Item**\\n└ » {product}\\n\\n**Total**\\n└ » {amount}
set: paymentLogFooter = Pierre Store • Purchase Log • ✅ VERIFIED

# 5. AutoMod
set: autoMod = antiSpam:timeout, antiLink:warn, mentionSpam:timeout, inviteFilter:warn`,
  },
  {
    id: 'linux-store-full',
    label: 'Paket Lengkap Linux Store',
    fileName: 'linux-store-preset.txt',
    content: `# Paket Konfigurasi Lengkap Guard Sistem Linux Store — Linux Store
set: storeName = Linux Store
set: prefix = !
set: activity = Watching | Linux Store 24/7

# Template Payment Log (/acc payment)
set: paymentLogTitle = {store} — {ticket}
set: paymentLogBody = **User**\\n└ » {user}\\n\\n**Item**\\n└ » {product}\\n\\n**Total**\\n└ » {amount}
set: paymentLogFooter = Pierre Store • Purchase Log • ✅ VERIFIED

# Custom Commands Toko
!order | Panduan pemesanan produk | Untuk melakukan order, buka tiket **Buy** di panel tiket lalu tunggu admin mengirim invoice QRIS.
!qris | Cara pembayaran QRIS | Pembayaran resmi hanya lewat QRIS dari command \`/qrist\` di dalam channel tiket Buy. Kirim bukti transfer lewat tombol **Submit Payment Proof**.
!garansi | Ketentuan garansi layanan | Klaim garansi wajib menyertakan kode tiket (#kode) dan bukti Payment Log resmi dari Linux Store.
!jam | Jam layanan admin | Bot online 24 jam penuh. Admin memproses transaksi & ACC pembayaran setiap hari pukul 08.00 - 23.00 WIB.

# Auto-Reply Otomatis
auto: cara order | contains | Silakan klik tombol **Buy** pada panel tiket untuk membuka tiket pemesanan baru.
auto: bayar | contains | Pembayaran dilakukan via QRIS di dalam tiket Buy, lalu klik **Submit Payment Proof** setelah transfer.`,
  },
  {
    id: 'payment-log',
    label: 'Template Payment Log & QRIS',
    fileName: 'payment-log-preset.txt',
    content: `# Template Purchase / Payment Log (Linux Store)
set: storeName = Linux Store
set: paymentLogTitle = {store} — {ticket}
set: paymentLogBody = **User**\\n└ » {user}\\n\\n**Item**\\n└ » {product}\\n\\n**Total**\\n└ » {amount}
set: paymentLogFooter = Pierre Store • Purchase Log • ✅ VERIFIED
set: paymentLogImageUrl = https://cdn.discordapp.com/attachments/1512484369431003198/1563100863113732206/thanks_banner_585x75_uncut_v2.png?ex=6adc669e&is=6adb151e&hm=59a11e423fe8a72320c4c14c570c907883645f959d8ca9658367762d9ebf1ccf&

!invoice | Info invoice & bukti bayar | Admin membuat tagihan via \`/qrist\`. Buyer klik **Submit Payment Proof** lalu unggah screenshot transfer di channel tiket.
!accinfo | Info persetujuan pembayaran | Pembayaran hanya sah setelah admin menjalankan \`/acc payment\` atau \`/paymentlog\` hingga kartu muncul di Purchase Log.`,
  },
  {
    id: 'welcome-inviter',
    label: 'Script Welcome & Log Invite',
    fileName: 'welcome-inviter-preset.txt',
    content: `# Konfigurasi Welcome Banner & Log Invite (Royal House Vallencourt)
set: welcomeEnabled = true
set: welcomeChannelId = 1555821969687977984
set: welcomeTitle = 𝑾𝒆𝒍𝒄𝒐𝒎𝒆, {user}!\\nTo the Royal House Vallencourt.
set: welcomeMessage =

# Log Inviter (Otomatis mencatat pengundang & total invite)
set: inviterChannelId = 1555821969687977984
set: inviterTemplate = ୨୧ · ❀ **Welcome to {server}** ❀ · ୨୧\\n⌘ **Welcome :** {user}\\n☸ **Invited by :** {userinvite}\\n✿ **Total Invite :** {total}

!invites | Cek jumlah undangan member | Ketik \`/invites\` di Discord untuk melihat total invite atau leaderboard pengundang.`,
  },
  {
    id: 'moderation',
    label: 'Paket Moderasi & AutoMod',
    fileName: 'moderasi-automod-preset.txt',
    content: `# Konfigurasi AutoMod & Perintah Keamanan Server
set: autoMod = antiSpam:timeout, antiLink:warn, mentionSpam:timeout, inviteFilter:warn

!scam | Peringatan keamanan transaksi | Waspada penipuan! Admin Linux Store tidak pernah DM duluan meminta transfer di luar channel tiket resmi.
!verif | Panduan verifikasi member | Klik tombol **Verify** di panel verifikasi untuk mengatur nickname server Anda dan membuka semua channel.
auto: rekber | contains | Transaksi hanya diproses melalui sistem tiket resmi server ini oleh admin berwenang.`,
  },
];

export function UpdateBundlePanel({ onRefresh }: UpdateBundlePanelProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [content, setContent] = useState('');
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  function readSelectedFile(file: File) {
    setError(null);
    setSummary(null);
    if (file.size > 200_000) {
      setError('Ukuran file melebihi batas 200 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFileName(file.name);
      setContent(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => setError('Gagal membaca file dari perangkat.');
    reader.readAsText(file);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) readSelectedFile(file);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readSelectedFile(file);
  }

  async function handleApply() {
    if (!content.trim()) {
      setError('Pilih file atau muat salah satu skrip preset terlebih dahulu.');
      return;
    }
    setError(null);
    setSummary(null);
    setApplying(true);
    try {
      const res = await fetch('/api/bot/import-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: fileName || 'update.txt',
          content,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Gagal menerapkan file update.');
        return;
      }
      setSummary(data.summary as ImportSummary);
      await onRefresh();
    } catch {
      setError('Gagal menghubungi server.');
    } finally {
      setApplying(false);
    }
  }

  function loadPreset(preset: (typeof PRESET_SCRIPTS)[number]) {
    setFileName(preset.fileName);
    setContent(preset.content);
    setError(null);
    setSummary(null);
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="space-y-5 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Upload File Update &amp; Skrip Panel
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Muat preset siap pakai untuk Payment Log, Tiket, Welcome, dan AutoMod atau unggah file{' '}
              <code className="text-indigo-300">.json</code>, <code className="text-indigo-300">.env</code>, atau{' '}
              <code className="text-indigo-300">.txt</code> Anda sendiri.
            </p>
          </div>
          <a
            href="/api/bot/export-config"
            download="vienna-update.json"
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh Konfigurasi (.json)
          </a>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-300">
            Skrip Preset Siap Pakai (klik untuk memuat ke editor):
          </p>
          <div className="flex flex-wrap gap-2">
            {PRESET_SCRIPTS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => loadPreset(preset)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-indigo-500/60 hover:text-indigo-300"
              >
                <FileCode2 className="h-3.5 w-3.5 text-indigo-400" />
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-6 text-center transition-colors ${
            dragging
              ? 'border-indigo-500 bg-indigo-500/10'
              : 'border-slate-700 bg-slate-950/60'
          }`}
        >
          <Upload className="h-5 w-5 text-indigo-400" />
          <p className="mt-2.5 text-sm font-medium text-slate-200">
            {fileName ? `File aktif: ${fileName}` : 'Tarik file ke sini atau pilih dari perangkat'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Mendukung guilds.json, bundle .json, .env, dan skrip .txt · Maks 200 KB
          </p>
          <div className="mt-3">
            <input
              ref={inputRef}
              type="file"
              accept=".json,.txt,.env,.example,.conf,.md"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700"
            >
              Pilih File
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300">
            Editor / Pratinjau Skrip Sebelum Diterapkan
          </label>
          <textarea
            rows={11}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Pilih salah satu preset di atas atau unggah file .json / .env / .txt..."
            className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        {error && <p className="text-xs font-medium text-rose-400">{error}</p>}

        {summary && (
          <div className="space-y-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 text-xs text-slate-200">
            <p className="font-semibold text-emerald-300">
              Update berhasil diterapkan (format: {summary.format})
            </p>
            <p className="font-mono tabular-nums text-slate-300">
              {summary.updatedSettingsCount} pengaturan · {summary.updatedGuildFieldsCount} field server · {summary.upsertedCommandsCount} command · {summary.upsertedRespondersCount} auto-reply
            </p>
            {summary.skippedSecretKeys.length > 0 && (
              <p className="text-amber-300">
                Kunci rahasia dilewati otomatis demi keamanan ({summary.skippedSecretKeys.join(', ')}) — atur token hanya lewat Settings → Secrets.
              </p>
            )}
            {summary.warnings.length > 0 && (
              <p className="text-amber-300">{summary.warnings.join(' · ')}</p>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={applying}
          onClick={() => void handleApply()}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
        >
          <Upload className="h-4 w-4" />
          {applying ? 'Menerapkan Update...' : 'Terapkan Update Otomatis'}
        </button>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-5">
        <h2 className="text-base font-semibold text-slate-100">
          Panduan Penulisan Skrip Panel
        </h2>
        <div className="space-y-4 text-xs leading-relaxed text-slate-300">
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <p className="font-semibold text-slate-100">1. Template Payment Log &amp; Panel</p>
            <p className="mt-1 text-slate-400">
              Gunakan awalan <code className="text-indigo-300">set:</code> untuk mengatur Payment Log, Welcome, Tiket, Inviter, dan AutoMod (gunakan <code className="text-indigo-300">\n</code> untuk baris baru):
            </p>
            <pre className="mt-2 overflow-x-auto text-[11px] text-indigo-300">
{`set: storeName = Linux Store
set: paymentLogTitle = {store} — {ticket}
set: paymentLogBody = **User**\\n└ » {user}\\n\\n**Item**\\n└ » {product}\\n\\n**Total**\\n└ » {amount}
set: paymentLogFooter = Pierre Store • Purchase Log • ✅ VERIFIED
set: ticketTitle = ୨୧ 𝐓𝐢𝐜𝐤𝐞𝐭 𝐂𝐞𝐧𝐭𝐞𝐫
set: ticketFooter = © Guard Sistem Linux Store — We Appreciate Your Support!`}
            </pre>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <p className="font-semibold text-slate-100">2. Custom Command &amp; Auto-Reply</p>
            <pre className="mt-2 overflow-x-auto text-[11px] text-indigo-300">
{`!order | Panduan order | Buka tiket Buy lalu tunggu invoice QRIS.
auto: ready | contains | Semua layanan ready 24 jam!`}
            </pre>
          </div>

          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
            <p className="font-semibold text-slate-100">3. AutoMod &amp; Bundle JSON / .env</p>
            <pre className="mt-2 overflow-x-auto text-[11px] text-indigo-300">
{`set: autoMod = antiSpam:timeout, antiLink:warn, mentionSpam:timeout, inviteFilter:warn`}
            </pre>
            <p className="mt-2 text-slate-400">
              Anda juga dapat mengunduh file <code className="text-indigo-300">.json</code> lewat tombol di kiri, mengeditnya, lalu mengunggahnya kembali kapan saja.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
