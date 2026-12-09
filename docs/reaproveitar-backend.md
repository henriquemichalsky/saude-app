# Reaproveitar o "backend" no app de treino

Estado de 08/12/2026 (atualizado à noite: edição de item e histórico importado), depois da migração para o "caminho B": app estático no GitHub Pages, dados em markdown num repositório privado, lidos e gravados pela API do GitHub direto do navegador. Não há servidor nosso.

## 1. Arquitetura

```
saude-app/ (público, GitHub Pages, sem dados pessoais)
  sw.js                    service worker de todos os apps (cache dos arquivos do site; nunca dos dados)
  lib/                     comum a dieta e treino; o app de treino NÃO precisa mudar nada aqui
    md.js                  utilidades de markdown e números pt-BR
    storage.js             GitHub, memória (testes), cache local e fila offline
    conexao.js             token por aparelho, "Sair e apagar token", criação do store
    pwa.js                 registro do service worker e pré-cache
  dieta/                   app de dieta: index.html, app.js, app.css, motor.js, servico.js, manifest, ícones
  treino/                  (futuro) mesmo formato
  testes/                  node --test, com dados fictícios em testes/dados
  ferramentas/             checar.mjs, dump.mjs, servidor-teste.mjs

saude-dados/ (privado)
  perfil.md                altura_m, nascimento (comum aos dois apps)
  dieta/                   metas.md, alimentos.md, catalogo-locais.md, padrao.md, pesos.md, dias/AAAA-MM-DD.md
  treino/                  (futuro)
```

Endereços: `https://<usuário>.github.io/saude-app/dieta/` e, depois, `.../treino/`. O mesmo link serve no PC e no celular.

## 2. Camadas

| Camada | Arquivo | Sabe de dieta? |
|---|---|---|
| Utilidades | `lib/md.js` | não |
| Armazenamento | `lib/storage.js` | não |
| Conexão | `lib/conexao.js` | não |
| PWA | `lib/pwa.js`, `sw.js` | não |
| Motor (regras e contas) | `dieta/motor.js` | sim; funções puras texto → texto/objeto |
| Serviço (rotas e operações) | `dieta/servico.js` | sim |
| Interface | `dieta/index.html`, `app.js`, `app.css` | sim |

### lib/md.js

`norm`, `num` (aceita `1,5`; `n/d`, `-`, vazio = sem valor), `br`/`kc` (formatação pt-BR, arredonda igual ao Python), `pyRound`, `linhas` (CRLF/LF), `checkDate`, `hojeISO`, `diasEntre`, `idade`, `splitFrontMatter`/`joinFrontMatter`/`setFrontMatter`, `parseTables` (cada linha de tabela vira objeto, com o número da linha para mensagens `arquivo:linha`), `RegraErro`.

### lib/storage.js

- `GitHubStorage({owner, repo, token, branch, apiBase})`: `ler(path)` → `{texto, sha}` ou `null`; `gravar(path, texto, sha, mensagem)` → novo sha; `listar(dir)`; `testar()`. Texto em UTF-8 (base64 da API), CRLF vira LF. Erros: `ConflitoErro` (409/422: alguém gravou antes), `SemConexaoErro` (rede ou 5xx), `AuthErro` (401/403/404 do repositório).
- `MemoriaStorage`: mesma interface, em memória, com `offline = true` e `externo()` para simular outro aparelho. Usado nos testes e no `checar.mjs`.
- `StorageOffline({remoto, ops, persistencia, mensagem})`: o que o app usa.
  - Escrita é sempre uma **operação registrada**: `ops[tipo](textoAtual, args, ctx) → novoTexto`, pura e determinística (hora e data vão nos `args`).
  - Online: lê a versão mais nova, aplica a operação, grava com o `sha` lido. Conflito: lê de novo e reaplica uma vez; se conflitar outra vez, lança `ConflitoErro` e o app recarrega e avisa.
  - Sem conexão: valida a operação na cópia local (erro de regra volta na hora), guarda na fila (localStorage) e mostra o resultado local.
  - `sincronizar()`: reenvia a fila em ordem, cada operação aplicada sobre a versão **atual** do GitHub (não sobre a cópia velha), então edições feitas em outro aparelho não se perdem. Operação que não cabe mais (ex.: item apagado em outro aparelho) vai para `rejeitadas` e o app mostra.
  - `estado()` / `ouvir(fn)`: online, pendentes, rejeitadas, sincronizando (para a etiqueta de status).
  - `ctx.ler(path)` dá às operações os arquivos de apoio (catálogo, metas).

### lib/conexao.js

- Chave `saude.conexao` no localStorage: `{owner, repo, token, branch, apiBase?}`. Só neste navegador; nunca em URL, nunca no repositório.
- `conectar(...)` testa o token (`GET /repos/{owner}/{repo}`, exige permissão de escrita) antes de guardar.
- `criarStore(conexao, {app, ops, mensagem})` usa a chave `saude.dados.<app>.<owner>/<repo>` para cache e fila.
- `sair()` apaga todas as chaves `saude.*` (token, caches e filas de todos os apps do site).

### sw.js e lib/pwa.js

- Rede primeiro para arquivos do próprio site; sem rede, a última cópia. Não intercepta `api.github.com`.
- `registrarSW("../sw.js", [lista de arquivos do app])` registra e pede o pré-cache, para abrir offline já na segunda visita.
- Ao publicar versão nova, trocar `CACHE` em `sw.js` (ex.: `saude-app-v2`) para limpar cópias velhas.

## 3. O token (fine-grained PAT, um por aparelho)

1. GitHub › Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new token.
2. Nome com o aparelho ("celular", "PC"); validade (ex.: 90 dias).
3. Repository access: **Only select repositories** › só `saude-dados`.
4. Permissions › Repository › **Contents: Read and write**. Nada mais.
5. Colar no app (tela "Conectar ao GitHub"). Perdeu o aparelho: revogar só aquele token.

O mesmo token serve para dieta e treino (mesmo repositório). Cuidados: o localStorage é compartilhado por todo o domínio `<usuário>.github.io`; por isso o app tem CSP (`script-src 'self'`, `connect-src` só GitHub), nenhum script de terceiros e nenhuma fonte externa.

## 4. Como o app de treino entra

1. Criar `treino/` com o mesmo esqueleto da dieta: `index.html` (mesma CSP), `app.js`, `app.css`, `motor.js`, `servico.js`, `manifest.webmanifest`, ícones.
2. `servico.js` do treino: caminhos em `treino/...` e `perfil.md`; um objeto `OPS` com as operações do treino (ex.: `"sessao.nova"`, `"serie.add"`, `"sessao.feita"`), cada uma `(texto, args, ctx) → texto`.
3. `app.js`: `criarStore(lerConexao(), { app: "treino", ops: OPS, mensagem })`; a mesma tela de login e o mesmo botão "Sair e apagar token" (copiar da dieta).
4. Acrescentar os arquivos do treino na lista de `registrarSW` do próprio app. `sw.js` e `lib/` não mudam.
5. Testes em `testes/treino-*.test.mjs` com dados fictícios em `testes/dados/treino/`.

### Peças específicas da dieta (trocar no treino)

| Dieta | Treino (proposta) |
|---|---|
| `alimentos.md` (catálogo com fonte) | `exercicios.md`: id, nome, grupo, tipo, equipamento |
| `padrao.md` + variantes | `fichas.md`: A/B/C, séries × reps alvo, variantes |
| `dias/AAAA-MM-DD.md`, `## Plano:` → "Comi" | mesmo formato; `## Plano: Treino A` → "Feito" |
| `- id \| 120 g \| pesado` | `- supino-reto \| 60 kg x 8, 8, 7` |
| editar item: `dia.editar` com `acao` = `qtd`, `origem`, `trocar` (outro alimento), `remover` | mesma operação: trocar exercício, carga, reps |
| linhas sem valor ficam como texto na refeição ("Sem valor: ...") e não somam | série sem carga anotada fica como texto e não entra no volume |
| kcal, P, C, G | volume, séries por grupo, duração |
| sugestão de calorias (±50 %, opcional) | progressão opcional de carga |
| `pesos.md` + regra de 4 semanas | mesma ideia para medidas/cargas |

A dieta não soma calorias de treino; se o treino estimar gasto, isso não entra na meta da dieta.

## 5. Testes e conferência

- `npm test` (ou `node --test "testes/*.test.mjs"`): utilidades, motor, ida e volta do arquivo do dia, regras, sugestão, peso, perfil, GitHub com fetch falso, conflito, fila offline (inclusive persistida e reaplicada sobre edição de outro aparelho), sair.
- `testes/paridade.test.mjs`: o motor JS contra `testes/esperado-python.json`, gerado pelo `dieta.py` sobre os mesmos dados fictícios.
- `node ferramentas/checar.mjs <clone de saude-dados>`: mesmas validações do `dieta.py checar`, só leitura.
- `node ferramentas/dump.mjs <pasta> <AAAA-MM-DD>`: dump para comparar com o Python item a item.
- `node ferramentas/servidor-teste.mjs [pasta]`: app + GitHub falso sobre uma cópia temporária, em `http://localhost:8790/dieta/` (no navegador interno do Claude use `127.0.0.1`) (token `teste-local`; `/__ctl/offline?on=1` simula queda).

## 6. PC

Mesmo link no navegador. Para editar à mão: `git clone` do `saude-dados`, editar, `git pull` antes e `git push` depois. O app sempre lê a versão mais nova; se você gravar pelo PC enquanto o celular estava offline, a fila do celular é reaplicada sobre o que você gravou.

## 7. Regras de trabalho (valem para os dois apps)

- Número sem origem não entra; item sem fonte fica pendente e é recusado.
- Contas feitas por código, com testes.
- Sugestões sempre opcionais e só no que ainda é plano.
- Nunca ajustar meta por uma medição isolada.
- Nenhum token, senha ou dado pessoal no repositório de código, em URL ou query string.
- Português do Brasil; números no formato brasileiro.
