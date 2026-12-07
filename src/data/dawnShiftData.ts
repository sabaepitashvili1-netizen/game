export interface CityRecord {
  id: string;
  code: string;
  name: string;
  nameKa: string;
  country: string;
  countryKa: string;
  timeZone: string;
  lat: number;
  lng: number;
}

export interface DestinationPalette {
  accent: string;
  accentHover: string;
  accentSoft: string;
  bgStart: string;
  bgEnd: string;
  overlayTint: string;
}

export interface DestinationRecord {
  cityId: string;
  cityName: string;
  cityNameKa: string;
  code: string;
  photo: string;
  tagline: string;
  taglineKa: string;
  palette: DestinationPalette;
}

export interface EarthVoyageDataset {
  cities: CityRecord[];
  destinations: DestinationRecord[];
}

export interface FlightCalcResult {
  originCity: CityRecord;
  destCityName: string;
  destCode: string;
  destTimeZone: string;
  depDate: string;
  depTime: string;
  arrDate: string;
  arrTime: string;
  depUtcMs: number;
  arrUtcMs: number;
  durationMinutes: number;
  durationFormatted: string;
  durationFormattedKa: string;
  originOffsetHours: number;
  destOffsetHours: number;
  shiftHours: number;
  direction: 'eastbound' | 'westbound' | 'same';
  severity: 'light' | 'moderate' | 'high';
  recoveryDays: number;
}

export interface DawnShiftDay {
  dayIndex: number;
  dayLabelKa: string;
  dayLabelEn: string;
  phase: 'pre' | 'flight' | 'post';
  timeZoneLabel: string;
  sleepStart: string;
  sleepEnd: string;
  lightType: 'morning' | 'evening';
  lightWindow: string;
  lightLabelKa: string;
  caffeineCutoff: string | null;
  noteKa: string;
}

export interface DawnShiftPlan {
  flight: FlightCalcResult;
  usualBedtime: string;
  usualWakeTime: string;
  drinksCoffee: boolean;
  days: DawnShiftDay[];
}

export const FALLBACK_DATASET: EarthVoyageDataset = {
  cities: [
    { id: 'tbilisi', code: 'TBS', name: 'Tbilisi', nameKa: 'თბილისი', country: 'Georgia', countryKa: 'საქართველო', timeZone: 'Asia/Tbilisi', lat: 41.7151, lng: 44.8271 },
    { id: 'batumi', code: 'BUS', name: 'Batumi', nameKa: 'ბათუმი', country: 'Georgia', countryKa: 'საქართველო', timeZone: 'Asia/Tbilisi', lat: 41.6168, lng: 41.6367 },
    { id: 'tokyo', code: 'HND', name: 'Tokyo', nameKa: 'ტოკიო', country: 'Japan', countryKa: 'იაპონია', timeZone: 'Asia/Tokyo', lat: 35.6762, lng: 139.6503 },
    { id: 'kyoto', code: 'KIX', name: 'Kyoto', nameKa: 'კიოტო', country: 'Japan', countryKa: 'იაპონია', timeZone: 'Asia/Tokyo', lat: 35.0116, lng: 135.7681 },
    { id: 'paris', code: 'CDG', name: 'Paris', nameKa: 'პარიზი', country: 'France', countryKa: 'საფრანგეთი', timeZone: 'Europe/Paris', lat: 48.8566, lng: 2.3522 },
    { id: 'nice', code: 'NCE', name: 'Nice', nameKa: 'ნიცა', country: 'France', countryKa: 'საფრანგეთი', timeZone: 'Europe/Paris', lat: 43.7102, lng: 7.262 },
    { id: 'rome', code: 'FCO', name: 'Rome', nameKa: 'რომი', country: 'Italy', countryKa: 'იტალია', timeZone: 'Europe/Rome', lat: 41.9028, lng: 12.4964 },
    { id: 'milan', code: 'MXP', name: 'Milan', nameKa: 'მილანი', country: 'Italy', countryKa: 'იტალია', timeZone: 'Europe/Rome', lat: 45.4642, lng: 9.19 },
    { id: 'naples', code: 'NAP', name: 'Naples', nameKa: 'ნეაპოლი', country: 'Italy', countryKa: 'იტალია', timeZone: 'Europe/Rome', lat: 40.8518, lng: 14.2681 },
    { id: 'barcelona', code: 'BCN', name: 'Barcelona', nameKa: 'ბარსელონა', country: 'Spain', countryKa: 'ესპანეთი', timeZone: 'Europe/Madrid', lat: 41.3874, lng: 2.1686 },
    { id: 'madrid', code: 'MAD', name: 'Madrid', nameKa: 'მადრიდი', country: 'Spain', countryKa: 'ესპანეთი', timeZone: 'Europe/Madrid', lat: 40.4168, lng: -3.7038 },
    { id: 'lisbon', code: 'LIS', name: 'Lisbon', nameKa: 'ლისაბონი', country: 'Portugal', countryKa: 'პორტუგალია', timeZone: 'Europe/Lisbon', lat: 38.7223, lng: -9.1393 },
    { id: 'london', code: 'LHR', name: 'London', nameKa: 'ლონდონი', country: 'United Kingdom', countryKa: 'გაერთიანებული სამეფო', timeZone: 'Europe/London', lat: 51.5072, lng: -0.1276 },
    { id: 'amsterdam', code: 'AMS', name: 'Amsterdam', nameKa: 'ამსტერდამი', country: 'Netherlands', countryKa: 'ნიდერლანდები', timeZone: 'Europe/Amsterdam', lat: 52.3676, lng: 4.9041 },
    { id: 'berlin', code: 'BER', name: 'Berlin', nameKa: 'ბერლინი', country: 'Germany', countryKa: 'გერმანია', timeZone: 'Europe/Berlin', lat: 52.52, lng: 13.405 },
    { id: 'munich', code: 'MUC', name: 'Munich', nameKa: 'მიუნხენი', country: 'Germany', countryKa: 'გერმანია', timeZone: 'Europe/Berlin', lat: 48.1351, lng: 11.582 },
    { id: 'vienna', code: 'VIE', name: 'Vienna', nameKa: 'ვენა', country: 'Austria', countryKa: 'ავსტრია', timeZone: 'Europe/Vienna', lat: 48.2082, lng: 16.3738 },
    { id: 'prague', code: 'PRG', name: 'Prague', nameKa: 'პრაღა', country: 'Czechia', countryKa: 'ჩეხეთი', timeZone: 'Europe/Prague', lat: 50.0755, lng: 14.4378 },
    { id: 'athens', code: 'ATH', name: 'Athens', nameKa: 'ათენი', country: 'Greece', countryKa: 'საბერძნეთი', timeZone: 'Europe/Athens', lat: 37.9838, lng: 23.7275 },
    { id: 'santorini', code: 'JTR', name: 'Santorini', nameKa: 'სანტორინი', country: 'Greece', countryKa: 'საბერძნეთი', timeZone: 'Europe/Athens', lat: 36.3932, lng: 25.4615 },
    { id: 'istanbul', code: 'IST', name: 'Istanbul', nameKa: 'სტამბოლი', country: 'Turkey', countryKa: 'თურქეთი', timeZone: 'Europe/Istanbul', lat: 41.0082, lng: 28.9784 },
    { id: 'dubai', code: 'DXB', name: 'Dubai', nameKa: 'დუბაი', country: 'UAE', countryKa: 'არაბთა გაერთიანებული საამიროები', timeZone: 'Asia/Dubai', lat: 25.2048, lng: 55.2708 },
    { id: 'cairo', code: 'CAI', name: 'Cairo', nameKa: 'კაირო', country: 'Egypt', countryKa: 'ეგვიპტე', timeZone: 'Africa/Cairo', lat: 30.0444, lng: 31.2357 },
    { id: 'marrakech', code: 'RAK', name: 'Marrakech', nameKa: 'მარაკეში', country: 'Morocco', countryKa: 'მაროკო', timeZone: 'Africa/Casablanca', lat: 31.6295, lng: -7.9811 },
    { id: 'new-york', code: 'JFK', name: 'New York', nameKa: 'ნიუ-იორკი', country: 'United States', countryKa: 'აშშ', timeZone: 'America/New_York', lat: 40.7128, lng: -74.006 },
    { id: 'miami', code: 'MIA', name: 'Miami', nameKa: 'მაიამი', country: 'United States', countryKa: 'აშშ', timeZone: 'America/New_York', lat: 25.7617, lng: -80.1918 },
    { id: 'los-angeles', code: 'LAX', name: 'Los Angeles', nameKa: 'ლოს-ანჯელესი', country: 'United States', countryKa: 'აშშ', timeZone: 'America/Los_Angeles', lat: 34.0522, lng: -118.2437 },
    { id: 'toronto', code: 'YYZ', name: 'Toronto', nameKa: 'ტორონტო', country: 'Canada', countryKa: 'კანადა', timeZone: 'America/Toronto', lat: 43.6532, lng: -79.3832 },
    { id: 'mexico-city', code: 'MEX', name: 'Mexico City', nameKa: 'მეხიკო', country: 'Mexico', countryKa: 'მექსიკა', timeZone: 'America/Mexico_City', lat: 19.4326, lng: -99.1332 },
    { id: 'rio', code: 'GIG', name: 'Rio de Janeiro', nameKa: 'რიო-დე-ჟანეირო', country: 'Brazil', countryKa: 'ბრაზილია', timeZone: 'America/Sao_Paulo', lat: -22.9068, lng: -43.1729 },
    { id: 'buenos-aires', code: 'EZE', name: 'Buenos Aires', nameKa: 'ბუენოს-აირესი', country: 'Argentina', countryKa: 'არგენტინა', timeZone: 'America/Argentina/Buenos_Aires', lat: -34.6037, lng: -58.3816 },
    { id: 'reykjavik', code: 'KEF', name: 'Reykjavik', nameKa: 'რეიკიავიკი', country: 'Iceland', countryKa: 'ისლანდია', timeZone: 'Atlantic/Reykjavik', lat: 64.1466, lng: -21.9426 },
    { id: 'zurich', code: 'ZRH', name: 'Zurich', nameKa: 'ციურიხი', country: 'Switzerland', countryKa: 'შვეიცარია', timeZone: 'Europe/Zurich', lat: 47.3769, lng: 8.5417 },
    { id: 'stockholm', code: 'ARN', name: 'Stockholm', nameKa: 'სტოკჰოლმი', country: 'Sweden', countryKa: 'შვედეთი', timeZone: 'Europe/Stockholm', lat: 59.3293, lng: 18.0686 },
    { id: 'bangkok', code: 'BKK', name: 'Bangkok', nameKa: 'ბანგკოკი', country: 'Thailand', countryKa: 'ტაილანდი', timeZone: 'Asia/Bangkok', lat: 13.7563, lng: 100.5018 },
    { id: 'bali', code: 'DPS', name: 'Bali', nameKa: 'ბალი', country: 'Indonesia', countryKa: 'ინდონეზია', timeZone: 'Asia/Makassar', lat: -8.4095, lng: 115.1889 },
    { id: 'singapore', code: 'SIN', name: 'Singapore', nameKa: 'სინგაპური', country: 'Singapore', countryKa: 'სინგაპური', timeZone: 'Asia/Singapore', lat: 1.3521, lng: 103.8198 },
    { id: 'seoul', code: 'ICN', name: 'Seoul', nameKa: 'სეული', country: 'South Korea', countryKa: 'სამხრეთ კორეა', timeZone: 'Asia/Seoul', lat: 37.5665, lng: 126.978 },
    { id: 'sydney', code: 'SYD', name: 'Sydney', nameKa: 'სიდნეი', country: 'Australia', countryKa: 'ავსტრალია', timeZone: 'Australia/Sydney', lat: -33.8688, lng: 151.2093 },
    { id: 'cape-town', code: 'CPT', name: 'Cape Town', nameKa: 'კეიპტაუნი', country: 'South Africa', countryKa: 'სამხრეთ აფრიკა', timeZone: 'Africa/Johannesburg', lat: -33.9249, lng: 18.4241 },
    { id: 'delhi', code: 'DEL', name: 'New Delhi', nameKa: 'ნიუ-დელი', country: 'India', countryKa: 'ინდოეთი', timeZone: 'Asia/Kolkata', lat: 28.6139, lng: 77.209 },
    { id: 'doha', code: 'DOH', name: 'Doha', nameKa: 'დოჰა', country: 'Qatar', countryKa: 'კატარი', timeZone: 'Asia/Qatar', lat: 25.2854, lng: 51.531 },
    { id: 'frankfurt', code: 'FRA', name: 'Frankfurt', nameKa: 'ფრანკფურტი', country: 'Germany', countryKa: 'გერმანია', timeZone: 'Europe/Berlin', lat: 50.1109, lng: 8.6821 },
    { id: 'yerevan', code: 'EVN', name: 'Yerevan', nameKa: 'ერევანი', country: 'Armenia', countryKa: 'სომხეთი', timeZone: 'Asia/Yerevan', lat: 40.1872, lng: 44.5152 },
  ],
  destinations: [
    {
      cityId: 'tokyo',
      cityName: 'Tokyo',
      cityNameKa: 'ტოკიო',
      code: 'HND',
      photo: 'tokyo.webp',
      tagline: 'Neon nights, cherry blossoms & ancient shrines',
      taglineKa: 'ნეონის ღამეები, საკურა და უძველესი ტაძრები',
      palette: { accent: '#ff3d81', accentHover: '#ff5d96', accentSoft: 'rgba(255, 61, 129, 0.22)', bgStart: '#1f1147', bgEnd: '#0b0b2a', overlayTint: 'rgba(255, 61, 129, 0.24)' },
    },
    {
      cityId: 'dubai',
      cityName: 'Dubai',
      cityNameKa: 'დუბაი',
      code: 'DXB',
      photo: 'dubai.webp',
      tagline: 'Golden dunes, futuristic skyline & desert sunsets',
      taglineKa: 'ოქროს დიუნები, ცათამბჯენები და უდაბნოს დაისი',
      palette: { accent: '#ff8a3d', accentHover: '#ffa15e', accentSoft: 'rgba(255, 138, 61, 0.22)', bgStart: '#2d153e', bgEnd: '#120d36', overlayTint: 'rgba(255, 138, 61, 0.24)' },
    },
    {
      cityId: 'new-york',
      cityName: 'New York',
      cityNameKa: 'ნიუ-იორკი',
      code: 'JFK',
      photo: 'new-york.webp',
      tagline: 'Skyline rooftops, Broadway lights & vibrant streets',
      taglineKa: 'ცათამბჯენები, ბროდვეი და ენერგიული ქუჩები',
      palette: { accent: '#a855f7', accentHover: '#bc75fa', accentSoft: 'rgba(168, 85, 247, 0.24)', bgStart: '#22144f', bgEnd: '#0b0b2a', overlayTint: 'rgba(168, 85, 247, 0.24)' },
    },
    {
      cityId: 'london',
      cityName: 'London',
      cityNameKa: 'ლონდონი',
      code: 'LHR',
      photo: 'london.webp',
      tagline: 'Riverside bridges, royal parks & cozy tea rooms',
      taglineKa: 'თემზის ხიდები, სამეფო პარკები და მყუდრო კაფეები',
      palette: { accent: '#38bdf8', accentHover: '#60ccfa', accentSoft: 'rgba(56, 189, 248, 0.22)', bgStart: '#122952', bgEnd: '#0b0d2c', overlayTint: 'rgba(56, 189, 248, 0.22)' },
    },
    {
      cityId: 'bangkok',
      cityName: 'Bangkok',
      cityNameKa: 'ბანგკოკი',
      code: 'BKK',
      photo: 'bangkok.webp',
      tagline: 'Golden temples, floating markets & vibrant street food',
      taglineKa: 'ოქროს ტაძრები, მდინარის ბაზრები და ქუჩის კულინარია',
      palette: { accent: '#f59e0b', accentHover: '#fbbf24', accentSoft: 'rgba(245, 158, 11, 0.22)', bgStart: '#36192f', bgEnd: '#160c2b', overlayTint: 'rgba(245, 158, 11, 0.22)' },
    },
    {
      cityId: 'istanbul',
      cityName: 'Istanbul',
      cityNameKa: 'სტამბოლი',
      code: 'IST',
      photo: 'istanbul.webp',
      tagline: 'Bosphorus ferries, historic bazaars & rooftop tea',
      taglineKa: 'ბოსფორის ბორნები, ბაზრები და მყუდრო ტერასები',
      palette: { accent: '#ff6270', accentHover: '#ff7e8a', accentSoft: 'rgba(255, 98, 112, 0.22)', bgStart: '#311542', bgEnd: '#120c31', overlayTint: 'rgba(255, 98, 112, 0.24)' },
    },
    {
      cityId: 'singapore',
      cityName: 'Singapore',
      cityNameKa: 'სინგაპური',
      code: 'SIN',
      photo: 'singapore.webp',
      tagline: 'Supertree gardens, marina lights & hawker feasts',
      taglineKa: 'მომავლის ბაღები, სანაპიროს ნათება და გურმანული კულინარია',
      palette: { accent: '#10b981', accentHover: '#34d399', accentSoft: 'rgba(16, 185, 129, 0.22)', bgStart: '#0e2d3b', bgEnd: '#091129', overlayTint: 'rgba(16, 185, 129, 0.22)' },
    },
    {
      cityId: 'sydney',
      cityName: 'Sydney',
      cityNameKa: 'სიდნეი',
      code: 'SYD',
      photo: 'sydney.webp',
      tagline: 'Harbour sails, golden surf beaches & coastal walks',
      taglineKa: 'ნავსადგურის იალქნები, ოკეანის პლაჟები და სანაპირო ბილიკები',
      palette: { accent: '#2ee6d6', accentHover: '#5ff0e3', accentSoft: 'rgba(46, 230, 214, 0.2)', bgStart: '#142c4d', bgEnd: '#0b0b2a', overlayTint: 'rgba(46, 230, 214, 0.2)' },
    },
    {
      cityId: 'los-angeles',
      cityName: 'Los Angeles',
      cityNameKa: 'ლოს-ანჯელესი',
      code: 'LAX',
      photo: 'los-angeles.webp',
      tagline: 'Palm-lined boulevards, Pacific sunsets & canyon views',
      taglineKa: 'პალმებიანი ბულვარები, ოკეანის დაისი და კანიონები',
      palette: { accent: '#fb7185', accentHover: '#fd8f9f', accentSoft: 'rgba(251, 113, 133, 0.22)', bgStart: '#3a1632', bgEnd: '#150b29', overlayTint: 'rgba(251, 113, 133, 0.22)' },
    },
    {
      cityId: 'frankfurt',
      cityName: 'Frankfurt',
      cityNameKa: 'ფრანკფურტი',
      code: 'FRA',
      photo: 'frankfurt.webp',
      tagline: 'Riverbank museums, half-timbered squares & European rail hub',
      taglineKa: 'მდინარე მაინის მუზეუმები, ძველი მოედნები და ევროპული კავშირი',
      palette: { accent: '#22d3ee', accentHover: '#5ae0f5', accentSoft: 'rgba(34, 211, 238, 0.22)', bgStart: '#0f2847', bgEnd: '#090e26', overlayTint: 'rgba(34, 211, 238, 0.22)' },
    },
  ],
};

export function deriveDataBase(dataUrl: string): string {
  const clean = (dataUrl || '').trim();
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(0, idx + 1) : '';
}

export function isDataUrlConfigured(dataUrl: string): boolean {
  const clean = (dataUrl || '').trim();
  return Boolean(clean && !clean.includes('PASTE_RAW_URL_HERE'));
}

export interface DataLoadResult {
  dataset: EarthVoyageDataset;
  dataBase: string;
  fromRemote: boolean;
  errorMessage: string | null;
}

export async function loadEarthVoyageData(dataUrl: string): Promise<DataLoadResult> {
  const dataBase = deriveDataBase(dataUrl);
  if (!isDataUrlConfigured(dataUrl)) {
    console.info('[Earth Voyage Data] DATA_URL is placeholder; using built-in 43-city & 10-destination fallback.');
    return {
      dataset: FALLBACK_DATASET,
      dataBase: '',
      fromRemote: false,
      errorMessage: null,
    };
  }

  try {
    const res = await fetch(dataUrl);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText || 'Fetch failed'})`);
    }
    const json = (await res.json()) as Partial<EarthVoyageDataset>;
    if (!Array.isArray(json?.cities) || !Array.isArray(json?.destinations) || json.destinations.length === 0) {
      throw new Error('Invalid JSON structure: expected cities and destinations arrays');
    }
    console.log(
      `[Earth Voyage Data] Loaded ${json.cities.length} cities & ${json.destinations.length} destinations from ${dataUrl}`
    );
    return {
      dataset: {
        cities: json.cities,
        destinations: json.destinations,
      },
      dataBase,
      fromRemote: true,
      errorMessage: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[Earth Voyage Data] Failed to load remote data, using built-in fallback:', err);
    return {
      dataset: FALLBACK_DATASET,
      dataBase: '',
      fromRemote: false,
      errorMessage: `მონაცემების ჩატვირთვა ვერ მოხერხდა (${msg}) — ჩართულია სარეზერვო კატალოგი.`,
    };
  }
}

export function resolveDestinationPhotoUrl(
  dest: DestinationRecord | null | undefined,
  dataBase: string
): string {
  if (!dest || !dest.photo) return '';
  const p = dest.photo.trim();
  if (!p) return '';
  if (/^https?:\/\//i.test(p) || p.startsWith('data:') || p.startsWith('/')) {
    return p;
  }
  if (!dataBase || dataBase.includes('PASTE_RAW_URL_HERE')) {
    return '';
  }
  return `${dataBase}${p.replace(/^\/+/, '')}`;
}

export function matchCityFromQuery(query: string, cities: CityRecord[]): CityRecord | null {
  const q = (query || '').trim().toLowerCase();
  if (!q) return null;

  const exact = cities.find(
    (c) =>
      c.id.toLowerCase() === q ||
      c.code.toLowerCase() === q ||
      c.name.toLowerCase() === q ||
      c.nameKa.toLowerCase() === q
  );
  if (exact) return exact;

  // Match whole token or substring inside a user phrase (e.g. "I want to visit Tokyo, Japan")
  let best: CityRecord | null = null;
  let bestScore = 0;

  for (const city of cities) {
    const candidates = [city.name, city.nameKa, city.code, city.country, city.countryKa];
    for (let idx = 0; idx < candidates.length; idx++) {
      const term = (candidates[idx] || '').trim().toLowerCase();
      if (!term || term.length < 3) continue;
      if (q.includes(term) || term.includes(q)) {
        // Prefer city name / Georgian name matches (idx 0,1) over country matches (idx 3,4)
        const weight = idx <= 1 ? 100 : idx === 2 ? 80 : 40;
        const score = weight + term.length;
        if (score > bestScore) {
          bestScore = score;
          best = city;
        }
      }
    }
  }

  return best;
}

export function findDestinationForCity(
  cityId: string | undefined,
  destinations: DestinationRecord[]
): DestinationRecord | null {
  if (!cityId) return null;
  const target = cityId.toLowerCase();
  return destinations.find((d) => d.cityId.toLowerCase() === target) || null;
}

export function pickLocalFallbackRecommendations(
  interests: string,
  destinations: DestinationRecord[]
): Array<{ cityId: string; reason: string }> {
  const txt = (interests || '').toLowerCase();
  const reasonMap: Record<string, string> = {
    tokyo: 'Tokyo blends electric city life, world-class street food, and calm historic shrines.',
    dubai: 'Dubai pairs sun-drenched golden beaches with futuristic architecture and desert evenings.',
    'new-york': 'New York brings skyline views, diverse neighborhoods, and nonstop culinary energy.',
    london: 'London welcomes you with leafy royal parks, riverside walks, and timeless landmarks.',
    bangkok: 'Bangkok shines with ornate temples, warm hospitality, and unforgettable street food.',
    istanbul: 'Istanbul weaves Bosphorus sea breezes, vibrant bazaars, and centuries of culture.',
    singapore: 'Singapore combines lush tropical gardens, waterfront views, and celebrated hawker dining.',
    sydney: 'Sydney delivers sunlit harbour sails, iconic ocean beaches, and relaxed coastal charm.',
    'los-angeles': 'Los Angeles offers palm-lined boulevards, Pacific sunsets, and scenic coastal hills.',
    frankfurt: 'Frankfurt blends picturesque riverbanks, charming old squares, and effortless European access.',
  };

  let prioritized: string[] = [];
  if (txt.includes('beach') || txt.includes('sea') || txt.includes('relax')) {
    prioritized = ['sydney', 'dubai', 'los-angeles', 'bangkok', 'singapore'];
  } else if (txt.includes('mountain') || txt.includes('nature')) {
    prioritized = ['sydney', 'singapore', 'los-angeles', 'tokyo', 'istanbul'];
  } else if (txt.includes('food')) {
    prioritized = ['tokyo', 'bangkok', 'istanbul', 'singapore', 'new-york'];
  } else {
    prioritized = ['tokyo', 'london', 'istanbul', 'sydney', 'new-york'];
  }

  const validIds = new Set(destinations.map((d) => d.cityId));
  const chosen: string[] = [];
  for (const id of prioritized) {
    if (validIds.has(id) && !chosen.includes(id)) {
      chosen.push(id);
      if (chosen.length === 3) break;
    }
  }
  for (const d of destinations) {
    if (chosen.length === 3) break;
    if (!chosen.includes(d.cityId)) chosen.push(d.cityId);
  }

  return chosen.map((cityId) => ({
    cityId,
    reason:
      reasonMap[cityId] ||
      'A wonderful seasonal match tailored to your pace, sights, and travel style.',
  }));
}

// ============================================================================
// TOUR OFFER PRICING MODEL (USD, SAMPLE DEMO PRICES)
// ============================================================================

export const CITY_COST_FACTORS: Record<string, number> = {
  tokyo: 1.15,
  dubai: 1.2,
  'new-york': 1.35,
  london: 1.3,
  bangkok: 0.7,
  istanbul: 0.75,
  singapore: 1.1,
  sydney: 1.15,
  'los-angeles': 1.25,
  frankfurt: 1.0,
};

export type TourPackageTier = 'essentials' | 'comfort' | 'premium';

export interface TourPackageOffer {
  id: TourPackageTier;
  nameEn: string;
  nameKa: string;
  badgeKa: string;
  distanceKm: number;
  nights: number;
  flightUsd: number;
  hotelPerNightUsd: number;
  hotelTotalUsd: number;
  transferUsd: number;
  totalUsd: number;
  inclusionsKa: [string, string, string];
  inclusionsEn: [string, string, string];
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.max(120, Math.round(R * c));
}

export function parseNightsFromDuration(durationText: string | undefined): number {
  const m = String(durationText || '').match(/(\d+)/);
  if (!m) return 5;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return 5;
  return Math.max(1, Math.min(30, Math.round(n)));
}

export function roundUsdTo5(amount: number): number {
  return Math.max(5, Math.round(amount / 5) * 5);
}

export function buildTourPackageOffers(params: {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  destCityId: string;
  duration?: string;
}): { distanceKm: number; nights: number; packages: TourPackageOffer[] } {
  const distanceKm = haversineDistanceKm(
    params.originLat,
    params.originLng,
    params.destLat,
    params.destLng
  );
  const nights = parseNightsFromDuration(params.duration);
  const factor = CITY_COST_FACTORS[(params.destCityId || '').toLowerCase()] ?? 1.0;
  const rawFlight = 80 + distanceKm * 0.085;
  const flightUsd = roundUsdTo5(rawFlight);

  const specs: Array<{
    id: TourPackageTier;
    nameEn: string;
    nameKa: string;
    badgeKa: string;
    baseHotel: number;
    transferUsd: number;
    inclusionsKa: [string, string, string];
    inclusionsEn: [string, string, string];
  }> = [
    {
      id: 'essentials',
      nameEn: 'Essentials',
      nameKa: 'Essentials · საბაზისო',
      badgeKa: 'ეკონომიური',
      baseHotel: 55,
      transferUsd: 25,
      inclusionsKa: [
        'ორმხრივი ეკონომ ავიაბილეთი',
        '3★ ბუტიკ სასტუმრო ცენტრთან ახლოს',
        'სტანდარტული აეროპორტის შატლი',
      ],
      inclusionsEn: [
        'Economy round-trip flight ticket',
        '3-star boutique city hotel',
        'Standard airport shuttle transfer',
      ],
    },
    {
      id: 'comfort',
      nameEn: 'Comfort',
      nameKa: 'Comfort · კომფორტი',
      badgeKa: 'პოპულარული',
      baseHotel: 95,
      transferUsd: 40,
      inclusionsKa: [
        'პრიორიტეტული ადგილი და ბარგი',
        '4★ სასტუმრო და დილის საუზმე',
        'პირადი მსუბუქი მანქანით ტრანსფერი',
      ],
      inclusionsEn: [
        'Priority cabin seat & checked bag',
        '4-star central hotel with breakfast',
        'Private sedan airport transfer',
      ],
    },
    {
      id: 'premium',
      nameEn: 'Premium',
      nameKa: 'Premium · პრემიუმი',
      badgeKa: 'ლუქსი',
      baseHotel: 180,
      transferUsd: 80,
      inclusionsKa: [
        'ბიზნეს ლაუნჯი და მოქნილი ბილეთი',
        '5★ პანორამული ლუქსი და სპა',
        'VIP მძღოლით აეროპორტში დახვედრა',
      ],
      inclusionsEn: [
        'Lounge access & flexible fare',
        '5-star panoramic suite & spa',
        'Chauffeur VIP airport pickup',
      ],
    },
  ];

  const packages: TourPackageOffer[] = specs.map((spec) => {
    const rawHotelPerNight = spec.baseHotel * factor;
    const hotelPerNightUsd = Math.round(rawHotelPerNight);
    const hotelTotalUsd = Math.round(rawHotelPerNight * nights);
    const totalUsd = roundUsdTo5(rawFlight + rawHotelPerNight * nights + spec.transferUsd);
    return {
      id: spec.id,
      nameEn: spec.nameEn,
      nameKa: spec.nameKa,
      badgeKa: spec.badgeKa,
      distanceKm,
      nights,
      flightUsd,
      hotelPerNightUsd,
      hotelTotalUsd,
      transferUsd: spec.transferUsd,
      totalUsd,
      inclusionsKa: spec.inclusionsKa,
      inclusionsEn: spec.inclusionsEn,
    };
  });

  return { distanceKm, nights, packages };
}

// ============================================================================
// DST-AWARE TIMEZONE & JETLAG CALCULATIONS (Intl.DateTimeFormat)
// ============================================================================

const dtfCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dtfCache.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    dtfCache.set(timeZone, fmt);
  }
  return fmt;
}

function getZonedWallAsUtcMs(utcMs: number, timeZone: string): number {
  const parts = getFormatter(timeZone).formatToParts(new Date(utcMs));
  const vals: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      vals[p.type] = Number(p.value);
    }
  }
  const hour = vals.hour === 24 ? 0 : vals.hour;
  return Date.UTC(vals.year, (vals.month || 1) - 1, vals.day || 1, hour || 0, vals.minute || 0, vals.second || 0);
}

/**
 * Converts a local wall-clock date/time in an IANA timezone to UTC milliseconds,
 * running two refinement passes for exact DST transition accuracy.
 */
export function localDateTimeToUtcMs(
  dateStr: string,
  timeStr: string,
  timeZone: string
): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0);

  try {
    const offset1 = getZonedWallAsUtcMs(wallAsUtc, timeZone) - wallAsUtc;
    const approxUtc = wallAsUtc - offset1;
    const offset2 = getZonedWallAsUtcMs(approxUtc, timeZone) - approxUtc;
    return wallAsUtc - offset2;
  } catch {
    return wallAsUtc;
  }
}

export function getUtcOffsetHoursAt(utcMs: number, timeZone: string): number {
  try {
    const offsetMs = getZonedWallAsUtcMs(utcMs, timeZone) - utcMs;
    return Math.round((offsetMs / 3600000) * 4) / 4;
  } catch {
    return 0;
  }
}

export function estimateTimeZoneFromLng(lng: number): string {
  const rawOffset = Math.round((Number(lng) || 0) / 15);
  const clamped = Math.max(-12, Math.min(14, rawOffset));
  if (clamped === 0) return 'UTC';
  // Etc/GMT sign is inverted in POSIX/IANA
  const posixSign = clamped > 0 ? '-' : '+';
  return `Etc/GMT${posixSign}${Math.abs(clamped)}`;
}

export function computeFlightAndJetlag(params: {
  originCity: CityRecord;
  destCityName: string;
  destCode: string;
  destTimeZone: string;
  depDate: string;
  depTime: string;
  arrDate: string;
  arrTime: string;
}): { ok: true; result: FlightCalcResult } | { ok: false; error: string } {
  const { originCity, destCityName, destCode, destTimeZone, depDate, depTime, arrDate, arrTime } = params;

  if (!depDate || !depTime || !arrDate || !arrTime) {
    return { ok: false, error: 'გთხოვთ შეავსოთ გაფრენისა და ჩაფრენის თარიღი და დრო.' };
  }

  const depUtcMs = localDateTimeToUtcMs(depDate, depTime, originCity.timeZone);
  const arrUtcMs = localDateTimeToUtcMs(arrDate, arrTime, destTimeZone);

  if (!Number.isFinite(depUtcMs) || !Number.isFinite(arrUtcMs)) {
    return { ok: false, error: 'თარიღის ფორმატი არასწორია.' };
  }

  const nowGraceMs = Date.now() - 5 * 60 * 1000;
  if (depUtcMs < nowGraceMs || arrUtcMs < nowGraceMs) {
    return { ok: false, error: 'წარსული თარიღის ან დროის არჩევა შეუძლებელია.' };
  }

  if (arrUtcMs <= depUtcMs) {
    return { ok: false, error: 'ჩაფრენის დრო გაფრენის დროზე გვიან უნდა იყოს.' };
  }

  const durationMinutes = Math.round((arrUtcMs - depUtcMs) / 60000);
  const h = Math.floor(durationMinutes / 60);
  const mins = durationMinutes % 60;
  const durationFormatted = `${h}h ${String(mins).padStart(2, '0')}m`;
  const durationFormattedKa = `${h}სთ ${String(mins).padStart(2, '0')}წთ`;

  const originOffsetHours = getUtcOffsetHoursAt(depUtcMs, originCity.timeZone);
  const destOffsetHours = getUtcOffsetHoursAt(depUtcMs, destTimeZone);
  const shiftHours = Math.round((destOffsetHours - originOffsetHours) * 2) / 2;

  const direction: 'eastbound' | 'westbound' | 'same' =
    shiftHours > 0 ? 'eastbound' : shiftHours < 0 ? 'westbound' : 'same';

  const absShift = Math.abs(shiftHours);
  const severity: 'light' | 'moderate' | 'high' =
    absShift <= 3 ? 'light' : absShift <= 6 ? 'moderate' : 'high';

  let recoveryDays = 0;
  if (absShift > 0) {
    const raw = direction === 'eastbound' ? absShift * 1.0 : absShift * 0.65;
    recoveryDays = Math.max(1, Math.round(raw));
  }

  return {
    ok: true,
    result: {
      originCity,
      destCityName,
      destCode,
      destTimeZone,
      depDate,
      depTime,
      arrDate,
      arrTime,
      depUtcMs,
      arrUtcMs,
      durationMinutes,
      durationFormatted,
      durationFormattedKa,
      originOffsetHours,
      destOffsetHours,
      shiftHours,
      direction,
      severity,
      recoveryDays,
    },
  };
}

// ============================================================================
// DAWN SHIFT RECOVERY PLAN GENERATOR & .ICS EXPORT
// ============================================================================

function parseHhMmToMinutes(hhmm: string, fallbackMin: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return fallbackMin;
  return ((Number(m[1]) % 24) * 60 + (Number(m[2]) % 60) + 1440) % 1440;
}

function formatMinutesToHhMm(totalMinutes: number): string {
  const norm = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function generateDawnShiftPlan(params: {
  flight: FlightCalcResult;
  usualBedtime: string;
  usualWakeTime: string;
  drinksCoffee: boolean;
}): DawnShiftPlan {
  const { flight, usualBedtime, usualWakeTime, drinksCoffee } = params;
  const bedMin = parseHhMmToMinutes(usualBedtime, 23 * 60);
  const wakeMin = parseHhMmToMinutes(usualWakeTime, 7 * 60);
  const absShift = Math.abs(flight.shiftHours);
  const stepSign = flight.direction === 'eastbound' ? -1 : flight.direction === 'westbound' ? 1 : 0;

  const days: DawnShiftDay[] = [];

  // Pre-flight Days -3 to -1 (origin local time)
  for (let d = -3; d <= -1; d++) {
    const stepsTaken = Math.min(4 + d, Math.ceil(absShift)); // 1, 2, 3
    const shiftMin = stepSign * Math.min(stepsTaken * 60, Math.round(absShift * 60));
    const sStart = bedMin + shiftMin;
    const sEnd = wakeMin + shiftMin;

    const lightType: 'morning' | 'evening' = flight.direction === 'westbound' ? 'evening' : 'morning';
    const lightStart = lightType === 'morning' ? sEnd + 15 : sStart - 180;
    const lightEnd = lightStart + 90;

    days.push({
      dayIndex: d,
      dayLabelKa: `გაფრენამდე ${Math.abs(d)} დღე`,
      dayLabelEn: `Day ${d} (Pre-flight)`,
      phase: 'pre',
      timeZoneLabel: `${flight.originCity.code} დრო`,
      sleepStart: formatMinutesToHhMm(sStart),
      sleepEnd: formatMinutesToHhMm(sEnd),
      lightType,
      lightWindow: `${formatMinutesToHhMm(lightStart)} – ${formatMinutesToHhMm(lightEnd)}`,
      lightLabelKa: lightType === 'morning' ? 'დილის სინათლე' : 'საღამოს სინათლე',
      caffeineCutoff: drinksCoffee ? formatMinutesToHhMm(sStart - 8 * 60) : null,
      noteKa:
        stepSign === 0
          ? 'შეინარჩუნე სტაბილური ძილის რეჟიმი.'
          : stepSign < 0
            ? `გადაწიე ძილი და დილის სინათლე ${stepsTaken} სთ-ით ადრე.`
            : `გადაწიე ძილი და საღამოს სინათლე ${stepsTaken} სთ-ით გვიან.`,
    });
  }

  // Day 0: Flight Day
  const preAppliedMin = stepSign * Math.min(180, Math.round(absShift * 60));
  const flightBed = bedMin + preAppliedMin;
  const flightWake = wakeMin + preAppliedMin;
  const flightLightType: 'morning' | 'evening' = flight.direction === 'westbound' ? 'evening' : 'morning';
  const fLightStart = flightLightType === 'morning' ? flightWake + 20 : flightBed - 150;

  days.push({
    dayIndex: 0,
    dayLabelKa: 'ფრენის დღე',
    dayLabelEn: 'Day 0 (Flight Day)',
    phase: 'flight',
    timeZoneLabel: `${flight.originCity.code} → ${flight.destCode}`,
    sleepStart: formatMinutesToHhMm(flightBed),
    sleepEnd: formatMinutesToHhMm(flightWake),
    lightType: flightLightType,
    lightWindow: `${formatMinutesToHhMm(fLightStart)} – ${formatMinutesToHhMm(fLightStart + 75)}`,
    lightLabelKa: flightLightType === 'morning' ? 'დილის სინათლე' : 'საღამოს სინათლე',
    caffeineCutoff: drinksCoffee ? formatMinutesToHhMm(flightBed - 8 * 60) : null,
    noteKa: `ფრენა ${flight.durationFormattedKa} · საათი გადაიყვანე ჩასხდომისთანავე ${flight.destCode} დროზე.`,
  });

  // Post-arrival Recovery Days (+1 .. +recoveryDays in destination local time)
  const totalPost = flight.recoveryDays;
  const preShiftedHours = Math.min(3, absShift);
  const remainingStartShiftHours = Math.max(0, absShift - preShiftedHours);

  for (let d = 1; d <= totalPost; d++) {
    // Eastbound body clock lags behind dest (+offset on dest clock); westbound body clock runs ahead (-offset on dest clock)
    const remainingHours = Math.max(0, remainingStartShiftHours - d * (flight.direction === 'westbound' ? 1.5 : 1.0));
    const clockOffsetMin =
      flight.direction === 'eastbound'
        ? Math.round(remainingHours * 60)
        : flight.direction === 'westbound'
          ? -Math.round(remainingHours * 60)
          : 0;

    const sStart = bedMin + clockOffsetMin;
    const sEnd = wakeMin + clockOffsetMin;
    const lType: 'morning' | 'evening' = flight.direction === 'westbound' ? 'evening' : 'morning';
    const lStart = lType === 'morning' ? sEnd + 15 : sStart - 165;

    days.push({
      dayIndex: d,
      dayLabelKa: `ჩაფრენის შემდეგ · დღე +${d}`,
      dayLabelEn: `Day +${d} (${flight.destCode} local)`,
      phase: 'post',
      timeZoneLabel: `${flight.destCode} დრო`,
      sleepStart: formatMinutesToHhMm(sStart),
      sleepEnd: formatMinutesToHhMm(sEnd),
      lightType: lType,
      lightWindow: `${formatMinutesToHhMm(lStart)} – ${formatMinutesToHhMm(lStart + 90)}`,
      lightLabelKa: lType === 'morning' ? 'დილის სინათლე' : 'საღამოს სინათლე',
      caffeineCutoff: drinksCoffee ? formatMinutesToHhMm(sStart - 8 * 60) : null,
      noteKa:
        remainingHours <= 0.5
          ? 'რიტმი თითქმის სინქრონიზებულია ადგილობრივ დროსთან.'
          : lType === 'morning'
            ? 'მიიღე დილის ბუნებრივი სინათლე ადაპტაციის დასაჩქარებლად.'
            : 'გაატარე გვიანი შუადღე სინათლეზე ძილის გადასაწევად.',
    });
  }

  return {
    flight,
    usualBedtime,
    usualWakeTime,
    drinksCoffee,
    days,
  };
}

function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

function formatIcsUtcStamp(utcMs: number): string {
  const d = new Date(utcMs);
  return (
    d.getUTCFullYear() +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    String(d.getUTCDate()).padStart(2, '0') +
    'T' +
    String(d.getUTCHours()).padStart(2, '0') +
    String(d.getUTCMinutes()).padStart(2, '0') +
    '00Z'
  );
}

export function buildDawnShiftIcs(plan: DawnShiftPlan): string {
  const { flight, days } = plan;
  const nowStamp = formatIcsUtcStamp(Date.now());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Earth Voyage//Dawn Shift Jetlag Planner//EN',
    'CALSCALE:GREGORIAN',
  ];

  // Flight event in UTC
  lines.push(
    'BEGIN:VEVENT',
    `UID:flight-${flight.originCity.code}-${flight.destCode}-${flight.depDate}@earthvoyage`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART:${formatIcsUtcStamp(flight.depUtcMs)}`,
    `DTEND:${formatIcsUtcStamp(flight.arrUtcMs)}`,
    `SUMMARY:Flight ${flight.originCity.code} -> ${flight.destCode} (${flight.destCityName})`,
    `DESCRIPTION:Duration ${flight.durationFormatted} | Jetlag shift ${flight.shiftHours >= 0 ? '+' : ''}${flight.shiftHours}h (${flight.direction})`,
    'END:VEVENT'
  );

  const baseDate = flight.depDate;
  days.forEach((day) => {
    const dateCompact = addDaysToIsoDate(baseDate, day.dayIndex);
    const nextCompact = addDaysToIsoDate(baseDate, day.dayIndex + 1);
    const sleepStartCompact = day.sleepStart.replace(':', '') + '00';
    const sleepEndCompact = day.sleepEnd.replace(':', '') + '00';
    const endDateForSleep = sleepEndCompact <= sleepStartCompact ? nextCompact : dateCompact;

    lines.push(
      'BEGIN:VEVENT',
      `UID:dawnshift-d${day.dayIndex}-${flight.destCode}@earthvoyage`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART:${dateCompact}T${sleepStartCompact}`,
      `DTEND:${endDateForSleep}T${sleepEndCompact}`,
      `SUMMARY:Dawn Shift (${day.dayLabelEn}) - Sleep ${day.sleepStart}-${day.sleepEnd}`,
      `DESCRIPTION:${day.lightLabelKa}: ${day.lightWindow}${day.caffeineCutoff ? ` | Caffeine cutoff: ${day.caffeineCutoff}` : ''} | General wellness guidance only.`,
      'END:VEVENT'
    );
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
