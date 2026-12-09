# Reaproveitar o "backend" no app de treino

Estado de 08/12/2026. Arquitetura "caminho B": app estático no GitHub Pages, dados em markdown num repositório privado, lidos e gravados pela API de conteúdo do GitHub direto do navegador. Não há servidor nosso.

Este arquivo fica num repositório público: aqui não entram token, nome de usuário real nem dados pessoais. Onde aparece `<usuário>`, troque pelo seu usuário do GitHub.

---

## 1. Estado atual

### Repositórios

| Repositório | Visibilidade | Conteúdo |
|---|---|---|
| `<usuário>/saude-app` | público | código: `lib/`, `dieta/`, `sw.js`, testes, ferramentas, docs. Servido pelo GitHub Pages (branch `main`, raiz, com `.nojekyll`) |
| `<usuário>/saude-dados` | privado | dados em markdown: `perfil.md`, `dieta/`, `treino/` (reservada) |
| `<usuário>/dieta-treino` | privado, **arquivado** | versão antiga em Python (`dieta.py`), só leitura |

Endereços:

- Dieta: `https://<usuário>.github.io/saude-app/dieta/`
- Treino (futuro): `https://<usuário>.github.io/saude-app/treino/`

O mesmo link serve no PC e no celular.

### O que está pronto

- [x] `lib/` comum, sem nada específico de dieta.
- [x] Dieta: registrar, editar (quantidade, origem, trocar alimento, remover), marcar "Comi", fechar o dia, sugestão opcional, alimento novo com fonte obrigatória, peso com gráfico, IMC e perfil (nome, altura, nascimento).
- [x] Fila offline, conflito entre aparelhos, "Sair e apagar token".
- [x] PWA: abre sem conexão a partir da segunda visita.
- [x] Testado no PC e no iPhone, inclusive fora do Wi-Fi de casa. No iPhone, use a aba normal do Safari ou o ícone na tela de início. A aba privada apaga o token ao fechar.
- [x] Histórico importado de 17/09 a 07/12/2026.
- [x] 25 testes (`npm test`), mais paridade com o Python antigo.

### O que falta

- [ ] App de treino (`treino/`). É o próximo passo.
- [ ] Cadastrar os alimentos que ficaram sem valor no histórico (macarrão, brócolis, farofa etc.). É uma tarefa de dados, não de código.
- [ ] Opcional: aviso de "versão nova disponível" (ver seção 4).

---

## 2. `lib/` compartilhada (o contrato)

Quatro arquivos, todos ES modules sem dependências. Funcionam no navegador e no Node.

```
lib/md.js        utilidades de texto, números pt-BR, datas, front matter, tabelas
lib/storage.js   GitHub, memória (testes), cópia local + fila offline
lib/conexao.js   token por aparelho, sair, criação do store de cada app
lib/pwa.js       registro do service worker + pré-cache
```

### 2.1 `lib/storage.js`

#### Erros

| Classe | Quando |
|---|---|
| `ConflitoErro` | o GitHub respondeu 409 ou 422 ao gravar (o arquivo mudou desde a leitura) |
| `SemConexaoErro` | falha de rede ou resposta 5xx |
| `AuthErro` | 401, 403 ou 404 do repositório: token expirado, revogado, sem acesso ou só leitura |

#### `class GitHubStorage`

Acesso direto à API. O app não usa esta classe sozinha; ela fica dentro do `StorageOffline`.

```js
new GitHubStorage({ owner, repo, token, branch = "main", apiBase = "https://api.github.com", fetch })
```

| Método | Retorno |
|---|---|
| `ler(path)` | `{ texto, sha }`, ou `null` se o arquivo não existe. O texto vem em UTF-8 e CRLF vira LF. Arquivo acima de 1 MB dá erro (limite da API) |
| `gravar(path, texto, sha, mensagem)` | novo `sha`. Use `sha = null` só para criar um arquivo novo. `mensagem` é a mensagem do commit |
| `listar(dir)` | `[{ nome, path, sha }]`, só arquivos, sem subpastas. Pasta ausente devolve `[]` |
| `testar()` | `true`. Lança `AuthErro` se o repositório não abre ou se o token não tem escrita |

Todas as chamadas usam `cache: "no-store"`.

#### `class MemoriaStorage`

Mesma interface do `GitHubStorage`, mas em memória. Serve para testes e para o `checar.mjs`.

```js
new MemoriaStorage({ "dieta/x.md": "texto", ... })
```

- `offline = true`: simula falta de rede (lança `SemConexaoErro`).
- `externo(path, texto)`: simula outro aparelho gravando.

#### `class Persistencia`

Guarda um JSON numa chave do `localStorage`.

```js
new Persistencia(chave, area = localStorage)
```

Métodos: `carregar()` devolve o objeto ou `null`; `salvar(v)`; `apagar()`.

#### `class StorageOffline` (o que o app usa)

```js
new StorageOffline({ remoto, ops, persistencia, mensagem })
```

- `remoto`: um `GitHubStorage` ou um `MemoriaStorage`.
- `ops`: objeto `{ "tipo": async (textoAtual|null, args, ctx) => novoTexto }`. Cada operação é **pura e determinística**: hora e data vão dentro de `args`, nunca vêm de `new Date()` dentro dela. Uma operação pode lançar `RegraErro` para recusar.
- `ctx.ler(path)` devolve o texto ou `null`. É assim que uma operação lê arquivos de apoio (catálogo, metas).
- `mensagem(op)` devolve a mensagem de commit. Formato de `op`: `{ id, tipo, arquivo, args, criado }`.

| Método | Retorno |
|---|---|
| `ler(path)` | texto ou `null`. Com conexão, lê do GitHub e atualiza a cópia local. Sem conexão, usa a cópia local com as operações da fila já aplicadas |
| `lerVarios([paths])` | `{ path: texto\|null }` |
| `listar(dir)` | `[nomes]`. Sem conexão, usa a última lista conhecida mais os arquivos criados por operações na fila |
| `executar(tipo, arquivo, args)` | `{ texto, pendente }`. **É a única forma de escrever.** `pendente: true` quer dizer que a operação ficou na fila |
| `sincronizar()` | Promise. Envia a fila em ordem. Uma segunda chamada enquanto a primeira roda devolve a mesma Promise |
| `estado()` | `{ online, pendentes, rejeitadas, sincronizando }` |
| `ouvir(fn)` | registra `fn(estado)`, chamada a cada mudança. Devolve a função que cancela |
| `limparRejeitadas()` | — |
| `apagarTudo()` | apaga cache e fila deste app neste aparelho |

#### Conflito de `sha`: refaz a operação, não faz merge de texto

1. `executar` lê a versão **mais nova** do arquivo no GitHub (texto e sha).
2. Aplica `ops[tipo](texto, args, ctx)`.
3. Grava com aquele `sha`.
4. Se der 409/422, alguém gravou no meio. Ele **lê de novo e reaplica a operação uma vez**, e como a operação é pura isso equivale a um merge seguro.
5. Se conflitar de novo, lança `ConflitoErro`. O app recarrega e avisa ("este dia mudou em outro aparelho; confira e refaça").

Por isso as operações devem ser **intenções** ("adicionar série X à sessão Y"), não "substituir o arquivo inteiro por este texto". Uma operação que regrava o arquivo inteiro apagaria a edição do outro aparelho.

#### Fila offline

- Fica no `localStorage`, na chave `saude.dados.<app>.<owner>/<repo>`. Por exemplo, `saude.dados.treino.<usuário>/saude-dados`.
- O mesmo JSON guarda `{ cache, listas, fila, rejeitadas }`. É uma chave por app; dieta e treino não se misturam.
- Ao enfileirar, a operação é validada primeiro na cópia local. Um erro de regra volta na hora, e nada entra na fila.
- A fila sincroniza:
  - antes de qualquer `ler`, `listar` ou `executar`, se ela não estiver vazia;
  - no evento `online` do navegador, que o app liga com `window.addEventListener("online", ...)`;
  - no botão de status ou "Sincronizar" do app.
- Cada operação da fila é reaplicada sobre a versão **atual** do GitHub, não sobre a cópia velha. Edições feitas em outro aparelho nesse meio-tempo continuam lá.
- Se a rede cair no meio, a sincronização para e o resto continua na fila.
- Uma operação que não cabe mais vai para `rejeitadas`, com o motivo. Exemplo: o item já tinha sido apagado em outro aparelho. O app mostra a lista.
- `AuthErro` e `ConflitoErro` interrompem a sincronização sem descartar a operação.

### 2.2 `lib/conexao.js`

| Função | Retorno |
|---|---|
| `lerConexao(area = localStorage)` | `{ owner, repo, token, branch, apiBase? }` ou `null` |
| `conectar({ owner, repo, token, apiBase }, area)` | Promise da conexão. Valida o formato, chama `testar()` (exige escrita) e só então guarda |
| `sair(area)` | apaga **todas** as chaves que começam com `saude.`: token, caches e filas de todos os apps do site |
| `criarStore(conexao, { app, ops, mensagem, area })` | `StorageOffline` com persistência em `saude.dados.<app>.<owner>/<repo>` |

#### Token

- Chave **`saude.conexao`** no `localStorage`. Formato: `{ owner, repo, token, branch: "main" }`. O campo `apiBase` só existe em teste local.
- É **a mesma chave para dieta e treino**, porque os dois apps estão na mesma origem (`<usuário>.github.io`). Quem conectou na dieta já está conectado no treino. "Sair" em qualquer um desconecta os dois.
- O token nunca vai para URL, query string ou repositório.

#### Tela de configuração do token

Fica em **cada app**, não em `lib/`. Na dieta, ela está em `dieta/index.html` (`#v-login`) e em `dieta/app.js` (`mostrarLogin`). Os campos são usuário, repositório e token; o campo API só aparece em `localhost`/`127.0.0.1`. O botão "Sair e apagar token" fica na tela de dados.

Para o treino, **copie** essa tela. A `lib/` só oferece `conectar`, `lerConexao` e `sair`.

### 2.3 `lib/md.js`

| Função | Assinatura → retorno |
|---|---|
| `RegraErro` | `new RegraErro(msg)`: erro de regra, mostrado ao usuário como está |
| `norm(s)` | minúsculas, sem acento e sem espaços nas pontas |
| `num(s)` | número pt-BR (`"1,5"` vira 1.5). `""`, `"n/d"`, `"-"` e `"?"` viram `null`; texto inválido lança `RegraErro` |
| `pyRound(x)` | arredonda meio para o par (igual ao Python) |
| `fixo(x, casas)` | string com casas fixas, empate igual ao Python |
| `br(x, casas = 1, milhar = true)` | `"1.234,5"`. Use `milhar = false` para texto que será relido |
| `kc(x)` | `br(x, 0)` |
| `linhas(text)` | array de linhas (CRLF ou LF) |
| `DATE_RE`, `checkDate(d)` | `AAAA-MM-DD` válido; senão lança `RegraErro` |
| `hojeISO(agora = new Date())` | `"AAAA-MM-DD"` no fuso local |
| `diasEntre(a, b)` | inteiro (b − a em dias) |
| `splitFrontMatter(text)` | `[objeto, corpo]`. Front matter simples `chave: valor`, uma por linha, sem YAML aninhado |
| `joinFrontMatter(fm)` | texto `---\n...---\n` |
| `setFrontMatter(text, updates)` | troca só as chaves pedidas e mantém o resto do arquivo |
| `parseTables(text)` | `[[númeroDaLinha, { coluna_normalizada: valor }], ...]` para todas as tabelas markdown |
| `idade(nascimento, hoje)` | anos completos, ou `null` |

### 2.4 `lib/pwa.js`

```js
registrarSW(swUrl, arquivos = [])
```

Retorna Promise do registro ou `null`. Registra `sw.js` e manda a lista de arquivos do app para pré-cache. Na dieta: `registrarSW("../sw.js", ["./", "index.html", "app.js", ..., "../lib/md.js", ...])`.

---

## 3. Formato dos dados (`saude-dados`)

```
perfil.md
dieta/metas.md  alimentos.md  catalogo-locais.md  padrao.md  pesos.md
dieta/dias/AAAA-MM-DD.md
treino/          (reservada; só README)
```

### 3.1 `perfil.md`: comum aos dois apps

Front matter simples (`chave: valor`) e um texto livre abaixo.

```markdown
---
nome: Fulano
altura_m: 1.80
nascimento: 1990-06-15
---

# Perfil

Dados comuns aos apps de dieta e treino. Altura e nascimento são editados pelo app (aba Peso); a idade é sempre calculada.
```

| Campo | Tipo | Quem grava |
|---|---|---|
| `nome` | texto (aparece no cabeçalho do app) | à mão |
| `altura_m` | número com ponto ou vírgula | app de dieta (operação `perfil.set`) |
| `nascimento` | `AAAA-MM-DD` | app de dieta (operação `perfil.set`) |

Não existem campos de **peso** nem de **objetivos** em `perfil.md`:

- **Peso:** fica em `dieta/pesos.md`, uma tabela `| data | kg | valida | nota |`. Para o peso atual, use a última linha com `valida = sim`. A função pronta é `analyzePesos` em `dieta/motor.js`, mas o treino pode ler a tabela com `parseTables`.
- **Objetivo de peso:** fica em `dieta/metas.md` (`peso_meta_min`, `peso_meta_max`).
- **Idade:** sempre calculada, nunca gravada.

Se o treino precisar de objetivos próprios (força, hipertrofia, frequência), crie `treino/metas.md`. Campos comuns aos dois apps só entram em `perfil.md` depois de combinar, porque `setPerfilText` preserva chaves desconhecidas, mas o app de dieta mostra só as dele.

### 3.2 Arquivos da dieta

- **Um arquivo por dia:** `dieta/dias/AAAA-MM-DD.md`. Uma refeição tardia antes de dormir vai no arquivo do dia anterior.
- **Front matter** simples: `data`, `meta_kcal`, `piso_proteina`; opcionais `fechamento` e `importado`.
- **Título:** `# DD/MM/AAAA (dia da semana)`.
- **Refeição:** `## HH:MM Nome`. Uma refeição ainda planejada é `## Plano: Nome`, e o botão "Comi" tira o `Plano:`.
- **Item:** `- id | quantidade unidade | origem_qtd | nota`.
  - `id` vem de `alimentos.md` ou de `catalogo-locais.md`.
  - A unidade é `g`, `ml` ou `un`.
  - `origem_qtd` é `pesado`, `estimado` ou `unidade`.
- **Item avulso:** `- @Nome | qtd | ... | por100g=kcal;P;C;G | origem=... | fonte=...`. Fonte obrigatória.
- **Linha sem `- `** dentro da refeição é nota livre e não soma. Exemplo: "Sem valor: …".
- O bloco entre `<!-- auto:inicio ... -->` e `<!-- auto:fim -->` é **refeito pelo app** a cada gravação. Não edite à mão.

Exemplo (fictício, de `testes/dados`):

```markdown
---
data: 2026-11-02
meta_kcal: 2800
piso_proteina: 140
---
# 02/11/2026 (segunda)

## 07:40 Café
- pao-forma | 100 g
- ovo-inteiro | 2 un
- clara-ovo | 100 g | estimado

## 12:30 Almoço
- arroz-branco-cozido | 320 g
- frango-grelhado | 140 g
- @Bolo de cenoura | 80 g | estimado | por100g=330;4,5;50,2;12,8 | origem=estimado | fonte=receita de teste
Notas: comeu fora.

## Plano: Janta
- arroz-branco-cozido | 250 g
- frango-grelhado | 120 g

<!-- auto:inicio (gerado por dieta.py; não editar à mão) -->
## Acumulado
- Consumido: 1.234 kcal | 80,0 P | 150,0 C | 30,0 G
<!-- auto:fim -->
```

### 3.3 Proposta para `treino/` (mesma lógica)

| Dieta | Treino |
|---|---|
| `alimentos.md` (tabela com fonte) | `treino/exercicios.md`: `id`, `nome`, `grupo`, `tipo`, `equipamento` |
| `padrao.md` + variantes | `treino/fichas.md`: A/B/C, séries × reps alvo |
| `dias/AAAA-MM-DD.md` | `treino/sessoes/AAAA-MM-DD.md` |
| `## Plano: Janta` e depois "Comi" | `## Plano: Treino A` e depois "Feito" |
| `- id \| 120 g \| pesado` | `- supino-reto \| 60 kg x 8, 8, 7 \| RIR 2` |
| linha "Sem valor: …" não soma | série sem carga fica como nota e não entra no volume |
| `dia.editar` (`qtd`, `origem`, `trocar`, `remover`) | `sessao.editar` (carga, reps, trocar exercício, remover) |
| kcal, P, C, G | volume, séries por grupo, duração |

A dieta não soma calorias de treino. Se o treino estimar gasto, isso fica no treino.

---

## 4. PWA

- **Um service worker só, na raiz:** `saude-app/sw.js`. O scope dele é `/saude-app/`, então cobre `dieta/`, `treino/` e os apps que vierem.
- **Um manifest por app:** `dieta/manifest.webmanifest` com `start_url: "./"` e `scope: "./"`. Assim cada app vira um ícone separado na tela de início. O treino terá `treino/manifest.webmanifest` com o mesmo formato, outro nome e ícones próprios.
- **Cache:**
  - É "rede primeiro" para os arquivos do próprio site, com `fetch(..., { cache: "no-cache" })`.
  - Com conexão, vem sempre a versão nova; sem conexão, a última cópia.
  - O cache **nunca** guarda `api.github.com` (outra origem) nem `/__*` (servidor de teste).
  - O pré-cache vem da lista passada em `registrarSW`.
- **Versão nova:** troque `const CACHE = "saude-app-vN"` em `sw.js` a cada publicação. Hoje está em `v7`. O SW faz `skipWaiting` e `clients.claim`, e apaga os caches antigos.
- **Não há aviso visual de "versão nova".** Como é rede primeiro, a página aberta depois do deploy já vem nova. O app que ficou aberto no celular só pega a versão nova ao ser fechado e reaberto. Se o treino quiser o aviso, faça no app, ouvindo `controllerchange`, e combine antes de mexer em `sw.js`.

---

## 5. Regras que o treino deve seguir

### Estilo

**Não há estilo em `lib/`.** Os tokens estão em `dieta/app.css`. Copie para `treino/app.css`, ou combine mover para `lib/base.css`.

```css
--bg: #F3F4EF; --card: #FFFFFF; --ink: #17201A; --ink2: #3F4741; --mute: #5E6660; --line: #E6E9E0; --dash: #CDD2C6;
--lime: #C6EF6A; --lime-soft: #E9F8C6; --lime-mid: #97C83F; --on-lime: #2F4A1C; --green: #2F5D1E;
--amber: #FFF1D6; --on-amber: #7A4A00; --red: #FDE2E1; --on-red: #9F1D1D; --fat: #E0A84B;
--r-xl: 28px; --r-l: 24px; --r-m: 18px;
```

- **Fonte:** `system-ui, -apple-system, "Segoe UI", sans-serif`, 15px/1.4. Números com `font-variant-numeric: tabular-nums` (classe `.num`). Nenhuma fonte externa (a CSP bloqueia).
- **Componentes** (classes em `dieta/app.css`):
  - `.card`;
  - `.pill` (`.dark`, `.line`) e `.big-btn`;
  - `.tag` (`.ok`, `.w`, `.e`);
  - `.field`, `.search`, `.results` / `.res`;
  - `.note` (`.w`, `.ok`, `.e`);
  - `.meal` / `.item` / `.chips` / `.q` / `.x`;
  - `nav.tabs`: barra de baixo no celular, lateral no PC;
  - `dialog#dlgEd`: modal de edição.
- **Layout:** precisa funcionar no celular (coluna de 480px) e no PC (duas colunas, com classes `.pc-only` e `.mobile-only`). Teste os dois.
- **CSP:** a mesma meta tag da dieta, em `dieta/index.html` linha 5. Em resumo: `script-src 'self'`, `connect-src 'self' https://api.github.com`, nenhum script de terceiros.

### O que NÃO mudar em `lib/` sem combinar antes

1. Nomes e formatos das chaves do `localStorage`: `saude.conexao`, `saude.dados.<app>.<owner>/<repo>`, e o prefixo `saude.` que o `sair()` usa.
2. Assinaturas e retornos da seção 2: `ler`, `gravar`, `listar`, `executar`, `estado`, `ouvir`, `sincronizar`, `conectar`, `criarStore`, `registrarSW`.
3. O contrato das operações: `(texto|null, args, ctx) → texto`, pura e determinística, com no máximo uma reaplicação em conflito.
4. O comportamento de "Sair": apagar tudo de todos os apps.
5. `num`, `br`, `fixo` e `pyRound`. A paridade com o Python e os testes da dieta dependem deles.
6. `sw.js`: o nome do cache segue `saude-app-vN` e a regra é rede primeiro, sem nunca guardar a API.
7. O formato de `perfil.md`. Campo novo comum só depois de combinar.

O que o treino pode fazer sem combinar: criar `treino/` inteiro, criar arquivos em `saude-dados/treino/`, ter `motor.js`, `servico.js`, `OPS` e tela de login próprios, e acrescentar testes `testes/treino-*.test.mjs` com dados fictícios em `testes/dados/treino/`.

### Regras de trabalho (valem para os dois apps)

- Número sem origem não entra. Item sem fonte fica pendente e é recusado.
- **Regra do piso:** se houver duas fontes, uma faixa ou dúvida, use o menor valor.
- Contas feitas por código, com testes.
- Sugestões sempre opcionais, e só no que ainda é plano.
- Nunca ajustar meta por uma medição isolada.
- Nenhum token, senha ou dado pessoal no repositório de código, em URL ou query string. Testes usam dados fictícios.
- Português do Brasil; números no formato brasileiro.

---

## 6. Testes e ferramentas

- `npm test`: `node --test "testes/*.test.mjs"`.
- `node ferramentas/checar.mjs <clone de saude-dados>`: valida todos os arquivos, só leitura.
- `node ferramentas/servidor-teste.mjs [pasta]`: app mais um GitHub falso sobre uma **cópia temporária** da pasta (padrão: dados fictícios).
  - Endereço: `http://localhost:8790/dieta/`. No navegador interno do Claude use `127.0.0.1`.
  - Login: usuário `teste`, repositório `saude-dados`, token `teste-local`, API `http://127.0.0.1:8790/__github`.
  - `GET /__ctl/offline?on=1` simula queda de conexão.
  - `POST /__ctl/externo?path=...` simula outro aparelho.
- **Fluxo de publicação:** `npm test`, depois trocar `CACHE` em `sw.js`, depois `git push` no `saude-app`. O Pages publica em cerca de 1 minuto.
