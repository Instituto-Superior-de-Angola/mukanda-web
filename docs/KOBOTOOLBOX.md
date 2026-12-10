# Integração com o KoboToolbox

O inquérito do WP1 (N = 1.500 válidos; amostra planeada 750 Luanda · 550 Huíla · 400 Uíge,
Anexo II §2) é recolhido no KoboToolbox. A integração tem duas vias, com finalidades e
contas distintas.

| Via | Para quê | Conta Kobo | Vê submissões? |
| :--- | :--- | :--- | :--- |
| **API REST v2** (website) | Painel público de progresso em `/transparencia` | `mukanda-site` (serviço) | Sim, mas só sai o agregado |
| **MCP** (Claude Code) | Desenhar, rever e implementar o XLSForm | `mukanda-formularios` | **Não** |

O token Kobo dá acesso a tudo o que a conta vê. Por isso o privilégio mínimo
impõe-se ao nível da **conta**, partilhando com cada uma só o formulário e as permissões
de que precisa (Kobo → formulário → *Partilhar*).

## 1. API — painel de progresso do website

- Código: `lib/kobo/progresso-campo.ts` (só servidor) · `app/api/campo/route.ts` ·
  `components/ProgressoCampo.tsx`.
- Pedidos: `GET /api/v2/assets/{uid}/data/?limit=1` — total, uma contagem por província e a
  data da submissão mais recente. Lê-se apenas `count` e `_submission_time`.
- Saída pública: total, meta, recebidos/planeados por província, data da última submissão
  (AAAA-MM-DD). **Nenhuma resposta individual nem campo do questionário sai do servidor.**
- Cache em memória: no máximo um conjunto de pedidos ao Kobo por instância a cada 10 minutos
  (1 minuto após uma falha), seja qual for o tráfego; pedidos simultâneos partilham a consulta.
- Sem configuração, o painel mostra a data prevista da recolha (Abril a Junho de 2027).

### Configurar

1. Criar a conta de serviço `mukanda-site` e partilhar com ela o formulário do WP1 apenas com
   **«Ver formulário» e «Ver submissões»**.
2. Copiar o token dessa conta (*Account Settings → Security → API key*).
3. Definir as variáveis (modelo em `.env.example`): localmente em `.env.local`, em produção
   e pré-visualização no Vercel (`vercel env add KOBO_TOKEN`, etc.). Nunca com prefixo
   `NEXT_PUBLIC_` e nunca no repositório.
4. Confirmar no XLSForm o nome do campo da província e os códigos das escolhas
   (`KOBO_CAMPO_PROVINCIA`, `KOBO_CODIGOS_PROVINCIA`, por defeito `provincia` e
   `luanda,huila,uige`).
5. Verificar: `curl -s localhost:3000/api/campo` devolve `"estado":"activo"`.

## 2. MCP — trabalho sobre o formulário no Claude Code

Servidor recomendado: **[OuattaraTech/kobotoolbox-mcp-server](https://github.com/OuattaraTech/kobotoolbox-mcp-server)**
(TypeScript, MIT, mantido activamente). É o único que cobre o ciclo de vida do XLSForm:
`kobo_get_form`, `kobo_patch_form`, `kobo_deploy_form`, `kobo_clone_form`,
`kobo_form_versions` (com retrocesso), `kobo_export_xlsform` e `kobo_import_xlsform`. As
operações destrutivas exigem confirmação explícita.

Alternativas avaliadas (Dezembro de 2026):

| Servidor | Âmbito | Porque não |
| :--- | :--- | :--- |
| drannakurasova/kobotoolbox-mcp-server | 3 ferramentas, só leitura de submissões | Não trabalha o formulário; a única coisa que faz é ler microdados |
| PYI-SOE-LTD/kobo-mcp-server | Consulta e agregação | Python, sem actividade desde Jan. 2026, sem gestão de formulários |

**Regra de dados.** O MCP põe o que lê no contexto do modelo. Os microdados do WP1 são
dados pessoais sob o parecer de ética. Por isso o MCP usa a conta `mukanda-formularios`,
com permissão **«Editar formulário»** mas **sem «Ver submissões»**: as ferramentas de
dados (`kobo_load_data`, `kobo_list_submissions`, `kobo_download_attachments`, …) falham
por falta de permissão. A análise dos microdados faz-se no ambiente seguro do projecto,
nunca através do MCP.

### Instalar (por quem tiver a conta)

```bash
git clone https://github.com/OuattaraTech/kobotoolbox-mcp-server ~/ferramentas/kobo-mcp
cd ~/ferramentas/kobo-mcp && git checkout bf98f326c86c
npm ci --ignore-scripts && npm audit fix --ignore-scripts && npm run build && npx vitest run
```

O token não vai para a configuração do Claude Code: fica em
`~/.config/mukanda/kobo-formularios.env` (permissões 600), lido por um script de arranque
que força o modo stdio e arranca numa pasta neutra (o servidor carrega o `.env` da pasta
onde arranca):

```bash
# ~/ferramentas/kobo-mcp-mukanda.sh  (chmod 700)
set -euo pipefail
set -a; . "$HOME/.config/mukanda/kobo-formularios.env"; set +a
export TRANSPORT=stdio
export KOBO_OUTPUT_DIR="$HOME/ferramentas/kobo-mcp-saidas"
cd "$HOME/ferramentas/kobo-mcp"
exec node dist/index.js
```

```bash
claude mcp add --scope user kobotoolbox -- ~/ferramentas/kobo-mcp-mukanda.sh
```

Verificar com a ferramenta `kobo_doctor` e confirmar que `kobo_list_submissions` é
**recusada** (prova de que a conta não vê submissões).

**Revisão de segurança (Dezembro de 2026, commit `bf98f326c86c`):** o token só é enviado
ao servidor Kobo configurado e às origens que o próprio Kobo anuncia; os únicos processos
lançados são o Python e o LibreOffice dos relatórios; 77 testes passam. Depois de
`npm audit fix` resta uma vulnerabilidade no `zod` 3 (GHSA-mrhx-c7xc-m3w5, esgotamento de
memória com entradas enormes), cuja correcção exige o `zod` 4. É aceitável em modo stdio
local; **nunca** expor o servidor pelo transporte HTTP.
