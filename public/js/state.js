let quizzes = [];
let custom = [];
let saved = read('quizzo-saved', []);
let history = read('quizzo-history', []);
let page = 'home', category = 'Tất cả', search = '';
let game = null, timer = null, sound = false, draft = null;
let room = null, liveRoom = null, networkAddresses = [];
const all = () => [...quizzes, ...custom.filter(q => !q.deletedAt)];
const getQuiz = id => all().find(quiz => quiz.id === id);

function makeId() {
  // randomUUID is unavailable on plain HTTP LAN addresses on some phones.
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}
