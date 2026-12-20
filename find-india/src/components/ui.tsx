import type { CSSProperties, ReactNode } from "react";
import { line as getLine, station, type Line } from "../data";
import type { Journey, SignCard } from "../routing";

/** Readable text colour on top of a line colour (yellow / pink need dark text). */
export function inkOn(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#1a1a1a" : "#ffffff";
}

export function LinePill({ line, small }: { line: Line; small?: boolean }) {
  return (
    <span className={`pill${small ? " pill--sm" : ""}`} style={{ background: line.colour, color: inkOn(line.colour) }}>
      {line.name.replace(/ Line$/, "")}
    </span>
  );
}

export function StationLines({ id }: { id: string }) {
  const names = new Set<string>();
  return (
    <span className="pills">
      {station(id)
        .lines.map(getLine)
        .filter((l) => (names.has(l.name) ? false : (names.add(l.name), true)))
        .map((l) => (
          <LinePill key={l.id} line={l} small />
        ))}
    </span>
  );
}

/** Route summary chips: Yellow › Violet */
export function RouteChips({ j }: { j: Journey }) {
  const rides = j.legs.filter((l) => l.kind === "ride");
  return (
    <span className="route-chips">
      {rides.map((r, i) => (
        <span key={i} className="route-chips__item">
          {i > 0 && <Icon name="chevron" size={14} />}
          <LinePill line={r.line} small />
        </span>
      ))}
    </span>
  );
}

/** The sign itself: dark board, colour stripe, the exact words to look for. */
export function SignBoard({ card, size = "md" }: { card: SignCard; size?: "md" | "lg" }) {
  return (
    <div className={`board board--${size}`} style={{ "--line": card.colour } as CSSProperties}>
      <div className="board__stripe" />
      <div className="board__body">
        {card.kind === "exit" ? (
          <div className="board__exit">
            <Icon name="exit" size={size === "lg" ? 34 : 22} />
            <span>{card.sign}</span>
          </div>
        ) : (
          <div className="board__text">{card.sign}</div>
        )}
        {card.signSub && <div className="board__sub">{card.signSub}</div>}
      </div>
    </div>
  );
}

export function Sheet({ children, className = "", innerRef }: { children: ReactNode; className?: string; innerRef?: React.Ref<HTMLDivElement> }) {
  return (
    <div className={`sheet ${className}`} ref={innerRef}>
      <div className="sheet__grip" />
      {children}
    </div>
  );
}

const paths: Record<string, ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
  live: <><circle cx="12" cy="12" r="2.5" /><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" /></>,
  back: <path d="M15 5l-7 7 7 7" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  pin: <><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  locate: <><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></>,
  train: <><rect x="5" y="3" width="14" height="14" rx="3" /><path d="M5 11h14M9 21l-2-4M15 21l2-4" /><circle cx="9" cy="14" r=".5" /><circle cx="15" cy="14" r=".5" /></>,
  walk: <><circle cx="13" cy="4" r="1.6" /><path d="m9 21 2.5-7.5L14 16v5M7 11l3-3.5 3.5 1 2 3.5M11.5 13.5 13 8.5" /></>,
  gate: <><path d="M4 21V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v16" /><path d="M9 21v-6h6v6M2 21h20" /></>,
  exit: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l4-4-4-4M14 12H3" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  swap: <path d="M7 4v16M7 4 3 8M7 4l4 4M17 20V4M17 20l-4-4M17 20l4-4" />,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17v.01" /></>,
  bell: <><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16Z" /><path d="M10 20a2 2 0 0 0 4 0" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
};

export function Icon({ name, size = 20, stroke = 2 }: { name: keyof typeof paths | string; size?: number; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[name]}
    </svg>
  );
}
