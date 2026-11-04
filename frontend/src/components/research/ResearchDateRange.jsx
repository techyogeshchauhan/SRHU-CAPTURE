import { useId, useState } from "react";

import DateInputDMY from "../common/DateInputDMY";
import { dmyToIso } from "../../utils/dates";

/** Inline date controls for the Dean's research register. */
export default function ResearchDateRange({ startDate, endDate, onApply, onClear }) {
  const id = useId();
  const [start, setStart] = useState(startDate);
  const [end, setEnd] = useState(endDate);
  const [inputError, setInputError] = useState("");
  const [reset, setReset] = useState(0);
  const orderError = start && end && start > end ? "Start date cannot be after end date." : "";
  const error = orderError || inputError;

  const apply = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    for (const [name, label] of [["startDate", "start"], ["endDate", "end"]]) {
      const text = (form.get(name) || "").trim();
      if (text && !dmyToIso(text)) {
        setInputError(`Enter a valid ${label} date in DD/MM/YYYY format.`);
        return;
      }
    }
    if (!error && (start || end)) onApply({ startDate: start, endDate: end });
  };

  return (
    <section id="dean-research-date-range" className="glass mt-4 p-4 sm:p-5" aria-label="Custom research date range">
      <form onSubmit={apply} onInput={() => setInputError("")} noValidate>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <div className="field min-w-0">
            <label htmlFor={`${id}-start`}>Start Date</label>
            <DateInputDMY key={`start-${reset}`} id={`${id}-start`} name="startDate" value={start}
              max={end || undefined} ariaInvalid={error ? "true" : undefined}
              onChange={(event) => { setStart(event.target.value); setInputError(""); }} />
          </div>
          <div className="field min-w-0">
            <label htmlFor={`${id}-end`}>End Date</label>
            <DateInputDMY key={`end-${reset}`} id={`${id}-end`} name="endDate" value={end}
              min={start || undefined} ariaInvalid={error ? "true" : undefined}
              onChange={(event) => { setEnd(event.target.value); setInputError(""); }} />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1">
            <button type="submit" className="btn btn-primary btn-sm" disabled={Boolean(orderError) || (!start && !end)}>Apply Filter</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
              setStart(""); setEnd(""); setInputError(""); setReset((value) => value + 1); onClear();
            }}>Clear filter</button>
          </div>
        </div>
        {error && <p className="field-error mt-2" role="alert">{error}</p>}
        <p className="field-hint mt-2">Choose both dates, or leave one blank for an open-ended research date range.</p>
      </form>
    </section>
  );
}
