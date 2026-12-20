// Tiny i18n: add a language by adding a dictionary. Missing keys fall back to English.
// Station and line names stay as printed on the signs (English), so a Hindi UI still
// tells people to look for the same words.
const en = {
  appName: "Find India",
  tagline: "Delhi Metro, sign by sign",
  searchPlaceholder: "Where do you want to go?",
  searchHint: "A place, landmark or metro station",
  findGate: "Find a gate",
  findGateHint: "e.g. Gate 4, Rajiv Chowk",
  popular: "Popular in Delhi",
  recent: "Recent journeys",
  landmarks: "Landmarks",
  stations: "Metro stations",
  places: "Places",
  searching: "Searching…",
  offlineSearch: "You're offline. Showing landmarks and stations only.",
  noResults: "Nothing found. Try a landmark or station name.",
  from: "From",
  to: "To",
  myLocation: "My location",
  locating: "Finding you…",
  chooseStart: "Choose a starting station",
  noLocation: "We couldn't get your location. Pick the station you're starting from.",
  farAway: "You seem to be outside Delhi. Pick the station you'll start from.",
  nearestMetro: "Nearest metro",
  fromGate: "from Gate {gate}",
  walkAfter: "{dist} walk after you exit",
  autoAfter: "{dist} from the station. Take an auto for the last part.",
  stopsN: "{n} stops",
  stops1: "1 stop",
  changesN: "{n} changes",
  change1: "1 change",
  direct: "Direct",
  minutes: "{n} min",
  startJourney: "Start journey",
  directionsHere: "Get directions",
  dropPin: "Dropped pin",
  tapMapHint: "Tip: tap anywhere on the map to go there",
  done: "Done",
  back: "Back",
  imLost: "I'm lost",
  onTrain: "I'm on the train",
  stopsLeft: "stops to go",
  stopLeft: "stop to go",
  nextStopYours: "Next stop is yours",
  getOffNow: "Get off now",
  arrived: "You've arrived",
  lookFor: "Look for this sign",
  gatesHere: "Gates at {station}",
  noGates: "Gate numbers aren't mapped for this station yet.",
  openMaps: "Walking directions",
  appleMaps: "Apple Maps",
  googleMaps: "Google Maps",
  insideStation: "Inside the station",
  fromStreet: "From the street",
  followSigns: "Follow signs",
  pickStation: "Which station?",
  pickGate: "Which gate?",
  aboutData: "About the data",
  notifyOn: "We'll alert you one stop before {station}.",
  notifyBlocked: "Turn on notifications to get a ping before your stop.",
  gpsLive: "GPS live",
  gpsEstimate: "Estimated from timetable",
  motionCount: "Counting stops by motion",
  heldBetween: "Held between stations. The count will pick up when the train moves.",
  finish: "Finish",
  trainStopped: "Train stopped at a station",
  routeNotFound: "No metro route found between these stations.",
  quickerVia: "Quickest via {station}",
  alsoVia: "{station} would take {n} min",
  approxGate: "Exact position of this gate isn't mapped yet; directions go to the station.",
  conf_high: "Official + map agree",
  conf_medium: "One source",
  conf_low: "Unofficial guide",
  sameStation: "You're already at the nearest station. Just walk.",
  language: "Language",
  // sign cards
  card_enter_eyebrow: "Follow signs",
  card_enter: "Enter {station} station and follow the {line} signs.",
  card_platform_eyebrow: "Platform sign",
  card_platform: "Go to the platform with this sign. Trains on the other side go the wrong way.",
  card_change_eyebrow: "Change here · Follow signs",
  card_change: 'Get off at {station}. Follow the {line} signs to the platform marked "Towards {towards}".',
  card_ride_eyebrow: "Ride {n} stops · Get off at",
  card_ride_eyebrow1: "Ride 1 stop · Get off at",
  card_ride1: 'Stay on for 1 stop (about {min} min). Listen for "{station}" or watch the display above the doors.',
  card_ride: 'Stay on for {n} stops (about {min} min). Listen for "{station}" or watch the display above the doors.',
  card_walkx_eyebrow: "Follow signs",
  card_walkx: "Leave through the gates and walk about {m} m to {station} station.",
  card_walkx_note: "It's a {note}.",
  card_walkx_line: "Leave through the gates and walk about {m} m to {station} station, then follow the {line} signs inside.",
  card_exit_eyebrow: "Exit sign",
  card_exit_for: "Follow the exit signs for Gate {gate}, the closest exit for {place}.",
  card_exit: "Follow the exit signs for Gate {gate}.",
  card_exit_desc: "Follow the exit signs for Gate {gate}: {desc}.",
  card_exit_hours: "Open {hours} only.",
  card_exit_lowconf: "This gate detail comes from an unofficial guide, so check the station map by the gates.",
  card_exit_unknown: "Gate numbers at {station} aren't mapped yet. Ask staff for the exit towards {place}.",
  card_walk_eyebrow: "Walk",
  card_walk: "About {dist}, roughly {min} min on foot.",
  card_walk_long: "About {dist}, roughly {min} min on foot, or a short auto-rickshaw ride from outside the gate.",
  card_auto_eyebrow: "Last stretch · take an auto",
  card_auto: "{place} is about {dist} from the gate. Take an auto-rickshaw or cab from outside.",
  mainRoad: "the main road",
};

export type Key = keyof typeof en;

const hi: Partial<Record<Key, string>> = {
  searchPlaceholder: "आप कहाँ जाना चाहते हैं?",
  findGate: "गेट खोजें",
  popular: "दिल्ली में लोकप्रिय",
  recent: "हाल की यात्राएँ",
  startJourney: "यात्रा शुरू करें",
  done: "हो गया",
  back: "वापस",
  imLost: "मैं खो गया हूँ",
  onTrain: "मैं ट्रेन में हूँ",
  followSigns: "संकेतों का पालन करें",
  lookFor: "यह संकेत देखें",
  arrived: "आप पहुँच गए",
  aboutData: "डेटा के बारे में",
  language: "भाषा",
};

export const LANGUAGES = { en: "English", hi: "हिन्दी" } as const;
export type Lang = keyof typeof LANGUAGES;
const dicts: Record<Lang, Partial<Record<Key, string>>> = { en, hi };

let current: Lang = (localStorage.getItem("fi:lang") as Lang) || "en";
export const getLang = () => current;
export function setLang(l: Lang) {
  current = l;
  localStorage.setItem("fi:lang", l);
  document.documentElement.lang = l;
}

export function t(k: Key, vars?: Record<string, string | number>) {
  let s = dicts[current][k] ?? en[k];
  if (vars) for (const [name, v] of Object.entries(vars)) s = s.replaceAll(`{${name}}`, String(v));
  return s;
}
