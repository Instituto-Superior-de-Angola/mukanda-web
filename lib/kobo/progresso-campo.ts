/**
 * Integração com o KoboToolbox — progresso do trabalho de campo do WP1.
 *
 * Exclusivamente do lado do servidor: o token da API nunca chega ao navegador.
 * Daqui só saem **contagens agregadas** (total e por província) e a data da última
 * submissão. Nenhuma resposta individual, nenhum identificador e nenhum campo do
 * questionário é devolvido — regra 5 do CLAUDE.md e protocolo FAIR do projecto.
 *
 * API usada: KoboToolbox REST v2, `GET /api/v2/assets/{uid}/data/` com `limit=1`,
 * lendo apenas o campo `count` da resposta (e `_submission_time` da mais recente).
 *
 * Variáveis de ambiente (ver `.env.example`; nunca prefixar com NEXT_PUBLIC_):
 *   KOBO_URL               servidor Kobo (por omissão https://kf.kobotoolbox.org)
 *   KOBO_TOKEN             token da conta de serviço só de leitura
 *   KOBO_ASSET_UID         UID do formulário do inquérito do WP1
 *   KOBO_CAMPO_PROVINCIA   nome do campo da província no XLSForm (por omissão «provincia»)
 *   KOBO_CODIGOS_PROVINCIA códigos de Luanda, Huíla e Uíge, por esta ordem
 *                          (por omissão «luanda,huila,uige»)
 */

if (typeof window !== 'undefined') {
  throw new Error('lib/kobo/progresso-campo só pode ser usado no servidor.');
}

/** Meta de inquéritos válidos da linha de base (CLAUDE.md, factos do projecto). */
export const META_VALIDOS = 1500;

/** Amostra planeada por província, com margem de não-resposta (Anexo II, §2). */
export const PROVINCIAS = [
  { chave: 'luanda', planeado: 750 },
  { chave: 'huila', planeado: 550 },
  { chave: 'uige', planeado: 400 },
] as const;

export type ChaveProvincia = (typeof PROVINCIAS)[number]['chave'];

export type ProgressoCampo =
  | { estado: 'nao-configurado' }
  | { estado: 'indisponivel' }
  | {
      estado: 'activo';
      total: number;
      meta: number;
      provincias: { chave: ChaveProvincia; recebidos: number; planeado: number }[];
      ultimaSubmissao: string | null; // AAAA-MM-DD
      actualizadoEm: string; // ISO 8601
    };

/**
 * Validade da cache em memória: cada instância faz no máximo um conjunto de pedidos ao
 * Kobo a cada 10 minutos, seja qual for o tráfego (a API do Kobo limita rajadas).
 * A cache de dados do Next.js não serve aqui: a rota é dinâmica e o next.config.mjs
 * impõe `no-store` a /api/*.
 */
const VALIDADE_MS = 10 * 60_000;
let cache: { valor: ProgressoCampo; expira: number } | null = null;
let emCurso: Promise<ProgressoCampo> | null = null;

const NOME_CAMPO = /^[A-Za-z_][A-Za-z0-9_./-]{0,99}$/;
const CODIGO = /^[A-Za-z0-9_.-]{1,64}$/;
const UID = /^[A-Za-z0-9]{10,40}$/;

interface Configuracao {
  base: string;
  token: string;
  uid: string;
  campo: string;
  codigos: string[];
}

function lerConfiguracao(): Configuracao | null {
  const token = process.env.KOBO_TOKEN?.trim();
  const uid = process.env.KOBO_ASSET_UID?.trim();
  if (!token || !uid) return null;

  let base: URL;
  try {
    base = new URL(process.env.KOBO_URL?.trim() || 'https://kf.kobotoolbox.org');
  } catch {
    return null;
  }
  const campo = process.env.KOBO_CAMPO_PROVINCIA?.trim() || 'provincia';
  const codigos = (process.env.KOBO_CODIGOS_PROVINCIA?.trim() || 'luanda,huila,uige')
    .split(',')
    .map((c) => c.trim());

  // A configuração é de confiança, mas é validada na mesma: um valor malformado
  // entraria numa consulta Mongo enviada ao Kobo.
  if (
    base.protocol !== 'https:' ||
    !UID.test(uid) ||
    !NOME_CAMPO.test(campo) ||
    codigos.length !== PROVINCIAS.length ||
    !codigos.every((c) => CODIGO.test(c))
  ) {
    console.error('[kobo] configuração inválida — verificar as variáveis KOBO_*');
    return null;
  }
  return { base: base.origin, token, uid, campo, codigos };
}

async function consultar(
  cfg: Configuracao,
  parametros: Record<string, string>
): Promise<{ count: number; results: Record<string, unknown>[] }> {
  const url = new URL(`/api/v2/assets/${cfg.uid}/data/`, cfg.base);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  for (const [k, v] of Object.entries(parametros)) url.searchParams.set(k, v);

  const resposta = await fetch(url, {
    headers: { Authorization: `Token ${cfg.token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
    cache: 'no-store',
  });
  if (!resposta.ok) {
    // Só o código de estado: o corpo pode ecoar dados do pedido.
    throw new Error(`Kobo respondeu ${resposta.status}`);
  }
  const corpo: unknown = await resposta.json();
  if (
    typeof corpo !== 'object' ||
    corpo === null ||
    typeof (corpo as { count?: unknown }).count !== 'number' ||
    !Array.isArray((corpo as { results?: unknown }).results)
  ) {
    throw new Error('Resposta do Kobo com formato inesperado');
  }
  return corpo as { count: number; results: Record<string, unknown>[] };
}

export async function obterProgressoCampo(): Promise<ProgressoCampo> {
  if (cache && cache.expira > Date.now()) return cache.valor;
  // Pedidos simultâneos partilham a mesma consulta ao Kobo.
  emCurso ??= consultarKobo().finally(() => {
    emCurso = null;
  });
  return emCurso;
}

async function consultarKobo(): Promise<ProgressoCampo> {
  const cfg = lerConfiguracao();
  if (!cfg) return { estado: 'nao-configurado' };

  try {
    const [geral, ...porProvincia] = await Promise.all([
      consultar(cfg, {
        sort: JSON.stringify({ _submission_time: -1 }),
        fields: JSON.stringify(['_submission_time']),
      }),
      ...cfg.codigos.map((codigo) =>
        consultar(cfg, {
          query: JSON.stringify({ [cfg.campo]: codigo }),
          fields: JSON.stringify(['_id']),
        })
      ),
    ]);

    const instante = geral.results[0]?._submission_time;
    const ultimaSubmissao =
      typeof instante === 'string' && /^\d{4}-\d{2}-\d{2}/.test(instante) ? instante.slice(0, 10) : null;

    const valor: ProgressoCampo = {
      estado: 'activo',
      total: geral.count,
      meta: META_VALIDOS,
      provincias: PROVINCIAS.map((p, i) => ({
        chave: p.chave,
        recebidos: porProvincia[i].count,
        planeado: p.planeado,
      })),
      ultimaSubmissao,
      actualizadoEm: new Date().toISOString(),
    };
    cache = { valor, expira: Date.now() + VALIDADE_MS };
    return valor;
  } catch (erro) {
    console.error('[kobo] progresso indisponível:', erro instanceof Error ? erro.message : 'erro');
    // Falha também é guardada, por 1 minuto, para não martelar o Kobo durante uma avaria.
    const valor: ProgressoCampo = { estado: 'indisponivel' };
    cache = { valor, expira: Date.now() + 60_000 };
    return valor;
  }
}
