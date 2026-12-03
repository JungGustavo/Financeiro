/* Exportação em PDF (jsPDF + jspdf-autotable, carregados só na hora de exportar). */
const URL_JSPDF = 'https://cdn.jsdelivr.net/npm/jspdf@4.2.1/+esm';
const URL_AUTOTABLE = 'https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.9/+esm';

let libs = null;
async function carregarLibs() {
  if (!libs) {
    const [a, b] = await Promise.all([import(URL_JSPDF), import(URL_AUTOTABLE)]);
    libs = { jsPDF: a.jsPDF || a.default, autoTable: b.autoTable || b.default };
  }
  return libs;
}

// ---------- utilidades ----------
const COR = { animais: [47, 107, 58], gastos: [138, 90, 43] };
const COR_GRUPO_MES = [239, 237, 230];
const MARGEM = 14;
// Posição logo abaixo da última tabela desenhada.
const fimTabela = (doc, padrao) => (doc.lastAutoTable && doc.lastAutoTable.finalY) || padrao;

const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = iso => iso.split('-').reverse().join('/');
const nomeMes = mes => {
  const [a, m] = mes.split('-').map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const porDataAsc = (a, b) => a.data.localeCompare(b.data) || String(a.id).localeCompare(String(b.id));
const nomeArquivo = s => s.replace(/[\\/:*?"<>|]+/g, '-').trim() + '.pdf';
const rotuloTipo = tipo => (tipo === 'animais' ? 'Animais — entradas e saídas' : 'Finanças — gastos');

function totais(aba, regs) {
  const t = { qtd: regs.length, ent: 0, sai: 0, vEnt: 0, vSai: 0, total: 0 };
  for (const r of regs) {
    const v = Number(r.valor) || 0;
    if (aba.tipo === 'animais') {
      if (r.tipo === 'saida') { t.sai++; t.vSai += v; } else { t.ent++; t.vEnt += v; }
    } else t.total += v;
  }
  return t;
}

// ---------- montagem do documento ----------
function novoDoc(jsPDF, orientation = 'portrait') {
  return new jsPDF({ orientation, unit: 'mm', format: 'a4' });
}

/** Título do documento. Retorna a posição y para continuar. */
function cabecalho(doc, titulo, subtitulo) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(30);
  doc.text(titulo, MARGEM, 18);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(100);
  doc.text(subtitulo, MARGEM, 25);
  doc.setTextColor(30);
  return 33;
}

function tituloSecao(doc, texto, y, cor) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.setTextColor(...(cor || [30, 30, 30]));
  doc.text(texto, MARGEM, y);
  doc.setTextColor(30);
  return y + 3;
}

function rodape(doc) {
  const total = doc.getNumberOfPages();
  const agora = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(130);
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.text(`Orçamentos · gerado em ${agora}`, MARGEM, h - 8);
    doc.text(`Página ${i} de ${total}`, w - MARGEM, h - 8, { align: 'right' });
  }
}

const estiloBase = cor => ({
  margin: { left: MARGEM, right: MARGEM, bottom: 16 },
  styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2, textColor: 30, lineColor: [221, 217, 207], lineWidth: 0.1 },
  headStyles: { fillColor: cor, textColor: 255, fontStyle: 'bold' },
  footStyles: { fillColor: [231, 241, 232], textColor: 30, fontStyle: 'bold' },
  alternateRowStyles: { fillColor: [250, 249, 246] },
  showFoot: 'lastPage',
});

/**
 * Detalhamento de uma aba (tabela de lançamentos + totais).
 * agruparPorMes: insere uma faixa com o nome do mês e o subtotal de cada mês.
 */
function blocoAba(doc, autoTable, aba, regs, y, { agruparPorMes = false } = {}) {
  const animais = aba.tipo === 'animais';
  const lista = [...regs].sort(porDataAsc);
  const t = totais(aba, lista);
  const nCol = animais ? 4 : 3;

  const head = animais
    ? [['Data', 'Movimento', 'Observação', { content: 'Valor', styles: { halign: 'right' } }]]
    : [['Data', 'Descrição', { content: 'Valor', styles: { halign: 'right' } }]];

  const linha = r => animais
    ? [dataBR(r.data), r.tipo === 'saida' ? 'Saída' : 'Entrada', r.descricao || '', r.valor ? brl(r.valor) : '—']
    : [dataBR(r.data), r.descricao || '', brl(r.valor)];

  const resumoTexto = tt => animais
    ? `Entradas: ${tt.ent} (${brl(tt.vEnt)})   ·   Saídas: ${tt.sai} (${brl(tt.vSai)})`
    : `${tt.qtd} lançamento(s)   ·   Total: ${brl(tt.total)}`;

  let body = [];
  if (!lista.length) {
    body = [[{ content: 'Nenhum lançamento no período.', colSpan: nCol, styles: { halign: 'center', textColor: 120 } }]];
  } else if (agruparPorMes) {
    const meses = [...new Set(lista.map(r => r.data.slice(0, 7)))];
    for (const mes of meses) {
      const doMes = lista.filter(r => r.data.startsWith(mes));
      body.push([{
        content: `${nomeMes(mes)}   —   ${resumoTexto(totais(aba, doMes))}`,
        colSpan: nCol, styles: { fillColor: COR_GRUPO_MES, fontStyle: 'bold' },
      }]);
      doMes.forEach(r => body.push(linha(r)));
    }
  } else {
    body = lista.map(linha);
  }

  y = tituloSecao(doc, aba.nome, y, COR[aba.tipo]);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(100);
  doc.text(rotuloTipo(aba.tipo), MARGEM, y + 2.5);
  doc.setTextColor(30);

  autoTable(doc, {
    ...estiloBase(COR[aba.tipo]),
    startY: y + 5,
    head,
    body,
    foot: lista.length ? [[{ content: resumoTexto(t), colSpan: nCol }]] : undefined,
    columnStyles: animais
      ? { 0: { cellWidth: 24 }, 1: { cellWidth: 24 }, 3: { halign: 'right', cellWidth: 30 } }
      : { 0: { cellWidth: 24 }, 2: { halign: 'right', cellWidth: 32 } },
  });
  return fimTabela(doc, y + 20);
}

/** Tabelas de resumo de um período (usadas no PDF do mês). */
function blocoResumo(doc, autoTable, abas, registros, y) {
  const animais = abas.filter(a => a.tipo === 'animais');
  const gastos = abas.filter(a => a.tipo === 'gastos');
  const regsDa = id => registros.filter(r => r.aba === id);
  const dir = { halign: 'right' };

  if (animais.length) {
    y = tituloSecao(doc, 'Animais', y, COR.animais);
    autoTable(doc, {
      ...estiloBase(COR.animais),
      startY: y + 2,
      head: [['Aba', { content: 'Entradas', styles: dir }, { content: 'Saídas', styles: dir },
        { content: 'Valor entradas', styles: dir }, { content: 'Valor saídas', styles: dir }]],
      body: animais.map(a => {
        const t = totais(a, regsDa(a.id));
        return [a.nome, t.ent, t.sai, brl(t.vEnt), brl(t.vSai)];
      }),
      columnStyles: { 1: dir, 2: dir, 3: dir, 4: dir },
    });
    y = fimTabela(doc, y + 20) + 10;
  }

  if (gastos.length) {
    y = tituloSecao(doc, 'Finanças', y, COR.gastos);
    let geral = 0;
    const body = gastos.map(a => {
      const t = totais(a, regsDa(a.id));
      geral += t.total;
      return [a.nome, t.qtd, brl(t.total)];
    });
    autoTable(doc, {
      ...estiloBase(COR.gastos),
      startY: y + 2,
      head: [['Aba', { content: 'Lançamentos', styles: dir }, { content: 'Total', styles: dir }]],
      body,
      foot: [['Total', '', { content: brl(geral), styles: dir }]],
      columnStyles: { 1: dir, 2: dir },
    });
    y = fimTabela(doc, y + 20) + 10;
  }
  return y;
}

// ---------- exportações ----------

/** Detalhamento de uma aba. mes = 'AAAA-MM' ou '' (todos os meses). */
export async function exportarAba(aba, registros, mes) {
  const { jsPDF, autoTable } = await carregarLibs();
  const doc = novoDoc(jsPDF);
  const regs = registros.filter(r => r.aba === aba.id && (!mes || r.data.startsWith(mes)));
  const y = cabecalho(doc, aba.nome, mes ? nomeMes(mes) : 'Todos os meses');
  blocoAba(doc, autoTable, aba, regs, y + 2, { agruparPorMes: !mes });
  rodape(doc);
  doc.save(nomeArquivo(`${aba.nome} - ${mes || 'todos os meses'}`));
}

/** Relatório de um mês: resumo + cada aba em página separada. */
export async function exportarMes(abas, registros, mes) {
  const { jsPDF, autoTable } = await carregarLibs();
  const doc = novoDoc(jsPDF);
  const doMes = registros.filter(r => r.data.startsWith(mes));

  let y = cabecalho(doc, 'Relatório mensal', nomeMes(mes));
  blocoResumo(doc, autoTable, abas, doMes, y + 2);

  for (const aba of abas) {
    doc.addPage();
    y = cabecalho(doc, aba.nome, nomeMes(mes));
    blocoAba(doc, autoTable, aba, doMes.filter(r => r.aba === aba.id), y + 2);
  }
  rodape(doc);
  doc.save(nomeArquivo(`Relatório - ${mes}`));
}

/** Relatório geral: totais mês a mês + detalhamento de cada aba (agrupado por mês). */
export async function exportarGeral(abas, registros) {
  const { jsPDF, autoTable } = await carregarLibs();
  const doc = novoDoc(jsPDF, 'landscape');
  const meses = [...new Set(registros.map(r => r.data.slice(0, 7)))].sort();
  const animais = abas.filter(a => a.tipo === 'animais');
  const gastos = abas.filter(a => a.tipo === 'gastos');
  const dir = { halign: 'right' };
  const de = (aba, mes) => registros.filter(r => r.aba === aba.id && r.data.startsWith(mes));
  const periodo = meses.length
    ? `Todos os meses (${nomeMes(meses[0])} a ${nomeMes(meses[meses.length - 1])})`
    : 'Todos os meses';

  let y = cabecalho(doc, 'Relatório geral', periodo);

  if (!meses.length) {
    doc.setFontSize(11);
    doc.text('Nenhum lançamento registrado.', MARGEM, y + 6);
  }

  // Finanças: uma linha por mês, uma coluna por aba.
  if (meses.length && gastos.length) {
    y = tituloSecao(doc, 'Finanças por mês', y + 2, COR.gastos);
    const somaAba = Object.fromEntries(gastos.map(a => [a.id, 0]));
    let somaGeral = 0;
    const body = meses.map(mes => {
      let totalMes = 0;
      const cols = gastos.map(a => {
        const v = totais(a, de(a, mes)).total;
        somaAba[a.id] += v;
        totalMes += v;
        return brl(v);
      });
      somaGeral += totalMes;
      return [nomeMes(mes), ...cols, brl(totalMes)];
    });
    const colsDir = Object.fromEntries(gastos.map((_, i) => [i + 1, dir]));
    autoTable(doc, {
      ...estiloBase(COR.gastos),
      startY: y + 2,
      head: [['Mês', ...gastos.map(a => ({ content: a.nome, styles: dir })), { content: 'Total', styles: dir }]],
      body,
      foot: [['Total', ...gastos.map(a => ({ content: brl(somaAba[a.id]), styles: dir })), { content: brl(somaGeral), styles: dir }]],
      columnStyles: { ...colsDir, [gastos.length + 1]: { ...dir, fontStyle: 'bold' } },
    });
    y = fimTabela(doc, y + 20) + 10;
  }

  // Animais: uma linha por mês e aba.
  if (meses.length && animais.length) {
    y = tituloSecao(doc, 'Animais por mês', y, COR.animais);
    const body = [];
    for (const mes of meses) {
      for (const a of animais) {
        const t = totais(a, de(a, mes));
        if (t.qtd) body.push([nomeMes(mes), a.nome, t.ent, t.sai, brl(t.vEnt), brl(t.vSai)]);
      }
    }
    autoTable(doc, {
      ...estiloBase(COR.animais),
      startY: y + 2,
      head: [['Mês', 'Aba', { content: 'Entradas', styles: dir }, { content: 'Saídas', styles: dir },
        { content: 'Valor entradas', styles: dir }, { content: 'Valor saídas', styles: dir }]],
      body: body.length ? body : [[{ content: 'Nenhuma movimentação de animais.', colSpan: 6, styles: { halign: 'center', textColor: 120 } }]],
      columnStyles: { 2: dir, 3: dir, 4: dir, 5: dir },
    });
  }

  // Detalhamento: cada aba em página separada.
  for (const aba of abas) {
    doc.addPage();
    y = cabecalho(doc, aba.nome, 'Todos os meses');
    blocoAba(doc, autoTable, aba, registros.filter(r => r.aba === aba.id), y + 2, { agruparPorMes: true });
  }
  rodape(doc);
  doc.save(nomeArquivo('Relatório geral'));
}
