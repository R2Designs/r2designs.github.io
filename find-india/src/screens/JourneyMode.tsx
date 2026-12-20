import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Icon, SignBoard, inkOn } from "../components/ui";
import { distance, formatDistance, gatesByStation, station, type LatLon } from "../data";
import { t } from "../i18n";
import { clearNotification, ensurePermission, notify } from "../notify";
import { enableMotion, useRideTracker } from "../rideTracker";
import { signCards, type Journey, type Ride } from "../routing";

export default function JourneyMode({ journey, onExit }: { journey: Journey; onExit: () => void }) {
  const cards = useMemo(() => signCards(journey), [journey]);
  const [i, setI] = useState(0);
  const [lost, setLost] = useState(false);
  const [ride, setRide] = useState<null | { leg: Ride }>(null);
  const [fixing, setFixing] = useState(false);
  const [notifyOk, setNotifyOk] = useState<boolean | null>(null);
  const touch = useRef<number | null>(null);
  const card = cards[i];
  const last = i === cards.length - 1;

  const go = (d: number) => {
    setI((x) => Math.min(cards.length - 1, Math.max(0, x + d)));
    setRide(null);
  };

  // --- on-the-train tracking: GPS where there's sky, the motion sensor underground, the timetable otherwise ---
  const tracker = useRideTracker(ride?.leg ?? null);
  const total = tracker.total;
  const passed = ride ? tracker.passed : 0;
  const remaining = total - passed;
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector(".is-here")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [passed, ride]);

  // notifications as the count changes
  const lastNotified = useRef<number | null>(null);
  useEffect(() => {
    if (!ride || lastNotified.current === remaining) return;
    lastNotified.current = remaining;
    const dest = station(ride.leg.to).name;
    if (remaining === 1) notify(t("nextStopYours"), dest, { tag: "fi-alert" });
    else if (remaining === 0) notify(t("getOffNow"), dest, { tag: "fi-alert" });
    if (remaining > 0)
      notify(`${remaining} ${remaining === 1 ? t("stopLeft") : t("stopsLeft")}`, `${ride.leg.line.name} · ${t("to").toLowerCase()} ${dest}`, { tag: "fi-progress", silent: true, sticky: true });
    else clearNotification("fi-progress");
  }, [remaining, ride]);
  useEffect(() => () => void clearNotification("fi-progress"), []);

  async function boardTrain() {
    if (!card.ride) return;
    lastNotified.current = null;
    // ask for motion on this tap: iPhones only allow the prompt from a user gesture
    const motion = enableMotion();
    setRide({ leg: card.ride });
    await motion;
    setNotifyOk(await ensurePermission());
  }

  const swipe = {
    onTouchStart: (e: React.TouchEvent) => (touch.current = e.touches[0].clientX),
    onTouchEnd: (e: React.TouchEvent) => {
      if (touch.current == null) return;
      const dx = e.changedTouches[0].clientX - touch.current;
      if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1);
      touch.current = null;
    },
  };

  const at = station(card.at);
  const etaMin = Math.ceil(tracker.etaMin);
  const sourceLabel = tracker.source === "gps" ? t("gpsLive") : tracker.source === "motion" ? t("motionCount") : t("gpsEstimate");

  return (
    <div className="screen journey" style={{ "--line": card.colour, "--on-line": inkOn(card.colour) } as CSSProperties}>
      <header className="journey__top">
        <button className="iconbtn" onClick={onExit} aria-label={t("back")}>
          <Icon name="close" />
        </button>
        <div className="journey__progress">
          {cards.map((_, k) => (
            <span key={k} className={k < i ? "is-done" : k === i ? "is-now" : ""} />
          ))}
        </div>
        <button className="lostbtn" onClick={() => setLost(true)}>
          <Icon name="help" size={18} /> {t("imLost")}
        </button>
      </header>

      <main className="journey__main" {...swipe}>
        <div className="journey__where">
          <span className="journey__step">
            Step {i + 1}<span>/{cards.length}</span>
          </span>
          <h1 className="journey__station">{ride ? station(ride.leg.to).name : at.name}</h1>
          <span className="journey__at">
            <Icon name={ride ? "train" : "pin"} size={16} /> {ride ? `${ride.leg.line.name} · from ${at.name}` : "You are here"}
          </span>
        </div>

        {!ride ? (
          <div className="journey__card" key={i}>
            <div className="journey__eyebrow">{card.eyebrow}</div>
            <SignBoard card={card} size="lg" />
            <p className="journey__sentence">{card.sentence}</p>
            {cards[i + 1] && (
              <div className="upnext">
                <span className="upnext__label">Then</span>
                <span className="upnext__sign" style={{ "--line": cards[i + 1].colour } as CSSProperties}>
                  <i />
                  {cards[i + 1].sign}{cards[i + 1].signSub ? ` · ${cards[i + 1].signSub}` : ""}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="train" key="train">
            <div className="train__count">
              <span className="train__num">{remaining}</span>
              <span className="train__label">{remaining === 1 ? t("stopLeft") : t("stopsLeft")}</span>
            </div>
            {tracker.held && remaining > 0 && <div className="train__held">{t("heldBetween")}</div>}
            {remaining === 0 ? (
              <div className="train__alert">{t("getOffNow")}: {station(ride.leg.to).name}</div>
            ) : remaining === 1 ? (
              <div className="train__alert">{t("nextStopYours")}: {station(ride.leg.to).name}</div>
            ) : (
              <div className="train__eta">
                <Icon name="clock" size={16} /> ~{Math.max(1, etaMin)} min · {sourceLabel}
              </div>
            )}
            <ol className="train__list" ref={listRef}>
              {[ride.leg.from, ...ride.leg.stops].map((id, k) => (
                <li key={id} className={k < passed ? "is-past" : k === passed ? "is-here" : k === total ? "is-dest" : ""}>
                  <span className="train__dot" />
                  <span>{station(id).name}</span>
                </li>
              ))}
            </ol>
            {tracker.source !== "gps" &&
              (fixing ? (
                <div className="train__tools">
                  <button className="btn btn--ghost btn--grow" onClick={() => tracker.nudge(-1)} disabled={passed === 0}>
                    One stop back
                  </button>
                  <button className="btn btn--ghost btn--grow" onClick={() => tracker.nudge(1)} disabled={remaining === 0}>
                    One stop ahead
                  </button>
                  <button className="iconbtn iconbtn--ghost" onClick={() => setFixing(false)} aria-label="Close">
                    <Icon name="close" />
                  </button>
                </div>
              ) : (
                <button className="train__fix" onClick={() => setFixing(true)}>
                  Wrong stop?
                </button>
              ))}
            {notifyOk === true && <p className="train__hint">{t("notifyOn", { station: station(ride.leg.to).name })}</p>}
            {notifyOk === false && <p className="train__hint"><Icon name="bell" size={16} /> {t("notifyBlocked")}</p>}
          </div>
        )}
      </main>

      <footer className="journey__bottom">
        {card.kind === "ride" && !ride && (
          <button className="btn btn--line btn--block" onClick={boardTrain}>
            <Icon name="train" /> {t("onTrain")}
          </button>
        )}
        {card.kind === "walk" && journey.place && (
          <a
            className="btn btn--ghost btn--block"
            href={`https://www.google.com/maps/dir/?api=1&origin=${journey.exitGate?.coords.join(",") ?? ""}&destination=${journey.place.coords.join(",")}&travelmode=walking`}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="walk" /> {t("openMaps")}
          </a>
        )}
        <div className="journey__nav">
          <button className="btn btn--ghost" onClick={() => (ride ? setRide(null) : go(-1))} disabled={i === 0 && !ride}>
            {t("back")}
          </button>
          <button className="btn btn--primary btn--grow" onClick={() => (last ? onExit() : go(1))}>
            {last ? t("finish") : t("done")}
          </button>
        </div>
      </footer>

      {lost && (
        <div className="overlay" onClick={() => setLost(false)}>
          <div className="sheet sheet--modal" onClick={(e) => e.stopPropagation()}>
            <div className="sheet__grip" />
            <div className="lost__head">
              <h2>{t("lookFor")}</h2>
              <button className="iconbtn iconbtn--ghost" onClick={() => setLost(false)} aria-label="Close">
                <Icon name="close" />
              </button>
            </div>
            <div className="journey__eyebrow">{card.eyebrow}</div>
            <SignBoard card={card} />
            <p className="card__sentence">{card.sentence}</p>
            <h3 className="section-title">{t("gatesHere", { station: at.name })}</h3>
            <GateGrid stationId={at.id} from={at.id === journey.dest ? journey.place?.coords : undefined} />
          </div>
        </div>
      )}
    </div>
  );
}

export function GateGrid({ stationId, from, onPick, active }: { stationId: string; from?: LatLon; onPick?: (id: string) => void; active?: string | null }) {
  const gates = gatesByStation.get(stationId) ?? [];
  if (!gates.length) return <p className="muted">{t("noGates")}</p>;
  return (
    <div className="gates">
      {gates.map((g) => (
        <button key={g.id} className={`gatechip${active === g.id ? " is-active" : ""}`} onClick={() => onPick?.(g.id)} disabled={!onPick}>
          <span className="gatechip__num">{g.ref ?? "–"}</span>
          <span className="gatechip__txt">
            <strong>{g.ref ? `Gate ${g.ref}` : "Unnumbered"}</strong>
            {from && !g.approx ? (
              <small>{formatDistance(distance(g.coords, from))} away</small>
            ) : g.description ? (
              <small>{g.description}</small>
            ) : (
              g.name && !/gate|metro/i.test(g.name) && <small>{g.name}</small>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
