import { NextResponse } from 'next/server';
import { CABECALHOS_SEM_CACHE, limitarFrequencia, origemDoPedido } from '@/lib/seguranca/validacao';
import { obterProgressoCampo } from '@/lib/kobo/progresso-campo';

export const dynamic = 'force-dynamic';

/**
 * Progresso público do trabalho de campo do WP1, a partir do KoboToolbox.
 *
 * Devolve apenas contagens agregadas (ver lib/kobo/progresso-campo.ts). O módulo guarda
 * o resultado em memória durante 10 minutos, pelo que o Kobo recebe no máximo um conjunto
 * de pedidos por intervalo e por instância, seja qual for o tráfego.
 */
export async function GET(request: Request) {
  const limite = limitarFrequencia(`campo:${origemDoPedido(request)}`, 30, 60_000);
  if (!limite.permitido) {
    return NextResponse.json(
      { estado: 'indisponivel' },
      { status: 429, headers: { ...CABECALHOS_SEM_CACHE, 'Retry-After': String(limite.retentarEmSegundos) } }
    );
  }

  const progresso = await obterProgressoCampo();

  if (progresso.estado === 'indisponivel') {
    return NextResponse.json(progresso, { status: 503, headers: CABECALHOS_SEM_CACHE });
  }

  return NextResponse.json(progresso, { headers: CABECALHOS_SEM_CACHE });
}
