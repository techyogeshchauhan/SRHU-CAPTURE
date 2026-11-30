import { Link } from "react-router-dom";

import { IconAward, IconUser } from "../teacher/icons";

/** The Director's research tabs: the portfolio they review, and their own research. */
const DIRECTOR_RESEARCH_PATH = "/dean/research";
const DIRECTOR_MY_RESEARCH_PATH = "/dean/my/research"; // DIRECTOR_RESEARCH_PANEL.base + "/research"

/**
 * The Research section's own tabs, under each page's hero.
 *
 * `base` is where the role's research pages live ("/teacher/research",
 * "/event_manager/research", "/dean/research"). The Director gets two tabs:
 * "Research records" (`active="records"`) and "My research" (`active="mine"`).
 */
export default function ResearchNav({ base, active, role, badge = {} }) {
  if (role !== "teacher" && role !== "dean") return null;

  const items = role === "dean"
    ? [
        { key: "records", to: DIRECTOR_RESEARCH_PATH, label: "Research records", Icon: IconAward },
        { key: "mine", to: DIRECTOR_MY_RESEARCH_PATH, label: "My research", Icon: IconUser },
      ]
    : [{ key: "records", to: base, label: "Records", Icon: IconAward }];
  return (
    <nav className="mt-5 flex flex-wrap gap-1.5" aria-label="Research sections">
      {items.map((item) => (
        <Link
          key={item.key}
          to={item.to}
          aria-current={active === item.key ? "page" : undefined}
          className="tab"
        >
          <item.Icon className="h-4 w-4" />
          {item.label}
          {badge[item.key] ? <span className="tab-count">{badge[item.key]}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
