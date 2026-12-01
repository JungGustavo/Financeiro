/* Camada de dados: Firebase Authentication + Cloud Firestore.
   Estrutura no Firestore:
     usuarios/{uid}                 -> { abas: [ { id, nome, tipo: 'animais' | 'gastos' }, ... ] }  (na ordem de exibição)
     usuarios/{uid}/registros/{id}  -> { aba, data, tipo: 'entrada' | 'saida' | 'gasto', quantidade?, valor, descricao }
*/
import { firebaseConfig } from './firebase-config.js';

import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
} from 'https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, setDoc, deleteDoc, getDocs, writeBatch, deleteField,
} from 'https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js';

export const configurado = Object.values(firebaseConfig).every(v => v && !String(v).startsWith('COLE_'));

export const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const abasPadrao = () => [
  { id: novoId(), nome: 'Ovelha', tipo: 'animais' },
  { id: novoId(), nome: 'Frango', tipo: 'animais' },
  { id: novoId(), nome: 'Mercado', tipo: 'gastos' },
  { id: novoId(), nome: 'Farmácia', tipo: 'gastos' },
];

let auth = null;
let db = null;
if (configurado) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = 'pt';
  // Cache local: o app continua funcionando sem internet e sincroniza depois.
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
}

// ---------- autenticação ----------
export const Auth = {
  observar: cb => onAuthStateChanged(auth, cb),
  entrar: (email, senha) => signInWithEmailAndPassword(auth, email, senha),
  criarConta: (email, senha) => createUserWithEmailAndPassword(auth, email, senha),
  recuperarSenha: email => sendPasswordResetEmail(auth, email),
  sair: () => { desconectar(); return signOut(auth); },
};

// ---------- dados ----------
let uid = null;
let cancelar = [];
const docUsuario = () => doc(db, 'usuarios', uid);
const colRegistros = () => collection(db, 'usuarios', uid, 'registros');

/** Executa operações em lotes (o Firestore aceita até 500 por lote). */
async function emLotes(ops) {
  for (let i = 0; i < ops.length; i += 450) {
    const lote = writeBatch(db);
    ops.slice(i, i + 450).forEach(op => op(lote));
    await lote.commit();
  }
}

/** Escuta os dados do usuário em tempo real. onChange recebe { abas, registros }. */
export function conectar(usuarioId, onChange, onErro) {
  desconectar();
  uid = usuarioId;
  const estado = { abas: null, registros: [] };
  const prontos = new Set();
  let migrando = false;
  const avisar = parte => {
    prontos.add(parte);
    if (prontos.size === 2) onChange({ abas: estado.abas, registros: estado.registros });
  };

  cancelar.push(onSnapshot(docUsuario(), snap => {
    const d = snap.exists() ? snap.data() : null;
    if (Array.isArray(d?.abas)) {
      estado.abas = d.abas;
      avisar('abas');
    } else if (snap.metadata.fromCache) {
      // Ainda sem resposta do servidor: espera para não criar dados duplicados.
    } else if (d?.categorias) {
      if (!migrando) { migrando = true; migrarVersao1(d.categorias).catch(onErro); }
    } else {
      setDoc(docUsuario(), { abas: abasPadrao() }, { merge: true }).catch(onErro);
    }
  }, onErro));

  cancelar.push(onSnapshot(colRegistros(), snap => {
    estado.registros = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    avisar('registros');
  }, onErro));
}

export function desconectar() {
  cancelar.forEach(fn => fn());
  cancelar = [];
  uid = null;
}

// As escritas aparecem na tela na hora (via onSnapshot), mesmo offline;
// as promessas só terminam quando o servidor confirma.
export const salvarAbas = abas => setDoc(docUsuario(), { abas }, { merge: true });

export function salvarRegistro(id, dados) {
  const { id: _ignorado, ...limpo } = dados;
  return setDoc(id ? doc(colRegistros(), id) : doc(colRegistros()), limpo);
}

export const excluirRegistro = id => deleteDoc(doc(colRegistros(), id));

/** Remove a aba e todos os registros dela. */
export function excluirAba(abasRestantes, idsRegistros) {
  const ops = idsRegistros.map(id => b => b.delete(doc(colRegistros(), id)));
  ops.push(b => b.set(docUsuario(), { abas: abasRestantes }, { merge: true }));
  return emLotes(ops);
}

/** Substitui todos os dados do usuário (restaurar backup / apagar tudo). */
export async function substituirTudo(novo) {
  const ops = [];
  (await getDocs(colRegistros())).forEach(d => ops.push(b => b.delete(d.ref)));
  for (const { id, ...dados } of novo.registros) {
    ops.push(b => b.set(id ? doc(colRegistros(), String(id)) : doc(colRegistros()), dados));
  }
  ops.push(b => b.set(docUsuario(), { abas: novo.abas }, { merge: true }));
  await emLotes(ops);
}

export const dadosVazios = () => ({ abas: abasPadrao(), registros: [] });

// ---------- formato antigo (versão 1: categorias + coleções animais/gastos) ----------
function converterVersao1({ categorias = {}, animais = [], gastos = [] }) {
  const abas = [];
  const ids = { animais: {}, gastos: {} };
  const garantirAba = (tipo, nome) => {
    nome = String(nome || 'Sem categoria');
    if (!ids[tipo][nome]) {
      ids[tipo][nome] = novoId();
      abas.push({ id: ids[tipo][nome], nome, tipo });
    }
    return ids[tipo][nome];
  };
  (categorias.animais || []).forEach(c => garantirAba('animais', c));
  (categorias.gastos || []).forEach(c => garantirAba('gastos', c));
  const registros = [
    ...animais.map(r => ({
      aba: garantirAba('animais', r.categoria), data: r.data,
      tipo: r.tipo === 'saida' ? 'saida' : 'entrada',
      quantidade: Math.max(1, parseInt(r.quantidade, 10) || 1),
      valor: Number(r.valor) || 0, descricao: String(r.obs || ''),
    })),
    ...gastos.map(r => ({
      aba: garantirAba('gastos', r.categoria), data: r.data, tipo: 'gasto',
      valor: Number(r.valor) || 0, descricao: String(r.descricao || ''),
    })),
  ];
  return { abas, registros };
}

async function migrarVersao1(categorias) {
  const antigos = {};
  const refsAntigas = [];
  for (const nome of ['animais', 'gastos']) {
    const snap = await getDocs(collection(db, 'usuarios', uid, nome));
    antigos[nome] = snap.docs.map(d => d.data());
    snap.forEach(d => refsAntigas.push(d.ref));
  }
  const novo = converterVersao1({ categorias, ...antigos });
  const ops = novo.registros.map(r => b => b.set(doc(colRegistros()), r));
  refsAntigas.forEach(ref => ops.push(b => b.delete(ref)));
  ops.push(b => b.set(docUsuario(), { abas: novo.abas, categorias: deleteField() }, { merge: true }));
  await emLotes(ops);
}

// ---------- backup ----------
const dataValida = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** Valida e limpa um backup em JSON (aceita também backups do formato antigo). */
export function normalizarBackup(s) {
  if (!s || typeof s !== 'object') throw new Error('Backup inválido');
  if (!Array.isArray(s.abas)) {
    if (!s.categorias) throw new Error('Backup inválido');
    s = converterVersao1({
      categorias: s.categorias,
      animais: (s.animais || []).filter(r => r && dataValida(r.data)),
      gastos: (s.gastos || []).filter(r => r && dataValida(r.data)),
    });
  }
  const abas = s.abas
    .filter(a => a && a.id && a.nome)
    .map(a => ({ id: String(a.id), nome: String(a.nome), tipo: a.tipo === 'gastos' ? 'gastos' : 'animais' }));
  const tipoDaAba = Object.fromEntries(abas.map(a => [a.id, a.tipo]));
  const registros = (Array.isArray(s.registros) ? s.registros : [])
    .filter(r => r && tipoDaAba[r.aba] && dataValida(r.data))
    .map(r => {
      const base = { id: r.id, aba: String(r.aba), data: r.data, valor: Number(r.valor) || 0, descricao: String(r.descricao || '') };
      return tipoDaAba[r.aba] === 'animais'
        ? { ...base, tipo: r.tipo === 'saida' ? 'saida' : 'entrada', quantidade: Math.max(1, parseInt(r.quantidade, 10) || 1) }
        : { ...base, tipo: 'gasto' };
    });
  return { abas, registros };
}
