/** Whether there is a note to read. Spaces and empty lines are not one. */
export function hasNoteText(note) {
  return String(note ?? "").trim().length > 0;
}
