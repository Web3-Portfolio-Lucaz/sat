// PDF rendering (pdf.js) + 2-step Gemini Vision extraction, classification & self-review pipeline

import {
  extractJsonFromText,
  normalizeQuestion,
  SAT_TAXONOMY,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_FALLBACK_MODEL,
  buildReviewFallbackChain
} from './core.js';

const PDFJS_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.min.mjs';
const PDFJS_WORKER_CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.8.69/build/pdf.worker.min.mjs';

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import(PDFJS_CDN).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_CDN;
      return lib;
    });
  }
  return pdfjsLibPromise;
}

export async function loadPdfDocument(file) {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

export async function renderPdfPage(pdf, pageNum, scale = 1.6) {
  const page = await pdf.getPage(pageNum);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return {
    pageNum,
    canvas,
    dataUrl,
    base64: dataUrl.split(',')[1]
  };
}

export function cropFigureFromCanvas(canvas, box) {
  if (!canvas || !Array.isArray(box) || box.length !== 4) return null;
  let [ymin, xmin, ymax, xmax] = box.map(Number);
  if ([ymin, xmin, ymax, xmax].some((v) => !Number.isFinite(v))) return null;
  // Clamp to 0..1000 and add small 1% margin
  ymin = Math.max(0, ymin - 10);
  xmin = Math.max(0, xmin - 10);
  ymax = Math.min(1000, ymax + 10);
  xmax = Math.min(1000, xmax + 10);
  if (ymax - ymin < 25 || xmax - xmin < 25) return null;

  const sx = Math.round((xmin / 1000) * canvas.width);
  const sy = Math.round((ymin / 1000) * canvas.height);
  const sw = Math.round(((xmax - xmin) / 1000) * canvas.width);
  const sh = Math.round(((ymax - ymin) / 1000) * canvas.height);
  if (sw < 20 || sh < 20) return null;

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  out.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return out.toDataURL('image/jpeg', 0.88);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const FALLBACK_MODELS = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];

export async function listAvailableModels(apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Không lấy được danh sách model (${res.status}): ${errText.slice(0, 140)}`);
  }
  const data = await res.json();
  const skipPattern = /(tts|image|nano-banana|lyria|robotics|transcribe|computer-use|deep-research|antigravity|embedding|aqa|imagen|veo)/i;
  return (data.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => ({
      id: String(m.name || '').replace(/^models\//, ''),
      label: m.displayName || String(m.name || '').replace(/^models\//, '')
    }))
    .filter((m) => m.id.startsWith('gemini-') && !skipPattern.test(m.id));
}

export async function testGeminiConnection({ apiKey, model }) {
  const res = await callGemini({
    apiKey,
    model,
    parts: [{ text: 'Reply with JSON: {"ok":true}' }],
    maxRetries: 1,
    allowFallback: false
  });
  return Boolean(res && (res.ok === true || typeof res === 'object'));
}

export async function listOpenRouterModels(apiKey = '') {
  const headers = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch('https://openrouter.ai/api/v1/models', { headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Không tải được danh sách model OpenRouter (${res.status}): ${errText.slice(0, 140)}`);
  }
  const data = await res.json();
  const skipPattern = /(image|vision-only|audio|whisper|tts|embed|moderation|flux|dall-e|stable-diffusion)/i;
  const preferred = [
    OPENROUTER_DEFAULT_MODEL,
    OPENROUTER_FALLBACK_MODEL,
    'anthropic/claude-sonnet-4.5',
    'anthropic/claude-3.7-sonnet',
    'google/gemini-2.5-pro',
    'google/gemini-2.5-flash'
  ];

  const models = (data.data || [])
    .filter((m) => m?.id && !skipPattern.test(m.id))
    .map((m) => ({
      id: m.id,
      label: m.name || m.id,
      isFree: m.id.endsWith(':free') || (m.pricing?.prompt === '0' && m.pricing?.completion === '0')
    }));

  models.sort((a, b) => {
    const ia = preferred.indexOf(a.id);
    const ib = preferred.indexOf(b.id);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    return a.id.localeCompare(b.id);
  });
  return models;
}

export async function callOpenRouter({ apiKey, model, prompt, signal = null, timeoutMs = 60000 }) {
  const url = 'https://openrouter.ai/api/v1/chat/completions';
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': typeof location !== 'undefined' && location.origin !== 'null' ? location.origin : 'https://web3-portfolio-lucaz.github.io/sat/',
    'X-Title': 'SAT Bluebook Self-Study'
  };
  const body = JSON.stringify({
    model,
    temperature: 0.1,
    messages: [{ role: 'user', content: prompt }]
  });

  for (let attempt = 0; attempt <= 1; attempt++) {
    if (signal?.aborted) throw new Error('Người dùng đã hủy.');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    let res;
    try {
      res = await fetch(url, { method: 'POST', headers, body, signal: controller.signal });
    } catch {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
      if (signal?.aborted) throw new Error('Người dùng đã hủy.');
      throw new Error(`[OpenRouter:${model}] Quá thời gian chờ (${Math.round(timeoutMs / 1000)}s) hoặc lỗi mạng.`);
    }
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);

    if ((res.status === 429 || res.status === 503) && attempt === 0) {
      await sleep(2500);
      continue;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let msg = `[OpenRouter:${model}] Lỗi (${res.status})`;
      try {
        const parsed = JSON.parse(errText);
        if (parsed.error?.message) msg = `[OpenRouter:${model}] ${parsed.error.message}`;
      } catch {
        if (errText) msg += `: ${errText.slice(0, 160)}`;
      }
      throw new Error(msg);
    }

    const data = await res.json();
    const rawContent = data.choices?.[0]?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent.map((c) => c.text || '').join('')
      : String(rawContent || '');
    if (!text.trim()) {
      throw new Error(`[OpenRouter:${model}] Không trả về nội dung.`);
    }
    return extractJsonFromText(text);
  }
}

export async function testOpenRouterConnection({ apiKey, model }) {
  const res = await callOpenRouter({
    apiKey,
    model,
    prompt: 'Reply with ONLY valid JSON: {"ok": true}',
    timeoutMs: 25000
  });
  return Boolean(res && typeof res === 'object');
}

async function callGemini({ apiKey, model, parts, maxRetries = 2, allowFallback = true, signal = null, timeoutMs = 45000 }) {
  const modelsToTry = [model];
  if (allowFallback) {
    for (const fb of FALLBACK_MODELS) {
      if (!modelsToTry.includes(fb)) modelsToTry.push(fb);
    }
  }

  let lastError = null;
  for (const activeModel of modelsToTry) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    };

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw new Error('Người dùng đã hủy.');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener('abort', onExternalAbort, { once: true });

      let res;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal
        });
      } catch (err) {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onExternalAbort);
        if (signal?.aborted) throw new Error('Người dùng đã hủy.');
        lastError = new Error(`[${activeModel}] Quá thời gian chờ (${Math.round(timeoutMs / 1000)}s) hoặc lỗi mạng.`);
        break; // Move to fallback model on timeout
      }
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);

      if ((res.status === 429 || res.status === 503) && attempt < maxRetries) {
        await sleep(3000 * (attempt + 1));
        continue;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let msg = `Gemini API lỗi (${res.status}) với model ${activeModel}`;
        try {
          const parsed = JSON.parse(errText);
          if (parsed.error?.message) msg = `[${activeModel}] ${parsed.error.message}`;
        } catch {
          if (errText) msg += `: ${errText.slice(0, 180)}`;
        }
        lastError = new Error(msg);
        // Try fallback model on 404 (deprecated), 429 (quota), or 503 (overloaded)
        if (res.status === 404 || res.status === 429 || res.status === 503) {
          break;
        }
        throw lastError;
      }

      const data = await res.json();
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (!text) {
        lastError = new Error(`[${activeModel}] Gemini không trả về nội dung.`);
        break;
      }
      return extractJsonFromText(text);
    }
  }
  throw lastError || new Error('Không gọi được Gemini API.');
}

export async function extractAnswerKeyFromPages({ apiKey, model, renderedPages, signal = null }) {
  if (!renderedPages.length) return {};
  const prompt = `You are reading SAT Answer Key page(s).
Extract ALL question numbers and their official correct answers into a JSON object.
If the answer key separates sections (e.g., Reading & Writing / Verbal vs Math, or Module 1 / Module 2), keep them clear.
Return ONLY valid JSON in this exact format:
{
  "entries": [
    { "section": "verbal" | "math" | "unknown", "module": "", "number": "1", "answer": "A" }
  ]
}
For Student-Produced Response (grid-in / fill-in) math answers, keep all accepted forms separated by " or " (e.g. "1/2 or 0.5").`;

  const parts = [{ text: prompt }];
  for (const p of renderedPages) {
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: p.base64 } });
  }
  const result = await callGemini({ apiKey, model, parts, signal });
  return result?.entries ? result : { entries: [] };
}

const formatDomainGuide = (domains) =>
  domains.map((d) => `- "${d.id}" -> subskills: ${d.skills.map((s) => `"${s.id}"`).join(', ')}`).join('\n');

const DOMAIN_GUIDE = [
  'Verbal domains & official subskills (section = "verbal"):',
  formatDomainGuide(SAT_TAXONOMY.verbal),
  'Math domains & official subskills (section = "math"):',
  formatDomainGuide(SAT_TAXONOMY.math)
].join('\n');

export async function extractQuestionsBatch({
  apiKey,
  model,
  renderedPages,
  answerKey,
  deckId,
  deckName,
  signal = null
}) {
  const keyContext = answerKey?.entries?.length
    ? `\nOfficial Answer Key extracted from the PDF:\n${JSON.stringify(answerKey.entries)}\nUse this Answer Key whenever no answer is already marked directly on the question page.`
    : '\nNo separate Answer Key page was provided.';

  const prompt = `You are an expert Digital SAT test digitizer.
Extract EVERY SAT question shown in the attached PDF page image(s) (indexed 0 to ${renderedPages.length - 1}).

Classification rules:
${DOMAIN_GUIDE}
${keyContext}

Answer detection priority (CRITICAL — follow strictly in order):
1. FIRST check if the correct answer is ALREADY shown directly on the question page in ANY form:
   - An MCQ choice (A, B, C, or D) that is highlighted, shaded, colored, bolded, circled, underlined, boxed, starred, or marked with a checkmark/tick.
   - An SPR (fill-in-the-blank / grid-in) answer already typed or handwritten inside or beside the answer box.
   - An explicit answer line printed below/beside the question (e.g. "Answer: B", "Correct Answer: 12", "Key: C", "Đáp án: ...").
   If an answer is marked/printed on the page, ALWAYS copy that exact answer into "correctAnswer" — NEVER override it by guessing. Do NOT include the "Answer: ..." line inside "stem" or "choices".
2. SECOND, if no answer is marked on the question page, match the question's number and section to the Official Answer Key above (if provided).
3. ONLY if neither (1) nor (2) exists, solve the question carefully to determine "correctAnswer".

Tables, charts & figures rules (CRITICAL):
- Whenever a question includes ANY data table (two-way table, frequency table, value table), graph, scatterplot, dot plot, histogram, box plot, geometric figure, diagram, or structured visual chart:
  - You MUST return "figureBox": [ymin, xmin, ymax, xmax] (integers 0..1000 relative to that page image) tightly covering the ENTIRE table/figure (including its title, headers, axes, labels, and footnotes) and set "pageIndex" (0-based index in this batch).
  - DO NOT transcribe multi-column data tables into plain text inside "passage" or "stem" (plain-text tables break column alignment). Let "figureBox" crop the original crisp PDF image instead; keep only normal prose text in "passage" and the question prompt in "stem".
- If a question has no table, graph, chart, or figure, set "figureBox": null.

Formatting rules:
- Separate Reading & Writing passages/texts/notes into "passage", and put the actual question prompt in "stem". For Math, put any shared prose setup in "passage" (or leave empty) and the question in "stem".
- Format ALL math expressions, fractions, exponents, roots, equations using KaTeX-compatible LaTeX wrapped in single $...$ (inline) or $$...$$ (display). Escape literal dollar currency signs as \\$ or write "dollars".
- Set "type" to "mcq" if the question has choices A, B, C, D; set "type" to "spr" if it is a Math Student-Produced Response (fill-in-the-blank / grid-in).
- Return ONLY valid JSON matching this schema:
{
  "questions": [
    {
      "number": "1",
      "pageIndex": 0,
      "section": "verbal" | "math",
      "domain": "exact domain name from list above",
      "subskill": "exact official subskill name from the guide above",
      "difficulty": "easy" | "medium" | "hard",
      "type": "mcq" | "spr",
      "passage": "",
      "stem": "question text",
      "choices": { "A": "...", "B": "...", "C": "...", "D": "..." },
      "correctAnswer": "A" (or numeric/fraction string for spr),
      "figureBox": [ymin, xmin, ymax, xmax] | null
    }
  ]
}
If a page has no questions (e.g. cover page or directions only), return {"questions": []}.`;

  const parts = [{ text: prompt }];
  for (const p of renderedPages) {
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: p.base64 } });
  }

  const res = await callGemini({ apiKey, model, parts, signal });
  const rawList = Array.isArray(res) ? res : res?.questions || [];

  return rawList.map((raw) => {
    const idx = Math.min(renderedPages.length - 1, Math.max(0, Number(raw.pageIndex) || 0));
    const pageObj = renderedPages[idx];
    const figureDataUrl = raw.figureBox ? cropFigureFromCanvas(pageObj.canvas, raw.figureBox) : null;
    return normalizeQuestion(
      { ...raw, figureDataUrl },
      { deckId, deckName, page: pageObj.pageNum }
    );
  });
}

export async function aiSelfReviewQuestions({
  apiKey,
  model,
  openRouterKey = '',
  openRouterModel = '',
  questions,
  onProgress,
  signal = null
}) {
  const BATCH_SIZE = 8;
  const reviewed = [...questions];
  const chain = buildReviewFallbackChain({
    openRouterKey,
    openRouterModel,
    geminiKey: apiKey,
    geminiModel: model
  });
  if (!chain.length) return reviewed;

  for (let i = 0; i < reviewed.length; i += BATCH_SIZE) {
    if (signal?.aborted) break;
    const slice = reviewed.slice(i, i + BATCH_SIZE);
    const rangeLabel = `${i + 1}–${Math.min(i + BATCH_SIZE, reviewed.length)}/${reviewed.length}`;
    onProgress?.(`Bước 2 — Giải đề & kiểm duyệt câu ${rangeLabel} (${chain[0].provider}: ${chain[0].model})...`);

    const compact = slice.map((q) => ({
      id: q.id,
      number: q.number,
      section: q.section,
      domain: q.domain,
      subskill: q.subskill,
      type: q.type,
      passage: q.passage,
      stem: q.stem,
      choices: q.choices,
      correctAnswer: q.correctAnswer,
      hasFigure: Boolean(q.figureDataUrl)
    }));

    const prompt = `You are a strict SAT QA reviewer checking OCR-extracted Digital SAT questions.
For EACH question below:
1. Check if the text/math has OCR typos, missing words, broken LaTeX, or missing choices.
2. Independently solve/verify whether "correctAnswer" is mathematically/logically correct (note: if hasFigure is true and the question relies on the image you cannot see here, do NOT flag the answer wrong just because the figure is hidden—only check text/format/choices).
3. Verify "section" ("verbal" or "math"), "domain", and "subskill" fit the official Digital SAT taxonomy:
${DOMAIN_GUIDE}
4. Provide a concise Vietnamese "explanation" (1–3 sentences) explaining why the correct answer is right.
5. Set "status" to "verified" if clean, or "needs_review" if anything looks suspicious or broken, with short Vietnamese "issues".

Return ONLY valid JSON:
{
  "reviews": [
    {
      "id": "q_...",
      "status": "verified" | "needs_review",
      "issues": ["..."],
      "explanation": "Giải thích ngắn gọn bằng tiếng Việt...",
      "suggestedSection": "verbal" | "math",
      "suggestedDomain": "exact domain name",
      "suggestedSubskill": "exact official subskill name",
      "fixedStem": null,
      "fixedCorrectAnswer": null
    }
  ]
}
Questions to review:
${JSON.stringify(compact)}`;

    try {
      let res = null;
      let lastErr = null;
      for (let stepIdx = 0; stepIdx < chain.length; stepIdx++) {
        if (signal?.aborted) throw new Error('Người dùng đã hủy.');
        const step = chain[stepIdx];
        try {
          if (step.provider === 'openrouter') {
            res = await callOpenRouter({
              apiKey: openRouterKey,
              model: step.model,
              prompt,
              signal
            });
          } else {
            res = await callGemini({ apiKey, model: step.model, parts: [{ text: prompt }], signal });
          }
          break;
        } catch (stepErr) {
          if (signal?.aborted) throw stepErr;
          lastErr = stepErr;
          const nextStep = chain[stepIdx + 1];
          if (nextStep) {
            onProgress?.(`⚠ ${step.provider} (${step.model}) gặp lỗi → tự động chuyển sang ${nextStep.provider} (${nextStep.model})...`);
          }
        }
      }
      if (!res) throw lastErr || new Error('Không nhận được phản hồi từ AI kiểm duyệt.');

      const reviewMap = new Map((res?.reviews || []).map((r) => [r.id, r]));

      for (let j = i; j < Math.min(i + BATCH_SIZE, reviewed.length); j++) {
        const q = reviewed[j];
        const r = reviewMap.get(q.id);
        if (!r) continue;

        const aiIssues = Array.isArray(r.issues) ? r.issues.filter(Boolean) : [];
        const updated = {
          ...q,
          section: r.suggestedSection || q.section,
          domain: r.suggestedDomain || q.domain,
          subskill: r.suggestedSubskill || q.subskill,
          stem: r.fixedStem ? String(r.fixedStem) : q.stem,
          correctAnswer: r.fixedCorrectAnswer ? String(r.fixedCorrectAnswer) : q.correctAnswer,
          explanation: r.explanation ? String(r.explanation) : q.explanation,
          // Reset stale pre-fix notes; normalizeQuestion will re-run localValidateQuestion on the updated fields
          reviewNotes: aiIssues,
          reviewStatus: r.status === 'needs_review' || aiIssues.length > 0 ? 'needs_review' : 'verified'
        };
        reviewed[j] = normalizeQuestion(updated, { deckId: q.deckId, deckName: q.deckName, page: q.page });
      }
    } catch (err) {
      if (signal?.aborted) break;
      // Non-fatal: keep extracted questions and mark note that self-review skipped this batch
      for (let j = i; j < Math.min(i + BATCH_SIZE, reviewed.length); j++) {
        reviewed[j].reviewStatus = 'needs_review';
        reviewed[j].reviewNotes.push(`Chưa chạy xong bước AI tự kiểm duyệt: ${err.message}`);
      }
    }
  }

  return reviewed;
}
