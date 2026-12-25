# saude-app

Apps de saúde em páginas estáticas (sem servidor, sem build). Os dados ficam em arquivos markdown num repositório **privado** do próprio usuário e são lidos e gravados pela API do GitHub, direto do navegador, com um token pessoal guardado só no aparelho.

- `dieta/` (Bouffe): registro de dieta com contas feitas por código.
- `treino/`: (futuro).
- `lib/`: armazenamento (GitHub + cópia local + fila offline), conexão e utilidades comuns.

Este repositório não contém dados pessoais nem tokens. Os dados de `testes/dados` são fictícios.

## Usar

1. Crie um repositório privado de dados (ex.: `saude-dados`) com `perfil.md` e a pasta `dieta/` (formato em `testes/dados`).
2. Crie um token fine-grained só para esse repositório, com **Contents: Read and write** (passo a passo em `docs/reaproveitar-backend.md`).
3. Abra `https://<usuário>.github.io/saude-app/dieta/`, informe usuário, repositório e token.

Funciona offline: as alterações ficam no aparelho e são enviadas quando a conexão volta. "Sair e apagar token" (aba Arquivo) remove token e cópia local do aparelho.

## Desenvolver

```
npm test                                  # node --test
node ferramentas/servidor-teste.mjs       # http://localhost:8790/dieta/ com GitHub falso
node ferramentas/checar.mjs <pasta-dados> # valida dados reais (só leitura)
```

Arquitetura e como acrescentar o app de treino: `docs/reaproveitar-backend.md`.
