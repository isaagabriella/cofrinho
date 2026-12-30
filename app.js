'use strict';
/* Planejador financeiro. Valores em centavos (inteiros). Tudo fica no localStorage. */

const CHAVE = 'planejador-financeiro-v1';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const semAcento = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const soma = (l, f = x => x.valor) => l.reduce((t, x) => t + f(x), 0);

/* ---------- formatos ---------- */
const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = c => fmtBRL.format((c || 0) / 100);
const curto = c => Math.abs(c) >= 1e6 ? (c / 1e5).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil' : Math.round(c / 100).toLocaleString('pt-BR');
const pct = v => v == null || !isFinite(v) ? '–' : (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%';
const numInput = c => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBR = d => d ? d.split('-').reverse().join('/') : '';
const doisDig = n => String(n).padStart(2, '0');
const mesDe = (a, m) => `${a}-${doisDig(m)}`;
const hoje = () => { const d = new Date(); return `${mesDe(d.getFullYear(), d.getMonth() + 1)}-${doisDig(d.getDate())}`; };
const somaMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); const t = a * 12 + m - 1 + n; return mesDe(Math.floor(t / 12), t % 12 + 1); };
const nomeMes = mes => { const [a, m] = mes.split('-'); return `${MESES[m - 1]} de ${a}`; };
const mesCurto = mes => MESES[mes.slice(5) - 1].slice(0, 3) + '/' + mes.slice(2, 4);

/* Lê "1.234,56", "1,234.56", "-R$ 20,00", "(20,00)", números do Excel. Devolve centavos ou null. */
function lerValor(v) {
  if (typeof v === 'number') return isFinite(v) ? Math.round(v * 100) : null;
  let s = String(v ?? '').replace(/[−–]/g, '-').trim();
  if (!/\d/.test(s)) return null;
  const neg = /-/.test(s) || /^\(.*\)$/.test(s) || /\d\s*CR?$/i.test(s);
  s = s.replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  const p = s.lastIndexOf('.'), c = s.lastIndexOf(',');
  if (p >= 0 && c >= 0) s = p > c ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if (c >= 0) s = s.indexOf(',') !== c ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (p >= 0 && (s.indexOf('.') !== p || /\.\d{3}$/.test(s))) s = s.replace(/\./g, '');
  const n = Number(s);
  return isFinite(n) ? Math.round(n * 100) * (neg ? -1 : 1) : null;
}

/* ---------- dados ---------- */
const ICONES = { moradia: '🏡', mercado: '🛒', saude: '💊', transporte: '🚗', educacao: '📚', restaurantes: '🍕', compras: '🛍️', lazer: '🏖️', assinaturas: '📺', taxas: '🏦', outros: '🎲' };
const EMOJIS = [...new Set([...Object.values(ICONES), ...'🐶 🐱 🎁 👶 💇 💅 👗 👟 ☕ 🍰 🍺 🍎 🎮 🎬 🎵 🎨 ⚽ 🏋️ 🚲 🚌 ⛽ ✈️ 💡 📱 💻 🔧 🪴 💖 💼 📦 🏷️ ⭐'.split(' ')])];
const PADRAO = () => ({
  v: 1,
  // tipo: 'rel' = % da renda, 'abs' = centavos, 'sem' = sem limite
  areas: [
    ['moradia', 'Moradia e contas', 28, true], ['mercado', 'Mercado', 15, true], ['saude', 'Saúde', 10, true],
    ['transporte', 'Transporte', 10, true], ['educacao', 'Educação', 5, true], ['restaurantes', 'Restaurantes', 5, false],
    ['compras', 'Compras', 5, false], ['lazer', 'Lazer e viagens', 5, false], ['assinaturas', 'Assinaturas', 3, false],
    ['taxas', 'Taxas e juros', 1, false], ['outros', 'Outros', 3, false],
  ].map(([id, nome, meta, essencial]) => ({ id, nome, icone: ICONES[id], tipo: 'rel', meta, essencial })),
  gastos: [],      // {id, data, mes, desc, valor, area, imp}
  poupanca: [],    // {id, data, mes, valor, nota}
  poupInicial: 0,
  metaPoup: { tipo: 'rel', meta: 10 },
  rendas: {},      // {'2026-01': centavos}; vale do mês em diante
  regras: {},      // estabelecimento -> área, aprendido com as correções
  importacoes: [], // {id, arquivo, em, qtd}
});

function valida(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.areas) || !Array.isArray(d.gastos) || !Array.isArray(d.poupanca)) return null;
  const e = { ...PADRAO(), ...d };
  const mesOk = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  const linhaOk = x => x && mesOk(x.mes) && Number.isFinite(x.valor);
  e.gastos = e.gastos.filter(linhaOk);
  e.poupanca = e.poupanca.filter(linhaOk);
  e.areas = e.areas.filter(a => a && a.id && a.nome);
  for (const a of e.areas) a.icone ||= ICONES[a.id] || '🏷️'; // dados da primeira versão não tinham ícone
  if (!e.areas.some(a => a.id === 'outros')) e.areas.push(PADRAO().areas.at(-1));
  for (const g of e.gastos) if (!e.areas.some(a => a.id === g.area)) g.area = 'outros';
  return e;
}
let E = PADRAO();
let bloqueado = false; // não sobrescreve dados que não conseguimos ler
function carregar() {
  try {
    const t = localStorage.getItem(CHAVE);
    if (!t) return;
    const d = valida(JSON.parse(t));
    if (d) E = d; else throw 0;
  } catch {
    bloqueado = true;
    alerta('Não foi possível ler os dados salvos neste navegador. Nada será gravado até você restaurar uma cópia de segurança na aba Importar.');
  }
}
function alerta(t) { const a = $('#alerta'); a.textContent = t; a.hidden = !t; }
function salvar() {
  if (bloqueado) return false;
  try { localStorage.setItem(CHAVE, JSON.stringify(E)); alerta(''); return true; }
  catch { alerta('O navegador recusou a gravação (armazenamento cheio ou bloqueado). Baixe uma cópia de segurança na aba Importar antes de fechar.'); return false; }
}
/* Altera, grava e redesenha; com texto, oferece desfazer. */
function mudar(f, texto) {
  const antes = JSON.stringify(E);
  sim = {};
  f();
  const ok = salvar();
  desenhar();
  if (texto && ok) toast(texto, () => { E = JSON.parse(antes); salvar(); desenhar(); });
}
let tToast;
function toast(t, desfazer) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(t)}</span>${desfazer ? '<button>Desfazer</button>' : ''}`;
  el.hidden = false;
  if (desfazer) $('button', el).onclick = () => { el.hidden = true; desfazer(); };
  clearTimeout(tToast);
  tToast = setTimeout(() => { el.hidden = true; }, 8000);
}

/* ---------- contas ---------- */
let sim = {}; // cortes escolhidos no simulador: área -> centavos
let fala = 0; // qual frase o cofrinho está dizendo
let mes, aba = 'inicio', filtroArea = '', busca = '';
const areaDe = id => E.areas.find(a => a.id === id);
function rendaDe(m) {
  const k = Object.keys(E.rendas).sort();
  const at = k.filter(x => x <= m).pop() ?? k[0];
  return at ? E.rendas[at] : 0;
}
const limiteDe = (a, renda) => a.tipo === 'abs' ? a.meta : a.tipo === 'rel' && renda ? Math.round(renda * a.meta / 100) : null;

function analisar(m) {
  const renda = rendaDe(m);
  const gastos = E.gastos.filter(g => g.mes === m);
  const total = soma(gastos), poup = soma(E.poupanca.filter(p => p.mes === m));
  const anteriores = [1, 2, 3].map(n => somaMes(m, -n)).filter(x => E.gastos.some(g => g.mes === x));
  const areas = E.areas.map(a => {
    const gasto = soma(gastos.filter(g => g.area === a.id));
    const limite = limiteDe(a, renda);
    const media = anteriores.length ? Math.round(soma(E.gastos.filter(g => g.area === a.id && anteriores.includes(g.mes))) / anteriores.length) : null;
    const excesso = limite != null ? Math.max(0, gasto - limite) : 0;
    const alta = media > 0 && gasto > media * 1.1 && gasto - media >= 2000 ? gasto - media : 0;
    const estado = excesso > 0 ? 'cortar' : alta || (limite != null && gasto > 0 && gasto >= limite * .8) ? 'atencao' : limite != null ? 'ok' : 'nada';
    return { ...a, gasto, limite, media, excesso, alta, estado, fatia: total > 0 ? gasto / total : 0 };
  }).sort((x, y) => y.gasto - x.gasto);
  const metaPoup = limiteDe(E.metaPoup, renda);
  const faltaPoup = metaPoup != null ? Math.max(0, metaPoup - poup) : 0;
  const cortes = areas.filter(a => a.excesso || a.alta).map(a => ({ ...a, corte: a.excesso || a.alta }))
    .sort((x, y) => (y.excesso > 0) - (x.excesso > 0) || y.corte - x.corte);
  // Sem estouros, mas poupando menos que a meta: sugere a maior área não essencial.
  if (!cortes.length && faltaPoup) {
    const a = areas.find(x => !x.essencial && x.gasto > 0);
    if (a) cortes.push({ ...a, corte: Math.min(faltaPoup, Math.round(a.gasto * .2)), porMeta: true });
  }
  return { renda, total, poup, livre: renda - total - poup, areas, cortes, metaPoup, faltaPoup, anteriores };
}

/* ---------- telas ---------- */
const SELO = { cortar: '▲ Acima do limite', atencao: '● Atenção', ok: '✓ Dentro do limite', nada: 'Sem limite' };
const selo = a => a.estado === 'ok' && !a.gasto ? '<span class="sel nada">Sem gasto</span>' : `<span class="sel ${a.estado}">${a.estado === 'atencao' ? (a.alta ? '● Acima da média' : '● Perto do limite') : SELO[a.estado]}</span>`;
const opcoesArea = sel => E.areas.map(a => `<option value="${esc(a.id)}"${a.id === sel ? ' selected' : ''}>${esc(a.icone)} ${esc(a.nome)}</option>`).join('');
const icone = a => `<span class="icone" aria-hidden="true">${esc(a?.icone || '🏷️')}</span>`;

/* O cofrinho: humor = feliz | preocupado | dorme | fome */
function porco(humor, acao = 'porco', rotulo = 'Cofrinho: toque para ouvir outra dica') {
  const olho = (x) => humor === 'dorme' ? `<path d="M${x - 8} 84q8 7 16 0" fill="none" stroke="#5b2a43" stroke-width="4" stroke-linecap="round"/>`
    : `<g class="palp"><ellipse cx="${x}" cy="82" rx="9" ry="10.5" fill="#fff"/><g class="pupila"><circle cx="${x}" cy="83" r="6" fill="#3b2036"/><circle cx="${x + 2}" cy="80.5" r="2" fill="#fff"/></g></g>`;
  const boca = { feliz: 'M86 131q14 13 28 0', fome: 'M86 131q14 13 28 0', dorme: 'M94 134q6 4 12 0', preocupado: 'M88 138q12 -10 24 0' }[humor];
  return `<button type="button" class="porco" data-acao="${acao}" aria-label="${rotulo}"><svg viewBox="0 0 200 180" aria-hidden="true">
    <ellipse cx="100" cy="172" rx="58" ry="6" fill="#25304f" opacity=".14"/>
    <g class="moeda"><circle cx="100" cy="16" r="13" fill="#f7c948" stroke="#d99a16" stroke-width="3"/><path d="M100 10v12" stroke="#d99a16" stroke-width="3" stroke-linecap="round"/></g>
    <g class="corpo">
      <rect x="60" y="146" width="24" height="24" rx="10" fill="#e98bb0"/><rect x="116" y="146" width="24" height="24" rx="10" fill="#e98bb0"/>
      <g class="orelha"><path d="M48 58C38 34 44 20 52 20c12 0 26 12 32 24z" fill="#f4a6c4"/><path d="M54 50c-5-12-3-19 0-19 6 0 13 6 17 12z" fill="#e67fa8"/></g>
      <g class="orelha"><path d="M152 58c10-24 4-38-4-38-12 0-26 12-32 24z" fill="#f4a6c4"/><path d="M146 50c5-12 3-19 0-19-6 0-13 6-17 12z" fill="#e67fa8"/></g>
      <ellipse cx="100" cy="98" rx="74" ry="62" fill="#f9bcd3"/><path d="M42 130a74 62 0 0 0 116 0 80 80 0 0 1-116 0z" fill="#f1a3c1"/>
      <rect x="82" y="42" width="36" height="7" rx="3.5" fill="#8c3f62"/>
      ${olho(66)}${olho(134)}
      ${humor === 'preocupado' ? '<path d="M54 68l17-6M146 68l-17-6" stroke="#8c3f62" stroke-width="4" stroke-linecap="round"/><path d="M160 60c6 8 7 12 3 15s-10 0-9-5c0-3 3-6 6-10z" fill="#7cc4f0"/>' : ''}
      <ellipse cx="46" cy="106" rx="11" ry="7" fill="#f286ab" opacity=".75"/><ellipse cx="154" cy="106" rx="11" ry="7" fill="#f286ab" opacity=".75"/>
      <ellipse cx="100" cy="107" rx="25" ry="18" fill="#ef8fb4"/><ellipse cx="91" cy="107" rx="4" ry="6.5" fill="#a34a72"/><ellipse cx="109" cy="107" rx="4" ry="6.5" fill="#a34a72"/>
      <path class="boca" d="${boca}" fill="none" stroke="#8c3f62" stroke-width="4" stroke-linecap="round"/><ellipse class="bocao" cx="100" cy="139" rx="17" ry="13" fill="#8c3f62"/>
      ${humor === 'dorme' ? '<text x="150" y="40" font-size="24" font-weight="900" fill="#7c8bb5">z</text><text x="168" y="22" font-size="16" font-weight="900" fill="#7c8bb5">z</text>' : ''}
    </g></svg></button>`;
}
function humorDe(r) {
  if (!r.total && !r.poup) return 'dorme';
  return (r.renda && r.livre < 0) || r.areas.some(a => a.excesso) ? 'preocupado' : 'feliz';
}
function falas(r) {
  const f = [];
  if (!r.total && !r.poup) f.push(E.gastos.length ? `Zzz… nada anotado em ${nomeMes(mes)}. Importe a fatura e eu acordo!` : 'Zzz… oi! Eu sou o Cofrinho. Siga os três passos aqui embaixo e eu cuido das contas com você.');
  if (r.renda && r.livre < 0) f.push(`Ai, ai… saiu ${brl(-r.livre)} a mais do que entrou. Vamos achar onde cortar?`);
  const c = r.cortes[0];
  if (c?.excesso) f.push(`O potinho de ${c.nome} transbordou: passou ${brl(c.excesso)} do limite.`);
  else if (c?.alta) f.push(`${c.nome} está acima do seu costume. Vale dar uma olhadinha!`);
  if (r.total && !r.areas.some(a => a.excesso) && r.areas.some(a => a.limite != null)) f.push('Nenhum potinho transbordou. Que orgulho!');
  if (r.metaPoup) f.push(r.faltaPoup ? `Faltam ${brl(r.faltaPoup)} para eu ficar cheinho este mês.` : 'Oinc! A meta de poupança do mês está cumprida!');
  const g = E.gastos.filter(x => x.mes === mes).sort((a, b) => b.valor - a.valor)[0];
  if (g) f.push(`Seu maior gasto do mês foi ${g.desc}: ${brl(g.valor)}.`);
  if (r.total) f.push('Toque em um potinho para ver o que tem dentro e mudar o limite.');
  return f;
}
const humorFala = (t, r) => /^Oinc|orgulho/.test(t) ? 'feliz' : humorDe(r); // a cara combina com a frase
const cena = (r, txt) => { const f = txt ? [txt] : falas(r); const t = f[fala % f.length]; return `<div class="cena">${porco(humorFala(t, r))}<p class="balao" aria-live="polite"><span id="fala">${esc(t)}</span>${f.length > 1 ? '<small>Toque em mim para ouvir mais</small>' : ''}</p></div>`; };

/* Áreas que entram no simulador: as sugeridas e depois as maiores não essenciais. */
const listaSim = r => [...r.cortes, ...r.areas.filter(a => !a.essencial && a.gasto > 0 && !r.cortes.some(c => c.id === a.id)).map(a => ({ ...a, corte: 0 }))].filter(a => a.gasto >= 100).slice(0, 5);
const maxSim = a => Math.floor(a.gasto / 100) * 100;
const corteSim = a => Math.min(a.gasto, sim[a.id] ?? a.corte);
const textoSim = a => { const c = corteSim(a); return c ? `${brl(a.gasto)} → ${brl(a.gasto - c)}` : brl(a.gasto); };
function totalSim(l) {
  const t = soma(l, corteSim);
  return `<span><strong>${brl(t)} a mais por mês</strong><span class="peq">${t ? `Em um ano, ${brl(t * 12)}.` : 'Arraste as bolinhas para simular um corte.'}</span></span><button class="btn pri" data-acao="aplicar-sim"${t ? '' : ' disabled'}>Usar como limite</button>`;
}

function telaInicio() {
  const r = analisar(mes);
  const feitos = [r.renda > 0, E.gastos.length > 0, E.poupanca.length > 0 || E.poupInicial > 0];
  const passo = (ok, em, t, sub, bt) => `<div class="passo${ok ? ' feito' : ''}"><span aria-hidden="true">${ok ? '✅' : em}</span><b>${t}</b>${ok ? '<p class="peq">Feito!</p>' : `<p class="sub peq">${sub}</p>${bt}`}</div>`;
  const passos = E.passosOk || feitos.every(Boolean) ? '' : `<section class="cx"><div class="cab"><h2>Primeiros passos</h2>${feitos[1] ? '<button class="link" data-acao="ocultar-passos">Ocultar</button>' : ''}</div><div class="passos">
    ${passo(feitos[0], '💰', 'Quanto você ganha?', 'Sua renda líquida por mês.', '<input class="din" inputmode="decimal" placeholder="0,00" data-campo="renda" aria-label="Renda mensal líquida">')}
    ${passo(feitos[1], '🧾', 'Traga seus gastos', 'Use a fatura do cartão em PDF, Excel ou CSV.', '<button class="btn pri" data-aba="importar">Importar fatura</button>')}
    ${passo(feitos[2], '🐷', 'Alimente o Cofrinho', 'Anote quanto você já guardou.', '<button class="btn pri" data-acao="nova-poup">Guardar</button>')}</div></section>`;

  const base = Math.max(r.renda, Math.max(0, r.total) + Math.max(0, r.poup)) || 1;
  const seg = (v, cor, nome) => v > 0 ? `<i style="flex:${v / base} 1 0;background:var(--${cor})" data-dica="${esc(nome)}\n${brl(v)} · ${pct(v / r.renda)} da renda"></i>` : '';
  const item = (nome, cor, v) => `<div><dt>${cor ? `<span class="pt" style="background:var(--${cor})"></span>` : ''}${nome}</dt><dd>${brl(v)}<small>${cor ? pct(v / r.renda) + ' da renda' : ''}</small></dd></div>`;
  const numeros = !r.renda && !r.total ? '' : `<div class="bal"><div class="cab" style="margin:0"><h2>${r.renda ? (r.livre < 0 ? 'Faltou no mês' : 'Sobrou no mês') : 'Gasto no mês'}</h2>
      <label class="c" style="grid-auto-flow:column;align-items:center;gap:8px">Renda mensal<input class="din" inputmode="decimal" placeholder="0,00" data-campo="renda" value="${r.renda ? numInput(r.renda) : ''}"></label></div>
    <p class="bal-num ${r.renda && r.livre < 0 ? 'neg' : ''}">${brl(r.renda ? Math.abs(r.livre) : r.total)}</p>
    ${r.renda ? `<div class="faixa" role="img" aria-label="Renda dividida em gastos ${brl(r.total)}, poupança ${brl(r.poup)} e livre ${brl(r.livre)}">${seg(r.total, 'gasto', 'Gastos')}${seg(r.poup, 'poup', 'Poupança')}${seg(r.livre, 'livre', 'Livre')}</div>
      <dl class="legenda">${item('Renda', '', r.renda)}${item('Gastos', 'gasto', r.total)}${item('Poupança', 'poup', r.poup)}${item('Livre', 'livre', Math.max(0, r.livre))}</dl>`
      : '<p class="sub" style="margin-top:8px">Preencha a renda para ver o que sobra e ativar os limites em % da renda.</p>'}</div>`;
  const topo = `<section class="cx">${cena(r)}${numeros}</section>`;
  if (!E.gastos.length && !r.poup) return topo + passos;

  const motivo = a => {
    if (a.porMeta) return `Cortar um pouquinho aqui ajuda na meta de poupança (faltam ${brl(r.faltaPoup)}).`;
    const p = [];
    if (a.excesso) p.push(`O limite é ${brl(a.limite)}.`);
    if (a.alta) p.push(`A média recente é ${brl(a.media)}.`);
    if (a.essencial && p.length) p.push('É essencial: tente renegociar.');
    return p.join(' ');
  };
  const l = listaSim(r), top = r.cortes[0];
  const reduzir = `<section class="cx"><h2>Onde reduzir</h2>
    ${!l.length ? `<p class="vazio">${r.total ? 'Nada para cortar: tudo dentro do limite.' : 'Sem gastos neste mês. Importe a fatura para ver as sugestões.'}</p>` : `
    <p style="margin:4px 0 16px">${top ? `Comece por <b>${esc(top.nome)}</b>. ` : 'Nenhuma área precisa de corte. Quer juntar mais? '}Arraste para ver quanto sobra.</p>
    <ul class="sim">${l.map(a => { const c = corteSim(a); return `<li><div class="tit"><span class="com-ic">${icone(a)}<b>${esc(a.nome)}</b></span><span class="v" id="sim-${esc(a.id)}">${textoSim(a)}</span></div>
      <input type="range" min="0" max="${maxSim(a)}" step="100" value="${c}" style="--p:${c / maxSim(a) * 100}%" data-campo="sim" data-id="${esc(a.id)}" aria-label="Cortar em ${esc(a.nome)}" aria-valuetext="Cortar ${brl(c)}"><p>${motivo(a)}</p></li>`; }).join('')}</ul>
    <div class="total-sim" id="totalSim">${totalSim(l)}</div>`}</section>`;

  const seis = [5, 4, 3, 2, 1, 0].map(n => { const m = somaMes(mes, -n); return { m, v: soma(E.gastos.filter(g => g.mes === m)) }; });
  const mx = Math.max(1, ...seis.map(x => x.v));
  const evol = `<section class="cx"><div class="cab"><h2>Últimos 6 meses</h2><span class="sub peq">gastos em R$</span></div>
    <div class="cols">${seis.map(x => `<button data-acao="ir-mes" data-mes="${x.m}" aria-pressed="${x.m === mes}" aria-label="${nomeMes(x.m)}: ${brl(x.v)}" data-dica="${nomeMes(x.m)}\n${brl(x.v)}"><span>${x.v ? curto(x.v) : ''}</span><i style="height:${Math.max(0, x.v) / mx * 160}px"></i></button>`).join('')}</div>
    <div class="eixo">${seis.map(x => `<span>${mesCurto(x.m)}</span>`).join('')}</div></section>`;

  const potes = `<section class="cx"><div class="cab"><h2>Gastos por área</h2><span class="sub peq">pote cheio = limite</span></div><div class="potes">
    ${r.areas.map(a => {
      const cheio = a.limite != null ? (a.limite ? a.gasto / a.limite : a.gasto > 0 ? 1 : 0) : a.fatia;
      return `<button class="pote ${a.estado}" data-acao="abrir-pote" data-id="${esc(a.id)}" data-dica="${esc(a.nome)}\n${pct(a.fatia)} dos gastos${r.renda ? '\n' + pct(a.gasto / r.renda) + ' da renda' : ''}${a.media != null ? '\nMédia recente: ' + brl(a.media) : ''}">
      <span class="vidro" aria-hidden="true"><span class="tampa"></span><span class="copo"><span class="nivel" style="height:${Math.max(0, Math.min(1, cheio)) * 100}%"></span></span><span class="em">${esc(a.icone)}</span></span>
      <span class="n">${esc(a.nome)}</span><span class="v">${brl(a.gasto)}</span><span class="l">${a.limite != null ? 'de ' + brl(a.limite) : pct(a.fatia) + ' dos gastos'}</span>${selo(a)}</button>`; }).join('')}</div></section>`;
  return topo + passos + `<div class="duas">${reduzir}${evol}</div>` + potes;
}

function linhasGastos() {
  const b = semAcento(busca);
  const l = E.gastos.filter(g => g.mes === mes && (!filtroArea || g.area === filtroArea) && (!b || semAcento(g.desc).includes(b)))
    .sort((a, c) => c.data.localeCompare(a.data));
  if (!l.length) return `<p class="vazio">${E.gastos.some(g => g.mes === mes) ? 'Nenhum gasto com esse filtro.' : 'Nenhum gasto neste mês. Importe uma fatura ou use “Novo gasto”.'}</p>`;
  return `<p class="sub peq" style="margin:12px 0 6px">${l.length} ${l.length === 1 ? 'gasto' : 'gastos'}, ${brl(soma(l))}</p>
    <table class="cart"><thead><tr><th>Data</th><th>Descrição</th><th>Área</th><th class="d">Valor</th><th></th></tr></thead><tbody>
    ${l.map(g => `<tr><td class="sub">${dataBR(g.data).slice(0, 5)}</td><td><span class="com-ic">${icone(areaDe(g.area))}<span style="overflow-wrap:anywhere">${esc(g.desc)}</span></span></td><td class="larg" style="order:9"><select data-campo="gasto-area" data-id="${g.id}" aria-label="Área de ${esc(g.desc)}">${opcoesArea(g.area)}</select></td><td class="d">${brl(g.valor)}</td>
      <td class="d larg" style="order:10"><button class="link" data-acao="editar-gasto" data-id="${g.id}">Editar</button> <button class="link" data-acao="apagar-gasto" data-id="${g.id}">Apagar</button></td></tr>`).join('')}</tbody></table>`;
}
const fichasFiltro = () => {
  const usadas = E.areas.filter(a => a.id === filtroArea || E.gastos.some(g => g.mes === mes && g.area === a.id));
  return [{ id: '', icone: '✨', nome: 'Tudo' }, ...usadas].map(a => `<button class="ficha" data-acao="filtrar" data-id="${esc(a.id)}" aria-pressed="${a.id === filtroArea}"><span aria-hidden="true">${esc(a.icone)}</span>${esc(a.nome)}</button>`).join('');
};
const telaGastos = () => `<section class="cx"><div class="cab"><h2>Gastos do mês</h2><input type="search" data-campo="busca" placeholder="Buscar um gasto" aria-label="Buscar um gasto" value="${esc(busca)}"></div>
  <div class="fichas">${fichasFiltro()}</div>
  <div id="lista">${linhasGastos()}</div></section>`;

const campoMeta = (o, id) => `<div class="linha" style="flex-wrap:nowrap;align-items:center"><select data-campo="meta-tipo" data-id="${id}" aria-label="Tipo de limite">
    ${[['abs', 'R$'], ['rel', '% da renda'], ['sem', 'Sem limite']].map(([v, t]) => `<option value="${v}"${o.tipo === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
  ${o.tipo === 'sem' ? '' : `<input class="din" style="width:7em" inputmode="decimal" data-campo="meta-valor" data-id="${id}" aria-label="Valor do limite" value="${o.tipo === 'abs' ? numInput(o.meta) : o.meta.toLocaleString('pt-BR')}">`}</div>`;
function equivalente(o, renda) {
  if (o.tipo === 'sem') return '–';
  if (!renda) return 'informe a renda';
  return o.tipo === 'abs' ? pct(o.meta / renda) + ' da renda' : brl(limiteDe(o, renda));
}
function telaAreas() {
  const renda = rendaDe(mes);
  const tot = soma([...E.areas, E.metaPoup], a => limiteDe(a, renda) || 0);
  return `<section class="cx"><div class="cab"><h2>Áreas e limites</h2><button class="btn" data-acao="nova-area">Nova área</button></div>
    <p class="sub" style="margin-bottom:12px">Escolha o limite de cada área, em R$ ou em % da renda. Os percentuais iniciais são só um ponto de partida. Os limites valem para todos os meses.</p>
    <table class="cart"><thead><tr><th>Área</th><th>Limite mensal</th><th class="d">Equivale a</th><th>Essencial</th><th></th></tr></thead><tbody>
    ${E.areas.map(a => `<tr><td class="larg"><span class="com-ic"><button class="icone" data-acao="trocar-icone" data-id="${esc(a.id)}" aria-label="Trocar o ícone de ${esc(a.nome)}">${esc(a.icone)}</button><input data-campo="area-nome" data-id="${esc(a.id)}" aria-label="Nome da área" value="${esc(a.nome)}"></span></td><td class="larg">${campoMeta(a, esc(a.id))}</td><td class="d sub">${equivalente(a, renda)}</td>
      <td><label><input type="checkbox" data-campo="area-ess" data-id="${esc(a.id)}"${a.essencial ? ' checked' : ''} aria-label="${esc(a.nome)} é essencial"> <span class="sub peq">essencial</span></label></td>
      <td class="d">${a.id === 'outros' ? '' : `<button class="link" data-acao="apagar-area" data-id="${esc(a.id)}">Apagar</button>`}</td></tr>`).join('')}</tbody></table>
    ${renda ? `<p class="conf ${tot > renda ? 'cortar' : 'ok'}">${tot > renda ? '▲' : '✓'} Limites e meta de poupança somam ${brl(tot)}, ${pct(tot / renda)} da renda.${tot > renda ? ' Reduza algum limite para o plano caber na renda.' : ''}</p>` : ''}
  </section>`;
}

function telaPoupanca() {
  const r = analisar(mes);
  const acum = E.poupInicial + soma(E.poupanca);
  const l = [...E.poupanca].sort((a, b) => b.data.localeCompare(a.data));
  const frac = r.metaPoup ? Math.max(0, Math.min(1, r.poup / r.metaPoup)) : 0;
  return `<section class="cx">${cena(r, r.metaPoup ? (r.faltaPoup ? `Já comi ${brl(r.poup)} este mês. Faltam ${brl(r.faltaPoup)} para a meta!` : 'Oinc! Meta do mês cumprida. Estou cheinho!') : 'Me dá uma moedinha? Escolha um valor aqui embaixo.')}
    <div class="bal"><h2>Guardado até hoje</h2><p class="bal-num">${brl(acum)}</p>
    ${r.metaPoup ? `<div class="barra" role="img" aria-label="${pct(r.poup / r.metaPoup)} da meta do mês"><i style="width:${frac * 100}%"></i></div><p class="sub">${pct(r.poup / r.metaPoup)} da meta de ${nomeMes(mes)}, que é ${brl(r.metaPoup)}</p>` : ''}</div>
    <div class="fichas" style="margin:18px 0">${[2000, 5000, 10000, 20000].map(v => `<button class="btn" data-acao="poupar" data-id="${v}">+ R$ ${v / 100}</button>`).join('')}<button class="btn pri" data-acao="nova-poup">Outro valor</button></div>
    <div class="linha" style="gap:20px"><div><span class="sub peq">Meta mensal</span>${campoMeta(E.metaPoup, '__poup')}</div>
    <label class="c">Já tinha guardado antes<input class="din" inputmode="decimal" data-campo="poup-ini" value="${numInput(E.poupInicial)}"></label></div></section>
  <section class="cx"><h2>Histórico</h2>${l.length ? `<table class="cart"><thead><tr><th>Data</th><th>Anotação</th><th class="d">Valor</th><th></th></tr></thead><tbody>
    ${l.map(p => `<tr><td class="sub">${dataBR(p.data)}</td><td>${esc(p.nota || (p.valor < 0 ? 'Retirada' : 'Depósito'))}</td><td class="d">${brl(p.valor)}</td><td class="d larg"><button class="link" data-acao="apagar-poup" data-id="${p.id}">Apagar</button></td></tr>`).join('')}</tbody></table>`
    : '<p class="vazio">Nada anotado ainda.</p>'}</section>`;
}

/* ---------- importação ---------- */
let P = null; // prévia: {arquivo, itens, destino, total, tabela?, cols?}
let lendo = false, erroImp = '';

const PALAVRAS = {
  taxas: 'iof|juros|anuidade|multa|encargo|tarifa|seguro cartao|mora',
  assinaturas: 'netflix|spotify|disney|hbo|globoplay|deezer|youtube|prime video|amazon ?prime|apple\\.?com|icloud|google one|openai|chatgpt|canva|adobe|microsoft|playstation|xbox|paramount|crunchyroll|patreon|assinatura|claude|anthropic',
  restaurantes: 'ifood|ifd|rappi|restaurante|rest\\b|lanchonete|pizza|burger|burguer|mc ?donald|subway|outback|starbucks|cafe\\b|cafeteria|padaria|panificadora|confeitaria|bar\\b|churrasc|sushi|acai|sorvete|doceria|cacau show|kfc|bobs|habib|spoleto|delivery|cantina|bistro|espetinho|gastronomia|alimentacao',
  mercado: 'supermerc|super merc|mercado(?! ?(pago|livre))|mercearia|carrefour|assai|atacad|pao de acucar|extra hiper|hortifruti|sacolao|dia brasil|big box|zona sul|prezunic|guanabara|zaffari|savegnago|st ?marche|oba horti|acougue|minuto pa|oxxo|mambo|makro|sams club|giassi|angeloni|condor|muffato|bretas|tenda atac',
  saude: 'drog|farma|raia|pague menos|panvel|hospital|clinica|laborat|medic|odonto|dentista|psicolog|fisio|unimed|amil|hapvida|otica|exame|saude|smart ?fit|academia|gympass|wellhub|totalpass|fleury|delboni',
  transporte: 'uber(?! ?eats)|\\b99\\b|99app|99 ?pop|99 ?tax|taxi|cabify|posto\\b|auto posto|shell|ipiranga|petrobras|combust|estaciona|estapar|sem parar|veloe|conectcar|pedagio|metro\\b|bilhete|onibus|localiza|movida|oficina|pneu|detran|ipva|zul digital|transporte',
  lazer: 'cinema|cinemark|ingresso|sympla|eventim|ticket|teatro|show\\b|airbnb|booking|hotel|pousada|decolar|latam|gol linhas|azul linhas|smiles|cvc|steam|parque|turismo|hoteis|viagem|viagens|lazer|entretenimento',
  educacao: 'escola|colegio|faculdade|universidade|curso|udemy|alura|coursera|hotmart|livraria|livro|papelaria|kumon|duolingo|wizard|educacao|mensalidade',
  moradia: 'aluguel|condominio|enel|cemig|copel|cpfl|light\\b|sabesp|sanepar|copasa|energia|agua e esg|comgas|claro\\b|vivo\\b|tim\\b|oi fibra|internet|telefon|imobiliaria|iptu|leroy|telhanorte|material de constr|casa e constr|moradia|servicos domesticos',
  compras: 'amazon|amzn|mercado ?livre|mercadolivre|shopee|shein|aliexpress|magalu|magazine|americanas|casas bahia|renner|riachuelo|c&a|zara|centauro|netshoes|decathlon|kabum|nike|adidas|havan|boticario|natura|sephora|hering|marisa|temu|ponto frio|fast shop|kalunga|petz|cobasi|loja|vestuario|calcados|shopping|compras',
};
const RX_AREA = Object.entries(PALAVRAS).map(([k, v]) => [k, new RegExp('(?:^|[^a-z0-9])(?:' + v + ')')]);
const chaveLoja = d => semAcento(d).replace(/\bparc(ela)?s?\b|\bde\b/g, ' ').replace(/[^a-z& ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28);
function adivinhar(desc, extra = '') {
  const k = chaveLoja(desc), existe = id => areaDe(id);
  if (k && Object.hasOwn(E.regras, k) && existe(E.regras[k])) return E.regras[k];
  for (const t of [desc, extra]) {
    const s = semAcento(t);
    if (!s) continue;
    const nome = E.areas.find(a => semAcento(a.nome) === s);
    if (nome) return nome.id;
    for (const [id, rx] of RX_AREA) if (rx.test(s) && existe(id)) return id;
  }
  return 'outros';
}
const aprender = (desc, area) => { const k = chaveLoja(desc); if (k) E.regras[k] = area; };

const RX_PAGTO = /\bpagamento\b|\bpagto\b|\bpgto\b|\bpag fatura\b|saldo (anterior|em atraso|financiado|restante)|credito de rotativo/;
const RX_RESUMO = /^(sub)?total\b|^saldo\b|^limite\b|^vencimento\b|^valor (total|minimo)|^a \d|^proxim[ao]/;

const M3 = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DATA_SRC = '(?<![\\d/.,-])(?:(\\d{1,2})/(\\d{2})(?:/(\\d{4}|\\d{2}))?|(\\d{1,2})[.-](\\d{2})[.-](\\d{4})|(\\d{1,2})[\\s/-]?(?:de\\s)?(jan(?:eiro)?|fev(?:ereiro)?|mar(?:[cç]o)?|abr(?:il)?|maio?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)(?![a-zà-ú])\\.?(?:[\\s/-](?:de\\s)?(20\\d{2}))?)(?![\\d/])';
const VAL_SRC = '[-−–+]?\\s?(?:R\\$|US\\$|U\\$)?\\s?[-−–]?\\s?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+),\\d{2}(?!\\d|\\s?%)(?:-|\\s?CR?(?![A-Za-z]))?';
function partesData(m) {
  const d = +(m[1] || m[4] || m[7]), me = m[8] ? M3.indexOf(m[8].slice(0, 3).toLowerCase()) + 1 : +(m[2] || m[5]);
  let a = +(m[3] || m[6] || m[9] || 0);
  if (a && a < 100) a += 2000;
  return d >= 1 && d <= 31 && me >= 1 && me <= 12 ? { d, me, a } : null;
}
const iso = (a, m, d) => `${mesDe(a, m)}-${doisDig(Math.min(d, new Date(a, m, 0).getDate()))}`;

/* linhas: [{pag, partes:[{x, t}]}] -> itens. Aceita duas colunas de compras lado a lado. */
function lerLinhas(linhas) {
  const texto = linhas.map(l => l.partes.map(p => p.t).join(' ')).join('\n');
  let venc = null;
  const mv = texto.match(new RegExp('venc(?:imento|\\.)?[^\\d]{0,60}?' + DATA_SRC, 'i'));
  if (mv) { const p = partesData(mv); if (p) venc = p; }
  const comAno = [...texto.matchAll(new RegExp(DATA_SRC, 'gi'))].map(partesData).filter(p => p && p.a >= 2000 && p.a < 2100);
  const agora = hoje();
  if (venc && !venc.a) { const c = comAno.find(p => p.d === venc.d && p.me === venc.me); venc.a = c ? c.a : 0; }
  let ref = venc && venc.a ? venc : null;
  if (!ref && comAno.length) ref = comAno.reduce((x, y) => iso(x.a, x.me, x.d) > iso(y.a, y.me, y.d) ? x : y);
  if (!ref) ref = { a: +agora.slice(0, 4), me: +agora.slice(5, 7) };

  const mt = texto.match(new RegExp('(?:total (?:d[ea]s?ta|da|dessa|geral da) (?:sua )?fatura|valor (?:total )?(?:d[ea]sta |da |dessa )(?:sua )?fatura|total a pagar)[^\\d\\n]{0,40}?\\n?[^\\d\\n]{0,20}?(' + VAL_SRC + ')', 'i'));
  const itens = [], futuras = [];
  for (const l of linhas) {
    // monta a linha guardando a posição x de cada trecho
    let s = ''; const pos = [];
    for (const p of l.partes) { pos.push([s.length, p.x]); s += p.t; }
    const xEm = i => { let x = 0; for (const [k, v] of pos) if (k <= i) x = v; return x; };
    const datas = [...s.matchAll(new RegExp(DATA_SRC, 'gi'))];
    const vals = [...s.matchAll(new RegExp(VAL_SRC, 'g'))];
    const mf = semAcento(s).match(/proximas? faturas?|demais faturas/);
    if (mf && !vals.some(v => v.index > mf.index)) futuras.push({ pag: l.pag, x: xEm(Math.max(0, s.lastIndexOf('   ', mf.index))) });
    // uma data abre um lançamento se não há outro aberto à espera de valor
    const ini = [];
    for (const d of datas) {
      if (!partesData(d)) continue;
      const u = ini.at(-1);
      if (!u || vals.some(v => v.index > u.index && v.index < d.index)) ini.push(d);
    }
    ini.forEach((d, i) => {
      const fim = ini[i + 1]?.index ?? s.length, corpo = s.slice(d.index + d[0].length, fim);
      const vs = [...corpo.matchAll(new RegExp(VAL_SRC, 'g'))];
      if (!vs.length) return;
      // valores colados (coluna em US$ e em R$): fica o maior
      let f = vs[0].index + vs[0][0].length; const grupo = [vs[0][0]];
      for (const v of vs.slice(1)) { if (/^[\s|]*(USD|EUR|BRL)?[\s|]*$/.test(corpo.slice(f, v.index))) { grupo.push(v[0]); f = v.index + v[0].length; } else break; }
      const valor = grupo.map(lerValor).reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a);
      const desc = corpo.slice(0, vs[0].index).replace(/[•*.xX]{4,}\s?\d{4}/g, ' ').replace(/[\s|]+/g, ' ').replace(/^[\s\-–:.]+|[\s\-–:]+$/g, '');
      if (!valor || !/[a-zà-ú]{2}/i.test(desc) || RX_RESUMO.test(semAcento(desc))) return;
      const p = partesData(d), a = p.a || (p.me > ref.me ? ref.a - 1 : ref.a);
      const x = xEm(d.index);
      itens.push({ data: iso(a, p.me, p.d), desc, valor, futura: futuras.some(h => h.pag === l.pag && Math.abs(h.x - x) < 130) });
    });
  }
  return { itens, mes: venc && venc.a ? mesDe(venc.a, venc.me) : null, total: mt ? Math.abs(lerValor(mt[1])) : null };
}

const carregarScript = src => new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = () => no(new Error('Não encontrei ' + src + '. Mantenha a pasta vendor junto do app.'));
  document.head.append(s);
});

async function lerPDF(buf) {
  if (!window.pdfjsLib) await carregarScript('vendor/pdf.min.js');
  if (!window.pdfjsWorker) await carregarScript('vendor/pdf.worker.min.js'); // roda na própria página: funciona em file://
  const tarefa = pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  tarefa.onPassword = (ok, motivo) => pedirSenha(motivo === 2).then(s => s == null ? tarefa.destroy() : ok(s));
  const pdf = await tarefa.promise;
  const linhas = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    const ts = items.filter(i => i.str.trim()).map(i => ({ x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || i.height || 8, t: i.str }))
      .sort((a, b) => b.y - a.y);
    const grupos = [];
    for (const t of ts) { const g = grupos.at(-1); if (g && Math.abs(g.y - t.y) <= 2.5) g.l.push(t); else grupos.push({ y: t.y, l: [t] }); }
    for (const g of grupos) {
      g.l.sort((a, b) => a.x - b.x);
      let fim = null;
      linhas.push({ pag: n, partes: g.l.map(t => { const esp = fim == null || t.x - fim < t.h * .12 ? '' : t.x - fim > t.h * 2 ? '   ' : ' '; fim = t.x + t.w; return { x: t.x, t: esp + t.t }; }) });
    }
  }
  pdf.destroy();
  if (!linhas.length) throw new Error('Este PDF não tem texto (parece uma imagem digitalizada). Baixe a fatura original no app do banco ou use a versão em Excel/CSV.');
  const r = lerLinhas(linhas);
  if (!r.itens.length) throw new Error('Li o PDF, mas não reconheci nenhuma compra com data e valor. Tente a versão em Excel ou CSV da fatura.');
  return r;
}

function lerCSV(buf) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); }
  t = t.replace(/^\ufeff/, '');
  const amostra = t.split(/\r?\n/).slice(0, 30).join('\n');
  const sep = [';', '\t', ','].map(s => [s, amostra.split(s).length]).sort((a, b) => b[1] - a[1]);
  const S = amostra.split(';').length > 5 ? ';' : sep[0][0];
  const linhas = []; let l = [], c = '', asp = false;
  for (let i = 0; i < t.length; i++) {
    const k = t[i];
    if (asp) { if (k === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else asp = false; } else c += k; }
    else if (k === '"' && !c.trim()) { asp = true; c = ''; }
    else if (k === S) { l.push(c); c = ''; }
    else if (k === '\n') { l.push(c.replace(/\r$/, '')); linhas.push(l); l = []; c = ''; }
    else c += k;
  }
  if (c || l.length) { l.push(c); linhas.push(l); }
  return linhas;
}
async function lerExcel(buf) {
  if (!window.XLSX) await carregarScript('vendor/xlsx.full.min.js');
  let wb;
  try { wb = XLSX.read(buf, { type: 'array' }); } catch (e) { throw new Error(/password|encrypt/i.test(e.message) ? 'Esta planilha tem senha. Abra no Excel, salve sem senha e tente de novo.' : 'Não consegui abrir esta planilha. Verifique se o arquivo não está corrompido.'); }
  // fica com a aba que tem mais linhas aproveitáveis
  return wb.SheetNames.map(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }))
    .map(t => ({ t, n: t.length ? itensDaTabela(t, detectarColunas(t)).length : -1 })).sort((a, b) => b.n - a.n)[0]?.t || [];
}
function lerDataCel(v) {
  if (typeof v === 'number') {
    if (v < 30000 || v > 70000) return null; // número de série do Excel entre 1982 e 2091
    const d = new Date(Math.round((Math.floor(v) - 25569) * 864e5));
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(v ?? '').trim();
  const i = s.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (i) return +i[2] >= 1 && +i[2] <= 12 ? iso(+i[1], +i[2], +i[3]) : null;
  const m = s.match(new RegExp('^' + DATA_SRC, 'i')), p = m && partesData(m);
  if (!p) return null;
  const h = hoje();
  return iso(p.a || (p.me > +h.slice(5, 7) ? h.slice(0, 4) - 1 : +h.slice(0, 4)), p.me, p.d);
}
function detectarColunas(t) {
  const larg = Math.max(0, ...t.slice(0, 200).map(l => l.length));
  const nota = (h, tipo) => {
    h = semAcento(h).trim();
    if (!h || h.length > 40) return 0;
    if (tipo === 'data') return /^(data|date|dt)\b/.test(h) ? (/compra|transa|lancamento|^data$|^date$/.test(h) ? 3 : 2) : 0;
    if (tipo === 'desc') return /descri|estabelecimento|title|historico|loja|memo/.test(h) ? 3 : /lancamento|detalhe|movimenta|nome/.test(h) && !/data|cartao/.test(h) ? 2 : 0;
    return /us\$|dolar|cotacao|usd|saldo/.test(h) ? 0 : /(valor|amount|quantia|total).*(r\$|brl|real|reais)/.test(h) ? 4 : /^(valor|amount|quantia)/.test(h) ? 3 : /r\$|debito/.test(h) ? 2 : 0;
  };
  let melhor = null;
  t.slice(0, 60).forEach((l, i) => {
    const c = {}; let pts = 0;
    for (const tipo of ['data', 'desc', 'valor']) {
      let b = 0;
      l.forEach((h, j) => { if (typeof h === 'string' && !Object.values(c).includes(j)) { const n = nota(h, tipo); if (n > b) { b = n; c[tipo] = j; } } });
      if (b) pts += 10 + b;
    }
    if (pts > (melhor?.pts || 0)) melhor = { ...c, linha: i, pts, cat: l.findIndex(h => /^categor/.test(semAcento(h))), parc: l.findIndex(h => /^parcela/.test(semAcento(h))) };
  });
  const c = melhor && melhor.pts > 20 ? melhor : { linha: -1, cat: -1, parc: -1 };
  // o que o cabeçalho não resolver, decide pelo conteúdo
  const am = t.slice(c.linha + 1, c.linha + 200);
  const melhorCol = f => { let b = 0, k; for (let j = 0; j < larg; j++) { if ([c.data, c.desc, c.valor].includes(j)) continue; const n = am.reduce((s, l) => s + f(l[j]), 0); if (n > b) { b = n; k = j; } } return k; };
  c.data ??= melhorCol(v => lerDataCel(v) ? 1 : 0);
  c.valor ??= melhorCol(v => typeof v === 'number' || /^[-\s(R$]*[\d.,]+[,.]\d{1,2}\)?$/.test(String(v).trim()) ? 1 : 0);
  c.desc ??= melhorCol(v => typeof v === 'string' && /[a-z]{2}/i.test(v) ? 1 + Math.min(v.length, 40) / 40 : 0);
  return c;
}
function itensDaTabela(t, c) {
  const r = [];
  for (const l of t.slice(c.linha + 1)) {
    const data = lerDataCel(l[c.data]), valor = lerValor(l[c.valor]);
    let desc = String(l[c.desc] ?? '').replace(/\s+/g, ' ').trim();
    if (!data || !valor || !desc || RX_RESUMO.test(semAcento(desc))) continue;
    const parc = c.parc >= 0 ? String(l[c.parc] ?? '').trim() : '';
    if (/\d+\s*(\/|de)\s*\d+/.test(parc) && !desc.includes(parc)) desc += ' ' + parc;
    r.push({ data, desc, valor, extra: c.cat >= 0 ? String(l[c.cat] ?? '') : '' });
  }
  return r;
}

/* Sinais, repetidos e áreas; monta a prévia. */
function preparar(arquivo, r, mais = {}) {
  let itens = r.itens.map(i => ({ ...i, pagto: RX_PAGTO.test(semAcento(i.desc)) }));
  const compras = itens.filter(i => !i.pagto);
  // extratos que mostram compra como negativo
  if (compras.filter(i => i.valor < 0).length > compras.length / 2) itens = itens.map(i => ({ ...i, valor: -i.valor }));
  const sig = g => `${g.data}|${g.valor}|${semAcento(g.desc)}`, vistos = new Map();
  for (const g of E.gastos) vistos.set(sig(g), (vistos.get(sig(g)) || 0) + 1);
  itens = itens.map(i => {
    const n = vistos.get(sig(i)) || 0;
    if (n) vistos.set(sig(i), n - 1);
    const nota = i.pagto ? 'pagamento, não é gasto' : n ? 'já importado' : i.futura ? 'de próxima fatura' : i.valor < 0 ? 'estorno' : '';
    return { ...i, nota, usar: !(i.pagto || n || i.futura), area: adivinhar(i.desc, i.extra) };
  });
  const ult = itens.map(i => i.data).sort().pop();
  P = { arquivo, itens, total: r.total, destino: r.mes || ult?.slice(0, 7) || mes, ...mais };
}
const previaTabela = (arquivo, t, c) => preparar(arquivo, { itens: itensDaTabela(t, c) }, { tabela: t, cols: c });

async function importar(arq) {
  if (!arq || lendo) return;
  lendo = true; erroImp = ''; P = null; aba = 'importar'; desenhar();
  try {
    const buf = await arq.arrayBuffer(), b = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
    const ehPDF = String.fromCharCode(...b.slice(0, 5)) === '%PDF-' || /\.pdf$/i.test(arq.name);
    if (ehPDF) preparar(arq.name, await lerPDF(buf));
    else {
      const bin = (b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf) || /\.xls[xmb]?$/i.test(arq.name);
      const t = bin ? await lerExcel(buf) : lerCSV(buf);
      if (!t.length) throw new Error('O arquivo está vazio.');
      previaTabela(arq.name, t, detectarColunas(t));
    }
  } catch (e) {
    erroImp = senhaCancelada ? 'Importação cancelada: a senha do PDF não foi informada.'
      : e?.name === 'InvalidPDFException' ? 'Este arquivo não é um PDF válido ou está corrompido.' : e?.message || 'Não consegui ler o arquivo.';
  }
  senhaCancelada = false; lendo = false; desenhar();
}
let senhaCancelada = false;
function pedirSenha(errada) {
  return new Promise(ok => {
    let resp = null;
    abrirDlg(`<h2>O PDF tem senha</h2><p class="sub">${errada ? 'Senha incorreta. Tente de novo.' : 'Muitos bancos usam os primeiros dígitos do CPF. A senha não é guardada.'}</p>
      <label class="c">Senha<input type="password" name="senha" required autocomplete="off"></label>`, 'Abrir fatura', f => { resp = f.get('senha'); },
      () => { if (resp == null) senhaCancelada = true; ok(resp); });
  });
}

function telaImportar() {
  if (lendo) return '<section class="cx"><p class="vazio" role="status">Nhac, nhac… lendo o arquivo.</p></section>';
  if (P) return telaPrevia();
  return `<section class="cx"><h2>Importar fatura do cartão</h2>
    <p class="sub" style="margin:6px 0 14px">A leitura acontece no seu navegador. O arquivo não é enviado para nenhum lugar.</p>
    ${erroImp ? `<p class="conf cortar" role="alert">${esc(erroImp)}</p>` : ''}
    <div class="solta" id="solta">${porco('fome', 'escolher', 'Escolher o arquivo da fatura')}<p><b>Estou com fome de fatura!</b><br>Toque em mim ou arraste o arquivo até aqui</p><button class="btn pri" data-acao="escolher">Escolher arquivo</button>
    <span class="sub peq">PDF, Excel (.xlsx, .xls) ou CSV</span><input type="file" id="arq" hidden accept=".pdf,.xlsx,.xls,.xlsm,.csv,.txt"></div></section>
  ${E.importacoes.length ? `<section class="cx"><h2>Faturas importadas</h2><table class="cart"><thead><tr><th>Quando</th><th>Arquivo</th><th class="d">Gastos</th><th></th></tr></thead><tbody>
    ${[...E.importacoes].reverse().map(i => { const n = E.gastos.filter(g => g.imp === i.id).length; return `<tr><td class="sub">${dataBR(i.em)}</td><td style="overflow-wrap:anywhere">${esc(i.arquivo)}</td><td class="d">${n}</td><td class="d larg"><button class="link" data-acao="apagar-imp" data-id="${i.id}">Remover com os gastos</button></td></tr>`; }).join('')}</tbody></table></section>` : ''}
  <section class="cx"><h2>Cópia de segurança</h2>
    <p class="sub" style="margin:6px 0 14px">Os dados existem só neste navegador e somem se você limpar os dados do site. Baixe uma cópia de vez em quando, ou para levar a outro computador.</p>
    <div class="linha"><button class="btn" data-acao="baixar">Baixar cópia</button><button class="btn" data-acao="restaurar">Restaurar cópia</button><input type="file" id="arqCopia" hidden accept=".json,application/json"><button class="link" data-acao="zerar">Apagar tudo</button></div></section>`;
}
function resumoPrevia() {
  const sel = P.itens.filter(i => i.usar), t = soma(sel);
  let conf = '';
  if (P.total) {
    const dif = t - P.total;
    conf = !dif ? `<p class="conf ok">✓ A soma bate com o total da fatura (${brl(P.total)}).</p>`
      : `<p class="conf atencao">● A fatura informa ${brl(P.total)} e a seleção soma ${brl(t)} (diferença de ${brl(Math.abs(dif))}). Confira se há compra faltando ou sobrando.</p>`;
  }
  return `${conf}<div class="linha" style="justify-content:space-between;align-items:center;margin:14px 0"><span><b>${sel.length}</b> de ${P.itens.length} lançamentos, <b>${brl(t)}</b></span>
    <span class="linha"><button class="btn" data-acao="cancelar-imp">Cancelar</button><button class="btn pri" data-acao="confirmar-imp"${sel.length ? '' : ' disabled'}>Adicionar aos gastos</button></span></div>`;
}
function telaPrevia() {
  const base = hoje().slice(0, 7);
  const ms = [...new Set([P.destino, ...Array.from({ length: 40 }, (_, i) => somaMes(base, 3 - i))])].filter(m => m !== 'compra').sort().reverse();
  let cols = '';
  if (P.tabela) {
    const cab = P.tabela[P.cols.linha] || [], larg = Math.max(...P.tabela.slice(0, 200).map(l => l.length));
    cols = [['data', 'Coluna da data'], ['desc', 'Coluna da descrição'], ['valor', 'Coluna do valor']].map(([k, n]) => `<label class="c">${n}<select data-campo="col" data-id="${k}">
      ${Array.from({ length: larg }, (_, j) => `<option value="${j}"${P.cols[k] === j ? ' selected' : ''}>${esc(String(cab[j] || 'Coluna ' + (j + 1)).slice(0, 40))}</option>`).join('')}</select></label>`).join('');
  }
  return `<section class="cx"><h2>Confira antes de salvar</h2><p class="sub" style="margin:4px 0 14px;overflow-wrap:anywhere">${esc(P.arquivo)}</p>
    <div class="linha"><label class="c">Lançar em<select data-campo="destino">${ms.map(m => `<option value="${m}"${m === P.destino ? ' selected' : ''}>${nomeMes(m)}</option>`).join('')}
      <option value="compra"${P.destino === 'compra' ? ' selected' : ''}>Mês de cada compra</option></select></label>${cols}</div>
    <div id="resumo">${resumoPrevia()}</div>
    ${P.itens.length ? `<table class="cart"><thead><tr><th></th><th>Data</th><th>Descrição</th><th>Área</th><th class="d">Valor</th></tr></thead><tbody>
    ${P.itens.map((i, n) => `<tr class="${i.usar ? '' : 'fora'}"><td><input type="checkbox" data-campo="usar" data-id="${n}"${i.usar ? ' checked' : ''} aria-label="Incluir ${esc(i.desc)}"></td>
      <td class="sub" style="white-space:nowrap">${dataBR(i.data)}</td><td class="larg" style="order:3">${esc(i.desc)}${i.nota ? ` <span class="sel nada">(${i.nota})</span>` : ''}</td>
      <td class="larg" style="order:4"><select data-campo="imp-area" data-id="${n}" aria-label="Área de ${esc(i.desc)}">${opcoesArea(i.area)}</select></td><td class="d">${brl(i.valor)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="vazio">Nenhum lançamento reconhecido com essas colunas. Ajuste as colunas de data, descrição e valor acima.</p>'}</section>`;
}

/* ---------- diálogos ---------- */
function abrirDlg(html, botao, aoOk, aoFechar) {
  const d = $('#dlg');
  d.innerHTML = `<form method="dialog">${html}<p class="neg peq" id="dlgErro" role="alert" hidden></p><div class="fim"><button type="button" class="btn" id="dlgNao">Cancelar</button><button class="btn pri">${botao}</button></div></form>`;
  $('#dlgNao').onclick = () => d.close();
  $('form', d).onsubmit = ev => {
    ev.preventDefault();
    const erro = aoOk(new FormData(ev.target));
    if (erro) { $('#dlgErro').textContent = erro; $('#dlgErro').hidden = false; } else d.close();
  };
  d.onclose = () => aoFechar?.();
  d.showModal();
  $('input,select', d)?.focus();
}
const dataNoMes = () => hoje().startsWith(mes) ? hoje() : mes + '-01';
const fichasArea = sel => `<fieldset class="fichas"><legend>Em qual área?</legend>${E.areas.map(a => `<label class="ficha"><input type="radio" name="area" value="${esc(a.id)}"${a.id === sel ? ' checked' : ''}><span aria-hidden="true">${esc(a.icone)}</span>${esc(a.nome)}</label>`).join('')}</fieldset>`;
function dlgGasto(g) {
  abrirDlg(`<h2>${g ? 'Editar gasto' : 'Novo gasto'}</h2>
    <label class="c">Quanto foi? (R$)<input class="grande" name="valor" inputmode="decimal" required placeholder="0,00" value="${g ? numInput(g.valor) : ''}"></label>
    <label class="c">Com o quê?<input name="desc" required maxlength="120" placeholder="Padaria, farmácia…" value="${esc(g?.desc)}"${g ? '' : ' data-adivinha'}></label>
    ${fichasArea(g?.area || filtroArea || 'outros')}
    <label class="c">Quando?<input type="date" name="data" required value="${g?.data || dataNoMes()}"></label>`, 'Salvar', f => {
    const valor = lerValor(f.get('valor')), data = f.get('data'), desc = f.get('desc').trim(), area = f.get('area');
    if (!valor) return 'Digite um valor diferente de zero, como 45,90.';
    if (!desc) return 'Escreva uma descrição.';
    // parcela importada: só troca de mês se a data mudou
    const m = g && g.data === data ? g.mes : data.slice(0, 7);
    mudar(() => {
      if (g) Object.assign(E.gastos.find(x => x.id === g.id), { desc, valor, area, data, mes: m });
      else E.gastos.push({ id: uid(), desc, valor, area, data, mes: m });
      aprender(desc, area);
      mes = m;
    }, g ? 'Gasto alterado' : 'Gasto salvo');
  });
}
function dlgPoup() {
  abrirDlg(`<h2>Alimentar o Cofrinho</h2>
    <div class="fichas"><label class="ficha"><input type="radio" name="tipo" value="1" checked><span aria-hidden="true">🪙</span>Guardar</label><label class="ficha"><input type="radio" name="tipo" value="-1"><span aria-hidden="true">👛</span>Retirar</label></div>
    <label class="c">Quanto? (R$)<input class="grande" name="valor" inputmode="decimal" required placeholder="0,00"></label>
    <label class="c">Quando?<input type="date" name="data" required value="${dataNoMes()}"></label>
    <label class="c">Para quê? (opcional)<input name="nota" maxlength="80" placeholder="Reserva, viagem…"></label>`, 'Salvar', f => {
    const v = Math.abs(lerValor(f.get('valor')) || 0), data = f.get('data');
    if (!v) return 'Digite um valor maior que zero.';
    guardar(v * +f.get('tipo'), data, f.get('nota').trim());
  });
}
function guardar(valor, data, nota = '') {
  const m = data.slice(0, 7), antes = analisar(m);
  mudar(() => { E.poupanca.push({ id: uid(), valor, data, mes: m, nota }); mes = m; }, valor > 0 ? `${brl(valor)} no Cofrinho` : `${brl(-valor)} retirados`);
  if (valor <= 0) return;
  animarPorco('moeda-cai');
  if (antes.metaPoup && antes.faltaPoup && !analisar(m).faltaPoup) confete();
}
const semMovimento = matchMedia('(prefers-reduced-motion: reduce)');
function animarPorco(...cls) {
  const p = $('#app .porco');
  if (!p) return;
  p.classList.remove('pula', 'moeda-cai'); void p.offsetWidth; // reinicia a animação
  p.classList.add('pula', ...cls);
  setTimeout(() => p.classList.remove('pula', 'moeda-cai'), 750);
}
function confete() {
  if (semMovimento.matches) return;
  for (let i = 0; i < 60; i++) {
    const c = document.createElement('i');
    c.className = 'confete';
    c.style.cssText = `left:${Math.random() * 100}vw;background:${['#ee7fac', '#257de0', '#f7c948', '#00b894'][i % 4]};--dx:${Math.random() * 160 - 80}px;animation-delay:${Math.random() * .6}s`;
    c.onanimationend = () => c.remove();
    document.body.append(c);
  }
}
/* Potinho aberto: limite em um controle de arrastar e os maiores gastos. */
function dlgPote(id) {
  const r = analisar(mes), a = r.areas.find(x => x.id === id);
  if (!a) return;
  const l = E.gastos.filter(g => g.mes === mes && g.area === id).sort((x, y) => y.valor - x.valor);
  const ini = a.limite ?? Math.max(0, a.gasto), max = Math.max(20000, Math.ceil(Math.max(ini, a.gasto) * 2 / 5000) * 5000);
  let novo = null;
  abrirDlg(`<div class="com-ic">${icone(a)}<h2>${esc(a.nome)}</h2></div>
    <p>Gastou <b>${brl(a.gasto)}</b> em ${nomeMes(mes)}, ${pct(a.fatia)} do total${r.renda ? ` e ${pct(a.gasto / r.renda)} da renda` : ''}.</p>
    <label class="c">Limite do mês<b id="limTxt" style="font-size:1.4rem;color:var(--tinta)"></b><input type="range" id="limRange" min="0" max="${max}" step="1000" value="${ini}"></label>
    ${l.length ? `<div><b>${l.length > 5 ? 'Maiores gastos' : 'Gastos'}</b><ul class="mini">${l.slice(0, 5).map(g => `<li><span>${esc(g.desc)}</span><span>${brl(g.valor)}</span></li>`).join('')}</ul>
    <button type="button" class="link" data-acao="ver-area" data-id="${esc(id)}">Ver e editar os gastos</button></div>` : '<p class="sub">Este potinho está vazio neste mês.</p>'}`, 'Salvar limite', () => {
    if (novo != null) mudar(() => definirLimite(areaDe(id), novo, r.renda), 'Limite atualizado');
  });
  const rg = $('#limRange'), mostra = v => {
    $('#limTxt').textContent = v == null ? 'Sem limite' : brl(v) + (r.renda ? ` · ${pct(v / r.renda)} da renda` : '');
    rg.style.setProperty('--p', rg.value / max * 100 + '%');
    rg.setAttribute('aria-valuetext', $('#limTxt').textContent);
  };
  mostra(a.limite);
  rg.oninput = () => { novo = +rg.value; mostra(novo); };
}
/* Mantém o tipo (R$ ou %) que a pessoa escolheu para a área. */
function definirLimite(a, cent, renda) {
  if (a.tipo === 'rel' && renda) a.meta = Math.round(cent / renda * 10000) / 100;
  else { a.tipo = 'abs'; a.meta = cent; }
}

/* ---------- eventos ---------- */
const metaDe = id => id === '__poup' ? E.metaPoup : areaDe(id);
const ACOES = {
  'mes-ant': () => { mes = somaMes(mes, -1); sim = {}; fala = 0; desenhar(); },
  'mes-prox': () => { mes = somaMes(mes, 1); sim = {}; fala = 0; desenhar(); },
  'ir-mes': d => { mes = d.mes; sim = {}; fala = 0; desenhar(); },
  'ver-area': d => { $('#dlg').close(); filtroArea = d.id; busca = ''; aba = 'gastos'; desenhar(); scrollTo(0, 0); },
  'novo-gasto': () => dlgGasto(),
  'editar-gasto': d => dlgGasto(E.gastos.find(g => g.id === d.id)),
  'apagar-gasto': d => mudar(() => { E.gastos = E.gastos.filter(g => g.id !== d.id); }, 'Gasto apagado'),
  'nova-poup': dlgPoup,
  poupar: d => guardar(+d.id, dataNoMes()),
  porco: () => {
    if (aba === 'inicio') { const r = analisar(mes), f = falas(r); fala = (fala + 1) % f.length; $('#fala').textContent = f[fala];
      const foco = document.activeElement === $('#app .porco'); $('#app .porco').outerHTML = porco(humorFala(f[fala], r)); if (foco) $('#app .porco').focus(); }
    animarPorco();
  },
  'ocultar-passos': () => mudar(() => { E.passosOk = true; }),
  'abrir-pote': d => dlgPote(d.id),
  filtrar: d => { filtroArea = d.id; desenhar(); },
  'aplicar-sim': () => {
    const r = analisar(mes), l = listaSim(r).map(a => [a.id, corteSim(a), a.gasto]).filter(x => x[1] > 0);
    mudar(() => { for (const [id, c, g] of l) definirLimite(areaDe(id), g - c, r.renda); }, `Limites atualizados: ${l.length}`);
    animarPorco();
  },
  'trocar-icone': d => { const a = areaDe(d.id); abrirDlg(`<h2>Ícone de ${esc(a.nome)}</h2><div class="fichas emojis">${EMOJIS.map(e => `<label class="ficha"><input type="radio" name="e" value="${e}" aria-label="${e}"${e === a.icone ? ' checked' : ''}>${e}</label>`).join('')}</div>`, 'Usar este', f => { if (f.get('e')) mudar(() => { areaDe(d.id).icone = f.get('e'); }); }); },
  'apagar-poup': d => mudar(() => { E.poupanca = E.poupanca.filter(g => g.id !== d.id); }, 'Anotação apagada'),
  'nova-area': () => abrirDlg('<h2>Nova área</h2><label class="c">Nome<input name="nome" required maxlength="40" placeholder="Pets, presentes…"></label><label class="c">Limite mensal em R$ (opcional)<input name="v" inputmode="decimal" placeholder="0,00"></label><fieldset class="fichas emojis"><legend>Ícone</legend>' + EMOJIS.slice(11).map(e => `<label class="ficha"><input type="radio" name="e" value="${e}" aria-label="${e}">${e}</label>`).join('') + '</fieldset>', 'Criar área', f => {
    const nome = f.get('nome').trim(), v = lerValor(f.get('v'));
    if (!nome) return 'Escreva um nome.';
    if (E.areas.some(a => semAcento(a.nome) === semAcento(nome))) return 'Já existe uma área com esse nome.';
    mudar(() => E.areas.push({ id: uid(), nome, icone: f.get('e') || '🏷️', tipo: v > 0 ? 'abs' : 'sem', meta: v > 0 ? v : 0, essencial: false }), 'Área criada');
  }),
  'apagar-area': d => { const n = E.gastos.filter(g => g.area === d.id).length; mudar(() => {
    E.areas = E.areas.filter(a => a.id !== d.id);
    for (const g of E.gastos) if (g.area === d.id) g.area = 'outros';
    for (const k in E.regras) if (E.regras[k] === d.id) delete E.regras[k];
    if (filtroArea === d.id) filtroArea = '';
  }, 'Área apagada' + (n ? `; ${n} gasto(s) foram para Outros` : '')); },
  escolher: () => $('#arq').click(),
  'cancelar-imp': () => { P = null; desenhar(); },
  'confirmar-imp': () => {
    const sel = P.itens.filter(i => i.usar), id = uid(), { destino, arquivo } = P;
    if (!sel.length) return;
    P = null; aba = 'inicio';
    mudar(() => {
      for (const i of sel) E.gastos.push({ id: uid(), data: i.data, mes: destino === 'compra' ? i.data.slice(0, 7) : destino, desc: i.desc, valor: i.valor, area: i.area, imp: id });
      E.importacoes.push({ id, arquivo, em: hoje(), qtd: sel.length });
      mes = destino === 'compra' ? sel.map(i => i.data).sort().pop().slice(0, 7) : destino;
    }, `${sel.length} gastos importados`);
    scrollTo(0, 0);
  },
  'apagar-imp': d => mudar(() => { E.gastos = E.gastos.filter(g => g.imp !== d.id); E.importacoes = E.importacoes.filter(i => i.id !== d.id); }, 'Fatura removida'),
  baixar: async () => {
    const nome = `planejador-${hoje()}.json`, arq = new File([JSON.stringify(E, null, 1)], nome, { type: 'application/json' });
    // no iPhone instalado na Tela de Início o download comum falha: usa a folha de compartilhar
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [arq] })) {
      try { await navigator.share({ files: [arq] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(arq);
    a.download = nome; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  restaurar: () => $('#arqCopia').click(),
  zerar: () => { if (confirm('Apagar todos os gastos, limites e poupança deste navegador?')) mudar(() => { E = PADRAO(); }, 'Tudo apagado'); },
};
async function restaurarCopia(arq) {
  let d = null;
  try { d = valida(JSON.parse(await arq.text())); } catch { /* tratado abaixo */ }
  if (!d) return toast('Este arquivo não é uma cópia de segurança do planejador. Nada foi alterado.');
  bloqueado = false;
  mudar(() => { E = d; mes = mesInicial(); }, 'Cópia restaurada');
}

document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-acao],[data-aba]');
  if (!b) return;
  $('#dica').hidden = true;
  if (b.dataset.aba) { aba = b.dataset.aba; if (aba === 'gastos') { filtroArea = ''; busca = ''; } desenhar(); scrollTo(0, 0); }
  else ACOES[b.dataset.acao]?.(b.dataset);
});
document.addEventListener('input', ev => {
  const el = ev.target;
  if (el.dataset.campo === 'sim') {
    sim[el.dataset.id] = +el.value;
    const l = listaSim(analisar(mes)), a = l.find(x => x.id === el.dataset.id);
    el.style.setProperty('--p', el.value / el.max * 100 + '%');
    el.setAttribute('aria-valuetext', `Cortar ${brl(+el.value)}`);
    document.getElementById('sim-' + a.id).textContent = textoSim(a);
    $('#totalSim').innerHTML = totalSim(l);
  }
  // sugere o potinho pela descrição até a pessoa escolher um
  if (el.name === 'area') $('[data-adivinha]')?.removeAttribute('data-adivinha');
  if (el.hasAttribute('data-adivinha')) { const id = adivinhar(el.value), c = $$('#dlg [name=area]').find(x => x.value === id); if (c && id !== 'outros') c.checked = true; }
  if (ev.target.dataset.campo === 'busca') { busca = ev.target.value; $('#lista').innerHTML = linhasGastos(); }
});
document.addEventListener('change', ev => {
  const el = ev.target, { campo, id } = el.dataset, v = el.value;
  if (el.id === 'arq') return importar(el.files[0]);
  if (el.id === 'arqCopia') { if (el.files[0]) restaurarCopia(el.files[0]); return; }
  switch (campo) {
    case 'renda': {
      const n = v.trim() ? lerValor(v) : 0;
      if (n == null || n < 0) { toast('Digite a renda como 5.000,00.'); return desenhar(); }
      return mudar(() => { E.rendas[mes] = n; }, `Renda salva a partir de ${nomeMes(mes)}`);
    }
    case 'gasto-area': return mudar(() => { const g = E.gastos.find(x => x.id === id); g.area = v; aprender(g.desc, v); }, 'Área alterada; as próximas faturas seguem essa escolha');
    case 'meta-tipo': return mudar(() => {
      const o = metaDe(id), renda = rendaDe(mes), lim = limiteDe(o, renda); // converte mantendo o valor equivalente
      o.meta = v === 'sem' ? 0 : v === 'abs' ? lim || 0 : lim && renda ? Math.round(lim / renda * 1000) / 10 : 5;
      o.tipo = v;
    });
    case 'meta-valor': {
      const n = lerValor(v), o = metaDe(id);
      if (n == null || n < 0) { toast('Digite um número maior ou igual a zero.'); return desenhar(); }
      return mudar(() => { o.meta = o.tipo === 'abs' ? n : n / 100; });
    }
    case 'area-nome': if (!v.trim()) return desenhar(); return mudar(() => { areaDe(id).nome = v.trim(); });
    case 'area-ess': return mudar(() => { areaDe(id).essencial = el.checked; });
    case 'poup-ini': return mudar(() => { E.poupInicial = lerValor(v) || 0; });
    case 'destino': P.destino = v; return;
    case 'usar': P.itens[id].usar = el.checked; el.closest('tr').classList.toggle('fora', !el.checked); $('#resumo').innerHTML = resumoPrevia(); return;
    case 'imp-area': {
      const k = chaveLoja(P.itens[id].desc);
      P.itens.forEach((i, n) => { if (n === +id || (k && chaveLoja(i.desc) === k)) { i.area = v; $(`[data-campo="imp-area"][data-id="${n}"]`).value = v; } });
      aprender(P.itens[id].desc, v); salvar(); return;
    }
    case 'col': { const dest = P.destino; previaTabela(P.arquivo, P.tabela, { ...P.cols, [id]: +v }); if (dest === 'compra') P.destino = dest; return desenhar(); }
  }
});
for (const t of ['dragover', 'dragleave', 'drop']) document.addEventListener(t, ev => {
  if (![...(ev.dataTransfer?.types || [])].includes('Files')) return;
  ev.preventDefault(); // evita que o navegador abra o arquivo no lugar do app
  $('#solta')?.classList.toggle('on', t === 'dragover');
  if (t === 'drop' && !P) importar(ev.dataTransfer.files[0]);
});
function mostrarDica(ev) {
  const el = ev.target.closest?.('[data-dica]'), d = $('#dica');
  if (!el) { d.hidden = true; return; }
  d.textContent = el.dataset.dica; d.hidden = false;
  const r = el.getBoundingClientRect(), x = ev.clientX || r.left + r.width / 2, y = ev.clientY || r.top;
  d.style.left = Math.max(8, Math.min(x + 12, innerWidth - d.offsetWidth - 8)) + 'px';
  d.style.top = (y - d.offsetHeight - 12 < 8 ? y + 18 : y - d.offsetHeight - 12) + 'px';
}
document.addEventListener('pointermove', ev => {
  if (ev.pointerType === 'mouse') mostrarDica(ev);
  const p = $('#app .porco'); // o cofrinho acompanha com os olhos
  if (!p || semMovimento.matches) return;
  const b = p.getBoundingClientRect(), dx = ev.clientX - b.left - b.width / 2, dy = ev.clientY - b.top - b.height / 2, d = Math.hypot(dx, dy) || 1, k = Math.min(3.5, d / 40);
  $$('.pupila', p).forEach(g => g.setAttribute('transform', `translate(${dx / d * k} ${dy / d * k})`));
});
document.addEventListener('focusin', ev => { if (ev.target.matches(':focus-visible')) mostrarDica(ev); });
document.addEventListener('focusout', () => { $('#dica').hidden = true; });
// outra aba do navegador alterou os dados
addEventListener('storage', ev => { if (ev.key === CHAVE && ev.newValue) { const d = valida(JSON.parse(ev.newValue)); if (d) { E = d; desenhar(); } } });

const TELAS = { inicio: telaInicio, gastos: telaGastos, areas: telaAreas, poupanca: telaPoupanca, importar: telaImportar };
function desenhar() {
  // mantém o foco do teclado no mesmo controle depois de redesenhar
  const f = document.activeElement, ds = f?.dataset, alvo = f && $('#app').contains(f) && (ds.campo || ds.acao) ?
    Object.entries(ds).filter(([k]) => ['campo', 'acao', 'id', 'mes'].includes(k)).map(([k, v]) => `[data-${k}="${CSS.escape(v)}"]`).join('') : null;
  $('#mesTitulo').textContent = nomeMes(mes);
  $$('#nav button').forEach(b => b.dataset.aba === aba ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  const chave = aba + mes;
  $('#app').classList.toggle('entra', chave !== desenhar.antes); // anima só ao trocar de tela ou de mês
  desenhar.antes = chave;
  $('#app').innerHTML = TELAS[aba]();
  if (alvo) $('#app ' + alvo)?.focus({ preventScroll: true });
}
const mesInicial = () => E.gastos.map(g => g.mes).sort().pop() || hoje().slice(0, 7);

carregar();
mes = mesInicial();
desenhar();
