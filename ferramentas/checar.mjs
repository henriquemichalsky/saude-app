#!/usr/bin/env node
// Valida os dados reais com o motor JS: mesmas regras do "python dieta.py checar".
// Uso: node ferramentas/checar.mjs CAMINHO_DO_CLONE_DE_saude-dados
// Lê só do disco; não grava nada e não usa a rede.
import { carregarPasta } from "./pasta.mjs";
import { MemoriaStorage, StorageOffline } from "../lib/storage.js";
import { Dieta, OPS } from "../dieta/servico.js";

const dir = process.argv[2];
if (!dir) {
  console.error("uso: node ferramentas/checar.mjs PASTA_DOS_DADOS");
  process.exit(2);
}
const { arquivos, layout } = carregarPasta(dir);
const dieta = new Dieta(new StorageOffline({ remoto: new MemoriaStorage(arquivos), ops: OPS }));
const probs = await dieta.checar();
console.log(`(${Object.keys(arquivos).length} arquivos, layout ${layout})`);
console.log(probs.length ? probs.join("\n") : "Tudo certo: todos os itens têm fonte e os dias somam sem erro.");
process.exit(probs.length ? 1 : 0);
