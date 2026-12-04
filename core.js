// Pure logic for SAT Bluebook Self-Study (no DOM dependencies)

export const SAT_TAXONOMY = {
  verbal: [
    {
      id: 'Craft and Structure',
      label: 'Craft & Structure (Từ vựng, cấu trúc, liên kết)',
      skills: [
        { id: 'Words in Context', short: 'WIC', aliases: ['wic', 'vocab', 'vocabulary', 'words in context'] },
        { id: 'Text Structure and Purpose', short: 'Structure & Purpose', aliases: ['tsp', 'structure', 'purpose', 'function'] },
        { id: 'Cross-Text Connections', short: 'Cross-Text', aliases: ['cross-text', 'cross text', 'two texts', 'paired'] }
      ]
    },
    {
      id: 'Information and Ideas',
      label: 'Information & Ideas (Ý chính, suy luận, bằng chứng)',
      skills: [
        { id: 'Central Ideas and Details', short: 'Central Ideas', aliases: ['cid', 'main idea', 'central idea', 'detail'] },
        { id: 'Command of Evidence', short: 'Evidence', aliases: ['coe', 'evidence', 'textual', 'quantitative', 'graph', 'table'] },
        { id: 'Inferences', short: 'Inferences', aliases: ['inf', 'inference', 'logically completes'] }
      ]
    },
    {
      id: 'Standard English Conventions',
      label: 'Standard English Conventions (Ngữ pháp, dấu câu)',
      skills: [
        { id: 'Boundaries', short: 'Boundaries', aliases: ['bnd', 'punctuation', 'clause', 'comma', 'semicolon', 'colon'] },
        { id: 'Form, Structure, and Sense', short: 'Form & Sense', aliases: ['fss', 'verb', 'pronoun', 'modifier', 'possessive', 'tense', 'agreement'] }
      ]
    },
    {
      id: 'Expression of Ideas',
      label: 'Expression of Ideas (Chuyển ý, tổng hợp ghi chú)',
      skills: [
        { id: 'Rhetorical Synthesis', short: 'Synthesis', aliases: ['syn', 'synthesis', 'notes', 'student notes'] },
        { id: 'Transitions', short: 'Transitions', aliases: ['trn', 'transition', 'logical transition'] }
      ]
    }
  ],
  math: [
    {
      id: 'Algebra',
      label: 'Algebra (Đại số bậc 1, hệ PT, hàm tuyến tính)',
      skills: [
        { id: 'Linear equations in one variable', short: 'Linear Eq (1V)', aliases: ['linear equations', 'one variable'] },
        { id: 'Linear functions', short: 'Linear Func', aliases: ['linear function', 'slope', 'intercept'] },
        { id: 'Linear equations in two variables', short: 'Linear Eq (2V)', aliases: ['two variables'] },
        { id: 'Systems of two linear equations', short: 'Systems', aliases: ['system', 'systems'] },
        { id: 'Linear inequalities', short: 'Inequalities', aliases: ['inequalit'] }
      ]
    },
    {
      id: 'Advanced Math',
      label: 'Advanced Math (Bậc 2, đa thức, hàm mũ, phi tuyến)',
      skills: [
        { id: 'Nonlinear functions', short: 'Nonlinear Func', aliases: ['quadratic function', 'exponential', 'parabola', 'vertex'] },
        { id: 'Nonlinear equations and systems', short: 'Nonlinear Eq', aliases: ['quadratic', 'polynomial', 'isolating', 'radical', 'rational'] },
        { id: 'Equivalent expressions', short: 'Equiv Expr', aliases: ['equivalent', 'factor', 'simplify', 'expand'] }
      ]
    },
    {
      id: 'Problem-Solving and Data Analysis',
      label: 'Problem-Solving & Data Analysis (Tỉ lệ, xác suất, thống kê)',
      skills: [
        { id: 'Ratios, rates, proportional relationships, and units', short: 'Ratios & Units', aliases: ['ratio', 'rate', 'unit', 'conversion', 'proportion', 'scaling'] },
        { id: 'Percentages', short: 'Percentages', aliases: ['percent'] },
        { id: 'One-variable data: Distributions and measures', short: '1V Data', aliases: ['mean', 'median', 'standard deviation', 'distribution', 'box plot', 'histogram'] },
        { id: 'Two-variable data: Models and scatterplots', short: '2V Data', aliases: ['scatterplot', 'line of best fit', 'two-variable'] },
        { id: 'Probability and conditional probability', short: 'Probability', aliases: ['probabilit', 'two-way table'] },
        { id: 'Inference from sample statistics', short: 'Sample Inference', aliases: ['margin of error', 'sample', 'population'] },
        { id: 'Evaluating statistical claims', short: 'Stat Claims', aliases: ['experiment', 'observational', 'random', 'bias', 'claim'] }
      ]
    },
    {
      id: 'Geometry and Trigonometry',
      label: 'Geometry & Trigonometry (Hình học, đường tròn, lượng giác)',
      skills: [
        { id: 'Area and volume', short: 'Area & Vol', aliases: ['area', 'volume', 'cone', 'cylinder', 'sphere', 'prism', '3d', 'solid'] },
        { id: 'Lines, angles, and triangles', short: 'Lines & Tri', aliases: ['angle', 'parallel', 'similar', 'congruent', 'triangle'] },
        { id: 'Right triangles and trigonometry', short: 'Trig', aliases: ['trig', 'sin', 'cos', 'tan', 'pythagorean', 'radian'] },
        { id: 'Circles', short: 'Circles', aliases: ['circle', 'tangent', 'arc', 'sector', 'chord'] }
      ]
    }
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

export function getSkillsForDomain(section, domainId) {
  const sec = section === 'math' ? 'math' : 'verbal';
  const lower = String(domainId || '').toLowerCase();
  return SAT_TAXONOMY[sec].find((d) => d.id.toLowerCase() === lower)?.skills || [];
}

export function normalizeSubskill(section, domainId, rawSubskill) {
  const trimmed = String(rawSubskill || '').trim();
  const skills = getSkillsForDomain(section, domainId);
  if (!skills.length) return trimmed;
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  const exactId = skills.find((s) => s.id.toLowerCase() === lower);
  if (exactId) return exactId.id;

  const exactShort = skills.find((s) => s.short.toLowerCase() === lower);
  if (exactShort) return exactShort.id;

  const exactAlias = skills.find((s) => (s.aliases || []).some((a) => a.toLowerCase() === lower));
  if (exactAlias) return exactAlias.id;

  // Check longest/most-specific alias first; defer broad 'linear equations' so 'two variables'/'system' win
  const candidates = [];
  for (const s of skills) {
    for (const alias of s.aliases || []) {
      const a = alias.toLowerCase();
      if (lower.includes(a)) candidates.push({ id: s.id, alias: a });
    }
  }
  candidates.sort((a, b) => {
    const aGeneric = a.alias === 'linear equations' ? 1 : 0;
    const bGeneric = b.alias === 'linear equations' ? 1 : 0;
    if (aGeneric !== bGeneric) return aGeneric - bGeneric;
    return b.alias.length - a.alias.length;
  });
  return candidates[0]?.id || trimmed;
}

export function getSubskillShort(section, domainId, subskillId) {
  if (!subskillId) return '';
  const skills = getSkillsForDomain(section, domainId);
  const lower = String(subskillId).trim().toLowerCase();
  const found = skills.find((s) => s.id.toLowerCase() === lower || s.short.toLowerCase() === lower);
  return found ? found.short : String(subskillId);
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

export function normalizeDifficulty(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'easy' || s === 'dễ' || s === 'de' || s === '1') return 'easy';
  if (s === 'hard' || s === 'khó' || s === 'kho' || s === '3') return 'hard';
  return 'medium';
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

  const domain = normalizeDomain(section, raw.domain);
  const subskill = normalizeSubskill(section, domain, raw.subskill);

  const q = {
    id: raw.id || `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    deckId: raw.deckId || meta.deckId || 'default',
    deckName: raw.deckName || meta.deckName || 'Imported PDF',
    number: raw.number != null ? String(raw.number).trim() : '',
    page: raw.page ?? meta.page ?? null,
    section,
    domain,
    subskill,
    difficulty: normalizeDifficulty(raw.difficulty),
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
    if (filters.subskill && filters.subskill !== 'all' && q.subskill !== filters.subskill) return false;
    if (filters.difficulty && filters.difficulty !== 'all' && normalizeDifficulty(q.difficulty) !== filters.difficulty) return false;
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

export function computeDomainMastery(questions = []) {
  const list = Array.isArray(questions) ? questions : [];
  const buildSection = (section) =>
    SAT_TAXONOMY[section].map((domainObj) => {
      const domainQs = list.filter((q) => q.section === section && q.domain === domainObj.id);
      let attempted = 0;
      let correct = 0;
      let wrong = 0;
      for (const q of domainQs) {
        const res = q.stats?.lastResult;
        if (res === 'correct') {
          attempted++;
          correct++;
        } else if (res === 'wrong') {
          attempted++;
          wrong++;
        }
      }
      const skills = (domainObj.skills || []).map((skill) => {
        let total = 0;
        let skillWrong = 0;
        for (const q of domainQs) {
          if (q.subskill === skill.id) {
            total++;
            if (q.stats?.lastResult === 'wrong') skillWrong++;
          }
        }
        return { id: skill.id, short: skill.short, total, wrong: skillWrong };
      });
      return {
        id: domainObj.id,
        label: domainObj.label,
        section,
        total: domainQs.length,
        attempted,
        correct,
        wrong,
        accuracy: attempted > 0 ? Math.round((correct / attempted) * 100) : null,
        skills
      };
    });

  return {
    verbal: buildSection('verbal'),
    math: buildSection('math')
  };
}

export const OPENROUTER_DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b:free';
export const OPENROUTER_FALLBACK_MODEL = 'google/gemma-4-31b-it:free';

export function buildReviewFallbackChain({
  openRouterKey = '',
  openRouterModel = '',
  geminiKey = '',
  geminiModel = 'gemini-flash-lite-latest'
} = {}) {
  const chain = [];
  const orKey = String(openRouterKey || '').trim();
  const gmKey = String(geminiKey || '').trim();

  if (orKey) {
    const primaryOr = String(openRouterModel || '').trim() || OPENROUTER_DEFAULT_MODEL;
    chain.push({ provider: 'openrouter', model: primaryOr });
    if (primaryOr !== OPENROUTER_FALLBACK_MODEL) {
      chain.push({ provider: 'openrouter', model: OPENROUTER_FALLBACK_MODEL });
    }
  }
  if (gmKey) {
    chain.push({ provider: 'gemini', model: String(geminiModel || '').trim() || 'gemini-flash-lite-latest' });
  }
  return chain;
}

export function clampSplitRatio(ratio) {
  if (ratio == null || ratio === '' || typeof ratio === 'boolean') return 0.5;
  const n = Number(ratio);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(0.7, Math.max(0.3, n));
}

export function normalizeForDedup(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\$/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function questionCompletenessScore(q) {
  let score = 0;
  if (q.reviewStatus === 'verified') score += 4;
  if (q.figureDataUrl) score += 3;
  if (q.explanation && String(q.explanation).trim()) score += 3;
  if (q.correctAnswer && String(q.correctAnswer).trim()) score += 2;
  if (q.subskill && String(q.subskill).trim()) score += 2;
  if (q.stats?.attempts > 0) score += 1;
  if (q.type === 'mcq' && q.choices && ['A', 'B', 'C', 'D'].every((k) => String(q.choices[k] || '').trim())) {
    score += 1;
  }
  return score;
}

export function findDuplicateQuestions(questions) {
  const groups = new Map();
  for (const q of questions || []) {
    const pNorm = normalizeForDedup(q.passage);
    const sNorm = normalizeForDedup(q.stem);
    if (!pNorm && !sNorm) continue;
    const key = `${q.section === 'math' ? 'math' : 'verbal'}::${pNorm}::${sNorm}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(q);
  }

  const keep = [];
  const remove = [];
  let duplicateGroups = 0;
  const groupedIds = new Set();

  for (const list of groups.values()) {
    if (list.length > 1) {
      duplicateGroups++;
      const sorted = [...list].sort((a, b) => {
        const diff = questionCompletenessScore(b) - questionCompletenessScore(a);
        if (diff !== 0) return diff;
        return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
      });
      keep.push(sorted[0]);
      for (let i = 1; i < sorted.length; i++) remove.push(sorted[i]);
      for (const item of list) groupedIds.add(item.id);
    } else {
      keep.push(list[0]);
      groupedIds.add(list[0].id);
    }
  }

  for (const q of questions || []) {
    if (!groupedIds.has(q.id)) keep.push(q);
  }

  return { keep, remove, duplicateGroups };
}
