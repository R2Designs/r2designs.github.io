import { useMemo, useState } from "react";
import MapView from "../components/MapView";
import { Icon, SignBoard, StationLines } from "../components/ui";
import { gatesByStation, line, sourceName, station } from "../data";
import { t } from "../i18n";
import { searchLocal } from "../search";
import { GateGrid } from "./JourneyMode";

const POPULAR = ["rajiv-chowk", "new-delhi", "kashmere-gate", "hauz-khas", "chandni-chowk", "central-secretariat", "lal-quila"];

export default function GateFinder({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sid, setSid] = useState<string | null>(null);
  const [gid, setGid] = useState<string | null>(null);
  const results = useMemo(() => (q ? searchLocal(q).stations.map((s) => s.stationId!) : POPULAR.filter((id) => station(id))), [q]);

  if (!sid)
    return (
      <div className="screen search">
        <div className="search__bar">
          <button className="iconbtn" onClick={onClose} aria-label={t("back")}>
            <Icon name="back" />
          </button>
          <div className="search__field">
            <Icon name="search" size={18} />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("pickStation")} />
          </div>
        </div>
        <div className="search__body">
          <h3 className="section-title">{t("findGate")}</h3>
          {results.map((id) => (
            <button key={id} className="row" onClick={() => setSid(id)}>
              <span className="row__icon"><Icon name="gate" /></span>
              <span className="row__text">
                <strong>{station(id).name}</strong>
                <small>
                  {(gatesByStation.get(id) ?? []).filter((g) => g.ref).length || "No"} numbered gates
                </small>
              </span>
              <StationLines id={id} />
            </button>
          ))}
        </div>
      </div>
    );

  const st = station(sid);
  const gates = gatesByStation.get(sid) ?? [];
  const gate = gates.find((g) => g.id === gid);
  const colour = line(st.lines[0]).colour;

  return (
    <div className="app">
      <MapView gates={gates.filter((g) => !g.approx)} activeGate={gid} bottomInset={window.innerHeight * 0.5} onGate={(g) => setGid(g.id)} pin={gates.length ? null : { name: st.name, coords: st.coords, kind: "station" }} />
      <header className="topbar topbar--route">
        <button className="iconbtn iconbtn--float" onClick={() => (gid ? setGid(null) : setSid(null))} aria-label={t("back")}>
          <Icon name="back" />
        </button>
      </header>
      <div className="sheet sheet--gate">
        <div className="sheet__grip" />
        <div className="place-head">
          <div>
            <h2>{gate?.ref ? `Gate ${gate.ref}, ${st.name}` : st.name}</h2>
            <StationLines id={sid} />
            {gate?.description && <p className="gate-desc">{gate.description}{gate.hours ? ` · open ${gate.hours.replace("-", "–")}` : ""}</p>}
          </div>
        </div>

        {!gate && (
          <>
            <h3 className="section-title">{t("pickGate")}</h3>
            <GateGrid stationId={sid} onPick={setGid} active={gid} />
          </>
        )}

        {gate && (
          <>
            <div className="gate-mode">
              <div className="gate-mode__label"><Icon name="walk" size={18} /> {t("fromStreet")}</div>
              <div className="gate-mode__btns">
                <a className="btn btn--primary btn--grow" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${(gate.approx ? st.coords : gate.coords).join(",")}&travelmode=walking`}>
                  {t("googleMaps")}
                </a>
                <a className="btn btn--ghost btn--grow" target="_blank" rel="noreferrer" href={`https://maps.apple.com/?daddr=${(gate.approx ? st.coords : gate.coords).join(",")}&dirflg=w`}>
                  {t("appleMaps")}
                </a>
              </div>
              {gate.approx && <p className="muted small gate-approx">{t("approxGate")}</p>}
            </div>
            <div className="gate-mode">
              <div className="gate-mode__label"><Icon name="train" size={18} /> {t("insideStation")}</div>
              <div className="journey__eyebrow">{t("followSigns")}</div>
              <SignBoard card={{ kind: "exit", sign: gate.ref ? `Gate ${gate.ref}` : "Exit", eyebrow: "", sentence: "", colour, at: sid }} />
              {gate.name && !/gate|metro/i.test(gate.name) && <p className="card__sentence">{gate.name}</p>}
            </div>
            <p className="sources">
              <span className={`conf conf--${gate.confidence}`}>{t(`conf_${gate.confidence}`)}</span>
              Source: {gate.sources.map(sourceName).join(" + ")} · not yet verified on the ground
            </p>
          </>
        )}
      </div>
    </div>
  );
}
