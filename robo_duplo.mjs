// Robô Queda com Projeto — PAPEL na nuvem (GitHub Actions) — DUPLO: v4.12 (atual) + v4.16 (atualizado)
// O MESMO robô, com os MESMOS preços, executando de duas formas:
//   • ATUAL  v4.12 → nucleo_v412.js, guarda em estado.json      (igual a antes, nada mudou nele)
//   • ATUALIZADO v4.16 → nucleo_v416.js, guarda em estado-v416.json — reforço de metade em +10%; depois do reforço sai com +15%
//     sobre tudo ou com +1% se voltar; stop −20% na 3ª parte. NÃO busca preços sozinho: usa as moedas, preços e máximas que o v4.12 já busca.
// v4.8 (nucleo_v48.js): não fecha por tempo antes das 4 partes; 72 h contam da 4ª parte.
// v4.10 (nucleo_v412.js): no sinal só marca o preço; compra a 1ª parte se cair mais 15% dali.
// v4.12 (nucleo_v412.js): no ponto da 4ª parte não compra — vende tudo (stop).
// Roda o mesmo núcleo do HTML v4.7.1 dentro do Node, guarda tudo em estado.json e manda para o GitHub a cada 5 min.
import fs from 'node:fs';
import vm from 'node:vm';
import { execSync } from 'node:child_process';

const DURACAO_MIN = +(process.env.DURACAO_MIN || 340);   // cada rodada fica ~5h40 ligada; a próxima já entra na fila
const ARQ = 'estado.json', CHAVE = 'roboQuedaProjetoV471';
const inicioRodada = Date.now();

// ---------- armazenamento (substitui o localStorage do navegador) ----------
let disco = {}; try { disco = JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch (e) {}
// v4.12 — refaz UMA VEZ a operação JIMMY (01/12 → 04/12) como se já existisse o stop no ponto da 4ª parte:
// vende as 3 primeiras partes no preço em que entraria a 4ª, em vez de comprar a 4ª e fechar por tempo.
function refazerJimmy(E){
  if (!E || !E.hist || E.refeitoStop4) return;
  const MINT = '38M2z4UCfZEkUHFzD48vhKQhFhNyRGto8pZbLjNipump';
  const h = E.hist.find(x => x.mint === MINT && x.partes && x.partes.length === 4 && x.motivo === 'tempo');
  if (!h) { E.refeitoStop4 = true; return; }
  const c = Object.assign({ prioridadeSOL:0.0001, taxaRedeSOL:0.000005 }, E.cfg || {});
  const p4 = h.partes[3], tres = h.partes.slice(0, 3);
  const taxaCompra = (h.custo - h.partes.reduce((a, p) => a + p.sol, 0)) / h.partes.length;
  const custo3 = tres.reduce((a, p) => a + p.sol, 0) + taxaCompra * 3;
  const venda = tres.reduce((a, p) => a + p.sol * p4.pPago / p.pPago, 0) - c.prioridadeSOL - c.taxaRedeSOL;
  const res = venda - custo3, brlPorSol = h.res ? h.brl / h.res : 0;
  const tokens = tres.reduce((a, p) => a + p.sol / p.pPago, 0);   // em "SOL por preço" (mesma unidade do pPago)
  const antigo = { res:h.res, venda:h.venda, custo:h.custo, t1:h.t1, motivo:h.motivo, partes:h.partes };
  E.saldo = (E.saldo || 0) + (h.custo - custo3) + (venda - h.venda);
  const diaVelho = new Date(h.t1).toLocaleDateString('pt-BR', { timeZone:'America/Sao_Paulo' });
  const diaNovo = new Date(p4.t).toLocaleDateString('pt-BR', { timeZone:'America/Sao_Paulo' });
  Object.assign(h, { t1:p4.t, horas:(p4.t - h.t0) / 3600000, motivo:'stop na 4ª (refeito)', partes:tres, custo:custo3, venda, res,
    pct:(venda / custo3 - 1) * 100, medio:custo3 / tokens, pSaida:p4.pPago, brl:brlPorSol ? +(res * brlPorSol).toFixed(2) : h.brl, antesDoStop:antigo });
  // resultado por dia: tira do dia em que fechava e põe no dia do stop
  for (const d of (E.dias || [])) {
    if (d.dia === diaVelho) { d.ops--; d.res -= antigo.res; if (d.brl != null && brlPorSol) d.brl = +(d.brl - antigo.res * brlPorSol).toFixed(2); }
    if (d.dia === diaNovo) { d.ops++; d.res += res; if (d.brl != null && brlPorSol) d.brl = +(d.brl + res * brlPorSol).toFixed(2); }
  }
  // drawdown: refaz pelas velas (zera o que foi marcado com a perda antiga)
  E.ddMax = null; E.ddMaxSol = null; E.ddMaxT = null; E.pico = null;
  if (E.ddDias) for (const k of Object.keys(E.ddDias)) delete E.ddDias[k];
  E.refeitoStop4 = true;
  console.log('v4.12: JIMMY refeito com stop na 4ª —', antigo.res.toFixed(4), '→', res.toFixed(4), 'SOL');
}
if (disco.estado) refazerJimmy(disco.estado);
const store = {}; if (disco.estado) store[CHAVE] = JSON.stringify(disco.estado);
const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };

// ---------- navegador falso (o núcleo escreve na tela; aqui só ignora) ----------
const el = () => ({ innerHTML:'', textContent:'', style:{}, onclick:null, querySelectorAll:() => [], appendChild(){}, click(){} });
const els = {};
const document = { getElementById: id => els[id] || (els[id] = el()), createElement: () => el() };
class Worker { constructor(){ this.onmessage = null; setInterval(() => this.onmessage && this.onmessage(), 5000); } }
const ctx = vm.createContext({
  fetch: (u, o) => fetch(u, Object.assign({ signal: AbortSignal.timeout(20000) }, o || {})),
  console, setTimeout, setInterval, clearInterval, clearTimeout, AbortSignal,
  localStorage, document, Worker, URL: { createObjectURL: () => '', revokeObjectURL(){} }, Blob: class {},
  confirm: () => false, alert(){}, navigator: {}, window: {},
});
vm.runInContext(fs.readFileSync(new URL('./nucleo_v412.js', import.meta.url), 'utf8'), ctx, { filename:'nucleo_v412.js' });

// moedas vigiadas da rodada anterior (pool, máxima de 24 h) — não precisa reaprender tudo
if (disco.vigia) vm.runInContext(`(function(v){ for (const k in v) M[k] = v[k]; })`, ctx)(disco.vigia);
vm.runInContext(`S.ligado = true;`, ctx);

// ================== v4.16 ATUALIZADO (mesmos preços do v4.12) ==================
const ARQ_B = 'estado-v416.json';
let discoB = {}; try { discoB = JSON.parse(fs.readFileSync(ARQ_B, 'utf8')); } catch (e) {}
const storeB = {}; if (discoB.estado) storeB[CHAVE] = JSON.stringify(discoB.estado);
const localStorageB = { getItem: k => (k in storeB ? storeB[k] : null), setItem: (k, v) => { storeB[k] = String(v); }, removeItem: k => { delete storeB[k]; } };
const elsB = {};
const documentB = { getElementById: id => elsB[id] || (elsB[id] = el()), createElement: () => el() };
const ctxB = vm.createContext({
  fetch: (u, o) => fetch(u, Object.assign({ signal: AbortSignal.timeout(20000) }, o || {})),
  console, setTimeout, setInterval, clearInterval, clearTimeout, AbortSignal,
  localStorage: localStorageB, document: documentB, Worker, URL: { createObjectURL: () => '', revokeObjectURL(){} }, Blob: class {},
  confirm: () => false, alert(){}, navigator: {}, window: {},
  __A: () => ({ SOLBRL: vm.runInContext('SOLBRL', ctx), SOLUSD: vm.runInContext('SOLUSD', ctx), M: vm.runInContext('M', ctx) }),
});
vm.runInContext(fs.readFileSync(new URL('./nucleo_v416.js', import.meta.url), 'utf8'), ctxB, { filename:'nucleo_v416.js' });
vm.runInContext(`
function copiaDoAtual(){ const A = __A().M; for (const k in A) M[k] = Object.assign(M[k] || {}, A[k], { velas: undefined }); }
cotacao = async function(){ const a = __A(); if (a.SOLBRL > 0) SOLBRL = a.SOLBRL; if (a.SOLUSD > 0) SOLUSD = a.SOLUSD;
  if (SOLBRL > 0 && S.solInicial == null) { S.solInicial = S.cfg.bancaBRL / SOLBRL; S.saldo = S.solInicial; salvar(); } };
buscarMoedas = async function(){ copiaDoAtual(); };
maxima24 = async function(){ copiaDoAtual(); };
precos = async function(){ copiaDoAtual(); vigiaPosicoes();
  // só busca preço das moedas que SÓ o atualizado tem aberta (o resto vem do v4.12)
  const falta = Object.keys(S.pos).filter(m => !M[m] || !M[m].tP || Date.now() - M[m].tP > 60000); if (!falta.length) return;
  const r = await fetch('https://lite-api.jup.ag/price/v3?ids=' + falta.slice(0, 50).join(',')); if (!r.ok) return; const j = await r.json();
  for (const [m, x] of Object.entries(j || {})) { const w = M[m]; if (w && x && x.usdPrice) { w.p = x.usdPrice; w.tP = Date.now(); w.hiVivo = Math.max(w.hiVivo || 0, x.usdPrice); } } };
const refazDDOriginal = refazDD; let ultDDB = 0;
refazDD = async function(){ if (Date.now() - ultDDB < 120000) return; ultDDB = Date.now(); return refazDDOriginal(); };
S.ligado = true;
`, ctxB, { filename:'v416-precos-do-atual.js' });
if (discoB.vigia) vm.runInContext(`(function(v){ for (const k in v) if (!M[k]) M[k] = v[k]; })`, ctxB)(discoB.vigia);

function gravarUm(c, st, arq){
  vm.runInContext('salvar()', c);
  const estado = JSON.parse(st[CHAVE] || 'null');
  const vigia = vm.runInContext('(function(){ const o = {}; for (const [k, w] of Object.entries(M)) o[k] = Object.assign({}, w, { velas: undefined }); return o; })()', c);
  const extra = vm.runInContext('({ SOLBRL, SOLUSD, erros })', c);
  fs.writeFileSync(arq, JSON.stringify({ atualizado: Date.now(), cotacao: extra, estado, vigia }));
}
function gravar(){ gravarUm(ctx, store, ARQ); try { gravarUm(ctxB, storeB, ARQ_B); } catch (e) { console.log('v4.16: falha ao gravar', e.message); } }
function enviar(){
  try {
    gravar();
    execSync('git add estado.json estado-v416.json && (git diff --cached --quiet || git commit -q -m "estado")', { stdio:'inherit' });
    execSync('git pull -q --rebase -X ours origin main && git push -q origin HEAD:main', { stdio:'inherit' });
  } catch (e) { console.log('falha ao enviar estado:', e.message); }
}
setInterval(enviar, 5 * 60000);
setInterval(() => { for (const [nome, c] of [['v4.12', ctx], ['v4.16', ctxB]]) { const s = vm.runInContext('S', c); console.log(new Date().toISOString(), nome, 'abertas', Object.keys(s.pos).length, 'fechadas', s.hist.length, 'saldo', (s.saldo || 0).toFixed(4)); } }, 60000);
setTimeout(() => { enviar(); console.log('fim da rodada'); process.exit(0); }, DURACAO_MIN * 60000);
process.on('SIGTERM', () => { enviar(); process.exit(0); });
