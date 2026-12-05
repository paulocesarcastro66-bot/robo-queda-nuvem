// Robô Queda com Projeto — PAPEL na nuvem (GitHub Actions)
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

function gravar(){
  vm.runInContext('salvar()', ctx);
  const estado = JSON.parse(store[CHAVE] || 'null');
  const vigia = vm.runInContext('(function(){ const o = {}; for (const [k, w] of Object.entries(M)) o[k] = Object.assign({}, w, { velas: undefined }); return o; })()', ctx);
  const extra = vm.runInContext('({ SOLBRL, SOLUSD, erros })', ctx);
  fs.writeFileSync(ARQ, JSON.stringify({ atualizado: Date.now(), cotacao: extra, estado, vigia }));
}
function enviar(){
  try {
    gravar();
    execSync('git add estado.json && (git diff --cached --quiet || git commit -q -m "estado")', { stdio:'inherit' });
    execSync('git pull -q --rebase -X ours origin main && git push -q origin HEAD:main', { stdio:'inherit' });
  } catch (e) { console.log('falha ao enviar estado:', e.message); }
}
setInterval(enviar, 5 * 60000);
setInterval(() => { const s = vm.runInContext('S', ctx); console.log(new Date().toISOString(), 'abertas', Object.keys(s.pos).length, 'fechadas', s.hist.length, 'saldo', (s.saldo || 0).toFixed(4)); }, 60000);
setTimeout(() => { enviar(); console.log('fim da rodada'); process.exit(0); }, DURACAO_MIN * 60000);
process.on('SIGTERM', () => { enviar(); process.exit(0); });
