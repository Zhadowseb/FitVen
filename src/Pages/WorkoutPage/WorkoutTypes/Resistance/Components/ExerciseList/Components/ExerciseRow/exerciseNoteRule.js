/** Whether there is a note to read, an exercise's or a set's. Spaces and empty lines are not one. */
export function hasNoteText(note) {
  return String(note ?? "").trim().length > 0;
}
