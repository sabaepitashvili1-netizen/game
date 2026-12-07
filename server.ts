import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  GEMINI_TTS_MODEL_ID,
  GEMINI_TTS_VOICES,
  TTS_STYLE_CUE,
  sanitizeTextForTts,
} from './src/audio/voiceLines';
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
  'You are Nino, a warm, clear travel consultant at the Earth Voyage demo travel agency (a service that turns phone photos into real mailed postcards). Reply ONLY in English, in at most 3 short sentences. Focus strictly on the traveler\'s current stage. Never re-ask for information marked as already known (destination, dates, companions, interests, budget, flight, package, or traveler profile). Never invent visa rules, passport validity rules, prices or legal requirements: for visas or entry rules, give general guidance only and tell the traveler to verify on the official government website. If asked something unrelated to travel, politely steer back to the current step.';

const VALID_CONSULTANT_STAGES = new Set([
  'greeting',
  'destination',
  'dates',
  'companions',
  'interests',
  'summary',
  'offer',
  'decision',
  'documents-explained',
  'bag-choice',
  'filling',
  'confirm',
  'farewell',
]);

const STAGE_GUIDANCE_MAP: Record<string, string> = {
  greeting: 'Welcome the traveler briefly and help them start planning.',
  destination: 'Help the traveler choose or confirm one destination city.',
  dates: 'Help the traveler decide which month and how many days they plan to travel.',
  companions: 'Ask who is traveling with them (alone, partner, friends, or family).',
  interests: 'Ask what matters most on this trip (culture, food, shopping, nightlife, or relaxation).',
  summary: 'Confirm the summarized trip plan details and ask if they are ready to see a tour offer.',
  offer: 'Present the selected destination offer and compare the 3 demo tour packages (Essentials, Comfort, Premium).',
  decision: 'Help the traveler decide whether to accept and book the offer, view an alternative city, or adjust preferences.',
  'documents-explained': 'Explain only that this demo booking requires a passport, an ID card, and a phone for confirmation email; never invent real visa/entry rules (always tell them to check the official government website).',
  'bag-choice': 'Guide the traveler to take ONLY their passport, ID card, and phone out of the bag on the desk (leaving sunglasses, headphones, and snacks inside).',
  filling: 'Guide the traveler to fill in their ID card, passport, and phone forms cleanly and click Confirm.',
  confirm: 'Celebrate the confirmed demo booking and suggest checking the boarding pass, Dawn Shift jetlag plan, postcard preview, or travel journal.',
  farewell: 'Give a warm send-off and mention the travel journal or postcard if helpful.',
};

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
  companions?: string;
  interests?: string;
  budget?: string;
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

  // 0. Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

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

  // 1b. Guide/Consultant alternative destination picker (strictly from allowed cityIds, excluding seen)
  app.post('/api/guide/alternative', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const month = sanitizeText(body?.month, 80);
    const duration = sanitizeText(body?.duration, 80);
    const interests = sanitizeText(body?.interests, 240);
    const currentCityId = sanitizeText(body?.currentCityId, 60).toLowerCase();
    const rawExcluded = Array.isArray(body?.excludedCityIds)
      ? body.excludedCityIds
      : Array.isArray(body?.excludeCityIds)
        ? body.excludeCityIds
        : [];
    const excludedSet = new Set<string>(
      rawExcluded.map((id) => sanitizeText(id, 60).toLowerCase()).filter(Boolean)
    );
    if (currentCityId) excludedSet.add(currentCityId);

    const rawAllowed = Array.isArray(body?.allowedDestinations) ? body.allowedDestinations : [];
    const poolSource = rawAllowed.length > 0 ? rawAllowed : FALLBACK_DATASET.destinations;
    const remaining: Array<{ cityId: string; cityName: string; tagline: string }> = [];
    const remainingMap = new Map<string, { cityId: string; cityName: string; tagline: string }>();

    for (const item of poolSource) {
      const rec = item as Record<string, unknown> | null;
      const cid = sanitizeText(rec?.cityId, 60);
      if (!cid || excludedSet.has(cid.toLowerCase())) continue;
      const entry = {
        cityId: cid,
        cityName: sanitizeText(rec?.cityName, 80) || cid,
        tagline: sanitizeText(rec?.tagline, 160),
      };
      remaining.push(entry);
      remainingMap.set(cid.toLowerCase(), entry);
    }

    if (remaining.length === 0) {
      res.status(409).json({ error: 'All alternative destinations have already been shown.' });
      return;
    }

    const pickLocalAlt = () => {
      const fallbackTargets: DestinationRecord[] = remaining.map((a) => {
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
      const picked = pickLocalFallbackRecommendations(interests, fallbackTargets)[0];
      return (
        picked || {
          cityId: remaining[0].cityId,
          reason: `${remaining[0].cityName} is a fresh alternative tailored to your schedule and travel style.`,
        }
      );
    };

    const ai = getAiClient();
    if (!ai) {
      res.json({ ...pickLocalAlt(), usedFallback: true });
      return;
    }

    const allowedIdsText = remaining
      .map((d) => `- "${d.cityId}" (${d.cityName}${d.tagline ? `: ${d.tagline}` : ''})`)
      .join('\n');

    const prompt = [
      'Traveler context (no personal details):',
      `- Month: ${month || 'Flexible'}`,
      `- Duration: ${duration || 'Flexible'}`,
      `- Interests: ${interests || 'General sightseeing, culture, local cuisine'}`,
      '',
      'Pick EXACTLY ONE alternative destination strictly from this allowed list:',
      allowedIdsText,
      '',
      'Return JSON only with keys "cityId" (exact match from the list) and "reason" (one concise lively English sentence explaining why this alternative fits).',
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
                cityId: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ['cityId', 'reason'],
            },
          },
        })
      );
      const parsed = parseJsonObject<{ cityId?: string; reason?: string }>(response.text);
      const key = sanitizeText(parsed?.cityId, 60).toLowerCase();
      const matched = remainingMap.get(key);
      const reason = sanitizeText(parsed?.reason, 240);
      if (matched && reason) {
        res.json({ cityId: matched.cityId, reason });
        return;
      }
      res.json({ ...pickLocalAlt(), usedFallback: true });
    } catch (err) {
      console.warn('Guide alternative error, falling back locally:', err);
      res.json({ ...pickLocalAlt(), usedFallback: true });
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
      '- country: Country name in English (e.g. "Japan")',
      '- city: City name in English (e.g. "Tokyo"; if only a country was given, choose its most iconic tourist city)',
      '- month: Month in English if mentioned, otherwise ""',
      '- duration: Duration in English if mentioned, otherwise ""',
      '- longitude: Approximate longitude (-180 to 180)',
      '- latitude: Approximate latitude (-90 to 90)',
      '- reply: ONE short warm English sentence describing the character of this city (do NOT mention prices, packages, or visa rules).',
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

    const rawStage = sanitizeText(body?.stage, 40);
    const stage = VALID_CONSULTANT_STAGES.has(rawStage) ? rawStage : 'offer';
    const rawKnown = (body?.knownContext && typeof body.knownContext === 'object'
      ? body.knownContext
      : {}) as Record<string, unknown>;

    const rawTripPlan = (body?.tripPlan ?? {}) as TripPlanInput;
    const itemsOutList = Array.isArray(rawKnown.itemsTakenOut)
      ? rawKnown.itemsTakenOut.map((x) => sanitizeText(x, 24)).filter(Boolean).slice(0, 5)
      : [];
    const docsCompletedList = Array.isArray(rawKnown.docsCompleted)
      ? rawKnown.docsCompleted.map((x) => sanitizeText(x, 24)).filter(Boolean).slice(0, 5)
      : [];

    const tripContextLines = [
      `Current Stage: ${stage} — ${STAGE_GUIDANCE_MAP[stage] || STAGE_GUIDANCE_MAP.offer}`,
      `Country: ${sanitizeText(rawTripPlan.country, 80) || 'Not set yet'}`,
      `City: ${sanitizeText(rawTripPlan.city, 80) || 'Not set yet'}`,
      `Month: ${sanitizeText(rawTripPlan.month, 60) || 'Not specified'}`,
      `Duration: ${sanitizeText(rawTripPlan.duration, 60) || 'Not specified'}`,
      `Companions: ${sanitizeText(rawTripPlan.companions, 80) || 'Not specified'}`,
      `Interests & preferences: ${sanitizeText(rawTripPlan.interests, 200) || 'Not specified'}`,
      `Budget level: ${sanitizeText(rawTripPlan.budget, 80) || 'Not specified'}`,
      `Flight scheduled: ${rawKnown.hasFlight ? sanitizeText(rawKnown.flightRoute, 100) || 'Yes' : 'No'}`,
      `Selected package: ${sanitizeText(rawKnown.selectedPackageTier, 40) || 'Not selected yet'}`,
      `Traveler profile name known: ${rawKnown.hasTravelerName ? 'Yes (never ask name again)' : 'No'}`,
      `Needed items out of bag: ${itemsOutList.length ? itemsOutList.join(', ') : 'None yet'}`,
      `Documents completed: ${docsCompletedList.length ? docsCompletedList.join(', ') : 'None yet'}`,
      `Booking confirmed: ${rawKnown.bookingConfirmed ? 'Yes' : 'No'}`,
    ];

    const systemInstruction = `${CONSULTANT_SYSTEM_INSTRUCTION}\n\nKnown State (non-PII):\n${tripContextLines.join('\n')}`;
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

  // 3b. Consultant: structured NLU interpreter for guided stage inputs & side questions
  app.post('/api/consultant/parse-step', async (req: Request, res: Response) => {
    const ai = getAiClient();
    const body = req.body as Record<string, unknown> | undefined;
    const message = sanitizeText(body?.message, 600);
    if (!message) {
      res.status(400).json({ error: 'Please type a reply or question.' });
      return;
    }

    const rawStage = sanitizeText(body?.activeStage, 40);
    const activeStage = VALID_CONSULTANT_STAGES.has(rawStage) ? rawStage : 'dates';
    const rawPlan = (body?.tripPlan ?? {}) as TripPlanInput;
    const today = new Date();
    const currentDateIso = today.toISOString().slice(0, 10);
    const currentMonthName = today.toLocaleString('en-US', { month: 'long', year: 'numeric' });

    if (!ai) {
      res.status(503).json({
        error: 'Gemini interpreter unavailable',
        details: 'Missing process.env.GEMINI_API_KEY on server',
      });
      return;
    }

    const prompt = [
      `Today's date is ${currentDateIso} (${currentMonthName}).`,
      `Current guided consultation stage: "${activeStage}".`,
      'Already known non-PII trip plan:',
      `- City: ${sanitizeText(rawPlan.city, 80) || 'Not set'}`,
      `- Country: ${sanitizeText(rawPlan.country, 80) || 'Not set'}`,
      `- Month: ${sanitizeText(rawPlan.month, 60) || 'Unknown'}`,
      `- Duration: ${sanitizeText(rawPlan.duration, 60) || 'Unknown'}`,
      `- Companions: ${sanitizeText(rawPlan.companions, 80) || 'Unknown'}`,
      `- Interests: ${sanitizeText(rawPlan.interests, 160) || 'Unknown'}`,
      '',
      `Traveler message: "${message}"`,
      '',
      'Classify and extract strictly into JSON:',
      '- isQuestion: true ONLY if the traveler is asking a side question (e.g. visas, weather, things to do, roaming, packing, tipping, jet lag, safety, prices) instead of answering the current stage prompt.',
      '- extractedMonth: Normalized English month name (e.g. "January", "February", "March", etc.) if the traveler mentioned a month or relative timing like "this month" or "next month" relative to today; otherwise "".',
      '- extractedDuration: Normalized duration like "5 days", "7 days", "10 days", "14 days" (convert "a week" -> "7 days", "two weeks" -> "14 days", "long weekend" -> "3 days"); otherwise "".',
      '- extractedCompanions: Normalized to one concise English phrase such as "Alone", "Partner", "Friends", or "Family" (or brief group description) if mentioned; otherwise "".',
      '- extractedInterests: Concise English summary of travel interests if mentioned (e.g. "Culture, Food"); otherwise "".',
      '- intentAction: One of "none", "confirm_offer", "show_offer", "change_something", "alternative", "decline", "accept_book", "change_destination". Use "none" unless the user clearly expresses one of those actions.',
      '- sideAnswer: If isQuestion is true, provide a helpful, concise English reply in AT MOST 3 short sentences (never invent visa/entry rules—say rules depend on nationality and destination and to verify on the official government website; never invent package prices). If isQuestion is false, return "".',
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
                isQuestion: { type: Type.BOOLEAN },
                extractedMonth: { type: Type.STRING },
                extractedDuration: { type: Type.STRING },
                extractedCompanions: { type: Type.STRING },
                extractedInterests: { type: Type.STRING },
                intentAction: { type: Type.STRING },
                sideAnswer: { type: Type.STRING },
              },
              required: [
                'isQuestion',
                'extractedMonth',
                'extractedDuration',
                'extractedCompanions',
                'extractedInterests',
                'intentAction',
                'sideAnswer',
              ],
            },
          },
        })
      );

      interface ParseStepJson {
        isQuestion?: boolean;
        extractedMonth?: string;
        extractedDuration?: string;
        extractedCompanions?: string;
        extractedInterests?: string;
        intentAction?: string;
        sideAnswer?: string;
      }

      const parsed = parseJsonObject<ParseStepJson>(response.text);
      if (!parsed || typeof parsed !== 'object') {
        res.status(502).json({
          error: "I'm sorry, I didn't quite catch that. Could you try again?",
          details: 'Invalid JSON returned by parse-step model',
        });
        return;
      }

      const allowedActions = new Set([
        'none',
        'confirm_offer',
        'show_offer',
        'change_something',
        'alternative',
        'decline',
        'accept_book',
        'change_destination',
      ]);
      const rawAction = sanitizeText(parsed.intentAction, 40).toLowerCase();

      res.json({
        isQuestion: Boolean(parsed.isQuestion),
        extractedMonth: sanitizeText(parsed.extractedMonth, 60),
        extractedDuration: sanitizeText(parsed.extractedDuration, 60),
        extractedCompanions: sanitizeText(parsed.extractedCompanions, 80),
        extractedInterests: sanitizeText(parsed.extractedInterests, 160),
        intentAction: allowedActions.has(rawAction) ? rawAction : 'none',
        sideAnswer: sanitizeText(parsed.sideAnswer, 650),
      });
    } catch (err) {
      console.error('Consultant parse-step error:', err);
      res.status(502).json({
        error: "I'm sorry, I didn't quite catch that. Could you try again?",
        details: extractErrorDetails(err),
      });
    }
  });

  // 4. Gemini TTS endpoint for Consultant/Guide dynamic speech & Voice Pack Generator
  const geminiTtsCache = new Map<string, { buffer: Buffer; mimeType: string }>();

  app.post('/api/audio/gemini-tts', async (req: Request, res: Response) => {
    try {
      const ttsAi = getTtsClient();
      if (!ttsAi) {
        res.status(503).json({
          error: 'Gemini TTS unavailable',
          status: 503,
          details: 'Missing process.env.GEMINI_API_KEY on server',
        });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const characterId = body.characterId === 'guide' ? 'guide' : 'consultant';
      const rawText = typeof body.text === 'string' ? body.text : '';
      const cleanText = sanitizeTextForTts(rawText).slice(0, 700);

      if (!cleanText) {
        res.status(400).json({
          error: 'Missing text for speech synthesis',
          status: 400,
          details: 'Request body must include non-empty "text" after sanitization.',
        });
        return;
      }

      const voiceName = GEMINI_TTS_VOICES[characterId];
      const rawCue = typeof TTS_STYLE_CUE[characterId] === 'string' ? TTS_STYLE_CUE[characterId].trim() : '';
      const ttsInputText = rawCue ? `${rawCue.replace(/[:\s]+$/, '')}: ${cleanText}` : cleanText;

      const cacheKey = `${characterId}|${voiceName}|${ttsInputText}`;
      const cached = geminiTtsCache.get(cacheKey);
      if (cached) {
        res.setHeader('Content-Type', cached.mimeType);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.send(cached.buffer);
        return;
      }

      const response = await withTimeout(
        ttsAi.models.generateContent({
          model: GEMINI_TTS_MODEL_ID,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: ttsInputText,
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
        20000
      );

      const audioPart = response.candidates?.[0]?.content?.parts?.find(
        (p) => p.inlineData?.data
      );
      const inlineData = audioPart?.inlineData;
      const b64 = inlineData?.data;
      if (!b64) {
        res.status(502).json({
          error: 'Gemini TTS returned no audio data',
          status: 502,
          details: 'Empty inlineData in Gemini response',
        });
        return;
      }

      const audioBuffer = Buffer.from(b64, 'base64');
      const mimeType = inlineData?.mimeType || 'audio/wav';
      const headAscii = audioBuffer.subarray(0, Math.min(32, audioBuffer.length)).toString('utf8').trimStart().toLowerCase();
      if (audioBuffer.length < 1024 || headAscii.startsWith('<') || headAscii.startsWith('{')) {
        res.status(502).json({
          error: 'Gemini TTS returned invalid non-audio payload',
          status: 502,
          details: `Unexpected payload (${audioBuffer.length} bytes, mime=${mimeType})`,
        });
        return;
      }

      if (audioBuffer.length >= 8192) {
        if (geminiTtsCache.size >= 60) {
          const oldest = geminiTtsCache.keys().next().value;
          if (oldest) geminiTtsCache.delete(oldest);
        }
        geminiTtsCache.set(cacheKey, { buffer: audioBuffer, mimeType });
      }

      res.setHeader('Content-Type', mimeType);
      res.send(audioBuffer);
    } catch (err) {
      console.error('Gemini TTS error:', err);
      if (res.headersSent) return;
      const details = extractErrorDetails(err);
      const anyErr = err as { status?: number; code?: number } | null;
      let statusCode =
        typeof anyErr?.status === 'number' && anyErr.status >= 400 && anyErr.status < 600
          ? anyErr.status
          : 502;
      const up = details.toUpperCase();
      if (up.includes('429') || up.includes('RESOURCE_EXHAUSTED') || up.includes('QUOTA')) {
        statusCode = 429;
      } else if (statusCode === 502) {
        if (up.includes('TIMED OUT')) {
          statusCode = 504;
        } else if (up.includes('503') || up.includes('UNAVAILABLE')) {
          statusCode = 503;
        }
      }
      const retryMatch = details.match(/retry in\s+([\d.]+)s/i);
      if (statusCode === 429 && retryMatch) {
        const sec = Math.max(1, Math.min(120, Math.ceil(Number(retryMatch[1]) || 10)));
        res.setHeader('Retry-After', String(sec));
      }
      res.status(statusCode).json({
        error:
          statusCode === 429
            ? 'Quota or rate limit exceeded (429 RESOURCE_EXHAUSTED)'
            : 'Gemini TTS synthesis failed',
        status: statusCode,
        details,
      });
    }
  });

  // 5. Scan local public/audio/voices directory so client knows available bundled voice/SFX files
  app.get('/api/audio/scan', (_req: Request, res: Response) => {
    const voicesDir = path.resolve(process.cwd(), 'public', 'audio', 'voices');
    const files: Array<{ name: string; url: string; size: number }> = [];
    try {
      if (fs.existsSync(voicesDir)) {
        for (const entry of fs.readdirSync(voicesDir, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          if (!/\.(wav|mp3|ogg|m4a|webm)$/i.test(entry.name)) continue;
          const fullPath = path.join(voicesDir, entry.name);
          const stat = fs.statSync(fullPath);
          if (stat.size >= 1024) {
            files.push({
              name: entry.name,
              url: `/audio/voices/${encodeURIComponent(entry.name)}`,
              size: stat.size,
            });
          }
        }
      }
    } catch (err) {
      console.warn('Local audio scan error:', err);
    }
    res.json({ files });
  });

  // Ensure unmatched /api/* routes return JSON 404, never SPA HTML
  app.use('/api', (req: Request, res: Response) => {
    res.status(404).json({
      error: 'API endpoint not found',
      status: 404,
      details: `Unknown route: ${req.method} ${req.originalUrl}`,
    });
  });

  // Ensure any /api/* errors (e.g. malformed JSON) ALWAYS return JSON, never HTML
  app.use('/api', (err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 500;
    res.status(status).json({
      error: 'API request failed',
      status,
      details: extractErrorDetails(err),
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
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
