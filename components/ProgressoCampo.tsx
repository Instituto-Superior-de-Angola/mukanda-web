'use client';

import React, { useEffect, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/LanguageContext';

/**
 * Progresso do trabalho de campo do WP1, lido de /api/campo (KoboToolbox).
 * Recebe e mostra apenas contagens agregadas; o token Kobo nunca chega aqui.
 */

type Provincia = { chave: 'luanda' | 'huila' | 'uige'; recebidos: number; planeado: number };
type Estado =
  | { estado: 'a-carregar' }
  | { estado: 'nao-configurado' }
  | { estado: 'indisponivel' }
  | {
      estado: 'activo';
      total: number;
      meta: number;
      provincias: Provincia[];
      ultimaSubmissao: string | null;
    };

// Separador de milhares em ponto, como em toda a documentação do projecto (1.500).
const numero = { format: (n: number) => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') };

function percentagem(parte: number, todo: number) {
  return todo > 0 ? Math.min(100, Math.round((parte / todo) * 100)) : 0;
}

function Barra({ valor }: { valor: number }) {
  return (
    <div className="flex-1 bg-subtle rounded-full h-2 overflow-hidden" aria-hidden>
      <div className="bg-mukanda-indigo h-full rounded-full transition-all" style={{ width: `${valor}%` }} />
    </div>
  );
}

export default function ProgressoCampo() {
  const { dict } = useTranslation();
  const t = dict.fieldProgress;
  const [dados, setDados] = useState<Estado>({ estado: 'a-carregar' });

  useEffect(() => {
    const controlo = new AbortController();
    fetch('/api/campo', { signal: controlo.signal })
      .then((r) => r.json())
      .then((corpo: Estado) => setDados(corpo))
      .catch(() => {
        if (!controlo.signal.aborted) setDados({ estado: 'indisponivel' });
      });
    return () => controlo.abort();
  }, []);

  return (
    <section className="card p-6 sm:p-8 space-y-5" aria-live="polite">
      <div className="flex items-start gap-3">
        <ClipboardList className="w-6 h-6 text-mukanda-terracotta shrink-0 mt-1" aria-hidden />
        <div>
          <span className="kicker">{t.kicker}</span>
          <h2 className="font-display font-semibold text-2xl text-ink">{t.title}</h2>
          <p className="mt-2 text-[0.8125rem] text-ink-soft leading-relaxed max-w-3xl">{t.description}</p>
        </div>
      </div>

      {dados.estado === 'a-carregar' && <p className="text-xs text-ink-muted">{dict.common.loading}</p>}
      {dados.estado === 'nao-configurado' && (
        <p className="text-[0.8125rem] text-ink-soft p-4 rounded-lg bg-subtle border border-line">{t.notStarted}</p>
      )}
      {dados.estado === 'indisponivel' && <p className="text-[0.8125rem] text-ink-muted">{t.unavailable}</p>}

      {dados.estado === 'activo' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <span className="block text-2xs uppercase tracking-kicker text-ink-muted">{t.received}</span>
              <span className="block font-mono tabular text-3xl font-semibold text-mukanda-indigo">
                {numero.format(dados.total)}
              </span>
            </div>
            <div>
              <span className="block text-2xs uppercase tracking-kicker text-ink-muted">{t.target}</span>
              <span className="block font-mono tabular text-3xl font-semibold text-ink">{numero.format(dados.meta)}</span>
            </div>
            <div>
              <span className="block text-2xs uppercase tracking-kicker text-ink-muted">{t.lastSubmission}</span>
              <span className="block font-mono tabular text-lg font-semibold text-ink mt-2">
                {dados.ultimaSubmissao ?? '—'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <Barra valor={percentagem(dados.total, dados.meta)} />
            <span className="font-mono tabular font-semibold text-ink-soft w-12 text-right">
              {percentagem(dados.total, dados.meta)}%
            </span>
          </div>

          <ul className="space-y-3 pt-4 border-t border-line">
            {dados.provincias.map((p) => (
              <li key={p.chave} className="flex items-center gap-4 text-xs">
                <span className="w-20 font-medium text-ink">{dict.common[p.chave]}</span>
                <Barra valor={percentagem(p.recebidos, p.planeado)} />
                <span className="font-mono tabular text-ink-soft w-40 text-right whitespace-nowrap">
                  {numero.format(p.recebidos)} / {numero.format(p.planeado)} {t.planned}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-2xs text-ink-muted font-mono">{t.source}</p>
    </section>
  );
}
