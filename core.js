// Pure logic for SAT Bluebook Self-Study (no DOM dependencies)

export const SAT_TAXONOMY = {
  verbal: [
    { id: 'Craft and Structure', label: 'Craft & Structure (Từ vựng, cấu trúc, liên kết)' },
    { id: 'Information and Ideas', label: 'Information & Ideas (Ý chính, suy luận, bằng chứng)' },
    { id: 'Standard English Conventions', label: 'Standard English Conventions (Ngữ pháp, dấu câu)' },
    { id: 'Expression of Ideas', label: 'Expression of Ideas (Chuyển ý, tổng hợp ghi chú)' }
  ],
  math: [
    { id: 'Algebra', label: 'Algebra (Đại số bậc 1, hệ PT, hàm tuyến tính)' },
    { id: 'Advanced Math', label: 'Advanced Math (Bậc 2, đa thức, hàm mũ, phi tuyến)' },
    { id: 'Problem-Solving and Data Analysis', label: 'Problem-Solving & Data Analysis (Tỉ lệ, xác suất, thống kê)' },
    { id: 'Geometry and Trigonometry', label: 'Geometry & Trigonometry (Hình học, đường tròn, lượng giác)' }
  ]
};

export const ALL_DOMAINS = [
  ...SAT_TAXONOMY.verbal.map((d) => ({ ...d, section: 'verbal' })),
  ...SAT_TAXONOMY.math.map((d) => ({ ...d, section: 'math' }))
];

export function parsePageRanges(spec, maxPages) {
  if (!spec || !spec.trim()) {
    return Array.from({ length: maxPages }, (_, i) => i + 1);
  }
  const pages = new Set();
  for (const rawPart of spec.split(/[,;\s]+/)) {
    const part = rawPart.trim();
    if (!part) continue;
    const rangeMatch = part.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      let start = Number(rangeMatch[1]);
      let end = Number(rangeMatch[2]);
      if (start > end) [start, end] = [end, start];
      for (let p = Math.max(1, start); p <= Math.min(maxPages, end); p++) {
        pages.add(p);
      }
    } else if (/^\d+$/.test(part)) {
      const p = Number(part);
      if (p >= 1 && p <= maxPages) pages.add(p);
    }
  }
  return Array.from(pages).sort((a, b) => a - b);
}

export function extractJsonFromText(text) {
  if (!text || typeof text !== 'string') {
    throw new Error('Empty AI response');
  }
  const cleaned = text.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;

  try {
    return JSON.parse(candidate);
  } catch {
    // Fallback: locate outermost JSON array or object
    const firstBracket = candidate.indexOf('[');
    const firstBrace = candidate.indexOf('{');
    let start = -1;
    let closeChar = '';
    if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
      start = firstBracket;
      closeChar = ']';
    } else if (firstBrace !== -1) {
      start = firstBrace;
      closeChar = '}';
    }
    if (start === -1) throw new Error('No JSON structure found in AI response');
    const end = candidate.lastIndexOf(closeChar);
    if (end <= start) throw new Error('Incomplete JSON in AI response');
    return JSON.parse(candidate.slice(start, end + 1));
  }
}

export function parseNumberOrFraction(input) {
  if (input == null) return null;
  let s = String(input).trim();
  // Strip currency, percent, spaces, leading +
  s = s.replace(/[$,\s]/g, '').replace(/^\+/, '');
  if (!s) return null;

  if (/^[+-]?\d+\/[+-]?\d+$/.test(s)) {
    const [num, den] = s.split('/').map(Number);
    if (den === 0) return null;
    return num / den;
  }
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) {
    const val = Number(s);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

export function isSprAnswerCorrect(userInput, correctAnswer) {
  if (userInput == null || correctAnswer == null) return false;
  const userStr = String(userInput).trim();
  if (!userStr) return false;

  const acceptedList = Array.isArray(correctAnswer)
    ? correctAnswer.map((a) => String(a).trim()).filter(Boolean)
    : String(correctAnswer)
        .split(/\s*(?:,|;|\||\bor\b)\s*/i)
        .map((a) => a.trim())
        .filter(Boolean);

  const userNum = parseNumberOrFraction(userStr);
  const has3PlusDecimals = /\.\d{3,}$/.test(userStr.replace(/[$,\s]/g, ''));

  for (const acc of acceptedList) {
    if (userStr.toLowerCase() === acc.toLowerCase()) return true;
    const accNum = parseNumberOrFraction(acc);
    if (userNum !== null && accNum !== null) {
      const diff = Math.abs(userNum - accNum);
      if (diff <= 1e-6) return true;
      // SAT Bluebook accepts 3+ decimal digit truncations/roundings (e.g. .666 or .667 for 2/3)
      if (has3PlusDecimals && diff <= 0.0015) return true;
    }
  }
  return false;
}

export function isAnswerCorrect(question, userAnswer) {
  if (!userAnswer || !String(userAnswer).trim()) return false;
  if (question.type === 'spr') {
    return isSprAnswerCorrect(userAnswer, question.correctAnswer);
  }
  return String(userAnswer).trim().toUpperCase() === String(question.correctAnswer || '').trim().toUpperCase();
}

export function normalizeDomain(section, rawDomain) {
  const sec = section === 'math' ? 'math' : 'verbal';
  const list = SAT_TAXONOMY[sec];
  if (!rawDomain) return list[0].id;
  const lower = String(rawDomain).toLowerCase();
  const exact = list.find((d) => d.id.toLowerCase() === lower);
  if (exact) return exact.id;
  const partial = list.find((d) => lower.includes(d.id.toLowerCase().split(' ')[0]));
  return partial ? partial.id : list[0].id;
}

export function hasUnbalancedLatex(text) {
  if (!text) return false;
  // Ignore escaped \$
  const stripped = String(text).replace(/\\\$/g, '');
  // Replace $$ blocks first, then count remaining single $
  const withoutDisplay = stripped.replace(/\$\$[\s\S]*?\$\$/g, '');
  if (withoutDisplay.includes('$$')) return true;
  const singleCount = (withoutDisplay.match(/\$/g) || []).length;
  return singleCount % 2 !== 0;
}

export function localValidateQuestion(q) {
  const issues = [];
  if (!q.stem || q.stem.trim().length < 5) {
    issues.push('Đề bài quá ngắn hoặc bị trống');
  }
  if (q.type === 'mcq') {
    const keys = ['A', 'B', 'C', 'D'];
    const missing = keys.filter((k) => !q.choices?.[k] || !String(q.choices[k]).trim());
    if (missing.length > 0) {
      issues.push(`Thiếu lựa chọn: ${missing.join(', ')}`);
    }
    if (!keys.includes(String(q.correctAnswer || '').toUpperCase())) {
      issues.push('Đáp án đúng chưa phải A/B/C/D');
    }
  } else {
    if (!q.correctAnswer || !String(q.correctAnswer).trim()) {
      issues.push('Thiếu đáp án điền ô (SPR)');
    }
  }
  const combined = `${q.passage || ''} ${q.stem || ''} ${Object.values(q.choices || {}).join(' ')}`;
  if (hasUnbalancedLatex(combined)) {
    issues.push('Công thức LaTeX có dấu $ chưa đóng mở khớp');
  }
  return issues;
}

export function normalizeQuestion(raw, meta = {}) {
  const section = String(raw.section || '').toLowerCase() === 'math' ? 'math' : 'verbal';
  const rawType = String(raw.type || '').toLowerCase();
  const rawChoices = raw.choices;
  const hasChoices = Array.isArray(rawChoices)
    ? rawChoices.some(Boolean)
    : Boolean(rawChoices && typeof rawChoices === 'object' && Object.values(rawChoices).some(Boolean));
  const type = rawType === 'spr' || rawType === 'fill' || (!hasChoices && section === 'math') ? 'spr' : 'mcq';

  const choices = type === 'mcq'
    ? (Array.isArray(rawChoices)
        ? {
            A: String(rawChoices[0] ?? '').trim(),
            B: String(rawChoices[1] ?? '').trim(),
            C: String(rawChoices[2] ?? '').trim(),
            D: String(rawChoices[3] ?? '').trim()
          }
        : {
            A: String(rawChoices?.A ?? rawChoices?.a ?? '').trim(),
            B: String(rawChoices?.B ?? rawChoices?.b ?? '').trim(),
            C: String(rawChoices?.C ?? rawChoices?.c ?? '').trim(),
            D: String(rawChoices?.D ?? rawChoices?.d ?? '').trim()
          })
    : null;

  const q = {
    id: raw.id || `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    deckId: raw.deckId || meta.deckId || 'default',
    deckName: raw.deckName || meta.deckName || 'Imported PDF',
    number: raw.number != null ? String(raw.number).trim() : '',
    page: raw.page ?? meta.page ?? null,
    section,
    domain: normalizeDomain(section, raw.domain),
    subskill: String(raw.subskill || '').trim(),
    type,
    passage: String(raw.passage || '').trim(),
    stem: String(raw.stem || raw.question || '').trim(),
    choices,
    correctAnswer: type === 'mcq'
      ? String(raw.correctAnswer || '').trim().toUpperCase().replace(/[^A-D]/g, '').slice(0, 1)
      : String(raw.correctAnswer || '').trim(),
    explanation: String(raw.explanation || '').trim(),
    figureDataUrl: raw.figureDataUrl || null,
    reviewStatus: raw.reviewStatus === 'needs_review' ? 'needs_review' : 'verified',
    reviewNotes: Array.isArray(raw.reviewNotes) ? raw.reviewNotes.filter(Boolean) : (raw.reviewNotes ? [String(raw.reviewNotes)] : []),
    stats: {
      attempts: raw.stats?.attempts || 0,
      wrongCount: raw.stats?.wrongCount || 0,
      lastResult: raw.stats?.lastResult || null // 'correct' | 'wrong' | null
    },
    createdAt: raw.createdAt || Date.now()
  };

  const localIssues = localValidateQuestion(q);
  if (localIssues.length > 0) {
    q.reviewStatus = 'needs_review';
    for (const issue of localIssues) {
      if (!q.reviewNotes.includes(issue)) q.reviewNotes.push(issue);
    }
  }
  return q;
}

export function filterQuestions(questions, filters = {}) {
  const search = (filters.search || '').trim().toLowerCase();
  return questions.filter((q) => {
    if (filters.section && filters.section !== 'all' && q.section !== filters.section) return false;
    if (filters.domain && filters.domain !== 'all' && q.domain !== filters.domain) return false;
    if (filters.type && filters.type !== 'all' && q.type !== filters.type) return false;
    if (filters.deckId && filters.deckId !== 'all' && q.deckId !== filters.deckId) return false;
    if (filters.status === 'needs_review' && q.reviewStatus !== 'needs_review') return false;
    if (filters.status === 'verified' && q.reviewStatus !== 'verified') return false;
    if (filters.status === 'wrong' && q.stats?.lastResult !== 'wrong') return false;
    if (search) {
      const hay = `${q.stem} ${q.passage} ${q.domain} ${q.subskill} ${q.deckName} ${q.number}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (a.deckId !== b.deckId) return String(a.deckId).localeCompare(String(b.deckId));
    const na = parseInt(a.number, 10);
    const nb = parseInt(b.number, 10);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

export function mergeImportedQuestions(existing, incoming) {
  const map = new Map(existing.map((q) => [q.id, q]));
  let added = 0;
  let updated = 0;
  for (const raw of incoming) {
    const q = normalizeQuestion(raw);
    if (map.has(q.id)) {
      updated++;
    } else {
      added++;
    }
    map.set(q.id, q);
  }
  return { questions: Array.from(map.values()), added, updated };
}
