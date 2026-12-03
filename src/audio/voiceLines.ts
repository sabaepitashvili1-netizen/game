export interface VoiceLineSpec {
  id: string;
  characterId: 'guide' | 'consultant';
  characterName: string;
  text: string;
  matchPrefixes: string[];
  voiceStyle: string;
  emotion: string;
  language: string;
  event: string;
  filename: string;
}

export interface SpeakerVoiceProfile {
  characterId: 'guide' | 'consultant';
  characterName: string;
  qwenSpeaker: 'Aiden' | 'Serena';
  qwenLanguage: 'Auto';
  qwenModelSize: '0.6B' | '1.7B';
  instruct: string;
  description: string;
}

export const SPEAKER_PROFILES: Record<'guide' | 'consultant', SpeakerVoiceProfile> = {
  guide: {
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    qwenSpeaker: 'Aiden',
    qwenLanguage: 'Auto',
    qwenModelSize: '0.6B',
    instruct: 'Young, warm, charismatic male travel guide speaking naturally with clear, friendly articulation.',
    description: 'Consistent youthful warm male voice (Qwen3-TTS CustomVoice: Aiden)',
  },
  consultant: {
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    qwenSpeaker: 'Serena',
    qwenLanguage: 'Auto',
    qwenModelSize: '0.6B',
    instruct: 'Poised, warm, professional female travel consultant speaking clearly at natural conversational pace.',
    description: 'Consistent poised warm female studio voice (Qwen3-TTS CustomVoice: Serena)',
  },
};

/**
 * Complete Qwen3-TTS voice-line specification for Earth Voyage Travel Agency.
 * Place generated .wav / .mp3 / .ogg files in public/audio/voices/ using the exact suggested filenames.
 * The server exposes /api/audio/voices-manifest so dropped files are discovered and played spatially in 3D.
 */
export const VOICE_LINES: VoiceLineSpec[] = [
  {
    id: 'luka_q1',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'გამარჯობა! კეთილი იყოს შენი მობრძანება Earth Voyage-ში! მოდი ერთად შევარჩიოთ შენი იდეალური მოგზაურობა. რომელ თვეში და რამდენი დღით გეგმავ გამგზავრებას?',
    matchPrefixes: ['გამარჯობა! კეთილი იყოს შენი მობრძანება'],
    voiceStyle: 'Young warm charismatic male travel guide (20s-30s), friendly casual conversational tone',
    emotion: 'Warm, welcoming, enthusiastic',
    language: 'ka-GE (Georgian)',
    event: 'Player opens dialogue with Guide Luka (Step 1: Month & Duration)',
    filename: 'luka_q1_greeting.wav',
  },
  {
    id: 'luka_q2',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'შესანიშნავია! ყველაზე მეტად რა განიჭებს სიამოვნებას მოგზაურობისას?',
    matchPrefixes: ['შესანიშნავია! ყველაზე მეტად რა განიჭებს'],
    voiceStyle: 'Young warm charismatic male travel guide, curious conversational tone',
    emotion: 'Upbeat, interested',
    language: 'ka-GE (Georgian)',
    event: 'Guide asks Step 2 question (Travel Interests)',
    filename: 'luka_q2_interests.wav',
  },
  {
    id: 'luka_q3',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'გასაგებია! როგორი ბიუჯეტით გირჩევნია მოგზაურობა?',
    matchPrefixes: ['გასაგებია! როგორი ბიუჯეტით'],
    voiceStyle: 'Young warm charismatic male travel guide, relaxed helpful tone',
    emotion: 'Attentive, helpful',
    language: 'ka-GE (Georgian)',
    event: 'Guide asks Step 3 question (Budget Level)',
    filename: 'luka_q3_budget.wav',
  },
  {
    id: 'luka_q4',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'კარგი არჩევანია! ვისთან ერთად მიემგზავრები?',
    matchPrefixes: ['კარგი არჩევანია! ვისთან ერთად'],
    voiceStyle: 'Young warm charismatic male travel guide, upbeat friendly tone',
    emotion: 'Cheerful, engaging',
    language: 'ka-GE (Georgian)',
    event: 'Guide asks Step 4 question (Companions)',
    filename: 'luka_q4_companions.wav',
  },
  {
    id: 'luka_q5',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'თითქმის მზად ვართ! არის რამე, რასაც გინდა თავი აარიდო?',
    matchPrefixes: ['თითქმის მზად ვართ! არის რამე'],
    voiceStyle: 'Young warm charismatic male travel guide, encouraging conversational tone',
    emotion: 'Playful, supportive',
    language: 'ka-GE (Georgian)',
    event: 'Guide asks Step 5 question (Things to Avoid)',
    filename: 'luka_q5_avoid.wav',
  },
  {
    id: 'luka_recs_ready',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'შენი პასუხების მიხედვით 3 საუკეთესო მიმართულება შევარჩიე! აირჩიე ერთ-ერთი გეგმაში დასამატებლად:',
    matchPrefixes: ['შენი პასუხების მიხედვით 3 საუკეთესო'],
    voiceStyle: 'Young warm charismatic male travel guide, excited presentation',
    emotion: 'Excited, proud',
    language: 'ka-GE (Georgian)',
    event: 'Guide presents 3 tailored destination cards from Gemini',
    filename: 'luka_recs_ready.wav',
  },
  {
    id: 'luka_dest_selected',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'ბრწყინვალე არჩევანია! შენი შერჩეული ქალაქი უკვე მოგზაურობის გეგმაშია და გლობუსზეც მოვნიშნეთ. ახლა შეგიძლია მაგიდასთან მჯდომ კონსულტანტ ნინოსთან მიხვიდე — ის ყველა დეტალში დაგეხმარება!',
    matchPrefixes: ['ბრწყინვალე არჩევანია!'],
    voiceStyle: 'Young warm charismatic male travel guide, celebratory recommendation',
    emotion: 'Delighted, encouraging',
    language: 'ka-GE (Georgian)',
    event: 'Player selects one of the 3 Guide destination cards (globe spins)',
    filename: 'luka_dest_selected.wav',
  },
  {
    id: 'luka_pick_card_hint',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'გთხოვ, ზემოთ მოცემული 3 ბარათიდან ერთ-ერთი აირჩიო.',
    matchPrefixes: ['გთხოვ, ზემოთ მოცემული 3 ბარათიდან'],
    voiceStyle: 'Young warm charismatic male travel guide, gentle prompt',
    emotion: 'Gentle, guiding',
    language: 'ka-GE (Georgian)',
    event: 'Player types free text before clicking one of the 3 recommendation cards',
    filename: 'luka_pick_card_hint.wav',
  },
  {
    id: 'luka_plan_ready',
    characterId: 'guide',
    characterName: 'ლუკა (Guide)',
    text: 'შენი გეგმა უკვე მზადაა! მიუახლოვდი კონსულტანტ ნინოს მაგიდასთან დეტალური რჩევებისთვის, ან დააჭირე „ახალი ძებნა“.',
    matchPrefixes: ['შენი გეგმა უკვე მზადაა!'],
    voiceStyle: 'Young warm charismatic male travel guide, reassuring wrap-up',
    emotion: 'Warm, reassuring',
    language: 'ka-GE (Georgian)',
    event: 'Player messages Guide after destination is already set',
    filename: 'luka_plan_ready.wav',
  },
  {
    id: 'nino_greet_no_plan',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'საღამო მშვიდობისა! მოხარული ვარ შენი ნახვით Earth Voyage-ში. რომელ ქვეყანასა და ქალაქში გეგმავ გამგზავრებას?',
    matchPrefixes: ['საღამო მშვიდობისა! მოხარული ვარ'],
    voiceStyle: 'Poised warm professional female travel consultant (30s), clear articulate studio voice',
    emotion: 'Warm, professional, inviting',
    language: 'ka-GE (Georgian)',
    event: 'Player talks to Consultant Nino with no destination chosen yet',
    filename: 'nino_greet_no_plan.wav',
  },
  {
    id: 'nino_greet_with_plan',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'საღამო მშვიდობისა! ვხედავ, შენს გეგმაში უკვე არის შერჩეული მიმართულება! შემიძლია ახლავე დაგეხმარო ამ მოგზაურობის დაჯავშნაში ან ვუპასუხო ნებისმიერ შეკითხვას. რით დავიწყოთ?',
    matchPrefixes: ['საღამო მშვიდობისა! ვხედავ, შენს გეგმაში'],
    voiceStyle: 'Poised warm professional female travel consultant, confident reassuring tone',
    emotion: 'Warm, confident, helpful',
    language: 'ka-GE (Georgian)',
    event: 'Player talks to Consultant Nino after Guide already set a destination',
    filename: 'nino_greet_with_plan.wav',
  },
  {
    id: 'nino_plan_updated',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'ვხედავ, გეგმა განაახლე! შეგიძლია დაიწყო დაჯავშნა ან მკითხო ნებისმიერი დეტალი.',
    matchPrefixes: ['ვხედავ, გეგმა განაახლე'],
    voiceStyle: 'Poised warm professional female travel consultant, attentive tone',
    emotion: 'Pleased, attentive',
    language: 'ka-GE (Georgian)',
    event: 'Player returns to Consultant Nino with a newly updated trip plan',
    filename: 'nino_plan_updated.wav',
  },
  {
    id: 'nino_journal_note',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'სხვათა შორის, ვნახე შენს სამგზავრო დღიურში უკვე დაგიმატებია ფოტოები! როცა მზად იქნები, შეგვიძლია საუკეთესო კადრი ნამდვილ ღია ბარათად ვაქციოთ!',
    matchPrefixes: ['სხვათა შორის, ვნახე შენს სამგზავრო დღიურში'],
    voiceStyle: 'Poised warm professional female travel consultant, delighted personal touch',
    emotion: 'Delighted, warm',
    language: 'ka-GE (Georgian)',
    event: 'Consultant notices traveler added photos to the Travel Journal',
    filename: 'nino_journal_note.wav',
  },
  {
    id: 'nino_start_booking',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'მშვენიერია! დაჯავშნის გასაგრძელებლად მოგზაურის დოკუმენტები დაგვჭირდება. გთხოვ, გახსენი შენი ზურგჩანთა მაგიდაზე!',
    matchPrefixes: ['მშვენიერია! დაჯავშნის გასაგრძელებლად'],
    voiceStyle: 'Poised warm professional female travel consultant, clear guidance',
    emotion: 'Encouraging, focused',
    language: 'ka-GE (Georgian)',
    event: 'Player clicks Start Booking button in Consultant dialogue',
    filename: 'nino_start_booking.wav',
  },
  {
    id: 'nino_bag_opening',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'ერთი წამით — გავხსნათ შენი ზურგჩანთა და მოვამზადოთ დოკუმენტები!',
    matchPrefixes: ['ერთი წამით — გავხსნათ შენი ზურგჩანთა'],
    voiceStyle: 'Poised warm professional female travel consultant, calm pacing',
    emotion: 'Calm, welcoming',
    language: 'ka-GE (Georgian)',
    event: 'Booking mode begins and backpack places onto desk',
    filename: 'nino_bag_opening.wav',
  },
  {
    id: 'nino_items_ready',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'შეეხე თითოეულ ნივთს მაგიდაზე ნებისმიერი თანმიმდევრობით!',
    matchPrefixes: ['შეეხე თითოეულ ნივთს მაგიდაზე'],
    voiceStyle: 'Poised warm professional female travel consultant, clear instruction',
    emotion: 'Friendly, instructive',
    language: 'ka-GE (Georgian)',
    event: 'ID Card, Passport, and Phone finish popping onto the desk',
    filename: 'nino_items_ready.wav',
  },
  {
    id: 'nino_id_saved',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'მადლობა! პირადობის მოწმობა შემოწმებულია.',
    matchPrefixes: ['მადლობა,', 'მადლობა!'],
    voiceStyle: 'Poised warm professional female travel consultant, approving confirmation',
    emotion: 'Pleased, approving',
    language: 'ka-GE (Georgian)',
    event: 'Traveler submits valid ID Card form (passport country not yet saved)',
    filename: 'nino_id_saved.wav',
  },
  {
    id: 'nino_id_and_passport_saved',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'შესანიშნავია! პირადობაც და პასპორტიც უკვე ავტომატურად შეივსო.',
    matchPrefixes: ['შესანიშნავია,', 'შესანიშნავია! პირადობაც'],
    voiceStyle: 'Poised warm professional female travel consultant, pleased dual confirmation',
    emotion: 'Delighted, approving',
    language: 'ka-GE (Georgian)',
    event: 'Traveler submits ID Card after passport country was already saved',
    filename: 'nino_id_and_passport_saved.wav',
  },
  {
    id: 'nino_passport_country_only',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'პასპორტის ქვეყანა ჩავინიშნე! ახლა შეავსე პირადობა სახელის გადმოსატანად.',
    matchPrefixes: ['პასპორტის ქვეყანა ჩავინიშნე!'],
    voiceStyle: 'Poised warm professional female travel consultant, polite reminder',
    emotion: 'Helpful, gentle',
    language: 'ka-GE (Georgian)',
    event: 'Traveler picks passport country before completing ID Card',
    filename: 'nino_passport_country_only.wav',
  },
  {
    id: 'nino_passport_saved',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'შესანიშნავია! პასპორტის მონაცემები მიღებულია.',
    matchPrefixes: ['შესანიშნავია! პასპორტის მონაცემები'],
    voiceStyle: 'Poised warm professional female travel consultant, warm confirmation',
    emotion: 'Satisfied, warm',
    language: 'ka-GE (Georgian)',
    event: 'Traveler completes Passport form',
    filename: 'nino_passport_saved.wav',
  },
  {
    id: 'nino_phone_saved',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'საკონტაქტო ინფორმაცია შენახულია!',
    matchPrefixes: ['საკონტაქტო ინფორმაცია შენახულია!'],
    voiceStyle: 'Poised warm professional female travel consultant, crisp confirmation',
    emotion: 'Pleased, efficient',
    language: 'ka-GE (Georgian)',
    event: 'Traveler completes Phone & Email form',
    filename: 'nino_phone_saved.wav',
  },
  {
    id: 'nino_all_docs_ready',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'ყველა დოკუმენტი მზადაა! შეგიძლია დააჭირო „დაჯავშნის დადასტურება“-ს!',
    matchPrefixes: ['ყველა დოკუმენტი მზადაა!'],
    voiceStyle: 'Poised warm professional female travel consultant, enthusiastic milestone',
    emotion: 'Joyful, encouraging',
    language: 'ka-GE (Georgian)',
    event: 'All 3 booking documents (ID, Passport, Phone) are completed',
    filename: 'nino_all_docs_ready.wav',
  },
  {
    id: 'nino_stamping',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'ბრწყინვალეა! ახლა პასპორტს დავამოწმებ და ჯავშანს დაგიდასტურებ!',
    matchPrefixes: ['ბრწყინვალეა! ახლა პასპორტს'],
    voiceStyle: 'Poised warm professional female travel consultant, celebratory finale',
    emotion: 'Celebratory, warm',
    language: 'ka-GE (Georgian)',
    event: 'Player clicks Confirm Booking and passport stamping animation starts',
    filename: 'nino_stamping.wav',
  },
  {
    id: 'nino_postcard_studio',
    characterId: 'consultant',
    characterName: 'ნინო (Consultant)',
    text: 'შენი ღია ბარათის სტუდია მალე ამოქმედდება! Earth Voyage-ში ტელეფონის ფოტოს ნამდვილ, ფოსტით გასაგზავნ ღია ბარათად ვაქცევთ.',
    matchPrefixes: ['შენი '],
    voiceStyle: 'Poised warm professional female travel consultant, brand signature pitch',
    emotion: 'Warm, inspiring',
    language: 'ka-GE (Georgian)',
    event: 'Player clicks Create Postcard inside Consultant dialogue or Boarding Pass',
    filename: 'nino_postcard_studio.wav',
  },
];

export function matchVoiceLine(characterId: 'guide' | 'consultant', text: string): VoiceLineSpec | null {
  const clean = (text || '').trim();
  if (!clean) return null;
  for (const spec of VOICE_LINES) {
    if (spec.characterId !== characterId) continue;
    for (const prefix of spec.matchPrefixes) {
      if (clean.startsWith(prefix)) {
        // Disambiguate 'შენი ' specifically for postcard studio line
        if (spec.id === 'nino_postcard_studio' && !clean.includes('ღია ბარათის სტუდია')) {
          continue;
        }
        return spec;
      }
    }
  }
  return null;
}
