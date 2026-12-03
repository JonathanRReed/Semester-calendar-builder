// The header row of this app's CSV export. The reader matches it exactly to tell this
// app's own files, which put an apostrophe in front of formula-like cells, from files
// made elsewhere, where a leading apostrophe is part of the text.
export const CSV_HEADERS = [
  "Type",
  "Title",
  "Course Code",
  "Section",
  "Day",
  "Start Time",
  "End Time",
  "Location",
  "Instructor",
  "Credits",
  "Notes",
  "Date",
  "End Date",
  "Recurrence Group",
  "Difficulty",
  "Sentiment",
] as const

// Header rows of every export that added the apostrophe. Exports from before the
// guard (no Difficulty and Sentiment columns) never added one, so an apostrophe in
// them is text. Add the old row here if the header ever changes.
export const GUARDED_CSV_HEADERS: readonly (readonly string[])[] = [CSV_HEADERS]
