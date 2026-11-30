import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import DeanShell from "../../components/dean/DeanShell";
import DownloadExcelButton from "../../components/common/DownloadExcelButton";
import Modal from "../../components/teacher/Modal";
import Pagination from "../../components/common/Pagination";
import PageHero from "../../components/teacher/PageHero";
import { trackOf } from "../../components/teacher/status";
import {
  IconAlertTriangle,
  IconAward,
  IconCalendar,
  IconTrash,
  IconUsers,
} from "../../components/teacher/icons";
import FacultyFilterNotice from "../../components/research/FacultyFilterNotice";
import ResearchNav from "../../components/research/ResearchNav";
import ResearchFilters from "../../components/research/ResearchFilters";
import ResearchDateRange from "../../components/research/ResearchDateRange";
import ResearchRow from "../../components/research/ResearchRow";
import ResearchFaculty from "../teacher/ResearchFaculty";
import useResearchQuery from "../../components/research/useResearchQuery";
import useShellProfile from "../../components/research/useShellProfile";
import useResearchCategories from "../../hooks/useResearchCategories";
import { isAbortError } from "../../services/api";
import {
  deanBulkDeleteResearch,
  deanListResearch,
  deanResearchOverview,
  exportNaac,
  exportResearch,
} from "../../services/research";
import { GALLERY_PERIODS, periodOf, periodRange } from "../../utils/galleryAlbums";

// The Dean's lists. The page opens on the research portfolio, "Research
// records": the Event Manager's accepted research (verified by the Dean, or
// recorded before the Dean verified every submission) and the Director's own
// research. Whatever the Event Manager or a teacher submits waits in
// "Awaiting verification" until the Dean verifies it or sends it back from
// the record's page. The Director keeps their own research under "My research"
// (ResearchNav), with the pages a teacher uses.
const SUBMITTED = "event_manager";
const MY_RESEARCH = "/dean/my/research";
const DEAN_RESEARCH_TABS = [SUBMITTED, "submitted", "verified", "changes_requested", "rejected"];
const DEAN_RESEARCH_TAB_LABELS = {
  [SUBMITTED]: "Research records",
  submitted: "Awaiting verification",
  verified: "Verified (teachers)",
  changes_requested: "Sent back",
};

/**
 * The Dean's research page: the research portfolio (the Event Manager's
 * accepted research and the Director's own), newest research date first, and
 * the verification lists, with a period filter, a
 * category filter and search. The filters live in the URL, so a filtered
 * view can be shared.
 */
export default function Research() {
  const { category: routeCategory = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const recordsPath = "/dean/research";
  const { profile, logout } = useShellProfile();
  const { categories, byKey } = useResearchCategories();
  const { query, setFilter, setFilters, setPage, setPerPage, reset } = useResearchQuery({ status: SUBMITTED, category: routeCategory });
  // Anything else in the URL is not one of the Dean's lists.
  const view = DEAN_RESEARCH_TABS.includes(query.status) ? query.status : SUBMITTED;
  const facultyMode = query.view === "faculty";
  const setResearchFilter = useCallback((name, value, options) => {
    if (name !== "category") {
      setFilter(name, value, options);
      return;
    }
    const params = new URLSearchParams(location.search);
    params.delete("category");
    params.delete("page");
    const path = value ? `${recordsPath}/category/${encodeURIComponent(value)}` : recordsPath;
    navigate(`${path}${params.size ? `?${params}` : ""}`, { replace: options?.replace });
  }, [location.search, navigate, recordsPath, setFilter]);
  const clearResearchFilters = useCallback(() => {
    if (routeCategory) {
      const params = new URLSearchParams();
      const per = new URLSearchParams(location.search).get("per");
      if (per) params.set("per", per);
      navigate(`${recordsPath}${params.size ? `?${params}` : ""}`);
      return;
    }
    reset();
  }, [location.search, navigate, recordsPath, reset, routeCategory]);

  const [data, setData] = useState(null);
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showRange, setShowRange] = useState(() => periodOf(query.from, query.to) === "custom");
  const [selected, setSelected] = useState(() => new Map());
  const filterKey = `${view}|${query.category}|${query.year}|${query.q}|${query.from}|${query.to}|${query.faculty}|${query.skip}|${query.per}`;
  const [selectionFor, setSelectionFor] = useState(filterKey);
  if (selectionFor !== filterKey) {
    setSelectionFor(filterKey);
    setSelected(new Map());
  }
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const controllerRef = useRef(null);
  // Overview filters do not include pagination. Keep only this page's latest
  // summary request/result; paging can reuse it, even while it is in flight.
  const overviewRef = useRef(null);

  const invalidateOverview = useCallback(() => {
    overviewRef.current?.controller.abort();
    overviewRef.current = null;
  }, []);
  useEffect(() => invalidateOverview, [invalidateOverview]);

  // The page's filters as API parameters, shared by the list and figures.
  const filters = useMemo(
    () => ({
      category: query.category,
      academic_year: query.year,
      q: query.q,
      start_date: query.from,
      end_date: query.to,
      faculty_id: query.faculty,
    }),
    [query.category, query.year, query.q, query.from, query.to, query.faculty],
  );

  const load = useCallback(async ({ refreshOverview = false } = {}) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError("");
    try {
      const key = JSON.stringify(filters);
      if (refreshOverview || overviewRef.current?.key !== key || overviewRef.current?.controller.signal.aborted) {
        invalidateOverview();
        const overviewController = new AbortController();
        const pending = {
          key, controller: overviewController,
          promise: deanResearchOverview(filters, { signal: overviewController.signal }),
        };
        overviewRef.current = pending;
        // Failed summaries are retryable; an older failure cannot evict a
        // newer filter's request. Unmount/filter changes cancel their reads.
        pending.promise.catch(() => {
          if (overviewRef.current === pending) overviewRef.current = null;
        });
      }
      const [list, figures] = await Promise.all([
        deanListResearch(
          { ...filters, status: view, skip: query.skip, limit: query.per },
          { signal: controller.signal },
        ),
        overviewRef.current.promise,
      ]);
      if (controller.signal.aborted) return;
      setData(list);
      setOverview(figures);
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setError(err?.message || "Research records could not be loaded.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filters, view, query.skip, query.per, invalidateOverview]);

  useEffect(() => {
    load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const records = data?.records || [];
  const selectedFaculty = records.flatMap((record) => [record.faculty, ...(record.co_faculty || [])])
    .find((person) => person?.id === query.faculty);
  const pageSelected = records.length > 0 && records.every((record) => selected.has(record.id));
  const selectedCategory = categories.find((category) => category.key === query.category);
  const period = periodOf(query.from, query.to);
  const rangeLabel =
    period !== "custom"
      ? "Custom range"
      : query.from && query.to
        ? `${query.from} – ${query.to}`
        : query.from
          ? `From ${query.from}`
          : `Until ${query.to}`;
  const downloads = (
    <>
      <DownloadExcelButton
        className="btn btn-ghost btn-sm shrink-0"
        onDownload={() => exportResearch({ ...filters, status: view }, { dean: true })}
        onError={setError}
        title="The records as filtered below, one sheet per category"
      />
      <DownloadExcelButton
        className="btn btn-ghost btn-sm shrink-0"
        label="NAAC Excel"
        onDownload={() => exportNaac(query.year, { dean: true })}
        onError={setError}
        title="Verified research in NAAC Criterion III format, for the chosen academic year"
      />
    </>
  );
  const dateRangeControls = (
    <>
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Research date range">
        {GALLERY_PERIODS.filter((option) => option.key === "" || option.key === "month").map((option) => (
          <button
            key={option.key || "all"}
            type="button"
            role="tab"
            aria-selected={period === option.key}
            onClick={() => {
              const { startDate, endDate } = periodRange(option.key);
              setShowRange(false);
              setFilters({ from: startDate, to: endDate });
            }}
            className="tab"
          >
            {option.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setShowRange((visible) => !visible)}
        aria-expanded={showRange}
        aria-controls="dean-research-date-range"
        className={`btn btn-sm shrink-0 ${period === "custom" ? "btn-primary font-medium" : "btn-ghost"}`}
        title="Filter by research date range"
      >
        <IconCalendar />
        <span>{rangeLabel}</span>
      </button>
      <button type="button" onClick={() => setFilter("view", facultyMode ? "" : "faculty")}
        aria-pressed={facultyMode} aria-controls="dean-research-faculty"
        className={`btn btn-sm shrink-0 ${facultyMode ? "btn-primary" : "btn-ghost"}`}
        title="Show faculty-wise research on this page">
        <IconUsers />Faculty-wise
      </button>
    </>
  );

  const toggleRecord = (record) =>
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(record.id)) next.delete(record.id);
      else next.set(record.id, record.title);
      return next;
    });

  const togglePage = () =>
    setSelected((current) => {
      const next = new Map(current);
      for (const record of records) {
        if (pageSelected) next.delete(record.id);
        else next.set(record.id, record.title);
      }
      return next;
    });

  const deleteSelected = async () => {
    if (selected.size === 0) return;
    setDeleting(true);
    setError("");
    setNotice("");
    try {
      const body = await deanBulkDeleteResearch([...selected.keys()]);
      const skipped = body.skipped || [];
      const reasons = skipped.slice(0, 3).map((item) => `“${item.title || item.id}”: ${item.reason}`).join(" ");
      setNotice(body.message + (reasons ? ` ${reasons}${skipped.length > 3 ? ` …and ${skipped.length - 3} more.` : ""}` : ""));
      setSelected(new Map());
      setConfirmDelete(false);

      invalidateOverview();
      const deletedOnPage = records.filter((record) => (body.deleted || []).some((item) => item.id === record.id)).length;
      if (query.page > 1 && deletedOnPage === records.length) setPage(query.page - 1);
      else await load();
    } catch (err) {
      setError(err?.message || "The selected research records could not be deleted.");
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <DeanShell active="research" profile={profile} onLogout={logout}>
      <div className="mx-auto w-full max-w-wrap px-5 py-6 sm:px-8">
        <PageHero
          compact
          title={routeCategory ? selectedCategory?.label || "Research" : "Faculty"}
          accent={routeCategory ? "Records" : "Research"}
          actions={!routeCategory && (
            <>
              {dateRangeControls}
              {downloads}
            </>
          )}
        >
          {routeCategory && (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {dateRangeControls}
                {downloads}
              </div>
              <Link to={recordsPath} className="btn btn-ghost self-start sm:self-auto">
                Back to research page
              </Link>
            </div>
          )}
        </PageHero>
        {showRange && <ResearchDateRange
          key={`${query.from}|${query.to}`}
          startDate={query.from}
          endDate={query.to}
          onApply={({ startDate, endDate }) => setFilters({ from: startDate, to: endDate })}
          onClear={() => setFilters({ from: "", to: "" })}
        />}
        <ResearchNav base="/dean/research" active="records" role="dean" />
        {query.faculty && (
          <FacultyFilterNotice
            name={selectedFaculty?.name}
            onFacultyWise={() => setFilter("view", "faculty")}
            onClear={() => setFilter("faculty", "")}
          />
        )}

        <div className="mt-4">
          <ResearchFilters
            key={query.faculty}
            query={query}
            setFilter={setResearchFilter}
            reset={clearResearchFilters}
            tabs={DEAN_RESEARCH_TABS}
            labels={DEAN_RESEARCH_TAB_LABELS}
            counts={data?.counts}
            categories={categories}
            years={data?.academic_years || overview?.academic_years || []}
            defaultStatus={SUBMITTED}
            searchLabel={facultyMode ? "Search by teacher or title" : "Search by title or teacher"}
            searchPlaceholder={facultyMode ? "Search teachers or titles…" : "Search titles or teachers…"}
            suggestionFilters={{ ...filters, status: view }}
            onSelectFaculty={facultyMode ? (person) => setFilters({ faculty: person.faculty_id, q: "" }) : undefined}
          />
        </div>

        {facultyMode && <ResearchFaculty dean embedded queryOverride={{ ...query, status: view }}
          onSelectFaculty={(row) => setFilters({ faculty: row.faculty_id, q: "" })} />}

        {facultyMode && <h2 className="h3 mt-5 text-base">Research records</h2>}

        {notice && (
          <div className="toast toast-ok mt-4" role="status">
            <span className="dot mt-1" style={{ "--track": trackOf("approved") }} />
            <p className="min-w-0 flex-1 text-sm font-medium text-ink">{notice}</p>
            <button type="button" onClick={() => setNotice("")} className="btn btn-ghost btn-xs shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {error && (
          <div className="mt-5 flex items-start gap-3 rounded-2xl border p-4" data-tint="" style={{ "--track": trackOf("rejected") }} role="alert">
            <IconAlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-err" />
            <p className="min-w-0 flex-1 text-sm text-ink">{error}</p>
            <button type="button" onClick={() => load({ refreshOverview: true })} className="btn btn-ghost btn-xs shrink-0">
              Retry
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="flex h-60 items-center justify-center">
            <span className="spin h-9 w-9 text-accent" />
          </div>
        ) : records.length === 0 && !error ? (
          <div className="glass mt-5 flex flex-col items-center px-6 py-14 text-center">
            <span className="icon-tile mb-4 h-14 w-14 rounded-2xl">
              <IconAward className="h-6 w-6" />
            </span>
            <p className="h3 text-ink">No research records here</p>
            <p className="prose-muted mt-1 max-w-md text-sm">
              {view === SUBMITTED
                ? "Accepted research appears here: the Event Manager's once you verify it, and your own once you record it under My research. Try another period, category or search."
                : view === "submitted"
                  ? "Nothing is waiting for your review. Records the Event Manager or teachers submit appear here."
                  : "Try another period, category or search."}
            </p>
          </div>
        ) : (
          <div className={`glass mt-5 overflow-hidden transition-opacity ${loading ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b hairline px-4 py-2.5 sm:px-5">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={pageSelected}
                  onChange={togglePage}
                  disabled={records.length === 0 || loading}
                  aria-label="Select  records on this page"
                  className="h-4 w-4 accent-accent"
                />
                Select all on this page
              </label>
              {selected.size > 0 && (
                <>
                  <span className="text-sm text-muted">{selected.size} selected</span>
                  <button type="button" onClick={() => setSelected(new Map())} className="text-sm font-medium text-muted hover:text-ink">
                    Clear
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(true)} className="btn btn-danger btn-xs ml-auto">
                    <IconTrash />
                    Delete {selected.size} selected
                  </button>
                </>
              )}
            </div>
            <ul className="list-none p-0">
              {records.map((record) => (
                <ResearchRow
                  key={record.id}
                  record={record}
                  category={byKey[record.category]}
                  // The Director's own research opens where they keep it (edit, delete).
                  to={
                    profile?.id && record.faculty_id === profile.id && record.created_by === profile.id
                      ? `${MY_RESEARCH}/${record.id}`
                      : `/dean/research/${record.id}`
                  }
                  showFaculty
                  showStatus={view !== SUBMITTED}
                  leading={(
                    <input
                      type="checkbox"
                      checked={selected.has(record.id)}
                      onChange={() => toggleRecord(record)}
                      aria-label={`Select ${record.title}`}
                      className="h-4 w-4 accent-accent"
                    />
                  )}
                />
              ))}
            </ul>
            <div className="border-t hairline">
              <Pagination
                page={query.page}
                perPage={query.per}
                total={data?.total || 0}
                onPageChange={(page) => {
                  setPage(page);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onPerPageChange={setPerPage}
                disabled={loading}
              />
            </div>
          </div>
        )}
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => !deleting && setConfirmDelete(false)}
        eyebrow="Remove from your list"
        title={`Delete ${selected.size} research ${selected.size === 1 ? "record" : "records"} from your list?`}
        subtitle="They disappear from your research lists, figures and downloads, and cannot be brought back from here. The Event Manager and the teacher keep them as they are. Records still waiting for your verification are skipped: verify, send back or reject them first."
        footer={
          <>
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting} className="btn btn-ghost btn-sm">
              Cancel
            </button>
            <button type="button" onClick={deleteSelected} disabled={deleting || selected.size === 0} className="btn btn-danger btn-sm">
              {deleting ? <span className="spin h-4 w-4" /> : <IconTrash />}
              Delete {selected.size}
            </button>
          </>
        }
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          {[...selected.values()].slice(0, 8).map((title, index) => <li key={`${title}-${index}`}>{title}</li>)}
          {selected.size > 8 && <li className="list-none text-muted">…and {selected.size - 8} more.</li>}
        </ul>
      </Modal>
    </DeanShell>
  );
}
