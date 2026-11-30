import DeanShell from "../dean/DeanShell";
import TeacherShell from "../teacher/TeacherShell";
import { usePanel } from "../teacher/panel";

/**
 * The chrome around the authoring research pages: the Director's own shell
 * when the Director keeps their own research, otherwise the Teacher / Event
 * Manager one. Same props as either shell.
 */
export default function ResearchShell({ showToTop, ...props }) {
  const panel = usePanel();
  if (panel.role === "dean") return <DeanShell {...props} />;
  return <TeacherShell showToTop={showToTop} {...props} />;
}
