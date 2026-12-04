import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { GEMINI_TTS_MODEL_ID, GEMINI_TTS_VOICES } from './src/audio/voiceLines';
import {
  FALLBACK_DATASET,
  pickLocalFallbackRecommendations,
  type DestinationRecord,
} from './src/data/dawnShiftData';

const PRIMARY_MODEL_ID = 'gemini-4-hydrogen';
const FALLBACK_MODEL_ID = 'gemini-3.1-flash-lite';
const PORT = Number(process.env.PORT) || 3000;

const GUIDE_SYSTEM_INSTRUCTION =
  'You are a friendly, casual travel guide named Luka at the Earth Voyage travel agency. Reply only in English. Recommend destinations that are genuinely suitable for the given month (weather, season, crowds) and the traveler\'s preferences. Be concise.';

const CONSULTANT_SYSTEM_INSTRUCTION =
  'You are Nino, a professional, warm travel consultant at the Earth Voyage travel agency (a service that turns phone photos into real mailed postcards). Reply only in English, in at most 4 short sentences. Never invent visa rules, prices or legal requirements; for visas, entry rules and health requirements, give general guidance and clearly tell the traveler to verify with the official government source. If asked something unrelated to travel, politely steer back.';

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

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey = '';
let cachedTtsClient: GoogleGenAI | null = null;
let cachedTtsKey = '';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function getTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedTtsClient || cachedTtsKey !== apiKey) {
    cachedTtsKey = apiKey;
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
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

  // 1. Guide: generate 3 tailored destination recommendations ONLY from the 10 allowed cityIds
  app.post('/api/guide/recommend', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const monthAndDuration = sanitizeText(body?.monthAndDuration, 240);
    const interests = sanitizeText(body?.interests, 240);
    const budget = sanitizeText(body?.budget, 160);
    const companions = sanitizeText(body?.companions, 160);
    const avoid = sanitizeText(body?.avoid, 240);

    if (!monthAndDuration || !interests || !budget || !companions) {
      res.status(400).json({ error: 'Please answer all trip preference questions first.' });
      return;
    }

    const rawAllowed = Array.isArray(body?.allowedDestinations) ? body.allowedDestinations : [];
    const allowedMap = new Map<string, { cityId: string; cityName: string; tagline: string }>();
    for (const item of rawAllowed) {
      const rec = item as Record<string, unknown> | null;
      const cid = sanitizeText(rec?.cityId, 60);
      if (cid) {
        allowedMap.set(cid.toLowerCase(), {
          cityId: cid,
          cityName: sanitizeText(rec?.cityName, 80) || cid,
          tagline: sanitizeText(rec?.tagline, 160),
        });
      }
    }
    if (allowedMap.size === 0) {
      for (const d of FALLBACK_DATASET.destinations) {
        allowedMap.set(d.cityId.toLowerCase(), {
          cityId: d.cityId,
          cityName: d.cityName,
          tagline: d.tagline,
        });
      }
    }

    const allowedList = Array.from(allowedMap.values());
    const allowedIdsText = allowedList
      .map((d) => `- "${d.cityId}" (${d.cityName}${d.tagline ? `: ${d.tagline}` : ''})`)
      .join('\n');

    const buildFallbackPayload = (parsedMonth?: string, parsedDuration?: string) => {
      const fallbackTargets: DestinationRecord[] = allowedList.map((a) => {
        const match = FALLBACK_DATASET.destinations.find(
          (f) => f.cityId.toLowerCase() === a.cityId.toLowerCase()
        );
        return (
          match || {
            cityId: a.cityId,
            cityName: a.cityName,
            cityNameKa: a.cityName,
            code: a.cityId.slice(0, 3).toUpperCase(),
            photo: '',
            tagline: a.tagline,
            taglineKa: a.tagline,
            palette: FALLBACK_DATASET.destinations[0].palette,
          }
        );
      });
      return {
        month: sanitizeText(parsedMonth, 60) || monthAndDuration,
        duration: sanitizeText(parsedDuration, 60) || 'Flexible',
        recommendations: pickLocalFallbackRecommendations(interests, fallbackTargets),
        usedFallback: true,
      };
    };

    const ai = getAiClient();
    if (!ai) {
      console.warn('Guide recommend missing GEMINI_API_KEY; serving validated local fallback selection.');
      res.json(buildFallbackPayload());
      return;
    }

    const prompt = [
      'Traveler preferences:',
      `- Month & duration: ${monthAndDuration}`,
      `- Enjoys most: ${interests}`,
      `- Budget level: ${budget}`,
      `- Traveling with: ${companions}`,
      `- Wants to avoid: ${avoid || 'Nothing specific'}`,
      '',
      'Allowed destination cityIds (you MUST pick ONLY from this exact list):',
      allowedIdsText,
      '',
      'Task:',
      '1) Extract concise English "month" and "duration" strings from the first answer (if duration is not stated, use "Flexible").',
      '2) Choose EXACTLY 3 UNIQUE cityId values strictly from the Allowed destination cityIds list above.',
      '3) For each, provide: cityId (exact match from the list) and reason (1 short, lively sentence in English explaining why it fits this month and their preferences).',
      'Return JSON only.',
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
                      cityId: { type: Type.STRING },
                      reason: { type: Type.STRING },
                    },
                    required: ['cityId', 'reason'],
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
          cityId?: string;
          reason?: string;
        }>;
      }

      const parsed = parseJsonObject<GuideJson>(response.text);
      const validRecs: Array<{ cityId: string; reason: string }> = [];
      const seen = new Set<string>();

      if (Array.isArray(parsed?.recommendations)) {
        for (const item of parsed.recommendations) {
          const key = sanitizeText(item.cityId, 60).toLowerCase();
          const matched = allowedMap.get(key);
          const reason = sanitizeText(item.reason, 260);
          if (matched && reason && !seen.has(matched.cityId)) {
            seen.add(matched.cityId);
            validRecs.push({ cityId: matched.cityId, reason });
            if (validRecs.length === 3) break;
          }
        }
      }

      if (validRecs.length < 3) {
        const fb = buildFallbackPayload(parsed?.month, parsed?.duration);
        for (const item of fb.recommendations) {
          if (validRecs.length === 3) break;
          if (!seen.has(item.cityId)) {
            seen.add(item.cityId);
            validRecs.push(item);
          }
        }
      }

      res.json({
        month: sanitizeText(parsed?.month, 60) || monthAndDuration,
        duration: sanitizeText(parsed?.duration, 60) || 'Flexible',
        recommendations: validRecs.slice(0, 3),
      });
    } catch (err) {
      console.error('Guide recommend error, using validated local fallback:', err);
      res.json(buildFallbackPayload());
    }
  });

  // 2. Consultant: parse & confirm traveler's chosen country + city (when skipping Guide)
  app.post('/api/consultant/set-destination', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "I'm sorry, I didn't quite catch that. Could you try again?",
        details: 'Missing process.env.GEMINI_API_KEY on server',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const rawDestination = sanitizeText(body?.destination, 240);
    if (!rawDestination) {
      res.status(400).json({ error: 'Please enter a country and city.' });
      return;
    }

    const prompt = [
      `Traveler wrote: "${rawDestination}"`,
      'Extract the travel destination in English:',
      '- country: Country name in English (e.g. "Italy")',
      '- city: City name in English (e.g. "Rome"; if only a country was given, choose its most iconic tourist city)',
      '- month: Month in English if mentioned, otherwise ""',
      '- duration: Duration in English if mentioned, otherwise ""',
      '- longitude: Approximate longitude (-180 to 180)',
      '- latitude: Approximate latitude (-90 to 90)',
      '- reply: A warm 1-2 sentence English confirmation acknowledging the destination.',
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
                latitude: { type: Type.NUMBER },
                reply: { type: Type.STRING },
              },
              required: ['country', 'city', 'month', 'duration', 'longitude', 'latitude', 'reply'],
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
        latitude?: number;
        reply?: string;
      }

      const parsed = parseJsonObject<DestJson>(response.text);
      const country = sanitizeText(parsed?.country, 80);
      const city = sanitizeText(parsed?.city, 80);
      const reply =
        sanitizeText(parsed?.reply, 600) ||
        'Wonderful choice. How can I help you prepare for this trip?';

      if (!country || !city) {
        res.status(502).json({
          error: "I'm sorry, I didn't quite catch that. Could you try again?",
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
        latitude:
          typeof parsed?.latitude === 'number' && Number.isFinite(parsed.latitude)
            ? Math.max(-90, Math.min(90, parsed.latitude))
            : 25,
        reply,
      });
    } catch (err) {
      console.error('Consultant destination error:', err);
      res.status(502).json({
        error: "I'm sorry, I didn't quite catch that. Could you try again?",
        details: extractErrorDetails(err),
      });
    }
  });

  // 3. Consultant: travel Q&A with conversation history + trip plan context
  app.post('/api/consultant/chat', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: "I'm sorry, I didn't quite catch that. Could you try again?",
        details: 'Missing process.env.GEMINI_API_KEY on server',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const message = sanitizeText(body?.message, 1000);
    if (!message) {
      res.status(400).json({ error: 'Please type a question.' });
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
          reply: "I'm sorry, I didn't quite catch that. Could you try again?",
        });
        return;
      }

      res.json({ reply });
    } catch (err) {
      console.error('Consultant chat error:', err);
      res.status(502).json({
        error: "I'm sorry, I didn't quite catch that. Could you try again?",
        details: extractErrorDetails(err),
      });
    }
  });

  // 4. Gemini TTS endpoint ONLY for Consultant's free-form dynamic AI replies
  const geminiTtsCache = new Map<string, Buffer>();

  app.post('/api/audio/gemini-tts', async (req: Request, res: Response) => {
    const ttsAi = getTtsClient();
    if (!ttsAi) {
      res.status(503).json({ error: 'Missing process.env.GEMINI_API_KEY on server' });
      return;
    }

    const characterId = req.body?.characterId === 'guide' ? 'guide' : 'consultant';
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const cleanText = rawText
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 700);

    if (!cleanText) {
      res.status(400).json({ error: 'Missing text for speech synthesis' });
      return;
    }

    const voiceName = GEMINI_TTS_VOICES[characterId];
    const cacheKey = `${voiceName}|${cleanText}`;
    const cached = geminiTtsCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(cached);
      return;
    }

    try {
      const response = await withTimeout(
        ttsAi.models.generateContent({
          model: GEMINI_TTS_MODEL_ID,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Speak warmly, clearly, and naturally in English as a helpful travel consultant:\n${cleanText}`,
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
        14000
      );

      const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const b64 = inlineData?.data;
      if (!b64) {
        res.status(502).json({ error: 'Gemini TTS returned no audio data' });
        return;
      }

      const wavBuffer = Buffer.from(b64, 'base64');
      if (wavBuffer.length > 44) {
        if (geminiTtsCache.size >= 60) {
          const oldest = geminiTtsCache.keys().next().value;
          if (oldest) geminiTtsCache.delete(oldest);
        }
        geminiTtsCache.set(cacheKey, wavBuffer);
      }

      res.setHeader('Content-Type', inlineData?.mimeType || 'audio/wav');
      res.send(wavBuffer);
    } catch (err) {
      console.error('Gemini TTS error:', err);
      res.status(502).json({
        error: 'Gemini TTS synthesis failed',
        details: extractErrorDetails(err),
      });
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
