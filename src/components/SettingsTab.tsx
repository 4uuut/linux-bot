import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Save } from 'lucide-react';
import { UpdateBundlePanel } from './UpdateBundlePanel';
import type { ActivityKind, BotSettings, BotStatusSnapshot, PresenceStatus } from '../types';

interface SettingsTabProps {
  settings: BotSettings;
  status: BotStatusSnapshot;
  onRefresh: () => Promise<void>;
}

export function SettingsTab({ settings, status, onRefresh }: SettingsTabProps) {
  const [section, setSection] = useState<'general' | 'upload'>('general');
  const [form, setForm] = useState<BotSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const dirtyRef = useRef(false);
  const lastSyncedRef = useRef<string>(JSON.stringify(settings));

  useEffect(() => {
    const incomingJson = JSON.stringify(settings);
    if (!dirtyRef.current && incomingJson !== lastSyncedRef.current) {
      lastSyncedRef.current = incomingJson;
      setForm(settings);
    }
  }, [settings]);

  function updateForm(next: BotSettings) {
    dirtyRef.current = true;
    setForm(next);
  }

  const channelOptions = status.guilds.flatMap((g) =>
    g.channels
      .filter((ch) => ch.type === 'text')
      .map((ch) => ({
        id: ch.id,
        label: `${g.name} / #${ch.name}`,
      }))
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch('/api/bot/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error ?? 'Gagal menyimpan pengaturan.' });
        return;
      }
      const savedSettings = (data.settings ?? form) as BotSettings;
      dirtyRef.current = false;
      lastSyncedRef.current = JSON.stringify(savedSettings);
      setForm(savedSettings);
      setFeedback({
        type: 'ok',
        text: 'Pengaturan disimpan dan langsung diterapkan ke bot.',
      });
      await onRefresh();
    } catch {
      setFeedback({ type: 'err', text: 'Gagal menghubungi server.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => setSection('general')}
          className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            section === 'general'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Konfigurasi Bot
        </button>
        <button
          type="button"
          onClick={() => setSection('upload')}
          className={`whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
            section === 'upload'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Upload File Update
        </button>
      </div>

      {section === 'upload' ? (
        <UpdateBundlePanel onRefresh={onRefresh} />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Identitas &amp; Presence Bot
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Atur prefix perintah, status aktivitas Discord, dan nama toko untuk Purchase Log.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Prefix Perintah
              </label>
              <input
                type="text"
                required
                maxLength={5}
                value={form.prefix}
                onChange={(e) => updateForm({ ...form, prefix: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Nama Toko (Payment Log)
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={form.storeName}
                onChange={(e) => updateForm({ ...form, storeName: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Status Kehadiran
              </label>
              <select
                value={form.presenceStatus}
                onChange={(e) =>
                  updateForm({ ...form, presenceStatus: e.target.value as PresenceStatus })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="online">Online (Hijau)</option>
                <option value="idle">Idle (Kuning)</option>
                <option value="dnd">Do Not Disturb (Merah)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300">
                Jenis Aktivitas
              </label>
              <select
                value={form.activityType}
                onChange={(e) =>
                  updateForm({ ...form, activityType: e.target.value as ActivityKind })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="Watching">Watching</option>
                <option value="Playing">Playing</option>
                <option value="Listening">Listening</option>
                <option value="Competing">Competing</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Teks Aktivitas
            </label>
            <input
              type="text"
              maxLength={80}
              value={form.activityText}
              onChange={(e) => updateForm({ ...form, activityText: e.target.value })}
              placeholder="Linux Store 24/7"
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 pt-2 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={form.autoKeepAlivePing}
              onChange={(e) =>
                updateForm({ ...form, autoKeepAlivePing: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
            />
            Aktifkan self-ping keep-alive internal setiap 4 menit
          </label>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Template Welcome &amp; Payment Log
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Mendukung placeholder <code className="text-indigo-300">{'{store}'}</code>,{' '}
              <code className="text-indigo-300">{'{ticket}'}</code>,{' '}
              <code className="text-indigo-300">{'{user}'}</code>,{' '}
              <code className="text-indigo-300">{'{product}'}</code>,{' '}
              <code className="text-indigo-300">{'{amount}'}</code>,{' '}
              <code className="text-indigo-300">{'{date}'}</code>.
            </p>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-300">
            <input
              type="checkbox"
              checked={form.welcomeEnabled}
              onChange={(e) =>
                updateForm({ ...form, welcomeEnabled: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
            />
            Aktifkan welcome banner otomatis saat member bergabung
          </label>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Channel Welcome Default
            </label>
            {channelOptions.length > 0 ? (
              <select
                value={form.welcomeChannelId}
                onChange={(e) =>
                  updateForm({ ...form, welcomeChannelId: e.target.value })
                }
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Otomatis dari /set welcome</option>
                {channelOptions.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={form.welcomeChannelId}
                onChange={(e) =>
                  updateForm({ ...form, welcomeChannelId: e.target.value })
                }
                placeholder="Channel ID (opsional)"
                className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 font-mono text-sm text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
              />
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Judul Payment Log
            </label>
            <input
              type="text"
              value={form.paymentLogTitleTemplate}
              onChange={(e) =>
                updateForm({ ...form, paymentLogTitleTemplate: e.target.value })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Isi Payment Log
            </label>
            <textarea
              rows={3}
              value={form.paymentLogBodyTemplate}
              onChange={(e) =>
                updateForm({ ...form, paymentLogBodyTemplate: e.target.value })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Footer Payment Log
            </label>
            <input
              type="text"
              value={form.paymentLogFooterTemplate}
              onChange={(e) =>
                updateForm({ ...form, paymentLogFooterTemplate: e.target.value })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-800 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
            />
          </div>
        </section>
      </div>

      <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/60 px-6 py-4 sm:flex-row sm:items-center">
        <div>
          {feedback ? (
            <p
              className={`text-sm font-medium ${
                feedback.type === 'ok' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {feedback.text}
            </p>
          ) : (
            <p className="text-sm text-slate-400">
              Perubahan langsung disimpan ke server dan diterapkan tanpa memutus koneksi bot.
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
        </button>
      </div>
    </form>
      )}
    </div>
  );
}
