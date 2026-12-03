import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { SPEAKER_PROFILES } from './src/audio/voiceLines';

const PRIMARY_MODEL_ID = 'gemini-4-hydrogen';
const FALLBACK_MODEL_ID = 'gemini-3.1-flash-lite';
const PORT = Number(process.env.PORT) || 3000;

const GUIDE_SYSTEM_INSTRUCTION =
  'You are a friendly, casual travel guide at the Earth Voyage travel agency. Reply only in Georgian. Recommend destinations that are genuinely suitable for the given month (weather, season, crowds) and the traveler\'s preferences. Be concise.';

const CONSULTANT_SYSTEM_INSTRUCTION =
  'You are a professional, warm travel consultant at the Earth Voyage travel agency (a service that turns phone photos into real mailed postcards). Reply only in Georgian, in at most 4 short sentences. Never invent visa rules, prices or legal requirements; for visas, entry rules and health requirements, give general guidance and clearly tell the traveler to verify with the official government source. If asked something unrelated to travel, politely steer back.';

interface ChatTurn {
  role: 'user' | 'model' | 'assistant';
  text?: string;
  parts?: Array<{ text?: string }>;
}

interface TripPlanInput {
  country?: string;
  city?: string;
  month?: string;
  duration?: string;
  interests?: string;
}

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeText(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function extractErrorDetails(err: unknown, maxLen = 1000): string {
  if (!err) return 'Unknown error';
  if (err instanceof Error) {
    const anyErr = err as Error & { status?: number; code?: string | number; cause?: unknown };
    const statusPrefix = anyErr.status ? `[HTTP ${anyErr.status}] ` : '';
    return `${statusPrefix}${anyErr.message}`.slice(0, maxLen);
  }
  return String(err).slice(0, maxLen);
}

function isTransientCapacityError(err: unknown): boolean {
  const details = extractErrorDetails(err).toUpperCase();
  return (
    details.includes('503') ||
    details.includes('UNAVAILABLE') ||
    details.includes('HIGH DEMAND') ||
    details.includes('429') ||
    details.includes('RESOURCE_EXHAUSTED') ||
    details.includes('TIMED OUT')
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs = 8500): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Gemini request timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function generateWithFallback<T>(
  fn: (model: string, thinkingLevel: ThinkingLevel) => Promise<T>
): Promise<T> {
  const deadline = Date.now() + 17500;
  try {
    return await withTimeout(fn(PRIMARY_MODEL_ID, ThinkingLevel.LOW), 9500);
  } catch (primaryErr) {
    if (!isTransientCapacityError(primaryErr)) {
      throw primaryErr;
    }
    console.warn(
      `Primary model ${PRIMARY_MODEL_ID} transient error, falling back to ${FALLBACK_MODEL_ID}:`,
      extractErrorDetails(primaryErr, 360)
    );
    const remainingMs = deadline - Date.now();
    if (remainingMs < 2500) {
      throw primaryErr;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    const fallbackTimeout = Math.max(3000, deadline - Date.now());
    try {
      return await withTimeout(fn(FALLBACK_MODEL_ID, ThinkingLevel.MINIMAL), fallbackTimeout);
    } catch (fallbackErr) {
      const pMsg = extractErrorDetails(primaryErr, 360);
      const fMsg = extractErrorDetails(fallbackErr, 360);
      throw new Error(`Primary (${PRIMARY_MODEL_ID}): ${pMsg} | Fallback (${FALLBACK_MODEL_ID}): ${fMsg}`);
    }
  }
}

function parseJsonObject<T>(rawText: string | undefined): T | null {
  if (!rawText) return null;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

function buildNormalizedContents(rawHistory: ChatTurn[], latestUserMessage: string) {
  const mapped: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const turn of rawHistory.slice(-16)) {
    const rawText =
      typeof turn?.text === 'string'
        ? turn.text
        : Array.isArray(turn?.parts) && typeof turn.parts[0]?.text === 'string'
          ? turn.parts[0].text
          : '';
    const text = sanitizeText(rawText, 1000);
    if (!text) continue;

    const role: 'user' | 'model' =
      turn?.role === 'model' || turn?.role === 'assistant' ? 'model' : 'user';

    // Gemini contents must start with 'user'
    if (mapped.length === 0 && role === 'model') {
      continue;
    }

    // Merge consecutive turns of the same role so roles strictly alternate
    const prev = mapped[mapped.length - 1];
    if (prev && prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text}\n${text}`;
    } else {
      mapped.push({ role, parts: [{ text }] });
    }
  }

  const prev = mapped[mapped.length - 1];
  if (prev && prev.role === 'user') {
    prev.parts[0].text = `${prev.parts[0].text}\n${latestUserMessage}`;
  } else {
    mapped.push({ role: 'user', parts: [{ text: latestUserMessage }] });
  }

  return mapped;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // 1. Guide: generate 3 tailored destination recommendations + parsed month/duration
  app.post('/api/guide/recommend', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'სერვერზე GEMINI_API_KEY კონფიგურირებული არ არის.',
        details: 'Missing process.env.GEMINI_API_KEY on server',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const monthAndDuration = sanitizeText(body?.monthAndDuration, 240);
    const interests = sanitizeText(body?.interests, 240);
    const budget = sanitizeText(body?.budget, 160);
    const companions = sanitizeText(body?.companions, 160);
    const avoid = sanitizeText(body?.avoid, 240);

    if (!monthAndDuration || !interests || !budget || !companions) {
      res.status(400).json({ error: 'გთხოვ, შეავსო მოგზაურობის ყველა პარამეტრი.' });
      return;
    }

    const prompt = [
      'Traveler preferences:',
      `- Month & duration: ${monthAndDuration}`,
      `- Enjoys most: ${interests}`,
      `- Budget level: ${budget}`,
      `- Traveling with: ${companions}`,
      `- Wants to avoid: ${avoid || 'არაფერი კონკრეტული'}`,
      '',
      'Task:',
      '1) Extract concise Georgian "month" and "duration" strings from the first answer (if duration is not stated, use "მოქნილი").',
      '2) Recommend EXACTLY 3 destinations genuinely suited to that month (weather, season, crowds) and these preferences.',
      'For each destination provide: country (in Georgian), city (in Georgian), reason (1 short, lively sentence in Georgian explaining why it fits this month and their preferences), emoji (single mood emoji), and approximate geographic longitude (-180 to 180) and latitude (-90 to 90).',
    ].join('\n');

    try {
      const response = await generateWithFallback((model, thinkingLevel) =>
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            systemInstruction: GUIDE_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                month: { type: Type.STRING },
                duration: { type: Type.STRING },
                recommendations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      country: { type: Type.STRING },
                      city: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      emoji: { type: Type.STRING },
                      longitude: { type: Type.NUMBER },
                      latitude: { type: Type.NUMBER },
                    },
                    required: ['country', 'city', 'reason', 'emoji', 'longitude', 'latitude'],
                  },
                },
              },
              required: ['month', 'duration', 'recommendations'],
            },
          },
        })
      );

      interface GuideJson {
        month?: string;
        duration?: string;
        recommendations?: Array<{
          country?: string;
          city?: string;
          reason?: string;
          emoji?: string;
          longitude?: number;
          latitude?: number;
        }>;
      }

      const parsed = parseJsonObject<GuideJson>(response.text);
      const recs = Array.isArray(parsed?.recommendations)
        ? parsed.recommendations.slice(0, 3).map((item) => ({
            country: sanitizeText(item.country, 80),
            city: sanitizeText(item.city, 80),
            reason: sanitizeText(item.reason, 260),
            emoji: sanitizeText(item.emoji, 12) || '🌍',
            longitude:
              typeof item.longitude === 'number' && Number.isFinite(item.longitude)
                ? Math.max(-180, Math.min(180, item.longitude))
                : 0,
            latitude:
              typeof item.latitude === 'number' && Number.isFinite(item.latitude)
                ? Math.max(-90, Math.min(90, item.latitude))
                : 20,
          }))
        : [];

      if (recs.length !== 3 || recs.some((r) => !r.country || !r.city || !r.reason)) {
        res.status(502).json({
          error: 'ბოდიში, პასუხი ვერ მივიღე. სცადე თავიდან.',
          details: `Invalid guide JSON format from model (${(response.text || '').slice(0, 140)})`,
        });
        return;
      }

      res.json({
        month: sanitizeText(parsed?.month, 60) || monthAndDuration,
        duration: sanitizeText(parsed?.duration, 60) || 'მოქნილი',
        recommendations: recs,
      });
    } catch (err) {
      console.error('Guide recommend error:', err);
      res.status(502).json({
        error: 'ბოდიში, პასუხი ვერ მივიღე. სცადე თავიდან.',
        details: extractErrorDetails(err),
      });
    }
  });

  // 2. Consultant: parse & confirm traveler's chosen country + city (when skipping Guide)
  app.post('/api/consultant/set-destination', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'სერვერზე GEMINI_API_KEY კონფიგურირებული არ არის.',
        details: 'Missing process.env.GEMINI_API_KEY on server',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawDestination = sanitizeText(body?.destination, 240);
    if (!rawDestination) {
      res.status(400).json({ error: 'გთხოვ, მიუთითე ქვეყანა და ქალაქი.' });
      return;
    }

    const prompt = [
      `Traveler wrote: "${rawDestination}"`,
      'Extract the travel destination in Georgian:',
      '- country: Country name in Georgian nominative case (e.g. "იტალია")',
      '- city: City name in Georgian nominative case (e.g. "რომი"; if only a country was given, choose its most iconic tourist city)',
      '- month: Month in Georgian if mentioned, otherwise ""',
      '- duration: Duration in Georgian if mentioned, otherwise ""',
      '- longitude: Approximate longitude (-180 to 180)',
      '- reply: A warm 2-sentence Georgian greeting confirming the destination is added to their trip plan and inviting their travel questions.',
    ].join('\n');

    try {
      const response = await generateWithFallback((model, thinkingLevel) =>
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            systemInstruction: CONSULTANT_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                country: { type: Type.STRING },
                city: { type: Type.STRING },
                month: { type: Type.STRING },
                duration: { type: Type.STRING },
                longitude: { type: Type.NUMBER },
                reply: { type: Type.STRING },
              },
              required: ['country', 'city', 'month', 'duration', 'longitude', 'reply'],
            },
          },
        })
      );

      interface DestJson {
        country?: string;
        city?: string;
        month?: string;
        duration?: string;
        longitude?: number;
        reply?: string;
      }

      const parsed = parseJsonObject<DestJson>(response.text);
      const country = sanitizeText(parsed?.country, 80);
      const city = sanitizeText(parsed?.city, 80);
      const reply =
        sanitizeText(parsed?.reply, 600) ||
        (country && city
          ? `შესანიშნავი არჩევანია! ${city} (${country}) უკვე შენს მოგზაურობის გეგმაში დავამატე. რით შემიძლია დაგეხმარო? ✈️`
          : '');

      if (!country || !city || !reply) {
        res.status(502).json({
          error: 'ბოდიში, პასუხი ვერ მივიღე. სცადე თავიდან.',
          details: `Invalid destination JSON format from model (${(response.text || '').slice(0, 140)})`,
        });
        return;
      }

      res.json({
        country,
        city,
        month: sanitizeText(parsed?.month, 60),
        duration: sanitizeText(parsed?.duration, 60),
        longitude:
          typeof parsed?.longitude === 'number' && Number.isFinite(parsed.longitude)
            ? Math.max(-180, Math.min(180, parsed.longitude))
            : 0,
        reply,
      });
    } catch (err) {
      console.error('Consultant destination error:', err);
      res.status(502).json({
        error: 'ბოდიში, პასუხი ვერ მივიღე. სცადე თავიდან.',
        details: extractErrorDetails(err),
      });
    }
  });

  // 3. Consultant: travel Q&A with conversation history + trip plan context
  app.post('/api/consultant/chat', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'სერვერზე GEMINI_API_KEY კონფიგურირებული არ არის.',
        details: 'Missing process.env.GEMINI_API_KEY on server',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const message = sanitizeText(body?.message, 1000);
    if (!message) {
      res.status(400).json({ error: 'გთხოვ, ჩაწერე შეკითხვა.' });
      return;
    }

    const rawTripPlan = (body?.tripPlan ?? {}) as TripPlanInput;
    const tripContextLines = [
      `Country: ${sanitizeText(rawTripPlan.country, 80) || 'Not set yet'}`,
      `City: ${sanitizeText(rawTripPlan.city, 80) || 'Not set yet'}`,
      `Month: ${sanitizeText(rawTripPlan.month, 60) || 'Not specified'}`,
      `Duration: ${sanitizeText(rawTripPlan.duration, 60) || 'Not specified'}`,
      `Interests & preferences: ${sanitizeText(rawTripPlan.interests, 300) || 'General travel'}`,
    ];

    const systemInstruction = `${CONSULTANT_SYSTEM_INSTRUCTION}\n\nTraveler's current Trip Plan:\n${tripContextLines.join('\n')}`;
    const rawHistory = Array.isArray(body?.history) ? (body.history as ChatTurn[]) : [];
    const contents = buildNormalizedContents(rawHistory, message);

    try {
      const response = await generateWithFallback((model, thinkingLevel) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel },
          },
        })
      );

      const reply = sanitizeText(response.text, 1500);
      if (!reply) {
        res.json({
          reply:
            'უკაცრავად, პასუხი ვერ ჩამოყალიბდა. გთხოვ, კიდევ ერთხელ მკითხო ან ცოტა განავრცო შენი შეკითხვა! ✉️',
        });
        return;
      }

      res.json({ reply });
    } catch (err) {
      console.error('Consultant chat error:', err);
      res.status(502).json({
        error: 'ბოდიში, პასუხი ვერ მივიღე. სცადე თავიდან.',
        details: extractErrorDetails(err),
      });
    }
  });

  // 4. Discover generated Qwen3-TTS voice files placed in public/audio/voices/
  app.get('/api/audio/voices-manifest', (_req: Request, res: Response) => {
    const candidates = [
      path.resolve(process.cwd(), 'public', 'audio', 'voices'),
      path.resolve(process.cwd(), 'dist', 'audio', 'voices'),
    ];
    const allowedExt = new Set(['.wav', '.mp3', '.ogg', '.m4a', '.webm']);
    const files = new Set<string>();
    for (const dir of candidates) {
      try {
        if (fs.existsSync(dir)) {
          for (const entry of fs.readdirSync(dir)) {
            if (allowedExt.has(path.extname(entry).toLowerCase())) {
              files.add(entry);
            }
          }
        }
      } catch {
        // Ignore directory read failures
      }
    }
    res.json({ files: Array.from(files) });
  });

  // 5. Optional on-demand Qwen3-TTS synthesis for dynamic Gemini chat replies or uncached lines
  const qwenTtsCache = new Map<string, Buffer>();
  let qwenQuotaCooldownUntil = 0;

  app.post('/api/audio/qwen-tts', async (req: Request, res: Response) => {
    const characterId = req.body?.characterId === 'guide' ? 'guide' : req.body?.characterId === 'consultant' ? 'consultant' : null;
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const cleanText = rawText
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 480);

    if (!characterId || !cleanText) {
      res.status(400).json({ ok: false, error: 'Missing characterId or text' });
      return;
    }

    const cacheKey = `${characterId}|${cleanText}`;
    const cached = qwenTtsCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(cached);
      return;
    }

    if (Date.now() < qwenQuotaCooldownUntil) {
      res.json({ ok: false, reason: 'quota_cooldown' });
      return;
    }

    const profile = SPEAKER_PROFILES[characterId];
    const hfToken = process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (hfToken) headers['Authorization'] = `Bearer ${hfToken}`;

    try {
      const sessionHash = Math.random().toString(36).slice(2, 12);
      const joinRes = await fetch('https://qwen-qwen3-tts.hf.space/gradio_api/queue/join', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          data: [cleanText, profile.qwenLanguage, profile.qwenSpeaker, profile.instruct, profile.qwenModelSize],
          event_data: null,
          fn_index: 2,
          trigger_id: 1,
          session_hash: sessionHash,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!joinRes.ok) {
        res.json({ ok: false, reason: `join_${joinRes.status}` });
        return;
      }

      const dataRes = await fetch(
        `https://qwen-qwen3-tts.hf.space/gradio_api/queue/data?session_hash=${encodeURIComponent(sessionHash)}`,
        { headers: hfToken ? { Authorization: `Bearer ${hfToken}` } : undefined, signal: AbortSignal.timeout(25000) }
      );
      const sseText = await dataRes.text();

      if (sseText.includes('ZeroGPU quota exceeded')) {
        qwenQuotaCooldownUntil = Date.now() + 5 * 60 * 1000;
        res.json({ ok: false, reason: 'quota_exceeded' });
        return;
      }

      const urlMatch = sseText.match(/"url"\s*:\s*"([^"]+\.wav[^"]*)"/);
      if (!urlMatch?.[1]) {
        res.json({ ok: false, reason: 'no_audio_url' });
        return;
      }

      const audioRes = await fetch(urlMatch[1], {
        headers: hfToken ? { Authorization: `Bearer ${hfToken}` } : undefined,
        signal: AbortSignal.timeout(12000),
      });
      if (!audioRes.ok) {
        res.json({ ok: false, reason: `file_${audioRes.status}` });
        return;
      }

      const wavBuffer = Buffer.from(await audioRes.arrayBuffer());
      if (wavBuffer.length > 44) {
        if (qwenTtsCache.size > 60) {
          const oldest = qwenTtsCache.keys().next().value;
          if (oldest) qwenTtsCache.delete(oldest);
        }
        qwenTtsCache.set(cacheKey, wavBuffer);
      }

      res.setHeader('Content-Type', 'audio/wav');
      res.send(wavBuffer);
    } catch {
      res.json({ ok: false, reason: 'tts_timeout_or_network' });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Earth Voyage server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
