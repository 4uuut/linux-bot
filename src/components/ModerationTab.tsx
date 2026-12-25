import { useEffect, useRef, useState } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import type {
  AutoModConfig,
  AutoModRuleKey,
  BotStatusSnapshot,
  GuildViennaData,
  PunishmentType,
} from '../types';

interface ModerationTabProps {
  status: BotStatusSnapshot;
  guildData: GuildViennaData | null;
  onRefresh: () => Promise<void>;
}

const RULE_INFO: Array<{ key: AutoModRuleKey; title: string; desc: string }> = [
  {
    key: 'antiPhishing',
    title: 'Anti-Phishing & Malware',
    desc: 'Blokir link scam, free-nitro, domain tiruan, IP logger, dan lampiran berbahaya (.exe/.apk/.bat)',
  },
  {
    key: 'antiPorn',
    title: 'Anti-Porn / NSFW Link & Image',
    desc: 'Blokir situs dewasa, URL pornografi, promosi bokep/18+, dan media NSFW di luar channel age-gated',
  },
  {
    key: 'antiImageSpam',
    title: 'Anti-Spam Gambar / Media',
    desc: 'Blokir kiriman 4+ media sekaligus atau >3 kiriman media dalam 10 detik',
  },
  {
    key: 'antiSpam',
    title: 'Anti-Spam Chat',
    desc: 'Deteksi >4 pesan cepat dalam 5 detik',
  },
  {
    key: 'inviteFilter',
    title: 'Discord Invite',
    desc: 'Blokir tautan undangan discord.gg / discord.com/invite',
  },
  {
    key: 'mentionSpam',
    title: 'Mention Spam',
    desc: 'Blokir pesan dengan 5+ mention',
  },
  {
    key: 'antiLink',
    title: 'Anti-Link Umum',
    desc: 'Blokir semua URL http(s):// atau www. di luar whitelist',
  },
];

export function ModerationTab({ status, guildData, onRefresh }: ModerationTabProps) {
  const [selectedGuildId, setSelectedGuildId] = useState<string>(guildData?.guildId ?? '');
  const [activeGuildData, setActiveGuildData] = useState<GuildViennaData | null>(guildData);
  const [autoMod, setAutoMod] = useState<AutoModConfig | null>(guildData?.autoMod ?? null);
  const [allowedText, setAllowedText] = useState((guildData?.autoMod.allowedDomains ?? []).join('\n'));
  const [blockedText, setBlockedText] = useState((guildData?.autoMod.blockedDomains ?? []).join('\n'));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const hydratedGuildRef = useRef<string>('');
  const dirtyDomainsRef = useRef<boolean>(false);

  useEffect(() => {
    if (!selectedGuildId && guildData?.guildId) {
      setSelectedGuildId(guildData.guildId);
    }
  }, [guildData?.guildId, selectedGuildId]);

  useEffect(() => {
    if (!selectedGuildId) return;
    if (selectedGuildId === guildData?.guildId && guildData) {
      setActiveGuildData(guildData);
      if (hydratedGuildRef.current !== selectedGuildId || !dirtyDomainsRef.current) {
        hydratedGuildRef.current = selectedGuildId;
        setAutoMod(guildData.autoMod);
        if (!dirtyDomainsRef.current) {
          setAllowedText((guildData.autoMod.allowedDomains ?? []).join('\n'));
          setBlockedText((guildData.autoMod.blockedDomains ?? []).join('\n'));
        }
      }
      return;
    }
    if (hydratedGuildRef.current === selectedGuildId) return;
    let cancelled = false;
    void fetch(`/api/bot/status?guildId=${encodeURIComponent(selectedGuildId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled || !payload?.guildData) return;
        const next: GuildViennaData = payload.guildData;
        hydratedGuildRef.current = selectedGuildId;
        dirtyDomainsRef.current = false;
        setActiveGuildData(next);
        setAutoMod(next.autoMod);
        setAllowedText((next.autoMod.allowedDomains ?? []).join('\n'));
        setBlockedText((next.autoMod.blockedDomains ?? []).join('\n'));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedGuildId, guildData]);

  async function saveAutoMod(next: AutoModConfig) {
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        ...next,
        guildId: selectedGuildId || activeGuildData?.guildId || undefined,
        allowedDomains: allowedText,
        blockedDomains: blockedText,
      };
      const res = await fetch('/api/bot/automod', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const result = await res.json();
        dirtyDomainsRef.current = false;
        setAutoMod(result.autoMod);
        setAllowedText((result.autoMod.allowedDomains ?? []).join('\n'));
        setBlockedText((result.autoMod.blockedDomains ?? []).join('\n'));
        setFeedback('Pengaturan AutoMod diperbarui.');
        await onRefresh();
      } else {
        setFeedback('Gagal menyimpan pengaturan AutoMod.');
      }
    } finally {
      setSaving(false);
    }
  }

  const modCases = activeGuildData?.modCases ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Filter AutoMod &amp; Hukuman Otomatis
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Melindungi server dari spam, phishing, malware, spam gambar, serta link/media pornografi — termasuk saat pesan diedit. Mengecualikan Administrator, Manage Messages, dan role moderator (`/set-modrole`).
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {status.guilds.length > 1 && (
              <select
                value={selectedGuildId}
                onChange={(e) => setSelectedGuildId(e.target.value)}
                className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                aria-label="Pilih server"
              >
                {status.guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
            {autoMod && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveAutoMod(autoMod)}
                className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Menyimpan...' : 'Simpan AutoMod'}
              </button>
            )}
          </div>
        </div>

        {!autoMod ? (
          <p className="mt-4 text-sm text-slate-400">
            Belum ada server terhubung untuk mengonfigurasi AutoMod.
          </p>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-sm font-semibold text-slate-100">
                    Hukuman Bertahap Otomatis (Auto-Escalation)
                  </p>
                  <p className="text-xs text-slate-400">
                    Jika pelanggaran berulang dalam 24 jam, hukuman otomatis meningkat: Warning → Timeout 10m → Kick → Ban (hapus pesan 24 jam terakhir).
                  </p>
                </div>
              </div>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-semibold text-emerald-300">
                <input
                  type="checkbox"
                  checked={autoMod.autoEscalate}
                  onChange={(e) => {
                    dirtyDomainsRef.current = true;
                    setAutoMod({ ...autoMod, autoEscalate: e.target.checked });
                  }}
                  className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-emerald-500"
                />
                {autoMod.autoEscalate ? 'Aktif' : 'Nonaktif'}
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {RULE_INFO.map((rule) => (
                <div
                  key={rule.key}
                  className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/70 p-4"
                >
                  <div className="min-w-0">
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-slate-100">
                      <input
                        type="checkbox"
                        checked={autoMod[rule.key]}
                        onChange={(e) => {
                          dirtyDomainsRef.current = true;
                          setAutoMod({ ...autoMod, [rule.key]: e.target.checked });
                        }}
                        className="h-4 w-4 rounded border-slate-700 bg-slate-950 text-indigo-600"
                      />
                      {rule.title}
                    </label>
                    <p className="mt-1 pl-6 text-xs text-slate-400">{rule.desc}</p>
                  </div>

                  <select
                    value={autoMod.punishments[rule.key]}
                    onChange={(e) => {
                      dirtyDomainsRef.current = true;
                      setAutoMod({
                        ...autoMod,
                        punishments: {
                          ...autoMod.punishments,
                          [rule.key]: e.target.value as PunishmentType,
                        },
                      });
                    }}
                    className="shrink-0 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="warn">Warning</option>
                    <option value="timeout">Timeout 10m</option>
                    <option value="kick">Kick</option>
                    <option value="ban">Ban + Hapus 24j</option>
                  </select>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
                <label htmlFor="automod-allow" className="block text-xs font-semibold text-slate-200">
                  Domain Diizinkan (Whitelist, satu per baris)
                </label>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Contoh: youtube.com, tenor.com — dikecualikan dari Anti-Link &amp; filter domain.
                </p>
                <textarea
                  id="automod-allow"
                  rows={3}
                  value={allowedText}
                  onChange={(e) => {
                    dirtyDomainsRef.current = true;
                    setAllowedText(e.target.value);
                  }}
                  placeholder={'youtube.com\ntenor.com'}
                  className="mt-2 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-4">
                <label htmlFor="automod-block" className="block text-xs font-semibold text-slate-200">
                  Domain Blokir Tambahan (Blacklist, satu per baris)
                </label>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Contoh: situs-scam.xyz — langsung dihapus &amp; dihukum otomatis.
                </p>
                <textarea
                  id="automod-block"
                  rows={3}
                  value={blockedText}
                  onChange={(e) => {
                    dirtyDomainsRef.current = true;
                    setBlockedText(e.target.value);
                  }}
                  placeholder={'situs-scam.xyz\nlink-bahaya.click'}
                  className="mt-2 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {feedback && <p className="mt-3 text-xs font-medium text-emerald-400">{feedback}</p>}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            Riwayat Kasus Moderasi
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-400">
            {modCases.length} kasus
          </span>
        </div>

        {modCases.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-400">
            Belum ada kasus moderasi yang tercatat. Gunakan `/warn`, `/timeout`, `/kick`, atau `/ban` di Discord.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-6 py-3 font-medium">Kasus</th>
                  <th className="px-6 py-3 font-medium">Tindakan</th>
                  <th className="px-6 py-3 font-medium">Member</th>
                  <th className="px-6 py-3 font-medium">Moderator</th>
                  <th className="px-6 py-3 font-medium">Alasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {modCases.slice(0, 25).map((c) => (
                  <tr key={c.caseNumber} className="hover:bg-slate-800/30">
                    <td className="px-6 py-3 font-mono text-xs tabular-nums text-indigo-300">
                      #{c.caseNumber}
                    </td>
                    <td className="px-6 py-3 text-xs font-semibold uppercase text-slate-200">
                      {c.action}
                    </td>
                    <td className="px-6 py-3 text-slate-200">{c.targetTag}</td>
                    <td className="px-6 py-3 text-slate-400">{c.moderatorTag}</td>
                    <td className="px-6 py-3 text-slate-300">{c.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
