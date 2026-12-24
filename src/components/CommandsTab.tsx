import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { CustomCommand } from '../types';

interface CommandsTabProps {
  prefix: string;
  commands: CustomCommand[];
  onRefresh: () => Promise<void>;
}

export function CommandsTab({ prefix, commands, onRefresh }: CommandsTabProps) {
  const [trigger, setTrigger] = useState('');
  const [description, setDescription] = useState('');
  const [response, setResponse] = useState('');
  const [isEmbed, setIsEmbed] = useState(true);
  const [embedColor, setEmbedColor] = useState('#4F46E5');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/bot/commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trigger,
          description,
          response,
          isEmbed,
          embedColor,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Gagal menambahkan command.');
        return;
      }
      setTrigger('');
      setDescription('');
      setResponse('');
      await onRefresh();
    } catch {
      setError('Gagal menghubungi server.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(cmd: CustomCommand) {
    await fetch(`/api/bot/commands/${cmd.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !cmd.enabled }),
    });
    await onRefresh();
  }

  async function handleDelete(id: string) {
    await fetch(`/api/bot/commands/${id}`, { method: 'DELETE' });
    await onRefresh();
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-5">
        <h2 className="text-base font-semibold text-slate-100">
          Tambah Custom Command
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Member dapat memanggil perintah ini di Discord dengan mengetik{' '}
          <code className="text-indigo-300">{prefix}nama</code>.
        </p>

        <form onSubmit={handleCreate} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Pemicu Command (tanpa prefix)
            </label>
            <div className="mt-1.5 flex items-center rounded-lg border border-slate-800 bg-slate-950 focus-within:border-indigo-500">
              <span className="pl-3.5 font-mono text-sm text-slate-400">{prefix}</span>
              <input
                type="text"
                required
                value={trigger}
                onChange={(e) => setTrigger(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                placeholder="jadwal"
                className="w-full bg-transparent px-2.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Deskripsi Singkat
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Menampilkan jadwal mabar mingguan"
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Balasan Bot
            </label>
            <textarea
              required
              rows={4}
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              placeholder="Tulis balasan yang akan dikirim bot ke channel..."
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={isEmbed}
                onChange={(e) => setIsEmbed(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
              />
              Kirim sebagai Discord Embed
            </label>

            {isEmbed && (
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

          {error && (
            <p className="text-xs font-medium text-rose-400">{error}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Simpan Command'}
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 lg:col-span-7">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            Daftar Command Aktif
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {commands.length} command
          </span>
        </div>

        {commands.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            Belum ada custom command. Tambahkan command pertama Anda melalui formulir di sebelah kiri.
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {commands.map((cmd) => (
              <div
                key={cmd.id}
                className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5 text-sm">
                    <code className="font-semibold text-indigo-300">
                      {prefix}{cmd.trigger}
                    </code>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-400">
                      {cmd.isEmbed ? 'Embed' : 'Teks'}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="font-mono text-xs tabular-nums text-slate-400">
                      {cmd.usageCount}x dipakai
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">{cmd.description}</p>
                  <p className="whitespace-pre-wrap text-sm text-slate-200">
                    {cmd.response}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggle(cmd)}
                    className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      cmd.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                        : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {cmd.enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(cmd.id)}
                    aria-label={`Hapus command ${cmd.trigger}`}
                    className="rounded-lg border border-slate-800 p-2 text-slate-400 transition-colors hover:border-rose-500/40 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
