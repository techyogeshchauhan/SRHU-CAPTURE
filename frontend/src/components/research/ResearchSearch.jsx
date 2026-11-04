import { useEffect, useId, useRef, useState } from "react";

import { deanResearchSuggestions } from "../../services/research";
import { IconSearch, IconX } from "../teacher/icons";

/** Free-text search with suggestions from all records in the current Dean view. */
export default function ResearchSearch({ value, onChange, onSelect, filters, label, placeholder }) {
  const id = useId();
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [result, setResult] = useState(null);
  const text = value.trim();
  const filterKey = JSON.stringify({ ...filters, q: undefined });
  const key = `${filterKey}\n${text}`;
  const options = result?.key === key ? result.options : [];
  const loading = Boolean(text && (result?.key !== key || result.loading));

  useEffect(() => {
    if (!open || !text) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setResult({ key, options: [], loading: true });
      deanResearchSuggestions({ ...JSON.parse(filterKey), q: text }, { signal: controller.signal })
        .then((body) => {
          if (!controller.signal.aborted) setResult({ key, options: body.suggestions, loading: false });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ key, options: [], loading: false, error: true });
        });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, text, filterKey, key]);

  const choose = (option) => {
    onSelect(option.value, option);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative min-w-0 flex-1 basis-56" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) { setOpen(false); setActive(-1); }
    }}>
      <span className="pointer-events-none absolute left-3.5 top-3.5 text-muted"><IconSearch className="h-4 w-4" /></span>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={Boolean(open && text)}
        aria-controls={open && text ? `${id}-suggestions` : undefined}
        aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        maxLength={200}
        value={value}
        onChange={(event) => { onChange(event.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => { setOpen(true); setActive(-1); }}
        onKeyDown={(event) => {
          if (event.key === "Tab") { setOpen(false); setActive(-1); }
          if (event.key === "Escape") { setOpen(false); setActive(-1); event.preventDefault(); }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            const step = event.key === "ArrowDown" ? 1 : -1;
            setActive((index) => options.length ? (index < 0 ? (step > 0 ? 0 : options.length - 1) : (index + step + options.length) % options.length) : -1);
          }
          if (event.key === "Enter" && open && options[active]) { event.preventDefault(); choose(options[active]); }
        }}
        placeholder={placeholder}
        className="input pl-10 pr-9"
      />
      {value && <button type="button" aria-label="Clear search" className="absolute right-3 top-3.5 text-muted hover:text-ink" onClick={() => {
        onSelect(""); setOpen(false); setActive(-1); input.current?.focus();
      }}><IconX className="h-4 w-4" /></button>}
      {open && text && (
        <ul id={`${id}-suggestions`} role="listbox" aria-label={`${label} suggestions`} aria-busy={loading}
          className="glass absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-xl p-1 shadow-lg">
          {loading && <li className="px-3 py-2 text-sm text-muted" role="status">Finding suggestions…</li>}
          {!loading && options.length === 0 && <li className="px-3 py-2 text-sm text-muted" role="status">
            {result?.error ? "Suggestions unavailable. You can still search." : "No suggestions. You can keep typing."}
          </li>}
          {!loading && options.map((option, index) => (
            <li key={`${option.kind}:${option.faculty_id || option.value}`} id={`${id}-${index}`} role="option" aria-selected={index === active}
              className={`cursor-pointer rounded-lg px-3 py-2 text-sm ${index === active ? "bg-raised" : "hover:bg-raised"}`}
              onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(option)}>
              <span className="block break-words font-medium text-ink">{option.label}</span>
              <span className="block break-words text-xs text-muted">{option.kind === "faculty" ? "Faculty" : "Research title"}{option.email ? ` · ${option.email}` : option.value !== option.label ? ` · ${option.value}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
