import { useEffect, useState } from "react";

import Modal from "../teacher/Modal";
import { addIprType, listIprTypes } from "../../services/research";

/** Custom choices use the existing Other + text record format. */
export default function IprTypeField({ field, details, missing, otherMissing, onChange }) {
  const [types, setTypes] = useState(field.options);
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const other = details.ipr_type_other || "";
  const registered = details.ipr_type === "Other" && other && types.includes(other) && !field.options.includes(other);
  const value = registered ? other : details.ipr_type || "";

  useEffect(() => {
    let live = true;
    listIprTypes()
      .then((body) => { if (live) setTypes(body.ipr_types); })
      .catch(() => { if (live) setReadError(true); });
    return () => { live = false; };
  }, [attempt]);

  const choose = (choice) => onChange(!choice || field.options.includes(choice)
    ? { ipr_type: choice, ipr_type_other: "" }
    : { ipr_type: "Other", ipr_type_other: choice });

  const saveCategory = async () => {
    if (!name.trim()) {
      setError("Enter a name for the IPR category.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = await addIprType(name.trim());
      setTypes(body.ipr_types);
      setReadError(false);
      choose(body.ipr_type);
      setOpen(false);
    } catch (err) {
      setError(err?.message || "The IPR category could not be added.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="field col-span-2 min-w-0 md:col-span-1">
      <label htmlFor="detail-ipr_type">{field.label}<span className="req">*</span></label>
      <div className="flex items-center gap-2">
        <select
          id="detail-ipr_type"
          value={value}
          onChange={(event) => choose(event.target.value)}
          aria-invalid={missing ? "true" : undefined}
          className={`input min-w-0 flex-1 ${value ? "" : "is-placeholder"}`}
        >
          <option value="">Choose…</option>
          {(value && !types.includes(value) ? [...types, value] : types).map((type) => <option key={type} value={type}>{type}</option>)}
        </select>
        <button type="button" className="btn btn-ghost btn-xs shrink-0" onClick={() => { setName(other); setError(""); setOpen(true); }}>
          Add Category
        </button>
      </div>
      {missing && <p className="field-error">Needed before it can go to the Dean.</p>}
      {readError && (
        <p className="field-error">
          Custom IPR types could not be loaded.{" "}
          <button type="button" className="underline" onClick={() => { setReadError(false); setAttempt((n) => n + 1); }}>Try again</button>
        </p>
      )}
      {details.ipr_type === "Other" && !registered && (
        <div className="field mt-2">
          <label htmlFor="detail-ipr_type_other">Other IPR type<span className="req">*</span></label>
          <input
            id="detail-ipr_type_other"
            value={other}
            onChange={(event) => onChange({ ipr_type_other: event.target.value })}
            className="input"
            aria-invalid={otherMissing ? "true" : undefined}
            placeholder="Enter an IPR type"
          />
          {otherMissing && <p className="field-error">Enter the IPR type before submitting.</p>}
        </div>
      )}
      <Modal
        open={open}
        onClose={() => !saving && setOpen(false)}
        eyebrow="Patent / IPR"
        title="Add IPR Category"
        subtitle="Save an IPR type so it can be selected again in future records."
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={saveCategory}>{saving ? "Saving…" : "Add and select"}</button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="ipr-category-name">Category name<span className="req">*</span></label>
          <input
            id="ipr-category-name"
            value={name}
            maxLength={80}
            onChange={(event) => { setName(event.target.value); setError(""); }}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (!saving) saveCategory(); } }}
            disabled={saving}
            className="input"
            placeholder="e.g. Utility Model"
          />
          {error && <p className="field-error" role="alert">{error}</p>}
        </div>
      </Modal>
    </div>
  );
}
