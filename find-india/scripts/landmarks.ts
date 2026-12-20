// Hand-curated tourist landmarks. Coordinates are approximate (main entrance where known).
// `stations` replaces the straight-line nearest station. With more than one, the app compares
// them for each trip (incoming line + walk) instead of forcing one answer.
// `gates` lists preferred exits in order; the app skips one that's closed at the time.
// Every landmark is written out with verified: false until checked on the ground.
export type LandmarkSeed = {
  name: string;
  category: "monument" | "worship" | "market" | "park" | "museum" | "transport";
  coords: [number, number];
  stations?: string[];
  gates?: string[];
  /** extra last-mile instruction, shown on the final card */
  note?: string;
  noteSources?: string[];
};

export const LANDMARKS: LandmarkSeed[] = [
  { name: "Red Fort", category: "monument", coords: [28.6562, 77.241] },
  { name: "Qutub Minar", category: "monument", coords: [28.5245, 77.1855] },
  { name: "India Gate", category: "monument", coords: [28.6129, 77.2295] },
  { name: "Lotus Temple", category: "worship", coords: [28.5535, 77.2588] },
  { name: "Akshardham Temple", category: "worship", coords: [28.6127, 77.2773] },
  { name: "Humayun's Tomb", category: "monument", coords: [28.5933, 77.2507] },
  { name: "Chandni Chowk", category: "market", coords: [28.6506, 77.2303], stations: ["chandni-chowk"] },
  { name: "Connaught Place", category: "market", coords: [28.6315, 77.2167] },
  { name: "Hauz Khas Village", category: "park", coords: [28.5541, 77.194] },
  { name: "Lodhi Garden", category: "park", coords: [28.5931, 77.2197] },
  { name: "Jama Masjid", category: "worship", coords: [28.6507, 77.2334] },
  { name: "Rashtrapati Bhavan", category: "monument", coords: [28.6143, 77.1994] },
  { name: "Jantar Mantar", category: "monument", coords: [28.6271, 77.2166] },
  { name: "Agrasen ki Baoli", category: "monument", coords: [28.6262, 77.225] },
  { name: "Gurudwara Bangla Sahib", category: "worship", coords: [28.6264, 77.2091], stations: ["patel-chowk", "shivaji-stadium"] },
  { name: "Raj Ghat", category: "monument", coords: [28.6406, 77.2495] },
  { name: "National Museum", category: "museum", coords: [28.6118, 77.2194] },
  { name: "Dilli Haat INA", category: "market", coords: [28.5733, 77.2075] },
  { name: "Khan Market", category: "market", coords: [28.6003, 77.227] },
  { name: "Sarojini Nagar Market", category: "market", coords: [28.577, 77.196] },
  { name: "Paharganj Main Bazaar", category: "market", coords: [28.6431, 77.2133] },
  { name: "ISKCON Temple", category: "worship", coords: [28.5571, 77.2436] },
  { name: "Safdarjung's Tomb", category: "monument", coords: [28.5893, 77.2106] },
  {
    name: "Bharat Mandapam (Pragati Maidan)",
    category: "museum",
    coords: [28.6176, 77.2433],
    stations: ["supreme-court"],
    gates: ["3", "4"],
    note: "Metro Gate 3 opens straight towards Bharat Mandapam Gate No. 10 (exit only, 08:00–17:00). Outside those hours use Gate 4 and the skywalk.",
    noteSources: ["dmiSupremeCourt"],
  },
  { name: "Lajpat Nagar Central Market", category: "market", coords: [28.5677, 77.2433] },
  { name: "Airport Terminal 1", category: "transport", coords: [28.5562, 77.118], stations: ["terminal-1-igi-airport"] },
  {
    name: "Airport Terminal 2",
    category: "transport",
    coords: [28.558, 77.088],
    stations: ["igi-airport"],
    note: "The metro stops at Terminal 3. From there, follow the signs for Terminal 2: the two terminals are connected on foot.",
    noteSources: ["airportT3", "airportT2"],
  },
  {
    name: "Airport Terminal 3",
    category: "transport",
    coords: [28.555, 77.085],
    stations: ["igi-airport"],
    note: "The Airport Express station connects directly to Terminal 3.",
    noteSources: ["airportT3"],
  },
  {
    name: "New Delhi Railway Station",
    category: "transport",
    coords: [28.643, 77.2194],
    stations: ["new-delhi"],
    gates: ["1", "5"],
    note: "Gate 1 is opposite the railway station on the Ajmeri Gate side; Gate 5 comes out at the station's main exit, also Ajmeri Gate side.",
    noteSources: ["dmrcInterchange"],
  },
  { name: "Hazrat Nizamuddin Railway Station", category: "transport", coords: [28.5885, 77.2537] },
];
