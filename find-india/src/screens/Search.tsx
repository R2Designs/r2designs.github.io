import { useEffect, useRef, useState } from "react";
import { Icon, StationLines } from "../components/ui";
import { LANDMARKS, station } from "../data";
import { t } from "../i18n";
import type { Place } from "../routing";
import { searchLocal, searchPlaces } from "../search";
import type { Recent } from "../storage";

type Props = {
  mode: "dest" | "origin";
  onPick: (p: Place) => void;
  onClose: () => void;
  recents?: Recent[];
  onRecent?: (r: Recent) => void;
  notice?: string | null;
  locating?: boolean;
  onMyLocation?: () => void;
};

export default function Search(p: Props) {
  const [q, setQ] = useState("");
  const [places, setPlaces] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const input = useRef<HTMLInputElement>(null);
  const local = searchLocal(q);

  useEffect(() => input.current?.focus(), []);

  // online place search, debounced (destination only)
  useEffect(() => {
    if (p.mode !== "dest" || q.trim().length < 3) return setPlaces([]);
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await searchPlaces(q, ctl.signal);
        // drop results that duplicate a station/landmark we already show
        const seen = new Set([...local.landmarks, ...local.stations].map((x) => x.name.toLowerCase()));
        setPlaces(res.filter((r) => !seen.has(r.name.toLowerCase())));
        setOffline(false);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setOffline(true);
      } finally {
        setLoading(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, p.mode]);

  const stationsOnly = p.mode === "origin";
  const empty = q.trim() === "";

  return (
    <div className="screen search">
      <div className="search__bar">
        <button className="iconbtn" onClick={p.onClose} aria-label={t("back")}>
          <Icon name="back" />
        </button>
        <div className="search__field">
          <Icon name="search" size={18} />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={stationsOnly ? t("chooseStart") : t("searchPlaceholder")}
            enterKeyHint="search"
            autoComplete="off"
          />
          {q && (
            <button className="iconbtn iconbtn--ghost iconbtn--sm" onClick={() => setQ("")} aria-label="Clear">
              <Icon name="close" size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="search__body">
        {p.notice && <div className="notice">{p.notice}</div>}

        {stationsOnly && (
          <button className="row" onClick={p.onMyLocation} disabled={p.locating}>
            <span className="row__icon row__icon--accent"><Icon name="locate" /></span>
            <span className="row__text">
              <strong>{p.locating ? t("locating") : t("myLocation")}</strong>
              <small>{t("nearestMetro")}</small>
            </span>
          </button>
        )}

        {empty && !stationsOnly && (
          <>
            {!!p.recents?.length && (
              <>
                <h3 className="section-title">{t("recent")}</h3>
                {p.recents.map((r) => (
                  <button key={r.at} className="row" onClick={() => p.onRecent?.(r)}>
                    <span className="row__icon"><Icon name="history" /></span>
                    <span className="row__text">
                      <strong>{r.place?.name ?? station(r.dest).name}</strong>
                      <small>from {station(r.origin).name}</small>
                    </span>
                  </button>
                ))}
              </>
            )}
            <h3 className="section-title">{t("popular")}</h3>
            {LANDMARKS.map((l) => (
              <button key={l.id} className="row" onClick={() => p.onPick({ name: l.name, coords: l.coords, kind: "landmark", subtitle: l.category })}>
                <span className="row__icon"><Icon name="pin" /></span>
                <span className="row__text">
                  <strong>{l.name}</strong>
                  <small>{station(l.station).name} metro{l.gate ? ` · Gate ${l.gate}` : ""}</small>
                </span>
              </button>
            ))}
          </>
        )}

        {!stationsOnly && local.landmarks.length > 0 && (
          <>
            <h3 className="section-title">{t("landmarks")}</h3>
            {local.landmarks.map((l) => (
              <button key={l.name} className="row" onClick={() => p.onPick(l)}>
                <span className="row__icon"><Icon name="pin" /></span>
                <span className="row__text">
                  <strong>{l.name}</strong>
                  <small className="cap">{l.subtitle}</small>
                </span>
              </button>
            ))}
          </>
        )}

        {(local.stations.length > 0 || (stationsOnly && empty)) && (
          <>
            <h3 className="section-title">{t("stations")}</h3>
            {(stationsOnly && empty ? popularStations() : local.stations).map((s) => (
              <button key={s.stationId} className="row" onClick={() => p.onPick(s)}>
                <span className="row__icon"><Icon name="train" /></span>
                <span className="row__text">
                  <strong>{s.name}</strong>
                  <StationLines id={s.stationId!} />
                </span>
              </button>
            ))}
          </>
        )}

        {!stationsOnly && (places.length > 0 || loading) && (
          <>
            <h3 className="section-title">{t("places")}</h3>
            {loading && !places.length && <p className="muted pad">{t("searching")}</p>}
            {places.map((pl, i) => (
              <button key={i} className="row" onClick={() => p.onPick(pl)}>
                <span className="row__icon"><Icon name="pin" /></span>
                <span className="row__text">
                  <strong>{pl.name}</strong>
                  {pl.subtitle && <small>{pl.subtitle}</small>}
                </span>
              </button>
            ))}
          </>
        )}

        {!empty && offline && !stationsOnly && <p className="muted pad">{t("offlineSearch")}</p>}
        {!empty && !loading && !local.landmarks.length && !local.stations.length && !places.length && (
          <p className="muted pad">{t("noResults")}</p>
        )}
      </div>
    </div>
  );
}

function popularStations(): Place[] {
  return ["rajiv-chowk", "new-delhi", "kashmere-gate", "hauz-khas", "chandni-chowk", "igi-airport", "terminal-1-igi-airport"]
    .map((id) => {
      try {
        const s = station(id);
        return { name: s.name, coords: s.coords, kind: "station" as const, stationId: s.id };
      } catch {
        return null;
      }
    })
    .filter((x): x is NonNullable<typeof x> => !!x && !!x.name);
}
