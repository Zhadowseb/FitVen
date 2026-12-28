// What a set's dot says. Shared by the dots and the words for a screen reader.

export function isFailedSet(set) {
  return Number(set?.failed) === 1;
}

export function isPersonalRecordSet(set) {
  return Number(set?.personal_record) === 1 && Number(set?.done) === 1 && !isFailedSet(set);
}
