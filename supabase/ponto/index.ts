// @ts-nocheck
// Função "ponto" do Meu Pauvan no Supabase (v127, 01/12/2026). Roda o Ponto.gs (mesmas regras de cálculo) sobre o banco.
// Login/PIN, push e anexos continuam no Apps Script (caminho A), chamados com a chave compartilhada.
import { criarEnv, embrulhar } from './shim.js';

const SB = Deno.env.get('SUPABASE_URL');
const SK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const AS_URL = 'https://script.google.com/macros/s/AKfycby5E_gkrNjAOsBgpYbrfJvXaKcHqMbTwH8Jb5ma_U-ThOhAFnVstqabM8bbnbJOB4DA/exec';
let FAB = null, FAB_MD5 = null, FAB_VISTO = 0; // o código do ponto fica na tabela ponto.codigo (confere a cada 1 min se mudou)
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
let SNAP = null, CHAVE = null;
const SESS = new Map();

async function rpc(fn, body) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SK, Authorization: `Bearer ${SK}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn} ${r.status}: ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
}
async function motor() {
  if (FAB && Date.now() - FAB_VISTO < 60e3) return FAB;
  const md5 = await rpc('ponto_fonte_md5', {}); FAB_VISTO = Date.now();
  if (!FAB || md5 !== FAB_MD5) { const f = await rpc('ponto_fonte', {}); FAB = new Function('env', embrulhar(f.fonte)); FAB_MD5 = f.md5; }
  return FAB;
}
async function chave() { return CHAVE || (CHAVE = await rpc('ponto_chave', { nome: 'SUPA_CHAVE' })); }
async function asChamar(p) {
  const r = await fetch(AS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(p), redirect: 'follow' });
  const t = await r.text();
  try { return JSON.parse(t); } catch (_) { return { ok: false, erro: 'Apps Script respondeu ' + r.status }; }
}
async function asInterno(acao, extra) { return asChamar({ ...extra, acao, chave: await chave() }); }

async function carregar() {
  const r = await rpc('ponto_carregar', { ver: SNAP ? SNAP.versao : null });
  if (!r.abas) return SNAP;
  const abas = {};
  for (const nome in r.abas) { const rows = []; for (const [linha, v] of r.abas[nome]) rows[linha - 1] = v; for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = []; abas[nome] = rows; }
  return (SNAP = { versao: r.versao, abas, props: r.props || {} });
}
async function sha(t) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }

async function quem(p) {
  if (p.supaChave) return p.supaChave === (await chave()) ? (p.supaQuem || null) : null;
  const token = String(p.token || ''); if (!token) return null;
  const h = await sha(token), m = SESS.get(h);
  if (m && m.ate > Date.now()) return m.quem;
  let nome = await rpc('ponto_sessao', { h });
  if (!nome) {
    const r = await asInterno('pontoSupaQuem', { token });
    nome = r && r.quem; if (!nome) return null;
    await rpc('ponto_sessao', { h, nome, horas: 12 });
  }
  SESS.set(h, { quem: nome, ate: Date.now() + 30 * 60e3 });
  return nome;
}
async function guardaSessao(token, nome) {
  if (!token || !nome) return; const h = await sha(token);
  await rpc('ponto_sessao', { h, nome, horas: 12 }); SESS.set(h, { quem: nome, ate: Date.now() + 30 * 60e3 });
}
function depois(pr) { try { EdgeRuntime.waitUntil(pr.catch((e) => console.error(e))); } catch (_) { pr.catch(() => {}); } }

// roda o Ponto.gs; se gravou, salva tudo de uma vez (se outro gravou no meio, refaz)
async function executar(p, nome, fn) {
  for (let tent = 0; tent < 4; tent++) {
    const s = await carregar();
    const ctx = criarEnv(s, nome), m = (await motor())(ctx.env);
    let r = fn ? fn(m) : m.pontoTratar_(p);
    if (ctx.pushes.length) { const ps = ctx.pushes.slice(); depois((async () => { for (const x of ps) await asInterno('pontoSupaPush', x); })()); }
    if (!ctx.ops.length && !ctx.temProps()) return r;
    let ops = ctx.ops;
    if (ctx.anexos.length) {
      let jo = JSON.stringify(ops), jr = JSON.stringify(r);
      for (let i = 0; i < ctx.anexos.length; i++) {
        const a = await asInterno('pontoSupaAnexo', ctx.anexos[i]), url = (a && a.url) || '';
        jo = jo.split(`__ANEXO_${i}__`).join(url); jr = jr.split(`__ANEXO_${i}__`).join(url);
      }
      ops = JSON.parse(jo); r = JSON.parse(jr);
    }
    try {
      const v = await rpc('ponto_gravar', { ops, props: ctx.propsMud, base: s.versao });
      if (ctx.anexos.length) SNAP = null;
      else {
        const abas = { ...s.abas }; for (const n in ctx.folhas) abas[n] = ctx.folhas[n].rows;
        const props = { ...s.props }; for (const k in ctx.propsMud) { if (ctx.propsMud[k] == null) delete props[k]; else props[k] = ctx.propsMud[k]; }
        SNAP = { versao: v, abas, props };
      }
      if (!/^ponto(Receber|StatusRelogio|AFD)$/.test(p.acao)) depois(asInterno('pontoSupaEspelhar', {})); // planilha espelho em seguida
      return r;
    } catch (e) {
      if (/CONFLITO_VERSAO/.test(String(e.message))) { SNAP = null; continue; }
      throw e;
    }
  }
  return { ok: false, erro: 'muita gente gravando ao mesmo tempo — tente de novo' };
}

async function login(p) {
  const s = await carregar(), m = (await motor())(criarEnv(s, null).env), f = m.pAchaUsuario_(p.usuario);
  if (p.acao === 'pontoUsuario') {
    if (!f) return { ok: false, erro: 'Usuário não encontrado. Use o seu primeiro nome, como está cadastrado no ponto.' };
    const nome = f['USUARIO APP'], t = await asInterno('pontoSupaPin', { modo: 'tem', nome });
    if (!t || t.ok === false) return { ok: false, erro: (t && t.erro) || 'falha ao consultar o PIN' };
    return { ok: true, nome, temPin: !!t.tem };
  }
  if (!f) return { ok: false, erro: 'Usuário não encontrado' };
  const nome = f['USUARIO APP'];
  const r = await asInterno('pontoSupaPin', { modo: p.acao === 'pontoCriarPin' ? 'criar' : 'validar', nome, pin: p.pin });
  if (r && r.ok) { r.nome = nome; await guardaSessao(r.token, nome); }
  return r;
}

// teste: compara a resposta daqui com a do Apps Script (lendo a planilha) e devolve só as diferenças
function difs(a, b, cam, out) {
  if (out.length >= 25) return out;
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') { out.push(cam + ': ' + String(JSON.stringify(a)).slice(0, 60) + ' ≠ ' + String(JSON.stringify(b)).slice(0, 60)); return out; }
  const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of ks) { if (k === 'cache' || k === 'ms') continue; difs(a[k], b[k], cam + '.' + k, out); }
  return out;
}
async function comparar(p) {
  if (!p.teste || p.teste !== (await rpc('ponto_chave', { nome: 'SUPA_TESTE' }))) return { ok: false, erro: 'teste não liberado' };
  const out = [];
  for (const c of p.casos || []) {
    const t0 = Date.now();
    let meu, dele;
    try { meu = await executar(c.p, c.nome, (m) => m.pontoTratarU_(m.pontoQuem_('x'), c.p)); } catch (e) { meu = { ok: false, erro: 'SUPA ' + String(e && e.stack || e).slice(0, 300) }; }
    const t1 = Date.now();
    try { dele = await asInterno('pontoSupaComo', { nome: c.nome, p: c.p }); } catch (e) { dele = { ok: false, erro: 'AS ' + String(e).slice(0, 200) }; }
    const t2 = Date.now();
    out.push({ caso: c.nome + ' ' + c.p.acao + ' ' + (c.p.mes || c.p.data || c.p.ini || ''), okSupa: meu && meu.ok, okAS: dele && dele.ok, erroSupa: meu && meu.erro, erroAS: dele && dele.erro, msSupa: t1 - t0, msAS: t2 - t1, difs: difs(meu, dele, '', []) });
  }
  return { ok: true, out };
}

async function tratar(p) {
  const acao = String(p.acao || '');
  if (!/^ponto/.test(acao) || /^ponto(Audio|BackupFonte|Foto|HoleriteLer)/.test(acao)) return asChamar(p); // continua no Apps Script (v130: leitura dos holerites no Drive)
  if (acao === 'pontoSupaComparar') return comparar(p);
  if (/^pontoSupa/.test(acao)) return { ok: false, erro: 'ação interna' };
  if (/^ponto(Usuario|Entrar|CriarPin)$/.test(acao)) return login(p);
  let nome = null;
  if (!/^ponto(Receber|AFD|StatusRelogio)$/.test(acao)) { nome = await quem(p); if (!nome) return { ok: false, erro: 'sessão expirada', reauth: true }; }
  delete p.supaChave; delete p.supaQuem;
  return executar(p, nome);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  let p = {};
  try {
    if (req.method === 'POST') { const t = await req.text(); p = t ? JSON.parse(t) : {}; }
    else p = Object.fromEntries(new URL(req.url).searchParams);
  } catch (_) { p = {}; }
  let r;
  try { r = await tratar(p); } catch (e) { console.error(e); r = { ok: false, erro: 'ponto: ' + String((e && e.message) || e) }; }
  return new Response(JSON.stringify(r), { headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
});
