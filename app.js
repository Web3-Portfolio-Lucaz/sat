import {
  SAT_TAXONOMY,
  ALL_DOMAINS,
  parsePageRanges,
  isAnswerCorrect,
  filterQuestions,
  normalizeQuestion,
  mergeImportedQuestions
} from './core.js';
import { getAllQuestions, saveQuestions, deleteQuestion, clearAllQuestions } from './db.js';
import {
  SUPABASE_SETUP_SQL,
  getSyncConfig,
  saveSyncConfig,
  isSyncConfigured,
  mergeCloudAndLocal,
  pushQuestionsToCloud,
  pullQuestionsFromCloud,
  deleteQuestionFromCloud
} from './sync.js';
import {
  loadPdfDocument,
  renderPdfPage,
  extractAnswerKeyFromPages,
  extractQuestionsBatch,
  aiSelfReviewQuestions,
  listAvailableModels,
  testGeminiConnection
} from './pdf-ai.js';

const STORAGE_KEY_API = 'sat_prep_gemini_key';
const STORAGE_KEY_MODEL = 'sat_prep_gemini_model';

const state = {
  questions: [],
  filters: {
    section: 'all',
    domain: 'all',
    type: 'all',
    status: 'all',
    deckId: 'all',
    search: ''
  },
  selectedPdfFile: null,
  selectedPdfDoc: null,
  importAbortController: null,
  editingId: null,
  practiceMode: 'instant', // 'instant' | 'study' | 'exam'
  practice: null // { mode, items, idx, answers, eliminated, flagged, checked, recorded, submitted, strikeMode, timerSec, timerHidden, timerHandle }
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMath(el) {
  if (!el || typeof window.renderMathInElement !== 'function') return;
  try {
    window.renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false },
        { left: '\\[', right: '\\]', display: true }
      ],
      throwOnError: false
    });
  } catch {
    // Ignore KaTeX edge errors
  }
}

let toastTimer = null;
function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function setSyncPill(text, show = true) {
  const pill = $('sync-pill');
  if (!pill) return;
  pill.textContent = text;
  pill.classList.toggle('hidden', !show);
}

async function persistAndSyncQuestions(list) {
  const now = Date.now();
  const stamped = list.map((q) => ({ ...q, updatedAt: now }));
  await saveQuestions(stamped);
  state.questions = await getAllQuestions();
  if (isSyncConfigured()) {
    setSyncPill('☁ Đang đồng bộ...');
    pushQuestionsToCloud(stamped)
      .then(() => setSyncPill('☁ Đã đồng bộ'))
      .catch(() => setSyncPill('☁ Lỗi sync'));
  }
}

async function syncWithCloud(silent = false) {
  if (!isSyncConfigured()) {
    setSyncPill('', false);
    return;
  }
  setSyncPill('☁ Đang đồng bộ...');
  try {
    const remoteRows = await pullQuestionsFromCloud();
    const { merged, toPush, pulledCount } = mergeCloudAndLocal(state.questions, remoteRows);
    if (pulledCount > 0) {
      await saveQuestions(merged);
      state.questions = await getAllQuestions();
      renderBank();
    }
    if (toPush.length > 0) {
      await pushQuestionsToCloud(toPush);
    }
    setSyncPill('☁ Đã đồng bộ');
    if (!silent) {
      showToast(`Đồng bộ Cloud xong: nhận ${pulledCount}, đẩy ${toPush.length} câu.`);
    }
    return { pulledCount, pushedCount: toPush.length };
  } catch (err) {
    setSyncPill('☁ Lỗi sync');
    if (!silent) showToast(`Lỗi đồng bộ: ${err.message}`);
    throw err;
  }
}

// --- Navigation ---
function switchView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'import') updateImportKeyWarning();
  if (name === 'bank') renderBank();
}

function getApiKey() {
  return (localStorage.getItem(STORAGE_KEY_API) || '').trim();
}
function getModel() {
  const saved = localStorage.getItem(STORAGE_KEY_MODEL);
  if (!saved || saved === 'gemini-2.0-flash') return 'gemini-flash-lite-latest';
  return saved;
}

function updateImportKeyWarning() {
  $('import-key-warning').classList.toggle('hidden', Boolean(getApiKey()));
}

// --- Real SAT Math Module 1 (12 Questions from User PDF) ---
function createMathModule1Questions() {
  const deckId = 'sat_math_module_1_pdf';
  const deckName = 'SAT Math Test — Module 1 (12 câu)';
  const rows = [
    {
      id: 'm1_q1', number: '1', page: 1, section: 'math', domain: 'Geometry and Trigonometry', subskill: 'Circles',
      type: 'mcq',
      stem: 'Which of the following equations represents a circle in the $xy$-plane that intersects the $y$-axis at exactly one point?',
      choices: {
        A: '$(x - 8)^2 + (y - 8)^2 = 16$',
        B: '$(x - 8)^2 + (y - 4)^2 = 16$',
        C: '$(x - 4)^2 + (y - 9)^2 = 16$',
        D: '$x^2 + (y - 9)^2 = 16$'
      },
      correctAnswer: 'C',
      explanation: 'Đường tròn tiếp xúc trục $Oy$ ($x=0$) tại đúng 1 điểm khi $|h| = r$. Bán kính $r = \\sqrt{16} = 4$; chỉ câu C có tâm $(4, 9)$ thỏa $|h| = 4 = r$.'
    },
    {
      id: 'm1_q2', number: '2', page: 1, section: 'math', domain: 'Geometry and Trigonometry', subskill: 'Circles & Tangent Lines',
      type: 'mcq',
      stem: 'A circle in the $xy$-plane has its center at $(-1, 1)$. Line $t$ is tangent to this circle at the point $(5, -4)$. Which of the following points also lies on line $t$?',
      choices: {
        A: '$\\left(0, \\frac{6}{5}\\right)$',
        B: '$(4, 7)$',
        C: '$(10, 2)$',
        D: '$(11, 1)$'
      },
      correctAnswer: 'C',
      explanation: 'Hệ số góc bán kính là $\\frac{-4 - 1}{5 - (-1)} = -\\frac{5}{6}$, nên tiếp tuyến $t$ có hệ số góc $\\frac{6}{5}$. Phương trình $t$: $y + 4 = \\frac{6}{5}(x - 5) \\Rightarrow y = \\frac{6}{5}x - 10$. Thay $x=10 \\Rightarrow y = 2$.'
    },
    {
      id: 'm1_q3', number: '3', page: 1, section: 'math', domain: 'Geometry and Trigonometry', subskill: 'Circles',
      type: 'mcq',
      stem: 'In the $xy$-plane, a circle with radius $5$ has center $(-8, 6)$. Which of the following is an equation of the circle?',
      choices: {
        A: '$(x - 8)^2 + (y + 6)^2 = 25$',
        B: '$(x + 8)^2 + (y - 6)^2 = 25$',
        C: '$(x - 8)^2 + (y + 6)^2 = 5$',
        D: '$(x + 8)^2 + (y - 6)^2 = 5$'
      },
      correctAnswer: 'B',
      explanation: 'Phương trình đường tròn tâm $(h, k) = (-8, 6)$, bán kính $r = 5$ là $(x - (-8))^2 + (y - 6)^2 = 5^2 \\Rightarrow (x + 8)^2 + (y - 6)^2 = 25$.'
    },
    {
      id: 'm1_q4', number: '4', page: 1, section: 'math', domain: 'Problem-Solving and Data Analysis', subskill: 'Percentages',
      type: 'mcq',
      stem: 'The positive number $a$ is $2,241\\%$ of the sum of the positive numbers $b$ and $c$, and $b$ is $83\\%$ of $c$. What percent of $b$ is $a$?',
      choices: { A: '$23.24\\%$', B: '$49.41\\%$', C: '$2,324\\%$', D: '$4,941\\%$' },
      correctAnswer: 'D',
      explanation: 'Ta có $b = 0.83c \\Rightarrow c = \\frac{b}{0.83}$. Suy ra $a = 22.41\\left(b + \\frac{b}{0.83}\\right) = \\frac{22.41}{0.83} \\cdot 1.83b = 27 \\cdot 1.83b = 49.41b = 4,941\\%$ của $b$.'
    },
    {
      id: 'm1_q5', number: '5', page: 1, section: 'math', domain: 'Problem-Solving and Data Analysis', subskill: 'Percentages',
      type: 'spr',
      stem: 'The number $a$ is $70\\%$ less than the positive number $b$. The number $c$ is $80\\%$ greater than $a$. The number $c$ is how many times $b$?',
      choices: null,
      correctAnswer: '0.54 or 27/50',
      explanation: '$a = (1 - 0.70)b = 0.30b$ và $c = (1 + 0.80)a = 1.80 \\cdot 0.30b = 0.54b$. Vậy $c$ bằng $0.54$ (hoặc $27/50$) lần $b$.'
    },
    {
      id: 'm1_q6', number: '6', page: 1, section: 'math', domain: 'Problem-Solving and Data Analysis', subskill: 'Percentages',
      type: 'spr',
      stem: 'The weight of sample A is $468\\%$ of the weight of sample B, and the weight of sample A is $0.780\\%$ of the weight of sample C. If the weight of sample C is $p\\%$ of the weight of sample B, what is the value of $p$?',
      choices: null,
      correctAnswer: '60000',
      explanation: '$A = 4.68B = 0.0078C \\Rightarrow C = \\frac{4.68}{0.0078}B = 600B = 60,000\\%$ của $B$. Vậy $p = 60000$.'
    },
    {
      id: 'm1_q7', number: '7', page: 2, section: 'math', domain: 'Advanced Math', subskill: 'Isolating Quantities',
      type: 'mcq',
      passage: '$$\\frac{20}{p} = \\frac{20}{q} - \\frac{20}{r} - \\frac{20}{s}$$',
      stem: 'The given equation relates the positive variables $p$, $q$, $r$, and $s$. Which of the following is equivalent to $q$?',
      choices: {
        A: '$p + r + s$',
        B: '$20(p + r + s)$',
        C: '$\\frac{prs}{pr + ps + rs}$',
        D: '$\\frac{prs}{20p + 20r + 20s}$'
      },
      correctAnswer: 'C',
      explanation: 'Chia cả hai vế cho $20$: $\\frac{1}{q} = \\frac{1}{p} + \\frac{1}{r} + \\frac{1}{s} = \\frac{rs + ps + pr}{prs} \\Rightarrow q = \\frac{prs}{pr + ps + rs}$.'
    },
    {
      id: 'm1_q8', number: '8', page: 2, section: 'math', domain: 'Advanced Math', subskill: 'Polynomial Equations',
      type: 'spr',
      passage: '$$\\frac{1}{7}(x - k)(16 - x^2) = 0$$',
      stem: 'In the given equation, $k$ is a positive constant. The sum of the solutions to the equation is $59$. What is the value of $k$?',
      choices: null,
      correctAnswer: '59',
      explanation: 'Phương trình có các nghiệm $x = k$, $x = 4$, $x = -4$. Tổng các nghiệm là $k + 4 + (-4) = k = 59$.'
    },
    {
      id: 'm1_q9', number: '9', page: 2, section: 'math', domain: 'Geometry and Trigonometry', subskill: '3D Solids (Cone)',
      type: 'mcq',
      stem: 'A right circular cone has a volume of $71,148\\pi$ cubic centimeters and the area of its base is $5,929\\pi$ square centimeters. What is the slant height, in centimeters, of this cone?',
      choices: { A: '$12$', B: '$36$', C: '$77$', D: '$85$' },
      correctAnswer: 'D',
      explanation: 'Bán kính đáy $r = \\sqrt{5929} = 77$. Chiều cao $h = \\frac{3V}{B} = \\frac{3 \\cdot 71148}{5929} = 36$. Đường sinh $l = \\sqrt{r^2 + h^2} = \\sqrt{77^2 + 36^2} = \\sqrt{7225} = 85$.'
    },
    {
      id: 'm1_q10', number: '10', page: 2, section: 'math', domain: 'Problem-Solving and Data Analysis', subskill: 'Unit Conversion',
      type: 'mcq',
      stem: 'A certain town has an area of $4.36$ square miles. What is the area, in square yards, of this town? ($1\\text{ mile} = 1,760\\text{ yards}$)',
      choices: { A: '$404$', B: '$7,674$', C: '$710,459$', D: '$13,505,536$' },
      correctAnswer: 'D',
      explanation: 'Đổi diện tích: $4.36 \\times 1760^2 = 4.36 \\times 3,097,600 = 13,505,536$ square yards.'
    },
    {
      id: 'm1_q11', number: '11', page: 2, section: 'math', domain: 'Problem-Solving and Data Analysis', subskill: 'Ratios & Area Scaling',
      type: 'spr',
      stem: 'For an electric field passing through a flat surface perpendicular to it, the electric flux of the electric field through the surface is the product of the electric field’s strength and the area of the surface. A certain flat surface consists of two adjacent squares, where the side length, in meters, of the larger square is $3$ times the side length, in meters, of the smaller square. An electric field with strength $29.00$ volts per meter passes uniformly through this surface, which is perpendicular to the electric field. If the total electric flux of the electric field through this surface is $4,640\\text{ volts}\\cdot\\text{meters}$, what is the electric flux, in $\\text{volts}\\cdot\\text{meters}$, of the electric field through the larger square?',
      choices: null,
      correctAnswer: '4176',
      explanation: 'Cạnh hình vuông lớn gấp $3$ lần hình vuông nhỏ nên diện tích gấp $3^2 = 9$ lần (chiếm $\\frac{9}{10}$ tổng diện tích). Vì điện trường đều, thông lượng qua hình vuông lớn là $\\frac{9}{10} \\times 4,640 = 4,176$.'
    },
    {
      id: 'm1_q12', number: '12', page: 2, section: 'math', domain: 'Problem-Solving and Data Analysis', subskill: 'Unit Conversion',
      type: 'mcq',
      stem: 'A rectangle has an area of $3,168$ square inches. What is the area, in square feet, of this rectangle? ($1\\text{ foot} = 12\\text{ inches}$)',
      choices: { A: '$22$', B: '$56.3$', C: '$264$', D: '$675.4$' },
      correctAnswer: 'A',
      explanation: 'Đổi diện tích: $\\frac{3,168}{12^2} = \\frac{3,168}{144} = 22$ square feet.'
    }
  ];
  return rows.map((r) => normalizeQuestion(r, { deckId, deckName }));
}

// --- Demo Sample Questions ---
function createDemoQuestions() {
  const deckId = 'demo_sat_sample';
  const deckName = 'Mẫu Digital SAT (Demo)';
  return [
    normalizeQuestion({
      id: 'demo_v1',
      number: '1',
      section: 'verbal',
      domain: 'Craft and Structure',
      subskill: 'Words in Context',
      type: 'mcq',
      passage: 'During the 1960s, ecologist Rachel Carson documented the unintended consequences of synthetic pesticides. Her findings were initially met with fierce skepticism from chemical manufacturers, yet her meticulous evidence eventually proved so ______ that it prompted sweeping environmental legislation.',
      stem: 'Which choice completes the text with the most logical and precise word or phrase?',
      choices: { A: 'compelling', B: 'ambiguous', C: 'ephemeral', D: 'redundant' },
      correctAnswer: 'A',
      explanation: '"Compelling" (thuyết phục mạnh mẽ) khớp với ngữ cảnh: bằng chứng tỉ mỉ khiến Quốc hội phải ban hành luật môi trường dù ban đầu bị nghi ngờ.'
    }, { deckId, deckName }),
    normalizeQuestion({
      id: 'demo_v2',
      number: '2',
      section: 'verbal',
      domain: 'Standard English Conventions',
      subskill: 'Boundaries',
      type: 'mcq',
      passage: 'Botanist Dr. Linh Tran spent four years cataloguing highland orchids in Da Lat. Her monograph includes detailed ink illustrations of 42 ______ each specimen is annotated with its elevation range and blooming season.',
      stem: 'Which choice completes the text so that it conforms to the conventions of Standard English?',
      choices: { A: 'species,', B: 'species;', C: 'species', D: 'species and' },
      correctAnswer: 'B',
      explanation: 'Hai mệnh đề độc lập ("Her monograph includes..." và "each specimen is annotated...") phải được nối bằng dấu chấm phẩy (;).'
    }, { deckId, deckName }),
    normalizeQuestion({
      id: 'demo_m1',
      number: '1',
      section: 'math',
      domain: 'Algebra',
      subskill: 'Linear Equations',
      type: 'mcq',
      passage: '',
      stem: 'If $3x - 7 = 2x + 5$, what is the value of $4x - 10$?',
      choices: { A: '$12$', B: '$38$', C: '$48$', D: '$58$' },
      correctAnswer: 'B',
      explanation: 'Giải $3x - 7 = 2x + 5 \\Rightarrow x = 12$. Thay vào biểu thức: $4(12) - 10 = 38$.'
    }, { deckId, deckName }),
    normalizeQuestion({
      id: 'demo_m2',
      number: '2',
      section: 'math',
      domain: 'Advanced Math',
      subskill: 'Quadratic Equations',
      type: 'spr',
      passage: 'The function $f$ is defined by $f(x) = 2x^2 - 5x + 2$.',
      stem: 'What is the smallest positive value of $x$ for which $f(x) = 0$?',
      choices: null,
      correctAnswer: '1/2 or 0.5',
      explanation: 'Phân tích $2x^2 - 5x + 2 = (2x - 1)(x - 2) = 0 \\Rightarrow x = \\frac{1}{2}$ hoặc $x = 2$. Giá trị dương nhỏ nhất là $1/2$ (hoặc $0.5$).'
    }, { deckId, deckName })
  ];
}

// --- Bank View ---
function populateDomainSelect(selectEl, section, includeAll = true) {
  const prev = selectEl.value;
  const domains = section === 'verbal'
    ? SAT_TAXONOMY.verbal
    : section === 'math'
      ? SAT_TAXONOMY.math
      : ALL_DOMAINS;
  selectEl.innerHTML = (includeAll ? '<option value="all">Tất cả chuyên mục</option>' : '') +
    domains.map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.label)}</option>`).join('');
  if ([...selectEl.options].some((o) => o.value === prev)) {
    selectEl.value = prev;
  } else if (includeAll) {
    selectEl.value = 'all';
  }
}

function renderBank() {
  const all = state.questions;
  const verbalCount = all.filter((q) => q.section === 'verbal').length;
  const mathCount = all.filter((q) => q.section === 'math').length;
  const reviewCount = all.filter((q) => q.reviewStatus === 'needs_review').length;
  const wrongCount = all.filter((q) => q.stats?.lastResult === 'wrong').length;

  $('bank-stats').innerHTML = `
    <div class="stat-box"><div class="stat-num">${all.length}</div><div class="stat-label">Tổng câu hỏi</div></div>
    <div class="stat-box"><div class="stat-num">${verbalCount}</div><div class="stat-label">Verbal (R&amp;W)</div></div>
    <div class="stat-box"><div class="stat-num">${mathCount}</div><div class="stat-label">Math</div></div>
    <div class="stat-box"><div class="stat-num">${reviewCount}</div><div class="stat-label">Cần kiểm tra</div></div>
    <div class="stat-box"><div class="stat-num">${wrongCount}</div><div class="stat-label">Đã làm sai</div></div>
  `;

  // Populate deck filter
  const decks = new Map();
  for (const q of all) decks.set(q.deckId, q.deckName || q.deckId);
  const deckSelect = $('filter-deck');
  const prevDeck = deckSelect.value;
  deckSelect.innerHTML = '<option value="all">Tất cả bộ đề</option>' +
    Array.from(decks.entries()).map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join('');
  if ([...deckSelect.options].some((o) => o.value === prevDeck)) deckSelect.value = prevDeck;

  const filtered = filterQuestions(all, state.filters);
  const startBtn = $('btn-start-practice');
  startBtn.textContent = `Bắt đầu làm bài (${filtered.length} câu)`;
  startBtn.disabled = filtered.length === 0;
  $('btn-practice-wrong').disabled = wrongCount === 0;
  $('btn-practice-wrong').textContent = `Ôn câu làm sai (${wrongCount})`;

  const listEl = $('bank-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="card empty-state">
        <h3>Chưa có câu hỏi nào khớp bộ lọc</h3>
        <p class="muted">Hãy vào tab <strong>Nhập PDF</strong> để tách đề SAT bằng Gemini AI, hoặc bấm <strong>+ Nạp 4 câu mẫu SAT</strong> để thử giao diện Bluebook ngay.</p>
      </div>`;
    return;
  }

  listEl.innerHTML = filtered.map((q) => {
    const secTag = q.section === 'math'
      ? '<span class="tag tag-math">Math</span>'
      : '<span class="tag tag-verbal">Verbal</span>';
    const statusTag = q.reviewStatus === 'needs_review'
      ? '<span class="tag tag-warn">⚠ Cần kiểm tra</span>'
      : '<span class="tag tag-ok">✓ Đã duyệt</span>';
    const wrongTag = q.stats?.lastResult === 'wrong'
      ? '<span class="tag tag-wrong">Làm sai</span>'
      : '';
    const notesHtml = q.reviewNotes?.length
      ? `<div class="q-item-meta" style="color:var(--amber);margin-top:4px;">Ghi chú AI: ${escapeHtml(q.reviewNotes.join(' • '))}</div>`
      : '';
    return `
      <article class="q-item" data-id="${escapeHtml(q.id)}">
        <div class="q-item-head">
          <div class="q-tags">
            ${secTag}
            <span class="tag tag-domain">${escapeHtml(q.domain)}</span>
            <span class="tag tag-type">${q.type === 'spr' ? 'Điền ô (SPR)' : 'Trắc nghiệm'}</span>
            ${statusTag}
            ${wrongTag}
            ${q.figureDataUrl ? '<span class="tag tag-type">🖼 Có hình</span>' : ''}
          </div>
          <div>
            <button class="btn-mini btn-edit-q" data-id="${escapeHtml(q.id)}">Sửa / Duyệt</button>
            <button class="btn-mini btn-del-q" data-id="${escapeHtml(q.id)}">Xóa</button>
          </div>
        </div>
        <div class="q-item-stem">${escapeHtml(q.stem || q.passage)}</div>
        <div class="q-item-meta">
          Bộ đề: <strong>${escapeHtml(q.deckName)}</strong>
          ${q.number ? ` · Câu #${escapeHtml(q.number)}` : ''}
          ${q.page ? ` · Trang ${q.page}` : ''}
          · Đáp án: <strong>${escapeHtml(q.correctAnswer || '—')}</strong>
        </div>
        ${notesHtml}
      </article>
    `;
  }).join('');

  renderMath(listEl);
}

// --- Import PDF Pipeline ---
function appendImportLog(msg) {
  const log = $('import-log');
  log.textContent += `[${new Date().toLocaleTimeString()}] ${msg}\n`;
  log.scrollTop = log.scrollHeight;
}

function setImportProgress(pct, text) {
  $('import-progress-fill').style.width = `${Math.min(100, Math.max(0, pct))}%`;
  $('import-percent-text').textContent = `${Math.round(pct)}%`;
  $('import-status-text').textContent = text;
}

async function handlePdfSelected(file) {
  if (!file) return;
  state.selectedPdfFile = file;
  $('pdf-file-label').textContent = file.name;
  $('pdf-file-meta').textContent = 'Đang đọc số trang PDF...';
  $('import-deck-name').value = file.name.replace(/\.pdf$/i, '');

  try {
    const doc = await loadPdfDocument(file);
    state.selectedPdfDoc = doc;
    $('pdf-file-meta').textContent = `${doc.numPages} trang · ${(file.size / (1024 * 1024)).toFixed(2)} MB`;
    $('btn-run-import').disabled = false;
  } catch (err) {
    state.selectedPdfDoc = null;
    $('pdf-file-meta').textContent = `Không đọc được PDF: ${err.message}`;
    $('btn-run-import').disabled = true;
  }
}

async function runImportPipeline() {
  const apiKey = getApiKey();
  if (!apiKey) {
    showToast('Vui lòng nhập Gemini API Key trong tab Cài đặt trước.');
    switchView('settings');
    return;
  }
  if (!state.selectedPdfDoc) return;

  const pdf = state.selectedPdfDoc;
  const model = getModel();
  const deckName = $('import-deck-name').value.trim() || state.selectedPdfFile.name.replace(/\.pdf$/i, '');
  const deckId = `deck_${Date.now()}`;
  const answerPagesNums = parsePageRanges($('import-answer-pages').value, pdf.numPages);
  const hasAnswerInput = $('import-answer-pages').value.trim().length > 0;
  const answerSet = new Set(hasAnswerInput ? answerPagesNums : []);

  let questionPagesNums = parsePageRanges($('import-question-pages').value, pdf.numPages);
  if (hasAnswerInput) {
    questionPagesNums = questionPagesNums.filter((p) => !answerSet.has(p));
  }
  if (!questionPagesNums.length) {
    showToast('Khoảng trang câu hỏi không hợp lệ.');
    return;
  }

  state.importAbortController = new AbortController();
  const signal = state.importAbortController.signal;
  $('import-progress-box').classList.remove('hidden');
  $('import-log').textContent = '';
  $('btn-run-import').disabled = true;
  $('btn-cancel-import').classList.remove('hidden');

  try {
    // 1. Answer key pages
    let answerKey = { entries: [] };
    if (hasAnswerInput && answerPagesNums.length > 0) {
      setImportProgress(5, `Đang đọc bảng Answer Key (${answerPagesNums.length} trang)...`);
      appendImportLog(`Render Answer Key trang: ${answerPagesNums.join(', ')}`);
      const renderedAns = [];
      for (const p of answerPagesNums) {
        if (signal.aborted) throw new Error('Người dùng đã hủy.');
        renderedAns.push(await renderPdfPage(pdf, p, 1.5));
      }
      answerKey = await extractAnswerKeyFromPages({ apiKey, model, renderedPages: renderedAns, signal });
      appendImportLog(`Đã đọc ${answerKey.entries?.length || 0} đáp án từ Answer Key.`);
    }

    // 2. Question pages in batches of 2
    const BATCH = 2;
    const extracted = [];
    const totalBatches = Math.ceil(questionPagesNums.length / BATCH);

    for (let b = 0; b < totalBatches; b++) {
      if (signal.aborted) throw new Error('Người dùng đã hủy.');
      const pageSlice = questionPagesNums.slice(b * BATCH, (b + 1) * BATCH);
      const pct = 10 + (b / totalBatches) * 65;
      setImportProgress(pct, `Đang tách & phân loại trang ${pageSlice.join(', ')}...`);
      appendImportLog(`Render trang ${pageSlice.join(', ')} & gửi Gemini Vision (${model})...`);

      const rendered = [];
      for (const p of pageSlice) {
        rendered.push(await renderPdfPage(pdf, p, 1.6));
      }

      const batchQuestions = await extractQuestionsBatch({
        apiKey,
        model,
        renderedPages: rendered,
        answerKey,
        deckId,
        deckName,
        signal
      });
      extracted.push(...batchQuestions);
      appendImportLog(`→ Tách được ${batchQuestions.length} câu (tổng: ${extracted.length}).`);
    }

    if (extracted.length === 0) {
      setImportProgress(100, 'Không tìm thấy câu hỏi nào trong các trang đã chọn.');
      appendImportLog('Hoàn tất nhưng không có câu hỏi nào được trích xuất.');
      return;
    }

    // 3. AI Self-Review
    let finalQuestions = extracted;
    if ($('import-enable-review').checked && !signal.aborted) {
      setImportProgress(80, 'AI đang tự kiểm duyệt độ chính xác & viết giải thích...');
      finalQuestions = await aiSelfReviewQuestions({
        apiKey,
        model,
        questions: extracted,
        signal,
        onProgress: (msg) => {
          setImportProgress(88, msg);
          appendImportLog(msg);
        }
      });
    }

    // 4. Save to IndexedDB + Cloud Sync
    await persistAndSyncQuestions(finalQuestions);

    const flagged = finalQuestions.filter((q) => q.reviewStatus === 'needs_review').length;
    setImportProgress(100, `Hoàn tất! Đã lưu ${finalQuestions.length} câu (${flagged} câu cần kiểm tra).`);
    appendImportLog(`XONG: ${finalQuestions.length} câu đã được thêm vào Ngân hàng.`);
    showToast(`Đã tách xong ${finalQuestions.length} câu hỏi SAT!`);
    renderBank();
  } catch (err) {
    appendImportLog(`LỖI: ${err.message}`);
    setImportProgress(0, `Dừng do lỗi: ${err.message}`);
    showToast(err.message);
  } finally {
    $('btn-run-import').disabled = false;
    $('btn-cancel-import').classList.add('hidden');
  }
}

// --- Bluebook Practice Engine ---
function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startPracticeSession(items) {
  if (!items.length) return;
  stopPracticeTimer();

  const shouldShuffle = $('opt-shuffle')?.checked;
  const ordered = shouldShuffle ? shuffleArray(items) : items;

  state.practice = {
    mode: state.practiceMode || 'instant',
    items: ordered.map((q) => ({ ...q })),
    idx: 0,
    answers: {},
    eliminated: {}, // { [qId]: Set(['A', ...]) }
    flagged: new Set(),
    checked: new Set(),
    recorded: new Set(),
    submitted: false,
    strikeMode: false,
    timerSec: 0,
    timerHidden: false,
    timerHandle: null
  };

  $('bb-mode-select').value = state.practice.mode;

  state.practice.timerHandle = setInterval(() => {
    if (!state.practice || state.practice.submitted) return;
    state.practice.timerSec++;
    updateTimerDisplay();
  }, 1000);

  $('practice-empty').classList.add('hidden');
  $('practice-results').classList.add('hidden');
  $('practice-shell').classList.remove('hidden');
  switchView('practice');
  renderPracticeQuestion();
}

function stopPracticeTimer() {
  if (state.practice?.timerHandle) {
    clearInterval(state.practice.timerHandle);
    state.practice.timerHandle = null;
  }
}

function updateTimerDisplay() {
  const p = state.practice;
  if (!p) return;
  const mins = String(Math.floor(p.timerSec / 60)).padStart(2, '0');
  const secs = String(p.timerSec % 60).padStart(2, '0');
  $('bb-timer').textContent = p.timerHidden ? '••:••' : `${mins}:${secs}`;
}

function renderPracticeQuestion() {
  const p = state.practice;
  if (!p) return;
  const q = p.items[p.idx];
  const userAns = p.answers[q.id] || '';
  const isRevealed = p.submitted || p.checked.has(q.id);
  const elimSet = p.eliminated[q.id] || new Set();

  $('bb-section-title').textContent = q.section === 'math' ? 'Math' : 'Reading and Writing';
  $('bb-domain-chip').textContent = q.subskill ? `${q.domain} · ${q.subskill}` : q.domain;
  $('bb-q-num').textContent = String(p.idx + 1);
  $('bb-deck-label').textContent = `${q.deckName}${q.number ? ` · Câu #${q.number}` : ''}`;
  $('bb-nav-pos').textContent = `${p.idx + 1} / ${p.items.length}`;
  updateTimerDisplay();

  // Flag & Strike & Review badge
  const flagBtn = $('bb-flag-btn');
  flagBtn.classList.toggle('active', p.flagged.has(q.id));
  flagBtn.textContent = p.flagged.has(q.id) ? '⚑ Đã đánh dấu' : '⚑ Đánh dấu';

  const strikeBtn = $('bb-strike-toggle');
  strikeBtn.classList.toggle('hidden', q.type !== 'mcq');
  strikeBtn.classList.toggle('strike-active', p.strikeMode);

  $('bb-review-badge').classList.toggle('hidden', q.reviewStatus !== 'needs_review');

  // Split pane vs single col
  const hasLeft = Boolean(q.passage || q.figureDataUrl);
  $('bb-left-pane').classList.toggle('hidden', !hasLeft);
  $('bb-body').classList.toggle('single-col', !hasLeft);

  if (q.figureDataUrl) {
    $('bb-figure-wrap').classList.remove('hidden');
    $('bb-figure-img').src = q.figureDataUrl;
  } else {
    $('bb-figure-wrap').classList.add('hidden');
  }
  $('bb-passage').innerHTML = escapeHtml(q.passage);
  $('bb-stem').innerHTML = escapeHtml(q.stem);

  // Choices vs SPR
  const choicesEl = $('bb-choices');
  const sprWrap = $('bb-spr-wrap');

  if (q.type === 'mcq') {
    choicesEl.classList.remove('hidden');
    sprWrap.classList.add('hidden');
    choicesEl.innerHTML = ['A', 'B', 'C', 'D'].map((letter) => {
      const text = q.choices?.[letter] || '';
      const classes = ['choice-card'];
      if (userAns === letter) classes.push('selected');
      if (elimSet.has(letter)) classes.push('eliminated');
      if (isRevealed) {
        if (letter === q.correctAnswer) classes.push('correct');
        else if (userAns === letter && userAns !== q.correctAnswer) classes.push('wrong');
      }
      const elimBtn = p.strikeMode
        ? `<button class="choice-elim-btn ${elimSet.has(letter) ? 'active' : ''}" data-elim="${letter}" title="Gạch bỏ ${letter}">${letter}</button>`
        : '';
      const locked = p.submitted || (p.mode === 'instant' && isRevealed);
      return `
        <div class="choice-row">
          <button class="${classes.join(' ')}" data-choice="${letter}" ${locked ? 'disabled' : ''}>
            <span class="choice-letter">${letter}</span>
            <span class="choice-text">${escapeHtml(text)}</span>
          </button>
          ${elimBtn}
        </div>`;
    }).join('');
  } else {
    choicesEl.classList.add('hidden');
    sprWrap.classList.remove('hidden');
    const input = $('bb-spr-input');
    input.value = userAns;
    input.disabled = p.submitted || (p.mode === 'instant' && isRevealed);
    $('bb-spr-preview').textContent = userAns || '—';
  }

  // Check button visibility:
  // - exam mode: hidden
  // - instant mode: only shown for SPR (MCQ checks immediately on click!)
  // - study mode: shown for both MCQ and SPR until checked
  const showCheckBtn = !p.submitted && !isRevealed && (
    p.mode === 'study' || (p.mode === 'instant' && q.type === 'spr')
  );
  $('bb-check-row').classList.toggle('hidden', !showCheckBtn);
  $('bb-check-one-btn').textContent = p.mode === 'instant' ? 'Kiểm tra ngay (Enter)' : 'Kiểm tra câu này';

  // Feedback box
  const fb = $('bb-feedback');
  if (isRevealed) {
    const ok = isAnswerCorrect(q, userAns);
    const hasNext = p.idx < p.items.length - 1;
    const quickNextHtml = !p.submitted && p.mode === 'instant'
      ? `<div class="bb-quick-next"><button class="btn btn-primary btn-sm" id="bb-quick-next-btn">${hasNext ? 'Câu tiếp theo →' : 'Xem kết quả →'}</button></div>`
      : '';
    fb.className = `bb-feedback ${ok ? 'ok' : 'bad'}`;
    fb.innerHTML = `
      <strong>${ok ? '✓ Chính xác!' : '✗ Chưa đúng.'}</strong>
      Đáp án đúng: <strong>${escapeHtml(q.correctAnswer || '—')}</strong>
      ${q.explanation ? `<div style="margin-top:6px;">${escapeHtml(q.explanation)}</div>` : ''}
      ${q.reviewNotes?.length ? `<div style="margin-top:6px;font-size:0.84rem;opacity:0.85;">Lưu ý kiểm duyệt: ${escapeHtml(q.reviewNotes.join(' • '))}</div>` : ''}
      ${quickNextHtml}
    `;
  } else {
    fb.className = 'bb-feedback hidden';
  }

  // Prev / Next buttons
  $('bb-prev-btn').disabled = p.idx === 0;
  $('bb-next-btn').textContent = p.idx === p.items.length - 1
    ? (p.submitted ? 'Xem tổng kết' : 'Nộp bài')
    : 'Tiếp theo';
  $('bb-submit-btn').textContent = p.submitted ? 'Xem tổng kết' : 'Nộp bài';

  renderMath($('bb-body'));
  renderNavPopover();
}

function renderNavPopover() {
  const p = state.practice;
  if (!p) return;
  $('bb-nav-grid').innerHTML = p.items.map((q, i) => {
    const cls = ['nav-cell'];
    if (i === p.idx) cls.push('current');
    if (p.answers[q.id]) cls.push('answered');
    if (p.flagged.has(q.id)) cls.push('flagged');
    return `<button class="${cls.join(' ')}" data-jump="${i}">${i + 1}</button>`;
  }).join('');
}

async function recordQuestionAttempt(q, userAns) {
  const original = state.questions.find((item) => item.id === q.id);
  if (!original) return;
  const ok = isAnswerCorrect(q, userAns);
  original.stats = original.stats || { attempts: 0, wrongCount: 0, lastResult: null };
  original.stats.attempts += 1;
  if (!ok) original.stats.wrongCount += 1;
  original.stats.lastResult = ok ? 'correct' : 'wrong';
  await persistAndSyncQuestions([original]);
}

async function submitPracticeSession() {
  const p = state.practice;
  if (!p) return;

  if (!p.submitted) {
    p.submitted = true;
    stopPracticeTimer();

    // Update per-question stats for questions not already recorded during instant check
    const updatedToSave = [];
    for (const q of p.items) {
      if (p.recorded.has(q.id)) continue;
      p.recorded.add(q.id);
      const ok = isAnswerCorrect(q, p.answers[q.id]);
      const original = state.questions.find((item) => item.id === q.id);
      if (original) {
        original.stats = original.stats || { attempts: 0, wrongCount: 0, lastResult: null };
        original.stats.attempts += 1;
        if (!ok) original.stats.wrongCount += 1;
        original.stats.lastResult = ok ? 'correct' : 'wrong';
        updatedToSave.push(original);
      }
    }
    if (updatedToSave.length) {
      await persistAndSyncQuestions(updatedToSave);
    }
  }

  // Render results
  let correctCount = 0;
  const byDomain = new Map();
  const wrongItems = [];

  for (const q of p.items) {
    const ok = isAnswerCorrect(q, p.answers[q.id]);
    if (ok) correctCount++;
    else wrongItems.push(q);
    const key = `${q.section === 'math' ? 'Math' : 'Verbal'} · ${q.domain}`;
    const entry = byDomain.get(key) || { ok: 0, total: 0 };
    entry.total++;
    if (ok) entry.ok++;
    byDomain.set(key, entry);
  }

  const pct = Math.round((correctCount / p.items.length) * 100);
  const mins = Math.floor(p.timerSec / 60);
  const secs = p.timerSec % 60;

  $('results-summary').innerHTML = `
    <div class="stat-box"><div class="stat-num">${correctCount} / ${p.items.length}</div><div class="stat-label">Số câu đúng</div></div>
    <div class="stat-box"><div class="stat-num">${pct}%</div><div class="stat-label">Độ chính xác</div></div>
    <div class="stat-box"><div class="stat-num">${wrongItems.length}</div><div class="stat-label">Câu làm sai</div></div>
    <div class="stat-box"><div class="stat-num">${mins}p ${secs}s</div><div class="stat-label">Thời gian làm</div></div>
  `;

  $('results-domains').innerHTML = Array.from(byDomain.entries())
    .map(([label, d]) => `
      <div class="domain-bar-row">
        <span>${escapeHtml(label)}</span>
        <strong>${d.ok}/${d.total} (${Math.round((d.ok / d.total) * 100)}%)</strong>
      </div>`)
    .join('');

  $('btn-retry-wrong').disabled = wrongItems.length === 0;
  $('practice-shell').classList.add('hidden');
  $('practice-results').classList.remove('hidden');
}

// --- Quick Edit Modal ---
function openEditModal(id) {
  const q = state.questions.find((x) => x.id === id);
  if (!q) return;
  state.editingId = id;

  const notesEl = $('edit-review-notes');
  if (q.reviewNotes?.length) {
    notesEl.textContent = `Ghi chú kiểm duyệt: ${q.reviewNotes.join(' • ')}`;
    notesEl.classList.remove('hidden');
  } else {
    notesEl.classList.add('hidden');
  }

  $('edit-section').value = q.section;
  populateDomainSelect($('edit-domain'), q.section, false);
  $('edit-domain').value = q.domain;
  $('edit-type').value = q.type;
  $('edit-correct').value = q.correctAnswer || '';
  $('edit-passage').value = q.passage || '';
  $('edit-stem').value = q.stem || '';
  $('edit-explanation').value = q.explanation || '';

  const isMcq = q.type === 'mcq';
  $('edit-choices-wrap').classList.toggle('hidden', !isMcq);
  for (const k of ['A', 'B', 'C', 'D']) {
    $(`edit-choice-${k}`).value = q.choices?.[k] || '';
  }

  $('edit-modal').classList.remove('hidden');
}

function closeEditModal() {
  state.editingId = null;
  $('edit-modal').classList.add('hidden');
}

async function saveEditModal() {
  const q = state.questions.find((x) => x.id === state.editingId);
  if (!q) return;
  const type = $('edit-type').value;
  const updated = normalizeQuestion({
    ...q,
    section: $('edit-section').value,
    domain: $('edit-domain').value,
    type,
    correctAnswer: $('edit-correct').value,
    passage: $('edit-passage').value,
    stem: $('edit-stem').value,
    explanation: $('edit-explanation').value,
    choices: type === 'mcq'
      ? {
          A: $('edit-choice-A').value,
          B: $('edit-choice-B').value,
          C: $('edit-choice-C').value,
          D: $('edit-choice-D').value
        }
      : null,
    reviewStatus: 'verified',
    reviewNotes: []
  }, { deckId: q.deckId, deckName: q.deckName, page: q.page });

  await persistAndSyncQuestions([updated]);
  // Sync live practice item if edited during practice
  if (state.practice) {
    const pIdx = state.practice.items.findIndex((item) => item.id === updated.id);
    if (pIdx !== -1) {
      state.practice.items[pIdx] = { ...updated };
      renderPracticeQuestion();
    }
  }
  closeEditModal();
  renderBank();
  showToast('Đã lưu và duyệt câu hỏi!');
}

// --- Settings & JSON Sync ---
function initSettings() {
  $('setting-api-key').value = getApiKey();
  const modelSelect = $('setting-model');
  const currentModel = getModel();
  if (![...modelSelect.options].some((o) => o.value === currentModel)) {
    const opt = document.createElement('option');
    opt.value = currentModel;
    opt.textContent = currentModel;
    modelSelect.prepend(opt);
  }
  modelSelect.value = currentModel;

  const setSettingsMsg = (text, isError = false) => {
    const msg = $('settings-saved-msg');
    msg.textContent = text;
    msg.style.color = isError ? 'var(--red)' : 'var(--green)';
    msg.classList.remove('hidden');
  };

  $('btn-save-settings').addEventListener('click', () => {
    localStorage.setItem(STORAGE_KEY_API, $('setting-api-key').value.trim());
    localStorage.setItem(STORAGE_KEY_MODEL, $('setting-model').value);
    setSettingsMsg('Đã lưu cài đặt!');
    updateImportKeyWarning();
    showToast('Đã lưu cài đặt Gemini API.');
  });

  $('btn-test-api').addEventListener('click', async () => {
    const apiKey = $('setting-api-key').value.trim();
    if (!apiKey) {
      setSettingsMsg('Vui lòng dán Gemini API Key trước.', true);
      return;
    }
    const btn = $('btn-test-api');
    btn.disabled = true;
    btn.textContent = 'Đang kiểm tra...';
    try {
      const models = await listAvailableModels(apiKey);
      const selectedBefore = $('setting-model').value;
      if (models.length > 0) {
        const preferredOrder = [
          'gemini-flash-lite-latest',
          'gemini-3.5-flash-lite',
          'gemini-3.1-flash-lite',
          'gemini-flash-latest',
          'gemini-3.8-flash',
          'gemini-pro-latest'
        ];
        models.sort((a, b) => {
          const ia = preferredOrder.indexOf(a.id);
          const ib = preferredOrder.indexOf(b.id);
          if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
          return a.id.localeCompare(b.id);
        });
        modelSelect.innerHTML = models
          .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.id)} — ${escapeHtml(m.label)}</option>`)
          .join('');
        modelSelect.value = models.some((m) => m.id === selectedBefore)
          ? selectedBefore
          : models[0].id;
      }

      const activeModel = modelSelect.value;
      await testGeminiConnection({ apiKey, model: activeModel });
      localStorage.setItem(STORAGE_KEY_API, apiKey);
      localStorage.setItem(STORAGE_KEY_MODEL, activeModel);
      updateImportKeyWarning();
      setSettingsMsg(`✓ Kết nối thành công với ${activeModel}! (Tìm thấy ${models.length} model khả dụng)`);
      showToast(`API hoạt động tốt (${activeModel})!`);
    } catch (err) {
      setSettingsMsg(`✗ Lỗi kết nối: ${err.message}`, true);
      showToast('Kiểm tra API thất bại — xem chi tiết ở tab Cài đặt.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Kiểm tra & Tải model';
    }
  });

  // Supabase Cloud Sync settings
  const sbCfg = getSyncConfig();
  $('setting-sb-url').value = sbCfg.url;
  $('setting-sb-anon').value = sbCfg.anonKey;
  $('setting-sb-code').value = sbCfg.syncCode;
  $('supabase-sql-box').textContent = SUPABASE_SETUP_SQL;

  const setSyncMsg = (text, isError = false) => {
    const el = $('sync-status-msg');
    el.textContent = text;
    el.style.color = isError ? 'var(--red)' : 'var(--green)';
    el.classList.remove('hidden');
  };

  $('btn-copy-sql').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
      showToast('Đã copy câu lệnh SQL!');
    } catch {
      showToast('Hãy mở mục "Xem câu lệnh SQL" để copy thủ công.');
    }
  });

  $('btn-save-sync').addEventListener('click', async () => {
    saveSyncConfig({
      url: $('setting-sb-url').value,
      anonKey: $('setting-sb-anon').value,
      syncCode: $('setting-sb-code').value
    });
    if (!isSyncConfigured()) {
      setSyncPill('', false);
      setSyncMsg('Đã tắt đồng bộ Cloud (thiếu URL hoặc Anon Key).');
      return;
    }
    const btn = $('btn-save-sync');
    btn.disabled = true;
    btn.textContent = 'Đang đồng bộ...';
    try {
      const { pulledCount, pushedCount } = await syncWithCloud(true);
      setSyncMsg(`✓ Kết nối Supabase thành công! Nhận ${pulledCount} câu từ Cloud, đẩy ${pushedCount} câu lên Cloud.`);
      showToast('Đã đồng bộ Cloud thành công!');
    } catch (err) {
      setSyncMsg(`✗ ${err.message}`, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Lưu & Đồng bộ ngay';
    }
  });

  $('sync-pill').addEventListener('click', () => {
    syncWithCloud(false).catch(() => {});
  });

  $('btn-export-json').addEventListener('click', () => {
    const payload = {
      app: 'sat-bluebook-prep',
      version: 1,
      exportedAt: new Date().toISOString(),
      questions: state.questions
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sat-prep-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`Đã xuất ${state.questions.length} câu hỏi ra file JSON.`);
  });

  $('import-json-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const list = Array.isArray(parsed) ? parsed : parsed?.questions;
      if (!Array.isArray(list)) throw new Error('File JSON không đúng định dạng SAT Prep.');
      const { questions, added, updated } = mergeImportedQuestions(state.questions, list);
      await persistAndSyncQuestions(questions);
      renderBank();
      showToast(`Đã nhập xong: +${added} câu mới, cập nhật ${updated} câu.`);
    } catch (err) {
      showToast(`Lỗi nhập JSON: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  });

  $('btn-clear-all').addEventListener('click', async () => {
    if (!confirm('Xóa toàn bộ ngân hàng câu hỏi trên máy này? (Nên Xuất JSON sao lưu trước)')) return;
    await clearAllQuestions();
    state.questions = [];
    renderBank();
    showToast('Đã xóa toàn bộ dữ liệu.');
  });
}

// --- Bind Events & Bootstrap ---
async function init() {
  // Register PWA Service Worker
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  state.questions = await getAllQuestions();
  populateDomainSelect($('filter-domain'), 'all', true);
  initSettings();
  renderBank();
  if (isSyncConfigured()) {
    syncWithCloud(true).catch(() => {});
  }

  // Nav tabs & data-goto links
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.addEventListener('click', (e) => {
    const goto = e.target.closest('[data-goto]');
    if (goto) switchView(goto.dataset.goto);
  });

  // Bank filter events
  $('section-pills').addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    document.querySelectorAll('#section-pills .pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    state.filters.section = pill.dataset.section;
    populateDomainSelect($('filter-domain'), state.filters.section, true);
    state.filters.domain = $('filter-domain').value;
    renderBank();
  });
  $('filter-domain').addEventListener('change', (e) => { state.filters.domain = e.target.value; renderBank(); });
  $('filter-type').addEventListener('change', (e) => { state.filters.type = e.target.value; renderBank(); });
  $('filter-status').addEventListener('change', (e) => { state.filters.status = e.target.value; renderBank(); });
  $('filter-deck').addEventListener('change', (e) => { state.filters.deckId = e.target.value; renderBank(); });
  $('filter-search').addEventListener('input', (e) => { state.filters.search = e.target.value; renderBank(); });

  $('mode-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-pill');
    if (!btn) return;
    document.querySelectorAll('#mode-pills .mode-pill').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    state.practiceMode = btn.dataset.mode;
  });

  $('btn-start-practice').addEventListener('click', () => {
    const items = filterQuestions(state.questions, state.filters);
    startPracticeSession(items);
  });
  $('btn-practice-wrong').addEventListener('click', () => {
    const wrong = state.questions.filter((q) => q.stats?.lastResult === 'wrong');
    startPracticeSession(wrong);
  });
  $('btn-load-math-m1').addEventListener('click', async () => {
    await persistAndSyncQuestions(createMathModule1Questions());
    renderBank();
    showToast('Đã nạp đủ 12 câu SAT Math Module 1 từ PDF!');
  });
  $('btn-load-demo').addEventListener('click', async () => {
    await persistAndSyncQuestions(createDemoQuestions());
    renderBank();
    showToast('Đã nạp 4 câu mẫu Digital SAT (2 Verbal + 2 Math)!');
  });

  $('bank-list').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('.btn-edit-q');
    if (editBtn) return openEditModal(editBtn.dataset.id);
    const delBtn = e.target.closest('.btn-del-q');
    if (delBtn) {
      if (!confirm('Xóa câu hỏi này?')) return;
      await deleteQuestion(delBtn.dataset.id);
      deleteQuestionFromCloud(delBtn.dataset.id).catch(() => {});
      state.questions = await getAllQuestions();
      renderBank();
      showToast('Đã xóa câu hỏi.');
    }
  });

  // Import PDF events
  const dz = $('pdf-dropzone');
  $('pdf-file-input').addEventListener('change', (e) => handlePdfSelected(e.target.files?.[0]));
  dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    handlePdfSelected(e.dataTransfer.files?.[0]);
  });
  $('btn-run-import').addEventListener('click', runImportPipeline);
  $('btn-cancel-import').addEventListener('click', () => {
    state.importAbortController?.abort();
  });

  // Allow editing flagged question directly from Bluebook toolbar
  $('bb-review-badge').addEventListener('click', () => {
    const p = state.practice;
    if (p) openEditModal(p.items[p.idx].id);
  });

  // Bluebook Practice events
  $('bb-toggle-timer').addEventListener('click', () => {
    if (!state.practice) return;
    state.practice.timerHidden = !state.practice.timerHidden;
    $('bb-toggle-timer').textContent = state.practice.timerHidden ? 'Hiện giờ' : 'Ẩn giờ';
    updateTimerDisplay();
  });
  $('bb-flag-btn').addEventListener('click', () => {
    const p = state.practice;
    if (!p) return;
    const id = p.items[p.idx].id;
    if (p.flagged.has(id)) p.flagged.delete(id);
    else p.flagged.add(id);
    renderPracticeQuestion();
  });
  $('bb-strike-toggle').addEventListener('click', () => {
    if (!state.practice) return;
    state.practice.strikeMode = !state.practice.strikeMode;
    renderPracticeQuestion();
  });
  const triggerCheckCurrent = () => {
    const p = state.practice;
    if (!p) return;
    const q = p.items[p.idx];
    if (!p.answers[q.id] || !String(p.answers[q.id]).trim()) {
      showToast('Hãy chọn hoặc nhập đáp án trước khi kiểm tra.');
      return;
    }
    p.checked.add(q.id);
    // Render feedback synchronously (0ms) first, persist stats in background
    renderPracticeQuestion();
    if (!p.recorded.has(q.id)) {
      p.recorded.add(q.id);
      recordQuestionAttempt(q, p.answers[q.id]).catch(() => {});
    }
  };

  $('bb-choices').addEventListener('click', (e) => {
    const p = state.practice;
    if (!p) return;
    const q = p.items[p.idx];
    const elimBtn = e.target.closest('[data-elim]');
    if (elimBtn) {
      const letter = elimBtn.dataset.elim;
      p.eliminated[q.id] = p.eliminated[q.id] || new Set();
      if (p.eliminated[q.id].has(letter)) p.eliminated[q.id].delete(letter);
      else p.eliminated[q.id].add(letter);
      renderPracticeQuestion();
      return;
    }
    const card = e.target.closest('[data-choice]');
    if (card && !p.submitted && !(p.mode === 'instant' && p.checked.has(q.id))) {
      p.answers[q.id] = card.dataset.choice;
      if (p.mode === 'instant') {
        p.checked.add(q.id);
        renderPracticeQuestion();
        if (!p.recorded.has(q.id)) {
          p.recorded.add(q.id);
          recordQuestionAttempt(q, p.answers[q.id]).catch(() => {});
        }
      } else {
        renderPracticeQuestion();
      }
    }
  });
  $('bb-spr-input').addEventListener('input', (e) => {
    const p = state.practice;
    if (!p || p.submitted) return;
    const q = p.items[p.idx];
    p.answers[q.id] = e.target.value;
    $('bb-spr-preview').textContent = e.target.value || '—';
    renderNavPopover();
  });
  $('bb-spr-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && state.practice && state.practice.mode !== 'exam') {
      e.preventDefault();
      triggerCheckCurrent();
    }
  });
  $('bb-check-one-btn').addEventListener('click', triggerCheckCurrent);
  $('bb-mode-select').addEventListener('change', (e) => {
    if (!state.practice) return;
    state.practice.mode = e.target.value;
    state.practiceMode = e.target.value;
    renderPracticeQuestion();
  });
  $('bb-feedback').addEventListener('click', (e) => {
    if (e.target.closest('#bb-quick-next-btn')) {
      $('bb-next-btn').click();
    }
  });

  // Fast keyboard shortcuts on PC in Practice mode (A-D / 1-4 to pick, Enter/ArrowRight for next)
  document.addEventListener('keydown', (e) => {
    if (!state.practice || !$('view-practice').classList.contains('active')) return;
    if (!$('edit-modal').classList.contains('hidden')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const p = state.practice;
    const q = p.items[p.idx];
    const keyMap = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', a: 'A', b: 'B', c: 'C', d: 'D' };
    const picked = keyMap[e.key.toLowerCase()];
    if (picked && q.type === 'mcq' && !p.submitted && !(p.mode === 'instant' && p.checked.has(q.id))) {
      p.answers[q.id] = picked;
      if (p.mode === 'instant') {
        p.checked.add(q.id);
        renderPracticeQuestion();
        if (!p.recorded.has(q.id)) {
          p.recorded.add(q.id);
          recordQuestionAttempt(q, picked).catch(() => {});
        }
      } else {
        renderPracticeQuestion();
      }
    } else if (e.key === 'ArrowRight' || (e.key === 'Enter' && p.checked.has(q.id))) {
      $('bb-next-btn').click();
    } else if (e.key === 'ArrowLeft') {
      $('bb-prev-btn').click();
    }
  });
  $('bb-prev-btn').addEventListener('click', () => {
    if (state.practice && state.practice.idx > 0) {
      state.practice.idx--;
      renderPracticeQuestion();
    }
  });
  $('bb-next-btn').addEventListener('click', () => {
    const p = state.practice;
    if (!p) return;
    if (p.idx < p.items.length - 1) {
      p.idx++;
      renderPracticeQuestion();
    } else {
      submitPracticeSession();
    }
  });
  $('bb-submit-btn').addEventListener('click', submitPracticeSession);
  $('bb-nav-trigger').addEventListener('click', () => $('bb-nav-popover').classList.toggle('hidden'));
  $('bb-nav-close').addEventListener('click', () => $('bb-nav-popover').classList.add('hidden'));
  $('bb-nav-grid').addEventListener('click', (e) => {
    const cell = e.target.closest('[data-jump]');
    if (!cell || !state.practice) return;
    state.practice.idx = Number(cell.dataset.jump);
    $('bb-nav-popover').classList.add('hidden');
    renderPracticeQuestion();
  });

  // Results buttons
  $('btn-review-answers').addEventListener('click', () => {
    if (!state.practice) return;
    state.practice.idx = 0;
    $('practice-results').classList.add('hidden');
    $('practice-shell').classList.remove('hidden');
    renderPracticeQuestion();
  });
  $('btn-retry-wrong').addEventListener('click', () => {
    const p = state.practice;
    if (!p) return;
    const wrong = p.items.filter((q) => !isAnswerCorrect(q, p.answers[q.id]));
    startPracticeSession(wrong);
  });

  // Lightbox for zoomed figures
  $('bb-figure-img').addEventListener('click', () => {
    $('lightbox-img').src = $('bb-figure-img').src;
    $('img-lightbox').classList.remove('hidden');
  });
  $('lightbox-close').addEventListener('click', () => $('img-lightbox').classList.add('hidden'));

  // Edit modal events
  $('edit-section').addEventListener('change', (e) => populateDomainSelect($('edit-domain'), e.target.value, false));
  $('edit-type').addEventListener('change', (e) => $('edit-choices-wrap').classList.toggle('hidden', e.target.value !== 'mcq'));
  $('edit-modal-close').addEventListener('click', closeEditModal);
  $('edit-modal-backdrop').addEventListener('click', closeEditModal);
  $('edit-cancel-btn').addEventListener('click', closeEditModal);
  $('edit-save-btn').addEventListener('click', saveEditModal);
  // Re-render KaTeX once deferred CDN scripts finish loading
  window.addEventListener('load', () => {
    renderMath($('bank-list'));
    if (state.practice) renderMath($('bb-body'));
  });
}

init();
