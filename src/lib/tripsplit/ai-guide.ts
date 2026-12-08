import { GoogleGenAI } from '@google/genai';
import * as z from 'zod';
import type { StopAiGuide, TravelMode } from './types';

const aiGuideJsonSchema = {
  type: 'object',
  properties: {
    estimatedTravelFromPrev: {
      type: 'string',
      description: 'Realistic travel time and brief route note from the previous stop using the chosen travel mode.',
    },
    bestTimeToVisit: {
      type: 'string',
      description: 'Best time of day or season tip for this stop.',
    },
    placesToVisit: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          highlight: { type: 'string' },
        },
        required: ['name', 'highlight'],
      },
    },
    localFood: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dish: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['dish', 'note'],
      },
    },
    budgetTip: {
      type: 'string',
      description: 'Helpful non-monetary logistics or money-saving group travel tip (never calculate trip expenses).',
    },
  },
  required: ['estimatedTravelFromPrev', 'bestTimeToVisit', 'placesToVisit', 'localFood', 'budgetTip'],
};

const aiGuideZodSchema = z.object({
  estimatedTravelFromPrev: z.string(),
  bestTimeToVisit: z.string(),
  placesToVisit: z.array(z.object({ name: z.string(), highlight: z.string() })).min(1).max(5),
  localFood: z.array(z.object({ dish: z.string(), note: z.string() })).min(1).max(5),
  budgetTip: z.string(),
});

const CURATED_CITY_GUIDES: Record<string, Omit<StopAiGuide, 'source' | 'generatedAt'>> = {
  delhi: {
    estimatedTravelFromPrev: 'Origin hub — arrive 30 mins early at New Delhi Railway Station / IGI Airport.',
    bestTimeToVisit: 'Early morning (06:30–10:30) for cooler weather and light traffic.',
    placesToVisit: [
      { name: 'Humayun’s Tomb', highlight: 'UNESCO Mughal garden-tomb, peaceful morning walk.' },
      { name: 'Lodhi Art District', highlight: 'Open-air street murals ideal for group photos.' },
      { name: 'India Gate & Kartavya Path', highlight: 'Iconic evening promenade lit up after dusk.' },
    ],
    localFood: [
      { dish: 'Chole Bhature (Paharganj)', note: 'Hearty pre-train breakfast before leaving Delhi.' },
      { dish: 'Paranthe Wali Gali', note: 'Crisp stuffed parathas in Old Delhi.' },
      { dish: 'Kulfi Falooda', note: 'Classic post-dinner dessert at Connaught Place.' },
    ],
    budgetTip: 'Use Metro Group QR tickets or split one XL cab to the station instead of separate autos.',
  },
  jaipur: {
    estimatedTravelFromPrev: '~4h 30m from Delhi via Vande Bharat / Shatabdi Express.',
    bestTimeToVisit: '08:00 AM at Amer Fort before tour buses arrive; sunset at Nahargarh.',
    placesToVisit: [
      { name: 'Amer Fort', highlight: 'Hilltop Rajput citadel with Sheesh Mahal mirror palace.' },
      { name: 'Hawa Mahal & Jantar Mantar', highlight: 'Pink City facade and astronomical observatory.' },
      { name: 'Nahargarh Fort Sunset Point', highlight: 'Panoramic Golden Hour view over Jaipur.' },
    ],
    localFood: [
      { dish: 'Dal Baati Churma', note: 'Signature Rajasthani thali platter best shared as a group.' },
      { dish: 'Pyaaz Kachori (Rawat)', note: 'Flaky spiced onion kachori for quick breakfast.' },
      { dish: 'Lassiwala Sweet Lassi', note: 'Served in earthen kulhads on MI Road.' },
    ],
    budgetTip: 'Buy the Composite Monument Ticket for groups to save ~30% across Amer, Hawa Mahal & Jantar Mantar.',
  },
  ajmer: {
    estimatedTravelFromPrev: '~2h 15m (135 km) from Jaipur via NH-48 cab.',
    bestTimeToVisit: 'Late morning to afternoon stopover (4–5 hours is ideal).',
    placesToVisit: [
      { name: 'Ajmer Sharif Dargah', highlight: 'Historic Sufi shrine with serene marble courtyards.' },
      { name: 'Ana Sagar Lake', highlight: 'Breezy marble pavilions built by Shah Jahan.' },
      { name: 'Adhai Din Ka Jhonpra', highlight: 'Intricate 12th-century Indo-Islamic sandstone arches.' },
    ],
    localFood: [
      { dish: 'Kadhi Kachori', note: 'Tangy gram-flour kadhi poured over crisp dal kachori.' },
      { dish: 'Sohan Halwa', note: 'Caramelized nutty sweet great for sharing on the road.' },
      { dish: 'Kulhad Masala Chai', note: 'Quick roadside stop near Ana Sagar.' },
    ],
    budgetTip: 'Combine Ajmer and Pushkar in a single day cab hire to avoid paying two separate intercity transfers.',
  },
  pushkar: {
    estimatedTravelFromPrev: '~35m scenic Nag Pahar pass drive (15 km) from Ajmer.',
    bestTimeToVisit: 'Late afternoon sunset at Varaha Ghat and morning scooter loop.',
    placesToVisit: [
      { name: 'Pushkar Lake & 52 Ghats', highlight: 'Evening aarti and peaceful lakeside steps.' },
      { name: 'Savitri Mata Ropeway', highlight: 'Hilltop temple overlooking desert dunes & town.' },
      { name: 'Brahma Temple & Bazaar', highlight: 'Rare 14th-century temple and leather/silver market.' },
    ],
    localFood: [
      { dish: 'Malpua & Rabri', note: 'Warm caramelized pancakes served near the main market.' },
      { dish: 'Wood-fired Rooftop Thali', note: 'Sunset café dining overlooking Pushkar Lake.' },
      { dish: 'Rose Gulkand Shake', note: 'Made from Pushkar’s famous local damask roses.' },
    ],
    budgetTip: 'Renting two-wheelers in Pushkar is far cheaper than cabs for reaching Savitri hill and nearby dunes.',
  },
  udaipur: {
    estimatedTravelFromPrev: '~5h 30m overnight or morning AC Volvo bus from Pushkar/Ajmer.',
    bestTimeToVisit: 'Golden hour (16:30–18:30) for Lake Pichola boat cruise.',
    placesToVisit: [
      { name: 'City Palace Museum', highlight: 'Expansive lakeside Mewar palace complex.' },
      { name: 'Lake Pichola & Jag Mandir', highlight: 'Sunset boat ride framing the Lake Palace.' },
      { name: 'Ambrai Ghat', highlight: 'Best nighttime waterfront reflection view of the palace.' },
    ],
    localFood: [
      { dish: 'Mewari Laal Maas / Veg Gatte', note: 'Slow-cooked regional specialties at rooftop restaurants.' },
      { dish: 'Mirchi Bada & Poha', note: 'Crispy breakfast street favorite near Fateh Sagar.' },
      { dish: 'Mawa Kachori', note: 'Rich syrup-dipped festive pastry.' },
    ],
    budgetTip: 'Walk the Old City lanes around Gangaur Ghat — cars cannot enter narrow alleys and walking saves cab fares.',
  },
};

function buildCuratedFallback(
  stopName: string,
  prevStopName?: string | null,
  modeFromPrev?: TravelMode | null,
  estimatedTravelLabel?: string | null
): StopAiGuide {
  const key = stopName.trim().toLowerCase();
  for (const [city, data] of Object.entries(CURATED_CITY_GUIDES)) {
    if (key.includes(city)) {
      return {
        ...data,
        estimatedTravelFromPrev: estimatedTravelLabel
          ? `${estimatedTravelLabel} from ${prevStopName ?? 'previous stop'} (${modeFromPrev ?? 'travel'}). ${data.estimatedTravelFromPrev}`
          : data.estimatedTravelFromPrev,
        source: 'curated-fallback',
        generatedAt: new Date().toISOString(),
      };
    }
  }

  return {
    estimatedTravelFromPrev: prevStopName
      ? `Estimated ${estimatedTravelLabel ?? '2–4h'} from ${prevStopName} by ${modeFromPrev ?? 'road/rail'}. Leave a 30-min buffer for group coordination.`
      : `Starting point at ${stopName}. Confirm departure meeting spot 30 minutes prior.`,
    bestTimeToVisit: 'Morning (08:00–11:00) for sightseeing and sunset hours for viewpoints.',
    placesToVisit: [
      { name: `${stopName} Old Town / Heritage Walk`, highlight: 'Explore local landmarks and markets on foot.' },
      { name: `${stopName} Main Viewpoint / Waterfront`, highlight: 'Ideal golden-hour group stop.' },
      { name: 'Local Cultural Museum or Temple', highlight: 'Quick 60–90 minute group highlight.' },
    ],
    localFood: [
      { dish: `Regional Thali / Street Platter in ${stopName}`, note: 'Great value for sharing across the group.' },
      { dish: 'Popular Local Tea / Coffee Spot', note: 'Easy mid-day recharge break.' },
      { dish: 'Signature Regional Dessert', note: 'Try an authentic local sweet shop before departing.' },
    ],
    budgetTip: 'Share group rides or multi-attraction passes, and log shared tickets immediately in TripSplit.',
    source: 'curated-fallback',
    generatedAt: new Date().toISOString(),
  };
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
] as const;

export async function generateStopAiGuide(params: {
  stopName: string;
  prevStopName?: string | null;
  modeFromPrev?: TravelMode | null;
  estimatedTravelLabel?: string | null;
  tripName: string;
}): Promise<StopAiGuide> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return buildCuratedFallback(
      params.stopName,
      params.prevStopName,
      params.modeFromPrev,
      params.estimatedTravelLabel
    );
  }

  const client = new GoogleGenAI({ apiKey });
  const prompt = [
    `You are a concise, practical group travel concierge for the trip "${params.tripName}".`,
    `Provide travel suggestions for stop: "${params.stopName}".`,
    params.prevStopName
      ? `Previous stop: "${params.prevStopName}" via travel mode: "${params.modeFromPrev ?? 'car'}"${params.estimatedTravelLabel ? ` (haversine estimate ${params.estimatedTravelLabel})` : ''}.`
      : 'This is the starting origin stop.',
    'Return strictly structured JSON with:',
    '- estimatedTravelFromPrev: realistic travel duration and practical transfer tip',
    '- bestTimeToVisit: concise timing guidance',
    '- placesToVisit: 3 standout places (name + 1-line highlight)',
    '- localFood: 3 must-try local dishes/spots (dish + 1-line note)',
    '- budgetTip: practical group logistics tip (do NOT perform any money calculations).',
  ].join('\n');

  for (const model of GEMINI_FALLBACK_MODELS) {
    try {
      const interaction = await client.interactions.create(
        {
          model,
          store: false,
          input: prompt,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: aiGuideJsonSchema,
          },
        },
        {
          timeout_ms: 9000,
          retries: { strategy: 'none' },
        }
      );

      const rawText = interaction.output_text;
      if (!rawText) {
        continue;
      }

      const parsed = aiGuideZodSchema.parse(JSON.parse(rawText));
      return {
        ...parsed,
        source: 'gemini',
        generatedAt: new Date().toISOString(),
      };
    } catch {
      // Try next fast-tier model before falling back to curated city guide
    }
  }

  return buildCuratedFallback(
    params.stopName,
    params.prevStopName,
    params.modeFromPrev,
    params.estimatedTravelLabel
  );
}
