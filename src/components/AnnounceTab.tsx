import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Send } from 'lucide-react';
import type { BotStatusSnapshot } from '../types';

interface AnnounceTabProps {
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void>;
}

export function AnnounceTab({ status, onRefresh }: AnnounceTabProps) {
  const allChannels = useMemo(
    () =>
      status.guilds.flatMap((g) =>
        g.channels
          .filter((ch) => ch.type === 'text')
          .map((ch) => ({
            id: ch.id,
            label: `${g.name} / #${ch.name}`,
          }))
      ),
    [status.guilds]
  );

  const [channelId, setChannelId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [asEmbed, setAsEmbed] = useState(true);
  const [embedColor, setEmbedColor] = useState('#4F46E5');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const effectiveChannelId = channelId || allChannels[0]?.id || '';

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSending(true);
    try {
      const res = await fetch('/api/bot/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: effectiveChannelId,
          title,
          message,
          asEmbed,
          embedColor,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal mengirim pesan.' });
        return;
      }
      setTitle('');
      setMessage('');
      setFeedback({ type: 'ok', text: 'Pengumuman berhasil dikirim ke channel Discord.' });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-7">
        <h2 className="text-base font-semibold text-slate-100">
          Siaran Pengumuman ke Channel
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Kirim pengumuman resmi langsung ke channel server Discord atas nama bot.
        </p>

        {!status.connected || allChannels.length === 0 ? (
          <div className="mt-6 rounded-lg border border-slate-800 bg-slate-950 p-6 text-sm text-slate-400">
            Bot belum terhubung ke server Discord mana pun. Pastikan{' '}
            <code className="text-indigo-300">DISCORD_BOT_TOKEN</code> sudah diatur di Secrets dan undang bot ke server Anda terlebih dahulu.
          </div>
        ) : (
          <form onSubmit={handleSend} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Channel Tujuan
              </label>
              <select
                value={effectiveChannelId}
                onChange={(e) => setChannelId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {allChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label}
                  </option>
                ))}
              </select>
            </div>

            {asEmbed && (
              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Judul Pengumuman (Opsional)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Pembaruan Server"
                  className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Isi Pesan
              </label>
              <textarea
                required
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tulis pengumuman untuk seluruh member server..."
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-300">
                <input
                  type="checkbox"
                  checked={asEmbed}
                  onChange={(e) => setAsEmbed(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
                />
                Format Discord Embed
              </label>
              {asEmbed && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">Warna</span>
                  <input
                    type="color"
                    value={embedColor}
                    onChange={(e) => setEmbedColor(e.target.value)}
                    className="h-7 w-9 cursor-pointer rounded border border-slate-700 bg-slate-950 p-0.5"
                  />
                </div>
              )}
            </div>

            {feedback && (
              <p
                className={`text-xs font-medium ${
                  feedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {sending ? 'Mengirim...' : 'Kirim Sekarang'}
            </button>
          </form>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-5">
        <h2 className="text-base font-semibold text-slate-100">
          Pratinjau Pesan Discord
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Tampilan pesan sebelum dikirim ke channel.
        </p>

        <div className="mt-5 rounded-lg border border-slate-800 bg-slate-950 p-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
              {(status.botTag ?? 'PB').slice(0, 2).toUpperCase()}
            </div>
            <div className="text-sm font-semibold text-slate-100">
              {status.botTag ?? 'PulseBot'}
            </div>
            <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              BOT
            </span>
          </div>

          {asEmbed ? (
            <div
              className="mt-3 rounded-md border border-slate-800 bg-slate-900 p-3.5"
              style={{ boxShadow: `inset 3px 0 0 ${embedColor}` }}
            >
              {title && (
                <p className="mb-1 text-sm font-semibold text-slate-100">{title}</p>
              )}
              <p className="whitespace-pre-wrap text-sm text-slate-300">
                {message || 'Isi pengumuman Anda akan tampil di sini.'}
              </p>
            </div>
          ) : (
            <p className="mt-3 whitespace-pre-wrap text-sm text-slate-300">
              {message || 'Isi pengumuman Anda akan tampil di sini.'}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
