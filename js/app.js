import * as Store from './storage.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

// ---------- utilidades ----------
const hoje = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};
const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = iso => iso.split('-').reverse().join('/');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const porData = (a, b) => b.data.localeCompare(a.data) || b.id.localeCompare(a.id);

const ABA_KEY = 'app-orcamentos-gabi:aba';
const state = { abas: [], registros: [] };
const ui = {
  aba: localStorage.getItem(ABA_KEY) || 'resumo', // 'resumo' | 'config' | id de uma aba
  mes: hoje().slice(0, 7),                        // '' = todos os meses
};
const noPeriodo = r => !ui.mes || r.data.startsWith(ui.mes);
const abaAtual = () => state.abas.find(a => a.id === ui.aba);
const registrosDa = id => state.registros.filter(r => r.aba === id);

// ---------- telas ----------
function mostrarTela(qual, texto) {
  $('#tela-aviso').hidden = qual !== 'aviso';
  $('#tela-login').hidden = qual !== 'login';
  $('#app').hidden = qual !== 'app';
  if (texto) $('#aviso-texto').innerHTML = texto;
}

const MSG_ERRO = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/wrong-password': 'E-mail ou senha incorretos.',
  'auth/user-not-found': 'E-mail ou senha incorretos.',
  'auth/invalid-email': 'E-mail inválido.',
  'auth/email-already-in-use': 'Já existe uma conta com este e-mail.',
  'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
  'auth/too-many-requests': 'Muitas tentativas. Aguarde um pouco e tente de novo.',
  'auth/network-request-failed': 'Sem conexão com a internet.',
  'auth/operation-not-allowed': 'Login por e-mail/senha não está ativado no Firebase.',
  'permission-denied': 'Sem permissão para acessar os dados. Verifique as regras do Firestore.',
  'unavailable': 'Sem conexão com o servidor. Suas alterações serão enviadas quando a internet voltar.',
};
const msgErro = e => MSG_ERRO[e?.code] || `Erro: ${e?.message || e}`;
const falhou = e => { console.error(e); alert(msgErro(e)); };

function msgLogin(texto, ok = false) {
  const el = $('#login-msg');
  el.textContent = texto;
  el.hidden = !texto;
  el.classList.toggle('ok', ok);
}

// ---------- barra de abas ----------
function renderBarraAbas() {
  for (const tipo of ['animais', 'gastos']) {
    $('#abas-' + tipo).innerHTML = state.abas
      .filter(a => a.tipo === tipo)
      .map(a => `<button type="button" data-aba="${esc(a.id)}">${esc(a.nome)}</button>`)
      .join('');
  }
  $$('.abas [data-aba]').forEach(b => b.classList.toggle('ativa', b.dataset.aba === ui.aba));
}

$('.abas').addEventListener('click', e => {
  const b = e.target.closest('[data-aba], [data-nova]');
  if (!b) return;
  if (b.dataset.nova) abrirDialogoAba(null, b.dataset.nova);
  else trocarAba(b.dataset.aba);
});

function trocarAba(aba) {
  if (aba !== 'resumo' && aba !== 'config' && !state.abas.some(a => a.id === aba)) aba = 'resumo';
  const mudou = aba !== ui.aba;
  ui.aba = aba;
  localStorage.setItem(ABA_KEY, aba);
  const tipo = aba === 'resumo' || aba === 'config' ? aba : 'aba';
  $('#painel-resumo').hidden = tipo !== 'resumo';
  $('#painel-aba').hidden = tipo !== 'aba';
  $('#painel-config').hidden = tipo !== 'config';
  $('#filtro').style.visibility = tipo === 'config' ? 'hidden' : '';
  if (tipo === 'aba' && (mudou || !$('#form-registro').dataset.preparado)) prepararForm();
  render();
  if (mudou) window.scrollTo(0, 0);
}

// ---------- render ----------
const cartao = (titulo, valor, classe = '') =>
  `<div class="card ${classe}"><span>${esc(titulo)}</span><strong>${valor}</strong></div>`;

function totaisAnimais(id) {
  const t = { ent: 0, sai: 0, vEnt: 0, vSai: 0 };
  for (const r of registrosDa(id).filter(noPeriodo)) {
    if (r.tipo === 'saida') { t.sai += 1; t.vSai += r.valor || 0; }
    else { t.ent += 1; t.vEnt += r.valor || 0; }
  }
  return t;
}

function totaisGastos(id) {
  const lista = registrosDa(id).filter(noPeriodo);
  return { qtd: lista.length, total: lista.reduce((s, r) => s + (r.valor || 0), 0) };
}

function renderResumo() {
  const animais = state.abas.filter(a => a.tipo === 'animais');
  const gastos = state.abas.filter(a => a.tipo === 'gastos');

  $('#resumo-animais').innerHTML = animais.length
    ? animais.map(a => {
        const t = totaisAnimais(a.id);
        return `<tr><td><button type="button" class="link" data-aba="${esc(a.id)}">${esc(a.nome)}</button></td>
          <td class="num">${t.ent}</td><td class="num">${t.sai}</td>
          <td class="num">${brl(t.vEnt)}</td><td class="num">${brl(t.vSai)}</td></tr>`;
      }).join('')
    : '<tr><td colspan="5" class="vazio">Nenhuma aba de animais.</td></tr>';

  let totalGeral = 0;
  const linhas = gastos.map(a => {
    const t = totaisGastos(a.id);
    totalGeral += t.total;
    return `<tr><td><button type="button" class="link" data-aba="${esc(a.id)}">${esc(a.nome)}</button></td>
      <td class="num">${t.qtd}</td><td class="num">${brl(t.total)}</td></tr>`;
  });
  $('#resumo-gastos').innerHTML = gastos.length
    ? linhas.join('') + `<tr class="total"><td>Total</td><td></td><td class="num">${brl(totalGeral)}</td></tr>`
    : '<tr><td colspan="3" class="vazio">Nenhuma aba de gastos.</td></tr>';
}

function renderAba() {
  const aba = abaAtual();
  if (!aba) return;
  const animais = aba.tipo === 'animais';
  $('#aba-titulo').textContent = aba.nome;
  $('#aba-tipo').textContent = animais ? 'Animais — entradas e saídas' : 'Finanças — gastos';

  const lista = registrosDa(aba.id).filter(noPeriodo).sort(porData);
  const acoes = r => `<td class="acoes"><button type="button" data-editar="${esc(r.id)}">Editar</button><button type="button" data-excluir="${esc(r.id)}">Excluir</button></td>`;

  if (animais) {
    const t = totaisAnimais(aba.id);
    $('#resumo-aba').innerHTML =
      cartao('Entradas no período', t.ent) +
      cartao('Saídas no período', t.sai) +
      cartao('Valor das entradas', brl(t.vEnt)) +
      cartao('Valor das saídas', brl(t.vSai));
    $('#thead-aba').innerHTML = '<tr><th>Data</th><th>Movimento</th><th class="num">Valor</th><th>Observação</th><th></th></tr>';
    $('#tbody-aba').innerHTML = lista.length
      ? lista.map(r => `<tr>
          <td>${dataBR(r.data)}</td>
          <td><span class="tag ${r.tipo}">${r.tipo === 'saida' ? 'Saída' : 'Entrada'}</span></td>
          <td class="num">${r.valor ? brl(r.valor) : '—'}</td>
          <td>${esc(r.descricao)}</td>${acoes(r)}</tr>`).join('')
      : '<tr><td colspan="5" class="vazio">Nenhuma movimentação neste período.</td></tr>';
  } else {
    const t = totaisGastos(aba.id);
    $('#resumo-aba').innerHTML = cartao('Total do período', brl(t.total), 'destaque') + cartao('Lançamentos', t.qtd);
    $('#thead-aba').innerHTML = '<tr><th>Data</th><th>Descrição</th><th class="num">Valor</th><th></th></tr>';
    $('#tbody-aba').innerHTML = lista.length
      ? lista.map(r => `<tr>
          <td>${dataBR(r.data)}</td>
          <td>${esc(r.descricao)}</td>
          <td class="num">${brl(r.valor)}</td>${acoes(r)}</tr>`).join('')
      : '<tr><td colspan="4" class="vazio">Nenhum gasto neste período.</td></tr>';
  }
}

function render() {
  renderBarraAbas();
  $('#filtro-mes').value = ui.mes;
  $('#btn-todos').classList.toggle('ativo', !ui.mes);
  if (ui.aba === 'resumo') renderResumo();
  else if (abaAtual()) renderAba();
}

// ---------- formulário de lançamento ----------
const form = $('#form-registro');

// Mês atual no filtro: a data vem preenchida com hoje.
// Outro mês (ou "Todos"): a data fica em branco e precisa ser preenchida.
const dataPadrao = () => (ui.mes === hoje().slice(0, 7) ? hoje() : '');

/** Ajusta o formulário ao tipo da aba atual e limpa os campos. */
function prepararForm() {
  const aba = abaAtual();
  if (!aba) return;
  const animais = aba.tipo === 'animais';
  form.reset();
  delete form.dataset.editando;
  form.dataset.preparado = '1';
  form.elements.data.value = dataPadrao();
  $$('.so-animais', form).forEach(l => {
    l.hidden = !animais;
    $('input, select', l).disabled = !animais;
  });
  form.elements.valor.required = !animais;
  $('#lbl-valor').textContent = animais ? 'Valor (R$, opcional)' : 'Valor (R$)';
  $('#lbl-descricao').textContent = animais ? 'Observação' : 'Descrição';
  form.elements.descricao.placeholder = animais ? '...' : 'ex.: compras do mês';
  $('#form-titulo').textContent = animais ? 'Nova movimentação' : 'Novo gasto';
  $('[type=submit]', form).textContent = 'Adicionar';
  $('.cancelar', form).hidden = true;
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const aba = abaAtual();
  if (!aba) return;
  const fd = new FormData(form);
  const dados = {
    aba: aba.id,
    data: fd.get('data'),
    valor: parseFloat(fd.get('valor')) || 0,
    descricao: (fd.get('descricao') || '').trim(),
  };
  if (aba.tipo === 'animais') {
    dados.tipo = fd.get('tipo') === 'saida' ? 'saida' : 'entrada';
  } else {
    dados.tipo = 'gasto';
  }
  // Não espera o servidor: a tela atualiza na hora e sincroniza em segundo plano.
  Store.salvarRegistro(form.dataset.editando || null, dados).catch(falhou);
  if (ui.mes && !dados.data.startsWith(ui.mes)) ui.mes = dados.data.slice(0, 7);
  prepararForm();
  render();
});

$('.cancelar', form).addEventListener('click', prepararForm);

$('#tbody-aba').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.editar) {
    const r = state.registros.find(x => x.id === b.dataset.editar);
    if (!r) return;
    prepararForm();
    for (const k of ['data', 'tipo', 'valor', 'descricao']) {
      if (form.elements[k] && !form.elements[k].disabled && r[k] !== undefined) {
        form.elements[k].value = k === 'valor' && !r.valor ? '' : r[k];
      }
    }
    form.dataset.editando = r.id;
    $('#form-titulo').textContent = 'Editando lançamento';
    $('[type=submit]', form).textContent = 'Salvar alteração';
    $('.cancelar', form).hidden = false;
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  if (b.dataset.excluir && confirm('Excluir este lançamento?')) {
    if (form.dataset.editando === b.dataset.excluir) prepararForm();
    Store.excluirRegistro(b.dataset.excluir).catch(falhou);
  }
});

// ---------- criar / editar abas ----------
const dlgAba = $('#dlg-aba');
const formAba = $('#form-aba');
let abaEditando = null; // null = criando nova
let tipoNova = 'animais';
let abaNova = null;     // aba recém-criada, aberta assim que for salva

function abrirDialogoAba(aba, tipo) {
  abaEditando = aba ? aba.id : null;
  tipoNova = tipo === 'gastos' ? 'gastos' : 'animais';
  formAba.reset();
  $('#dlg-aba-titulo').textContent = aba ? 'Opções da aba'
    : tipoNova === 'animais' ? 'Nova aba de animais' : 'Nova aba de finanças';
  formAba.nome.placeholder = tipoNova === 'animais' ? 'ex.: Ovelha, Frango' : 'ex.: Mercado, Farmácia';
  formAba.nome.value = aba ? aba.nome : '';
  $('#mover-aba').hidden = !aba;
  $('#btn-excluir-aba').hidden = !aba;
  dlgAba.showModal();
  formAba.nome.focus();
}

$('#btn-opcoes-aba').addEventListener('click', () => abrirDialogoAba(abaAtual()));
$('#btn-fechar-aba').addEventListener('click', () => dlgAba.close());

formAba.addEventListener('submit', e => {
  e.preventDefault();
  const nome = formAba.nome.value.trim();
  if (!nome) return;
  const repetida = state.abas.some(a => a.id !== abaEditando && a.nome.toLowerCase() === nome.toLowerCase());
  if (repetida) return alert('Já existe uma aba com esse nome.');
  let abas;
  if (abaEditando) {
    abas = state.abas.map(a => (a.id === abaEditando ? { ...a, nome } : a));
  } else {
    const nova = { id: Store.novoId(), nome, tipo: tipoNova };
    abas = [...state.abas, nova];
    abaNova = nova.id;
  }
  Store.salvarAbas(abas).catch(falhou);
  dlgAba.close();
});

$('#mover-aba').addEventListener('click', e => {
  const b = e.target.closest('[data-mover]');
  if (!b) return;
  // Move só dentro do próprio grupo (animais ou finanças).
  const abas = [...state.abas];
  const i = abas.findIndex(a => a.id === abaEditando);
  if (i < 0) return;
  const passo = Number(b.dataset.mover);
  let j = i + passo;
  while (j >= 0 && j < abas.length && abas[j].tipo !== abas[i].tipo) j += passo;
  if (j < 0 || j >= abas.length) return;
  [abas[i], abas[j]] = [abas[j], abas[i]];
  Store.salvarAbas(abas).catch(falhou);
});

$('#btn-excluir-aba').addEventListener('click', () => {
  const aba = state.abas.find(a => a.id === abaEditando);
  if (!aba) return;
  const ids = registrosDa(aba.id).map(r => r.id);
  const msg = ids.length
    ? `Excluir a aba "${aba.nome}" e os ${ids.length} lançamento(s) dela? Esta ação não pode ser desfeita.`
    : `Excluir a aba "${aba.nome}"?`;
  if (!confirm(msg)) return;
  dlgAba.close();
  Store.excluirAba(state.abas.filter(a => a.id !== aba.id), ids).catch(falhou);
  trocarAba('resumo');
});

// ---------- filtro de mês ----------
function mudarMes(mes) {
  ui.mes = mes;
  // Ajusta a data do formulário ao novo mês (exceto durante uma edição).
  if (!form.dataset.editando) form.elements.data.value = dataPadrao();
  render();
}
$('#filtro-mes').addEventListener('change', e => mudarMes(e.target.value));
$('#btn-todos').addEventListener('click', () => mudarMes(ui.mes ? '' : hoje().slice(0, 7)));
$('#painel-resumo').addEventListener('click', e => {
  const b = e.target.closest('[data-aba]');
  if (b) trocarAba(b.dataset.aba);
});

// ---------- exportar PDF ----------
async function gerarPdf(botao, fn) {
  const texto = botao.textContent;
  botao.disabled = true;
  botao.textContent = 'Gerando…';
  try {
    const Exportar = await import('./exportar.js');
    await fn(Exportar);
  } catch (err) {
    console.error(err);
    alert('Não foi possível gerar o PDF. Verifique a conexão com a internet e tente de novo.');
  } finally {
    botao.disabled = false;
    botao.textContent = texto;
  }
}

$('#btn-pdf-aba').addEventListener('click', e => {
  const aba = abaAtual();
  if (aba) gerarPdf(e.currentTarget, X => X.exportarAba(aba, state.registros, ui.mes));
});

$('#btn-pdf-mes').addEventListener('click', e => {
  if (!ui.mes) return alert('Escolha um mês no topo da tela para exportar o relatório mensal.');
  gerarPdf(e.currentTarget, X => X.exportarMes(state.abas, state.registros, ui.mes));
});

$('#btn-pdf-geral').addEventListener('click', e => {
  gerarPdf(e.currentTarget, X => X.exportarGeral(state.abas, state.registros));
});

// ---------- login ----------
const formLogin = $('#form-login');

formLogin.addEventListener('submit', async e => {
  e.preventDefault();
  msgLogin('');
  try {
    await Store.Auth.entrar(formLogin.email.value.trim(), formLogin.senha.value);
  } catch (err) { msgLogin(msgErro(err)); }
});

$('#btn-criar-conta').addEventListener('click', async () => {
  if (!formLogin.reportValidity()) return;
  msgLogin('');
  try {
    await Store.Auth.criarConta(formLogin.email.value.trim(), formLogin.senha.value);
  } catch (err) { msgLogin(msgErro(err)); }
});

$('#btn-esqueci').addEventListener('click', async () => {
  const email = formLogin.email.value.trim();
  if (!email) return msgLogin('Digite seu e-mail acima e clique de novo em "Esqueci a senha".');
  try {
    await Store.Auth.recuperarSenha(email);
    msgLogin('Enviamos um link para redefinir a senha, caso o e-mail esteja cadastrado.', true);
  } catch (err) { msgLogin(msgErro(err)); }
});

$('#btn-sair').addEventListener('click', () => Store.Auth.sair().catch(falhou));

// ---------- início ----------
if (!Store.configurado) {
  mostrarTela('aviso', 'O Firebase ainda não foi configurado.<br>Preencha o arquivo <code>js/firebase-config.js</code> com as credenciais do seu projeto.');
} else {
  Store.Auth.observar(user => {
    if (!user) {
      Store.desconectar();
      state.abas = [];
      state.registros = [];
      formLogin.reset();
      mostrarTela('login');
      return;
    }
    $('#usuario-email').textContent = user.email;
    mostrarTela('aviso', 'Carregando seus dados…');
    let primeiro = true;
    Store.conectar(user.uid, dados => {
      state.abas = dados.abas;
      state.registros = dados.registros;
      if (primeiro) {
        primeiro = false;
        mostrarTela('app');
        delete form.dataset.preparado;
        trocarAba(ui.aba);
      } else if (ui.aba !== 'resumo' && ui.aba !== 'config' && !abaAtual()) {
        trocarAba('resumo'); // a aba foi excluída (talvez em outro aparelho)
      } else if (abaNova && state.abas.some(a => a.id === abaNova)) {
        const id = abaNova;
        abaNova = null;
        trocarAba(id); // abre a aba recém-criada
      } else {
        render();
      }
    }, err => {
      console.error(err);
      mostrarTela('aviso', esc(msgErro(err)));
    });
  });
}
