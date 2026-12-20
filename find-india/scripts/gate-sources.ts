// Gate facts from sources other than OpenStreetMap.
// Every record names its source and a confidence level; nothing here is marked verified
// until someone has checked it on the ground (set `verifiedOn`).
//
// Confidence:
//   high   – official (DMRC) wording AND an OSM entrance with the same number agree on position
//   medium – official (DMRC) wording, or OSM geometry, but not both
//   low    – unofficial station guide only
export type Confidence = "high" | "medium" | "low";
export type Source = { name: string; url: string; retrieved: string; note?: string };

export const SOURCES = {
  dmrcInterchange: {
    name: "DMRC: Know about interchange stations",
    url: "https://kiosk.delhimetrorail.com/know-about-interchange-stations",
    retrieved: "2026-12-19",
    note: "From desk research; the page is script-rendered and its API blocks automated reads, so the build can't re-check it",
  },
  dmiSupremeCourt: { name: "delhimetroinfo.in: Supreme Court", url: "https://delhimetroinfo.in/station/supreme-court/", retrieved: "2026-12-19" },
  dmiPunjabiBagh: { name: "delhimetroinfo.in: Punjabi Bagh", url: "https://delhimetroinfo.in/station/punjabi-bagh/", retrieved: "2026-12-19" },
  dmiYamunaBank: { name: "delhimetroinfo.in: Yamuna Bank", url: "https://delhimetroinfo.in/station/yamuna-bank/", retrieved: "2026-12-19" },
  airportT2: { name: "Delhi Airport: inter-terminal commute", url: "https://www.newdelhiairport.in/inter-terminal-commute/", retrieved: "2026-12-19" },
  airportT3: { name: "Delhi Airport: Terminal 3", url: "https://www.newdelhiairport.in/terminals/terminal-3/", retrieved: "2026-12-19" },
  duacSkywalk: {
    name: "Delhi Urban Art Commission transport study",
    url: "https://duac.org.in/Upload/City%20Level%20Studies/Transport%20studies/653960274466411.pdf",
    retrieved: "2026-12-19",
  },
  dmrcGateWorkbook: {
    name: "DMRC: Delhi Metro Gate Locations (Delhi Transport Stack)",
    url: "https://delhi.transportstack.in/data-services/datadetails/3",
    retrieved: "2026-12-19",
    note: "Published 2024-10-11, last updated 2024-12-02; the public file is labelled 'Sample Data'. Positions are checked against the station and dropped when they're placeholders or implausible",
  },
  dmrcNetwork: { name: "DMRC: present network", url: "https://kiosk.delhimetrorail.com/pages/en/present-network", retrieved: "2026-12-19" },
  dwarkaRename: {
    name: "NDTV: Delhi renames metro stations",
    url: "https://www.ndtv.com/delhi-news/delhi-renames-metro-stations-britannia-chowk-among-key-changes-full-list-11557056",
    retrieved: "2026-12-19",
  },
} satisfies Record<string, Source>;

/**
 * OSM entrances that sit in the wrong station section.
 * At New Delhi, the entrances tagged "New Delhi Metro Station Gate No. 1–4" are members of the
 * Airport Express stop_area, but by name they're the Yellow Line station's gates. DMRC's
 * description of Gate 1 ("opposite NDLS, Ajmeri Gate side") matches node 410057646's position.
 * Entrances named "… Airport Line" stay with the Airport Express terminal.
 */
export const GATE_SECTION_OVERRIDES: Record<number, string> = {
  410057646: "new-delhi",
  3572572200: "new-delhi",
  3560199031: "new-delhi",
  3572572201: "new-delhi",
  11123345916: "new-delhi",
};

export type GateSupplement = {
  station: string;
  ref: string;
  description: string;
  sources: (keyof typeof SOURCES)[];
  confidence: Confidence;
  /** daily opening window, "HH:MM-HH:MM" */
  hours?: string;
  exitOnly?: boolean;
};

export const GATE_SUPPLEMENTS: GateSupplement[] = [
  { station: "new-delhi", ref: "1", description: "Opposite New Delhi Railway Station, Ajmeri Gate side", sources: ["dmrcInterchange"], confidence: "medium" },
  { station: "new-delhi", ref: "5", description: "Railway station main exit, Ajmeri Gate side", sources: ["dmrcInterchange"], confidence: "medium" },
  { station: "yamuna-bank", ref: "1", description: "Near the station parking, on the station approach road", sources: ["dmrcInterchange", "dmiYamunaBank"], confidence: "medium" },
  { station: "supreme-court", ref: "2", description: "Mathura Road", sources: ["dmiSupremeCourt"], confidence: "low" },
  {
    station: "supreme-court",
    ref: "3",
    description: "Towards Bharat Mandapam Gate No. 10 (exit only)",
    sources: ["dmiSupremeCourt"],
    confidence: "low",
    hours: "08:00-17:00",
    exitOnly: true,
  },
  { station: "supreme-court", ref: "4", description: "Skywalk", sources: ["dmiSupremeCourt"], confidence: "low" },
  { station: "punjabi-bagh", ref: "1", description: "Railway Colony, Jaidev Park, Bhagwan Das Nagar", sources: ["dmiPunjabiBagh"], confidence: "low" },
  { station: "punjabi-bagh", ref: "2", description: "Transport Nagar, Post Office, Power House", sources: ["dmiPunjabiBagh"], confidence: "low" },
];

/** Names people search for that differ from the name on the signs. */
export const STATION_ALIASES: Record<string, { aliases: string[]; sources?: (keyof typeof SOURCES)[] }> = {
  "dwarka-kakrola": { aliases: ["Dwarka"], sources: ["dwarkaRename"] },
  "qutab-minar": { aliases: ["Qutub Minar", "Qutb Minar"] },
  "lal-quila": { aliases: ["Lal Qila", "Red Fort"] },
  "new-delhi": { aliases: ["NDLS", "New Delhi Railway Station"] },
  "new-delhi-airport-express-terminal": { aliases: ["NDLS Airport Express"] },
  "igi-airport": { aliases: ["Terminal 3", "T3", "Airport T3"] },
};

/**
 * DMRC workbook codes the importer can't place by name or position.
 * Each was identified from the gate descriptions in the workbook itself.
 */
export const DMRC_CODE_TO_STATION: Record<string, string> = {
  KG: "kashmere-gate",
  OKBS: "okhla-bird-sanctuary",
  KJMD: "kalkaji-mandir",
  "DBMR-JPS": "dabri-mor-janakpuri-south",
  DSTO: "dwarka-sector-21", // "Dwarka Sector 21 pick & drop area"
  KSHI: "kaushambi",
  MVE: "mayur-vihar-extension",
  JNPH: "janpath",
  HNOK: "harkesh-nagar-okhla",
  TKDS: "tughlakabad",
  BAPB: "badarpur", // "Toll plaza, Molarband"
  BAPU: "badarpur",
  STTA: "sector-28", // "Sector-28, Sector-30 Police Line"
  MMJR: "mewala-maharajpur",
  BVHM: "raja-nahar-singh", // "Ballabgarh bus stand"
  BYHM: "raja-nahar-singh",
  "K.E.": "kohat-enclave",
  AIIMS: "a-i-i-m-s",
  "LKM/RCC": "lok-kalyan-marg",
  CTST: "central-secretariat",
  "CTST-N": "central-secretariat",
  CWBR: "chawri-bazaar",
  RKAM: "ramakrishna-ashram-marg",
  SOEN: "south-extension",
  IIT: "iit-delhi",
  NIZM: "sarai-kale-khan-nizamuddin",
  APOT: "igi-airport",
  BKMR: "badhkal-mor",
  ITO: "ito",
  STFN: "noida-sector-34",
  NBAA: "shaheed-sthal",
  GTBR: "gtb-nagar", // "Guru Teg Bahadur"
  MVP1: "mayur-vihar-i",
  MVPI: "mayur-vihar-i",
  MVPO: "shree-ram-mandir-mayur-vihar", // listed as "Mayur Vihar Pocket-1"
  UDB: "seva-teerth", // "Udyog Bhawan": the Yellow Line stop between Central Secretariat and Lok Kalyan Marg
  ECMJ: "escorts-mujesar",
  KKDA: "karkarduma",
  PTP: "madhuban-chowk", // DMRC's "Pitampura"; the Red Line stop OSM names Madhuban Chowk
  JFRB: "jaffrabad",
  RJNM: "rajendra-nagar", // "Major Mohit Sharma Rajendra Nagar"
  IICC: "yashobhoomi-dwarka-sector-25",
};
