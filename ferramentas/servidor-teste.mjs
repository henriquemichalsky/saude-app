#!/usr/bin/env node
// Servidor só para teste local: serve o app e imita a API de conteúdo do GitHub
// sobre uma CÓPIA temporária de uma pasta de dados (padrão: testes/dados, fictícios).
// Nunca grava na pasta original. Escuta só em 127.0.0.1.
//
//   node ferramentas/servidor-teste.mjs [PASTA_DE_DADOS] [--porta 8790]
//
// No login do app (em localhost aparece o campo "API"): API = http://localhost:8790/__github,
// usuário = teste, repositório = saude-dados, token = teste-local.
// Simular queda de conexão:  GET /__ctl/offline?on=1   (volta com on=0)
// Simular outro aparelho:    POST /__ctl/externo?path=dieta/dias/AAAA-MM-DD.md  (corpo = novo texto)
import http from "node:http";
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, statSync, mkdtempSync } from "node:fs";
import { join, dirname, extname, resolve, sep } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const RAIZ_APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const porta = Number(args[args.indexOf("--porta") + 1]) || 8790;
const origem = resolve(args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--porta") || join(RAIZ_APP, "testes", "dados"));
const DADOS = mkdtempSync(join(tmpdir(), "saude-dados-"));
cpSync(origem, DADOS, { recursive: true });
const TOKEN = "teste-local";
let offline = false;

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".md": "text/plain; charset=utf-8" };

const sha = (buf) => createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
const dentro = (base, p) => { const r = resolve(base, p); return r === base || r.startsWith(base + sep) ? r : null; };

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function corpo(req) {
  const partes = [];
  for await (const c of req) partes.push(c);
  return Buffer.concat(partes).toString("utf8");
}

async function github(req, res, rota) {
  if (offline) { req.socket.destroy(); return; }
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { message: "Bad credentials" });
  const m = /^\/repos\/([^/]+)\/([^/]+)(?:\/contents\/(.*))?$/.exec(rota);
  if (!m) return json(res, 404, { message: "Not Found" });
  if (m[3] === undefined) return json(res, 200, { full_name: `${m[1]}/${m[2]}`, private: true, permissions: { pull: true, push: true } });
  const rel = decodeURIComponent(m[3]);
  const f = dentro(DADOS, rel);
  if (!f) return json(res, 400, { message: "caminho inválido" });
  if (req.method === "GET") {
    if (!existsSync(f)) return json(res, 404, { message: "Not Found" });
    if (statSync(f).isDirectory()) {
      return json(res, 200, readdirSync(f).map((n) => {
        const p = join(f, n), d = statSync(p).isDirectory();
        return { name: n, path: `${rel}/${n}`, type: d ? "dir" : "file", sha: d ? "" : sha(readFileSync(p)) };
      }));
    }
    const buf = readFileSync(f);
    return json(res, 200, { type: "file", name: rel.split("/").pop(), path: rel, sha: sha(buf), size: buf.length, encoding: "base64", content: buf.toString("base64").replace(/(.{60})/g, "$1\n") });
  }
  if (req.method === "PUT") {
    const b = JSON.parse(await corpo(req));
    const atual = existsSync(f) ? sha(readFileSync(f)) : null;
    if (atual && b.sha !== atual) return json(res, 409, { message: "is at X but expected Y" });
    if (!atual && b.sha) return json(res, 422, { message: "sha wasn't supplied" });
    const buf = Buffer.from(b.content, "base64");
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, buf);
    console.log(`  gravou ${rel}  (${b.message})`);
    return json(res, atual ? 200 : 201, { content: { path: rel, sha: sha(buf) }, commit: { message: b.message } });
  }
  return json(res, 405, { message: "método não suportado" });
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/__github/")) return await github(req, res, url.pathname.slice("/__github".length));
    if (url.pathname === "/__ctl/offline") { offline = url.searchParams.get("on") === "1"; console.log(`  offline = ${offline}`); return json(res, 200, { offline }); }
    if (url.pathname === "/__ctl/externo" && req.method === "POST") {
      const f = dentro(DADOS, url.searchParams.get("path") || "");
      if (!f) return json(res, 400, {});
      writeFileSync(f, await corpo(req));
      console.log(`  outro aparelho gravou ${url.searchParams.get("path")}`);
      return json(res, 200, { ok: true });
    }
    if (url.pathname === "/__ctl/ler") {
      const f = dentro(DADOS, url.searchParams.get("path") || "");
      return f && existsSync(f) ? (res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }), res.end(readFileSync(f))) : json(res, 404, {});
    }
    if (url.pathname === "/") { res.writeHead(302, { Location: "/dieta/" }); return res.end(); }
    let f = dentro(RAIZ_APP, "." + decodeURIComponent(url.pathname));
    if (f && existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
    if (!f || !existsSync(f) || /[\\/](testes|ferramentas|\.git)([\\/]|$)/.test(f.slice(RAIZ_APP.length))) { res.writeHead(404); return res.end("não encontrado"); }
    res.writeHead(200, { "Content-Type": TIPOS[extname(f)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(readFileSync(f));
  } catch (e) {
    json(res, 500, { message: String(e.message || e) });
  }
}).listen(porta, "127.0.0.1", () => {
  console.log(`App de teste: http://localhost:${porta}/dieta/`);
  console.log(`Dados (cópia temporária de ${origem}): ${DADOS}`);
  console.log(`Login: API http://localhost:${porta}/__github · usuário teste · repositório saude-dados · token ${TOKEN}`);
});
