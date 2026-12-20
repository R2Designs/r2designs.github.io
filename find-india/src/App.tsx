import { useEffect, useMemo, useRef, useState } from "react";
import MapView from "./components/MapView";
import { Icon, RouteChips, Sheet, SignBoard, StationLines } from "./components/ui";
import {
  formatDistance,
  LANDMARKS,
  line,
  nearestStations,
  station,
  walkingMetres,
  walkingMinutes,
  type LatLon,
} from "./data";
import { t } from "./i18n";
import { destinationCandidates, planBest, planJourney, signCards, type Journey, type Place } from "./routing";
import About from "./screens/About";
import GateFinder from "./screens/GateFinder";
import JourneyMode from "./screens/JourneyMode";
import LiveMap from "./screens/LiveMap";
import Search from "./screens/Search";
import { reverseGeocode } from "./search";
import { loadRecents, saveRecent, type Recent } from "./storage";

export type Origin = { stationId: string; label: string; walkMetres?: number; fromUser?: boolean };
type View = "home" | "search" | "origin" | "route" | "journey" | "gate" | "about" | "live";

const TOO_FAR_FOR_GPS = 25000;

function locate(): Promise<LatLon> {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error("no geolocation"));
    navigator.geolocation.getCurrentPosition((p) => res([p.coords.latitude, p.coords.longitude]), rej, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  });
}

type Tab = "live" | "plan";

function BottomNav({ active, onLive, onSearch, onGates }: { active: "live" | "search" | "gates" | null; onLive: () => void; onSearch: () => void; onGates: () => void }) {
  const item = (key: "live" | "search" | "gates", icon: string, label: string, go: () => void) => (
    <button className={`bottomnav__item${active === key ? " is-on" : ""}`} onClick={go} aria-current={active === key ? "page" : undefined}>
      <Icon name={icon} size={24} />
      <span>{label}</span>
    </button>
  );
  return (
    <nav className="bottomnav" aria-label="Main">
      {item("live", "live", "Live", onLive)}
      {item("search", "search", "Search", onSearch)}
      {item("gates", "gate", "Gates", onGates)}
    </nav>
  );
}

export default function App() {
  // the app opens on the live network, following the train nearest you
  const [tab, setTab] = useState<Tab>("live");
  const [view, setViewRaw] = useState<View>("home");
  // the map screen underneath any overlay
  const [base, setBase] = useState<"home" | "route">("home");
  const setView = (v: View) => {
    setViewRaw(v);
    if (v === "home" || v === "route") setBase(v);
  };
  const [place, setPlace] = useState<Place | null>(null);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [user, setUser] = useState<LatLon | null>(null);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [recents, setRecents] = useState<Recent[]>(loadRecents);
  const [sheetH, setSheetH] = useState(0);
  const sheetRef = useRef<HTMLDivElement>(null);

  // destination station = the station nearest the place
  const target = useMemo(() => {
    if (!place) return null;
    const stationId = destinationCandidates(place)[0];
    // a zero-length "journey" gives the exit gate + last-mile walk the planner would use
    const preview = planJourney(stationId, stationId, place)!;
    return { stationId, gate: preview.exitGate, walk: preview.lastMileMetres, note: preview.note };
  }, [place]);

  const journey: Journey | null = useMemo(
    () => ((base === "route" || view === "journey") && origin && place ? planBest(origin.stationId, place) : null),
    [view, base, origin, target, place]
  );

  // keep the map's padding in step with the sheet
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return setSheetH(0);
    const ro = new ResizeObserver(() => setSheetH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [base, place]);

  async function useMyLocation(then?: () => void) {
    setLocating(true);
    try {
      const p = await locate();
      setUser(p);
      const [n] = nearestStations(p, 1);
      if (n.metres > TOO_FAR_FOR_GPS) {
        setNotice(t("farAway"));
        setView("origin");
        return;
      }
      setOrigin({ stationId: n.station.id, label: t("myLocation"), walkMetres: walkingMetres(p, n.station.coords), fromUser: true });
      then?.();
    } catch {
      setNotice(t("noLocation"));
      setView("origin");
    } finally {
      setLocating(false);
    }
  }

  function getDirections() {
    if (origin) return setView("route");
    useMyLocation(() => setView("route"));
  }

  function pickPlace(p: Place) {
    setPlace(p);
    setView("home");
  }

  async function dropPin(p: LatLon) {
    if (view !== "home") return;
    const pin: Place = { name: t("dropPin"), coords: p, kind: "pin" };
    setPlace(pin);
    const name = await reverseGeocode(p);
    if (name) setPlace((cur) => (cur === pin ? { ...pin, name, subtitle: t("dropPin") } : cur));
  }

  function startJourney() {
    if (!journey || !origin) return;
    setRecents(saveRecent({ origin: origin.stationId, dest: journey.dest, place: place ?? undefined }));
    setView("journey");
  }

  function openRecent(r: Recent) {
    setOrigin({ stationId: r.origin, label: station(r.origin).name });
    setPlace(r.place ?? { name: station(r.dest).name, coords: station(r.dest).coords, kind: "station", stationId: r.dest });
    setView("route");
  }

  // full-screen screens slide over the map, which stays mounted underneath
  let overlay: React.ReactNode = null;
  if (view === "journey" && journey) overlay = <JourneyMode journey={journey} onExit={() => setView("route")} />;
  if (view === "search") overlay = <Search mode="dest" recents={recents} onPick={pickPlace} onRecent={openRecent} onClose={() => setView("home")} />;
  if (view === "origin")
    overlay = (
      <Search
        mode="origin"
        notice={notice}
        locating={locating}
        onMyLocation={() => useMyLocation(() => setView(place ? "route" : "home"))}
        onPick={(p) => {
          setOrigin({ stationId: p.stationId!, label: p.name });
          setNotice(null);
          setView(place ? "route" : "home");
        }}
        onClose={() => {
          setNotice(null);
          setView(base);
        }}
      />
    );
  if (view === "gate") overlay = <GateFinder onClose={() => setView("home")} />;
  if (view === "about") overlay = <About onClose={() => setView("home")} />;

  const showRoute = base === "route" && !!place;
  const goLive = () => {
    setView("home");
    setTab("live");
  };
  const goSearch = () => {
    setTab("plan");
    setView("search");
  };
  const goGates = () => {
    setTab("plan");
    setView("gate");
  };

  if (tab === "live")
    return (
      <div className="app has-nav">
        <LiveMap />
        <BottomNav active="live" onLive={goLive} onSearch={goSearch} onGates={goGates} />
      </div>
    );

  // the nav shows on the plain map (home, or a picked place); routes and full screens hide it
  const navActive = view === "home" && !showRoute ? "search" : view === "gate" ? "gates" : null;
  const showNav = (view === "home" && !showRoute) || view === "gate";

  return (
    <div className={`app${showNav ? " has-nav" : ""}`}>
      <MapView
        route={showRoute ? journey : null}
        pin={place}
        user={user}
        bottomInset={sheetH + (showNav ? 72 : 0)}
        topInset={showRoute ? 0 : 76}
        onTap={dropPin}
        onStation={(id) => pickPlace({ name: station(id).name, coords: station(id).coords, kind: "station", stationId: id })}
      />

      {!showRoute && (
        <header className="topbar">
          <button className="searchpill" onClick={() => setView("search")}>
            <span className="searchpill__icon"><Icon name="search" size={18} stroke={2.6} /></span>
            <span className="searchpill__text">
              <strong>{place ? place.name : t("searchPlaceholder")}</strong>
              <small>{place ? t("nearestMetro") + " · " + station(target!.stationId).name : t("searchHint")}</small>
            </span>
            {place && (
              <span
                className="iconbtn iconbtn--ghost"
                role="button"
                aria-label="Clear"
                onClick={(e) => {
                  e.stopPropagation();
                  setPlace(null);
                }}
              >
                <Icon name="close" size={16} />
              </span>
            )}
          </button>
        </header>
      )}

      {showRoute && (
        <header className="topbar topbar--route">
          <button className="iconbtn iconbtn--float" onClick={() => setView("home")} aria-label={t("back")}>
            <Icon name="back" />
          </button>
        </header>
      )}

      {!showRoute && !place && (
        <Sheet innerRef={sheetRef} className="sheet--home">
          <div className="brand">
            <span className="brand__mark" />
            <div>
              <h1>{t("appName")}</h1>
              <p>{t("tagline")}</p>
            </div>
            <button className="iconbtn iconbtn--ghost brand__info" onClick={() => setView("about")} aria-label={t("aboutData")}>
              <Icon name="info" />
            </button>
          </div>

          <h3 className="section-title">Popular places</h3>
          <div className="placepills">
            {LANDMARKS.slice(0, 12).map((l) => (
              <button
                key={l.id}
                className="placepill"
                title={`Nearest metro: ${station(l.station).name}${l.gate ? `, Gate ${l.gate}` : ""}`}
                aria-label={l.name}
                onClick={() => pickPlace({ name: l.name, coords: l.coords, kind: "landmark", subtitle: l.category })}
              >
                <i style={{ background: station(l.station).lines.map(line)[0].colour }} />
                {l.name}
              </button>
            ))}
          </div>

          <button className="row" onClick={() => setView("gate")}>
            <span className="row__icon"><Icon name="gate" /></span>
            <span className="row__text">
              <strong>{t("findGate")}</strong>
              <small>{t("findGateHint")}</small>
            </span>
            <Icon name="chevron" size={18} />
          </button>

          {recents.length > 0 && (
            <>
              <h3 className="section-title">{t("recent")}</h3>
              {recents.slice(0, 3).map((r) => (
                <button key={r.at} className="row" onClick={() => openRecent(r)}>
                  <span className="row__icon"><Icon name="history" /></span>
                  <span className="row__text">
                    <strong>{r.place?.name ?? station(r.dest).name}</strong>
                    <small>
                      {station(r.origin).name} → {station(r.dest).name}
                    </small>
                  </span>
                  <Icon name="chevron" size={18} />
                </button>
              ))}
            </>
          )}
          <p className="hint">{t("tapMapHint")}</p>
        </Sheet>
      )}

      {!showRoute && place && target && (
        <Sheet innerRef={sheetRef} className="sheet--place">
          <div className="place-head">
            <div>
              <h2>{place.name}</h2>
              {place.subtitle && <p className="muted cap">{place.subtitle}</p>}
            </div>
          </div>
          <div className="nearest">
            <div className="nearest__label">{t("nearestMetro")}</div>
            <div className="nearest__station">
              <span className="nearest__icon"><Icon name="train" size={22} /></span>
              <div>
                <strong>{station(target.stationId).name}</strong>
                <StationLines id={target.stationId} />
              </div>
            </div>
            {place.kind !== "station" && (
              <div className="nearest__walk">
                <Icon name="walk" size={20} />
                <span>
                  <strong>{target.walk > 2500 ? t("autoAfter", { dist: formatDistance(target.walk) }) : t("walkAfter", { dist: formatDistance(target.walk) })}</strong>
                  <small>
                    {target.gate?.ref ? t("fromGate", { gate: target.gate.ref }) + " · " : ""}
                    {t("minutes", { n: walkingMinutes(target.walk) })}
                  </small>
                </span>
              </div>
            )}
          </div>
          {target.note && <p className="place-note">{target.note}</p>}
          <button className="btn btn--primary btn--block" onClick={getDirections} disabled={locating}>
            {locating ? t("locating") : t("directionsHere")}
          </button>
        </Sheet>
      )}

      {showRoute && (
        <Sheet innerRef={sheetRef} className="sheet--route">
          <div className="fromto">
            <button className="fromto__row" onClick={() => setView("origin")}>
              <span className="dot dot--start" />
              <span className="fromto__text">
                <small>{t("from")}</small>
                <strong>{origin ? (origin.fromUser ? `${t("myLocation")} · ${station(origin.stationId).name}` : station(origin.stationId).name) : t("chooseStart")}</strong>
              </span>
              <Icon name="swap" size={18} />
            </button>
            <div className="fromto__line" />
            <div className="fromto__row">
              <span className="dot dot--end" />
              <span className="fromto__text">
                <small>{t("to")}</small>
                <strong>{place?.name}</strong>
              </span>
            </div>
          </div>

          {journey && journey.legs.length > 0 && (
            <>
              <div className="summary">
                <div className="summary__time">
                  {journey.totalMinutes}
                  <span>min</span>
                </div>
                <div className="summary__meta">
                  <RouteChips j={journey} />
                  <span className="muted">
                    {journey.stops === 1 ? t("stops1") : t("stopsN", { n: journey.stops })} · {journey.changes === 0 ? t("direct") : journey.changes === 1 ? t("change1") : t("changesN", { n: journey.changes })}
                    {journey.lastMileMetres > 0 && ` · ${formatDistance(journey.lastMileMetres)} walk`}
                  </span>
                </div>
              </div>
              {journey.alternatives && journey.alternatives.length > 0 && (
                <div className="prewalk">
                  <Icon name="train" size={18} />
                  <span>
                    {t("quickerVia", { station: station(journey.dest).name })} ·{" "}
                    {journey.alternatives.map((a) => t("alsoVia", { station: station(a.station).name, n: a.totalMinutes })).join(" · ")}
                  </span>
                </div>
              )}
              {origin?.fromUser && origin.walkMetres! > 150 && (
                <div className="prewalk">
                  <Icon name="walk" size={18} /> Walk {formatDistance(origin.walkMetres!)} to {station(origin.stationId).name} station first
                </div>
              )}
              <ol className="cards">
                {signCards(journey).map((c, i) => (
                  <li key={i} className="card" style={{ ["--line" as string]: c.colour }}>
                    <div className="card__rail"><span /></div>
                    <div className="card__body">
                      <div className="card__eyebrow">{c.eyebrow}</div>
                      <SignBoard card={c} />
                      <p className="card__sentence">{c.sentence}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}
          {journey && journey.legs.length === 0 && <p className="empty">{t("sameStation")}</p>}
          {!journey && origin && <p className="empty">{t("routeNotFound")}</p>}

          {journey && journey.legs.length > 0 && (
            <div className="sticky-cta">
              <button className="btn btn--primary btn--block" onClick={startJourney}>
                {t("startJourney")}
              </button>
            </div>
          )}
        </Sheet>
      )}
      {overlay && <div className="overlay-screen">{overlay}</div>}
      {showNav && <BottomNav active={navActive} onLive={goLive} onSearch={goSearch} onGates={goGates} />}
    </div>
  );
}
