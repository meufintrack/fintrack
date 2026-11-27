// Manda os avisos do FinTrack que já chegaram na hora (roda sozinho no GitHub a cada 30 min).
// O próprio site calcula a lista (users/<uid>/meta/ftpush → perfis.<perfil>.lista) e guarda os aparelhos (subs).
// Aqui só conferimos o horário, mandamos e anotamos em "enviados" para não repetir.
// O log é público: nunca escrever nomes, valores ou textos dos avisos, só contagens.
import admin from 'firebase-admin';
import webpush from 'web-push';

const { FIREBASE_SA, VAPID_PUBLIC, VAPID_PRIVATE } = process.env;
if (!FIREBASE_SA || !VAPID_PUBLIC || !VAPID_PRIVATE) { console.log('Faltam os segredos do GitHub (FIREBASE_SA / VAPID_*).'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SA)) });
webpush.setVapidDetails('https://meufintrack.github.io/fintrack/', VAPID_PUBLIC, VAPID_PRIVATE);

const db = admin.firestore();
const del = admin.firestore.FieldValue.delete();
const agora = Date.now();
const JANELA = 3 * 3600e3;          // aviso atrasado até 3h ainda vale (o GitHub às vezes atrasa)
const GUARDA = 4 * 86400e3;          // "enviados" mais velhos que 4 dias são apagados

let contas = 0, mandados = 0, falhas = 0, removidos = 0;
const docs = (await db.collectionGroup('meta').get()).docs.filter(d => d.id === 'ftpush');
for (const doc of docs) {
  const d = doc.data() || {};
  const subs = Object.entries(d.subs || {});
  const enviados = d.enviados || {};
  const upd = {};
  for (const [id, t] of Object.entries(enviados)) if (t < agora - GUARDA) upd[`enviados.${id}`] = del;
  if (subs.length) {
    const devidos = [];
    for (const p of Object.values(d.perfis || {})) {
      for (const it of (p && p.lista) || []) {
        if (!it || !it.id || typeof it.quando !== 'number') continue;
        if (it.quando <= agora && it.quando > agora - JANELA && !enviados[it.id]) devidos.push({ ...it, url: p.pagina || './' });
      }
    }
    if (devidos.length) contas++;
    const mortos = new Set();
    for (const it of devidos) {
      const corpo = JSON.stringify({ titulo: it.titulo, corpo: it.corpo || '', id: it.id, url: it.url });
      for (const [k, s] of subs) {
        if (mortos.has(k)) continue;
        try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, corpo, { TTL: 6 * 3600, urgency: 'high' }); mandados++; }
        catch (e) {
          if (e.statusCode === 404 || e.statusCode === 410) { mortos.add(k); upd[`subs.${k}`] = del; removidos++; }
          else { falhas++; console.log('falha ao mandar, código', e.statusCode || '?'); }
        }
      }
      upd[`enviados.${it.id}`] = agora;
    }
  }
  if (Object.keys(upd).length) await doc.ref.update(upd);
}
console.log(`contas com aviso agora: ${contas} · avisos mandados: ${mandados} · falhas: ${falhas} · aparelhos removidos: ${removidos}`);
