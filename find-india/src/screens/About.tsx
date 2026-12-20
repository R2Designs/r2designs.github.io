import { useState } from "react";
import { Icon, LinePill } from "../components/ui";
import { DATA_META, GATES, ISSUES, LANDMARKS, LINES, SOURCES, STATIONS, station } from "../data";
import { getLang, LANGUAGES, setLang, t, type Lang } from "../i18n";

const KIND_LABEL: Record<string, string> = {
  "no-gates": "Stations with no gates mapped",
  "gate-without-number": "Gates without a number",
  "same-gate-number": "Gate number on more than one entrance (kept separate)",
  "gates-position-unknown": "Gate numbers known, positions not mapped",
  "single-gate": "Only one gate mapped",
  "station-not-on-any-route": "Stations not on any route (e.g. Golden Line)",
  "line-split": "Lines split into pieces",
  "possible-walking-interchange": "Walking interchanges",
  "landmark-no-gate": "Landmarks whose station has no numbered gate",
  "landmark-far-from-metro": "Landmarks far from the metro",
};

export default function About({ onClose }: { onClose: () => void }) {
  const [lang, setL] = useState<Lang>(getLang());
  const [open, setOpen] = useState<string | null>(null);
  const groups = new Map<string, typeof ISSUES>();
  for (const i of ISSUES) groups.set(i.kind, [...(groups.get(i.kind) ?? []), i]);

  return (
    <div className="screen about">
      <div className="search__bar">
        <button className="iconbtn" onClick={onClose} aria-label={t("back")}>
          <Icon name="back" />
        </button>
        <h2 className="about__title">{t("aboutData")}</h2>
      </div>
      <div className="search__body">
        <p className="about__lead">
          Map and metro data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>, available under the{" "}
          <a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noreferrer">Open Database Licence (ODbL)</a>. Base map by OpenFreeMap. Place search by Photon (komoot).
        </p>
        <p className="about__lead">
          Gate locations include data from <a href="https://delhi.transportstack.in" target="_blank" rel="noreferrer">Delhi Transport Stack</a>{" "}
          (dataset "Delhi Metro: Gate Locations", provided by DMRC), used under the Transport Stack licence agreement.
        </p>
        <p className="muted small">
          This is a modified version of that dataset: we merged it with OpenStreetMap, matched its station codes to stations, tidied the wording,
          and dropped positions that were unreadable, placeholders, or more than 600 m from their station. The data is provided as is; Transport
          Stack and DMRC make no promise that it is accurate, and neither do we. Check signs at the station.
        </p>
        <p className="muted small">
          Built {new Date(DATA_META.generated).toLocaleDateString()} · No login, no phone number. All metro data is stored on your phone, so routes work offline. Place search sends what you type to Photon.
        </p>

        <div className="stats">
          <div><strong>{LINES.length}</strong><small>lines</small></div>
          <div><strong>{STATIONS.length}</strong><small>stations</small></div>
          <div><strong>{GATES.length}</strong><small>gates</small></div>
          <div><strong>{LANDMARKS.length}</strong><small>landmarks</small></div>
        </div>

        <h3 className="section-title">Gate sources</h3>
        <p className="muted small">
          Gates come from OpenStreetMap, plus official DMRC wording and station guides where OSM is thin. Each gate records its sources and a
          confidence level; none is marked verified until checked on the ground.
        </p>
        <div className="stats stats--3">
          {(["high", "medium", "low"] as const).map((c) => (
            <div key={c}>
              <strong>{GATES.filter((g) => g.confidence === c).length}</strong>
              <small>{t(`conf_${c}`)}</small>
            </div>
          ))}
        </div>
        <ul className="srclist">
          {Object.entries(SOURCES).map(([k, s]) => (
            <li key={k}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.name}</a>
              <small>
                Checked {s.retrieved}
                {s.note ? ` · ${s.note}` : ""}
              </small>
            </li>
          ))}
        </ul>

        <h3 className="section-title">{t("language")}</h3>
        <div className="seg">
          {(Object.keys(LANGUAGES) as Lang[]).map((l) => (
            <button
              key={l}
              className={lang === l ? "is-on" : ""}
              onClick={() => {
                setLang(l);
                setL(l);
              }}
            >
              {LANGUAGES[l]}
            </button>
          ))}
        </div>

        <h3 className="section-title">Lines</h3>
        {LINES.map((l) => (
          <div key={l.id} className="row row--static">
            <LinePill line={l} small />
            <span className="row__text">
              <strong>
                {station(l.terminals[0]).name} ↔ {station(l.terminals[1]).name}
              </strong>
              <small>{l.stations.length} stations{l.branch ? " · branch" : ""}</small>
            </span>
          </div>
        ))}

        <h3 className="section-title">Where OSM data looks incomplete</h3>
        <p className="muted small">These come from the build script's checks. Fixing them in OpenStreetMap improves this app for everyone.</p>
        {[...groups].map(([kind, items]) => (
          <div key={kind} className="issue">
            <button className="issue__head" onClick={() => setOpen(open === kind ? null : kind)}>
              <span>{KIND_LABEL[kind] ?? kind}</span>
              <span className="issue__count">{items.length}</span>
            </button>
            {open === kind && (
              <ul className="issue__list">
                {items.map((x, k) => (
                  <li key={k}>
                    <strong>{x.subject}</strong>
                    <span>{x.detail}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}

        <h3 className="section-title">Landmarks (unverified)</h3>
        {LANDMARKS.map((l) => (
          <div key={l.id} className="row row--static">
            <span className="row__text">
              <strong>{l.name}</strong>
              <small>
                {station(l.station).name} · {l.gate ? `Gate ${l.gate}` : "no gate"} · {l.walkMetres} m {l.verified ? "✓" : "· not yet verified"}
              </small>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
