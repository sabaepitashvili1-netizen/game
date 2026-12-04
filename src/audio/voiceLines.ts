export const VOICE_BASE_URL = 'PASTE_BASE_URL_HERE/';
export const USE_GEMINI_TTS_FOR_DYNAMIC = true;

export type VoiceCharacterId = 'guide' | 'consultant';

export interface VoiceManifestEntry {
  character: VoiceCharacterId;
  text: string;
}

export const VOICE_MANIFEST = {
  nino_01: {
    character: 'consultant',
    text: "Hello, and welcome to Earth Voyage! I'm Nino. If you're not sure where to go, our guide by the entrance can help. And if you already know your destination, come over to my desk.",
  },
  nino_02: {
    character: 'consultant',
    text: 'Good to see you at my desk. Which country and city are you planning to visit?',
  },
  nino_03: {
    character: 'consultant',
    text: 'Wonderful choice. How can I help you prepare for this trip?',
  },
  nino_04: {
    character: 'consultant',
    text: "Of course. Tell me what you'd like to know, and I'll do my best to help.",
  },
  nino_05: {
    character: 'consultant',
    text: 'Great question. Let me think about that for you.',
  },
  nino_06: {
    character: 'consultant',
    text: "I'm sorry, I didn't quite catch that. Could you try again?",
  },
  nino_07: {
    character: 'consultant',
    text: 'Anything else I can help you with before we move on?',
  },
  nino_08: {
    character: 'consultant',
    text: "It sounds like you're ready to book. I'll just need your documents. Please open your bag.",
  },
  nino_09: {
    character: 'consultant',
    text: 'Perfect. Please take out your passport, your ID card and your phone, and fill in the details.',
  },
  nino_10: {
    character: 'consultant',
    text: 'Thank you. Your ID card is done.',
  },
  nino_11: {
    character: 'consultant',
    text: 'Thank you. Your passport is done.',
  },
  nino_12: {
    character: 'consultant',
    text: 'Thank you. Your contact details are saved.',
  },
  nino_13: {
    character: 'consultant',
    text: 'Please check that every field is filled in correctly before we continue.',
  },
  nino_14: {
    character: 'consultant',
    text: 'Everything looks perfect. Let me stamp your passport.',
  },
  nino_15: {
    character: 'consultant',
    text: "You're all set! Your booking is confirmed. Have an amazing trip.",
  },
  nino_16: {
    character: 'consultant',
    text: "Before you go, why not turn one of your favorite photos into a real postcard? It's the perfect way to share your trip.",
  },
  nino_17: {
    character: 'consultant',
    text: 'Your travel journal is waiting for you. Add your photos and make the memories last.',
  },
  nino_18: {
    character: 'consultant',
    text: 'Thank you for visiting Earth Voyage. See you again soon!',
  },
  guide_01: {
    character: 'guide',
    text: "Hey there! Welcome in. Not sure where to travel yet? No worries, that's exactly what I'm here for.",
  },
  guide_02: {
    character: 'guide',
    text: "Let's find your perfect trip together. First, which month are you traveling, and for how many days?",
  },
  guide_03: {
    character: 'guide',
    text: 'Nice! What do you enjoy the most? Beaches, mountains, cities, food, or just relaxing?',
  },
  guide_04: {
    character: 'guide',
    text: 'Got it. What kind of budget are we working with?',
  },
  guide_05: {
    character: 'guide',
    text: "And who's coming along on this adventure?",
  },
  guide_06: {
    character: 'guide',
    text: "Last one. Is there anything you'd like to avoid, like heat, crowds, long flights or cold?",
  },
  guide_07: {
    character: 'guide',
    text: "Give me a second, I'm picking the best places for you.",
  },
  guide_08: {
    character: 'guide',
    text: 'Here are three destinations that could be perfect for you. Tap the one you like the most.',
  },
  guide_09: {
    character: 'guide',
    text: "Excellent choice! I'll mark it on the globe. Now go talk to Nino at the desk, and she'll help you with the details.",
  },
  guide_10: {
    character: 'guide',
    text: 'Not feeling any of these? No problem, I can come up with new ideas.',
  },
  guide_11: {
    character: 'guide',
    text: "Have a great trip, and don't forget to send a postcard!",
  },
} as const satisfies Record<string, VoiceManifestEntry>;

export type VoiceLineId = keyof typeof VOICE_MANIFEST;

export const PRIORITY_VOICE_IDS: VoiceLineId[] = ['nino_01', 'guide_01'];
export const ALL_VOICE_IDS: VoiceLineId[] = Object.keys(VOICE_MANIFEST) as VoiceLineId[];

export const GEMINI_TTS_MODEL_ID = 'gemini-3.8-flash-lite-tts';
export const GEMINI_TTS_VOICES: Record<VoiceCharacterId, string> = {
  consultant: 'Kore',
  guide: 'Puck',
};
