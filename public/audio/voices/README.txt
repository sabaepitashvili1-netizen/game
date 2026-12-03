Earth Voyage Travel Agency — Qwen3-TTS Voice Assets Directory

Place generated Georgian character voice files (.wav, .mp3, .ogg, .m4a, or .webm) here using the exact filenames defined in src/audio/voiceLines.ts (for example: luka_q1_greeting.wav, nino_greet_no_plan.wav, etc.).

The game automatically discovers files in this folder via /api/audio/voices-manifest, loads them into Web Audio buffers, attaches them as 3D THREE.PositionalAudio emitters on each character's headPivot (with HRTF spatialization & room acoustics), and drives real-time lip-sync via AnalyserNode.
