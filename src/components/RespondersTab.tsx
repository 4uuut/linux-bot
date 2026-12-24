import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AutoResponderRule, MatchType } from '../types';

interface RespondersTabProps {
  rules: AutoResponderRule[];
  onRefresh: () => Promise<void>;
}

const MATCH_LABELS: Record<MatchType, string> = {
  contains: 'Mengandung kata',
  exact: 'Persis sama',
  startsWith: 'Diawali kata',
};

export function RespondersTab({ rules, onRefresh }: RespondersTabProps) {
  const [keyword, setKeyword] = useState('');
  const [matchType, setMatchType] = useState<MatchType>('contains');
  const [reply, setReply] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/bot/responders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyword, matchType, reply }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Gagal menyimpan aturan.');
        return;
      }
      setKeyword('');
      setReply('');
      await onRefresh();
    } catch {
      setError('Gagal menghubungi server.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(rule: AutoResponderRule) {
    await fetch(`/api/bot/responders/${rule.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !rule.enabled }),
    });
    await onRefresh();
  }

  async function handleDelete(id: string) {
    await fetch(`/api/bot/responders/${id}`, { method: 'DELETE' });
    await onRefresh();
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-5">
        <h2 className="text-base font-semibold text-slate-100">
          Tambah Aturan Auto-Reply
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Bot akan membalas otomatis pesan member yang cocok dengan kata kunci tertentu tanpa perlu prefix.
        </p>

        <form onSubmit={handleCreate} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Kata Kunci Pemicu
            </label>
            <input
              type="text"
              required
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Contoh: link invite"
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Metode Pencocokan
            </label>
            <select
              value={matchType}
              onChange={(e) => setMatchType(e.target.value as MatchType)}
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            >
              <option value="contains">Mengandung kata kunci</option>
              <option value="exact">Persis sama dengan pesan</option>
              <option value="startsWith">Diawali kata kunci</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Balasan Otomatis
            </label>
            <textarea
              required
              rows={4}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Tulis balasan otomatis bot..."
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {error && <p className="text-xs font-medium text-rose-400">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Tambah Auto-Reply'}
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 lg:col-span-7">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            Aturan Auto-Reply
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {rules.length} aturan
          </span>
        </div>

        {rules.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-400">
            Belum ada aturan auto-reply. Tambahkan aturan pertama Anda di panel sebelah kiri.
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-100">
                      "{rule.keyword}"
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-xs text-slate-400">
                      {MATCH_LABELS[rule.matchType]}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="font-mono text-xs tabular-nums text-slate-400">
                      {rule.hitCount}x terpicu
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-slate-300">
                    {rule.reply}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggle(rule)}
                    className={`whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      rule.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                        : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rule.enabled ? 'Aktif' : 'Nonaktif'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(rule.id)}
                    aria-label={`Hapus aturan ${rule.keyword}`}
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
