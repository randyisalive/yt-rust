import type { WatchedFilter } from "../../types/app";

interface WatchStatusSelectProps {
  value: WatchedFilter;
  onChange: (value: WatchedFilter) => void;
}

/** One compact control replacing the Unwatched / In Progress / Watched chip trio. */
export function WatchStatusSelect({ value, onChange }: WatchStatusSelectProps) {
  return (
    <label className={`chip-select ${value !== "all" ? "chip-select-active" : ""}`}>
      <span className="visually-hidden">Watch status</span>
      <select value={value} onChange={(e) => onChange(e.target.value as WatchedFilter)}>
        <option value="all">Any status</option>
        <option value="unwatched">Unwatched</option>
        <option value="continue_watching">In progress</option>
        <option value="watched">Watched</option>
      </select>
    </label>
  );
}
