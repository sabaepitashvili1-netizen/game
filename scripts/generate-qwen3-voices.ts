import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { SPEAKER_PROFILES, VOICE_LINES } from '../src/audio/voiceLines';

const SPACE_BASE = 'https://qwen-qwen3-tts.hf.space';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'audio', 'voices');
const HF_TOKEN = process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || '';

function isValidWav(filePath: string): boolean {
  try {
    if (!fs.existsSync(filePath)) return false;
    const buf = fs.readFileSync(filePath);
    return buf.length > 1024 && buf.subarray(0, 4).toString('ascii') === 'RIFF';
  } catch {
    return false;
  }
}

async function synthesizeViaQwenSpace(spec: (typeof VOICE_LINES)[number]): Promise<Buffer> {
  const profile = SPEAKER_PROFILES[spec.characterId];
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (HF_TOKEN) headers['Authorization'] = `Bearer ${HF_TOKEN}`;

  const sessionHash = Math.random().toString(36).slice(2, 12);
  const joinRes = await fetch(`${SPACE_BASE}/gradio_api/queue/join`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      data: [spec.text, profile.qwenLanguage, profile.qwenSpeaker, profile.instruct, profile.qwenModelSize],
      event_data: null,
      fn_index: 2,
      trigger_id: 1,
      session_hash: sessionHash,
    }),
  });
  if (!joinRes.ok) {
    throw new Error(`Queue join failed (${joinRes.status}): ${await joinRes.text()}`);
  }

  const sseRes = await fetch(
    `${SPACE_BASE}/gradio_api/queue/data?session_hash=${encodeURIComponent(sessionHash)}`,
    { headers: HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : undefined }
  );
  const sseText = await sseRes.text();

  if (sseText.includes('ZeroGPU quota exceeded')) {
    throw new Error('ZEROGPU_QUOTA_EXCEEDED');
  }

  const urlMatch = sseText.match(/"url"\s*:\s*"([^"]+\.wav[^"]*)"/);
  if (!urlMatch?.[1]) {
    throw new Error(`No audio URL returned for ${spec.filename}: ${sseText.slice(0, 260)}`);
  }

  const wavRes = await fetch(urlMatch[1], {
    headers: HF_TOKEN ? { Authorization: `Bearer ${HF_TOKEN}` } : undefined,
  });
  if (!wavRes.ok) {
    throw new Error(`Audio download failed (${wavRes.status})`);
  }

  const wav = Buffer.from(await wavRes.arrayBuffer());
  if (wav.length < 1024 || wav.subarray(0, 4).toString('ascii') !== 'RIFF') {
    throw new Error(`Downloaded file is not a valid RIFF WAV (${wav.length} bytes)`);
  }
  return wav;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let generated = 0;
  let skipped = 0;

  console.log(`Generating Qwen3-TTS voices into ${OUT_DIR}`);
  console.log(`HF_TOKEN configured: ${HF_TOKEN ? 'yes' : 'no (anonymous ZeroGPU quota)'}`);

  for (let i = 0; i < VOICE_LINES.length; i++) {
    const spec = VOICE_LINES[i];
    const outPath = path.join(OUT_DIR, spec.filename);
    if (isValidWav(outPath)) {
      skipped++;
      console.log(`[${i + 1}/${VOICE_LINES.length}] SKIP existing ${spec.filename}`);
      continue;
    }

    const profile = SPEAKER_PROFILES[spec.characterId];
    console.log(
      `[${i + 1}/${VOICE_LINES.length}] Generating ${spec.filename} (${spec.characterName} -> ${profile.qwenSpeaker} / ${profile.qwenModelSize})...`
    );

    try {
      const wav = await synthesizeViaQwenSpace(spec);
      fs.writeFileSync(outPath, wav);
      generated++;
      const sr = wav.readUInt32LE(24);
      const dur = (wav.readUInt32LE(40) / 2 / sr).toFixed(2);
      console.log(`  -> Saved ${spec.filename} (${wav.length} bytes, ${dur}s @ ${sr}Hz)`);
    } catch (err: any) {
      if (err?.message === 'ZEROGPU_QUOTA_EXCEEDED') {
        console.error(
          '\nZeroGPU quota exceeded on Hugging Face Space (https://huggingface.co/spaces/Qwen/Qwen3-TTS).'
        );
        console.error(
          'Re-run with a Hugging Face token (HF_TOKEN=hf_... npx tsx scripts/generate-qwen3-voices.ts) to resume remaining lines without repeating completed files.'
        );
        console.log(`Progress so far: generated=${generated}, skipped=${skipped}, total=${VOICE_LINES.length}`);
        process.exit(2);
      }
      console.error(`  -> Failed ${spec.filename}:`, err?.message || err);
    }
  }

  console.log(`\nDone! generated=${generated}, skipped=${skipped}, total=${VOICE_LINES.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
