'use client';

import { TlacitkoSmazat } from '@/components/TlacitkoSmazat';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AddButton } from '@/components/AddButton';
import { CONTRACT_PLACEHOLDERS } from '@/lib/contracts';
import { usePreklad } from '@/app/(portal)/components/JazykProvider';
import { hlaskaChyby } from '@/lib/chybaZOdpovedi';

type Template = { id: string; name: string; body: string; active: boolean };

/** Správa šablon smluv. Text se píše ručně, pole {{…}} se doplní při založení. */
export function TemplateManager({ templates }: { templates: Template[] }) {
  const router = useRouter();
  const t = usePreklad();
  const [openId, setOpenId] = useState<string | null>(templates[0]?.id ?? null);
  const [navrh, setNavrh] = useState<Record<string, { name: string; body: string }>>({});
  const [novaNazev, setNovaNazev] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const otevrena = templates.find((t) => t.id === openId) ?? null;
  const hodnota = (t: Template) => navrh[t.id] ?? { name: t.name, body: t.body };

  function uprav(t: Template, patch: Partial<{ name: string; body: string }>) {
    setNavrh((current) => ({ ...current, [t.id]: { ...hodnota(t), ...patch } }));
    setInfo(null);
  }

  async function posli(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(hlaskaChyby(data, t, t('smlouva.ulozeniSelhalo')));
        return null;
      }
      router.refresh();
      return data;
    } catch {
      setError(t('smlouva.ulozeniSelhalo'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    'rounded-lg border border-line bg-field px-3 py-2 text-ink font-heading text-sm outline-none focus:border-brand-purple w-full';

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="hidden sm:block font-display text-3xl text-ink m-0">{t('smlouva.sablonySmluv')}</h1>
        </div>
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-body text-ink">{t('smlouva.novaSablona')}</span>
            <input
              value={novaNazev}
              onChange={(e) => setNovaNazev(e.target.value)}
              placeholder={t('smlouva.nazev')}
              className={inputClass}
            />
          </label>
          <AddButton
            type="button"
            disabled={busy || !novaNazev.trim()}
            onClick={async () => {
              const created = await posli('/api/admin/contract-templates', 'POST', { name: novaNazev.trim() });
              if (created?.id) {
                setNovaNazev('');
                setOpenId(created.id);
              }
            }}
          >
            {t('smlouva.pridat')}
          </AddButton>
        </div>
      </div>

      {/*
        Pole se deli na dve skupiny. Prvni portal zna a doplni je sam, druhou
        (odmena, termin, rodne cislo) nikde nemame - do smlouvy se misto ni
        vlozi „…", at je pri cteni hned videt, co jeste dopsat.
      */}
      <div className="bg-surface rounded-card border border-line shadow-sm p-4 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <span className="text-xs font-heading text-muted uppercase tracking-wide w-full">
            {t('smlouva.poleDoplniSeSamo')}
          </span>
          {CONTRACT_PLACEHOLDERS.filter((p) => !p.rucne).map((p) => (
            <span
              key={p.key}
              title={t(`smlouva.pole.${p.key}`)}
              className="text-xs font-body bg-field border border-line rounded-pill px-2.5 py-1 text-ink"
            >
              {`{{${p.key}}}`}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="text-xs font-heading text-muted uppercase tracking-wide w-full">
            {t('smlouva.poleDopiseSeVeSmlouve')}
          </span>
          {CONTRACT_PLACEHOLDERS.filter((p) => p.rucne).map((p) => (
            <span
              key={p.key}
              title={t(`smlouva.pole.${p.key}`)}
              className="text-xs font-body bg-tint border border-line rounded-pill px-2.5 py-1 text-brand-purpleDark"
            >
              {`{{${p.key}}}`}
            </span>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-danger bg-dangerTint border border-line rounded-lg px-3 py-2 m-0">{error}</p>}
      {info && <p className="text-sm text-ink bg-okTint border border-line rounded-lg px-3 py-2 m-0">{info}</p>}

      <div className="flex flex-col sm:flex-row gap-5 items-start">
        <div className="w-full sm:w-[260px] shrink-0 bg-surface rounded-card border border-line shadow-sm p-2 flex flex-col gap-0.5">
          {templates.length === 0 && (
            <p className="text-sm font-body text-muted m-0 px-2 py-3">{t('smlouva.zadneSablony')}</p>
          )}
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setOpenId(t.id)}
              className={`text-left rounded-lg px-3 py-2 text-sm font-heading transition-colors ${
                t.id === openId ? 'bg-tint text-ink' : 'text-muted hover:text-ink hover:bg-field'
              } ${t.active ? '' : 'line-through'}`}
            >
              {hodnota(t).name}
            </button>
          ))}
        </div>

        {otevrena && (
          <div className="flex-1 min-w-0 bg-surface rounded-card border border-line shadow-sm p-5 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-body text-ink">{t('smlouva.nazevSablony')}</span>
              <input
                value={hodnota(otevrena).name}
                onChange={(e) => uprav(otevrena, { name: e.target.value })}
                className={inputClass}
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-body text-ink">{t('smlouva.textSmlouvy')}</span>
              <textarea
                value={hodnota(otevrena).body}
                onChange={(e) => uprav(otevrena, { body: e.target.value })}
                rows={24}
                className="rounded-lg border border-line bg-field px-4 py-3 text-ink font-body text-sm leading-relaxed outline-none focus:border-brand-purple w-full"
              />
            </label>

            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const ok = await posli(`/api/admin/contract-templates/${otevrena.id}`, 'PATCH', hodnota(otevrena));
                  if (ok) setInfo(t('smlouva.sablonaUlozena'));
                }}
                className="bg-brand-purple text-white font-heading font-semibold text-sm rounded-lg px-5 py-2.5 hover:bg-brand-purpleDeep transition-colors disabled:opacity-60"
              >
                {t('smlouva.ulozitSablonu')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  posli(`/api/admin/contract-templates/${otevrena.id}`, 'PATCH', { active: !otevrena.active })
                }
                className="text-muted text-sm font-heading"
              >
                {t(otevrena.active ? 'smlouva.vyraditZNabidky' : 'smlouva.vratitDoNabidky')}
              </button>
              <TlacitkoSmazat
                onSmazat={async () => {
                  const ok = await posli(`/api/admin/contract-templates/${otevrena.id}`, 'DELETE');
                  if (ok) setOpenId(null);
                }}
                disabled={busy}
                otazka={t('smlouva.opravduSmazatSablonu')}
                trida="ml-auto"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
