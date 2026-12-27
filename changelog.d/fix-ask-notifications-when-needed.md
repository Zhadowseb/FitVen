### Changed
- **FitVen asks about notifications when they are of use, not right after login.** The phone's question comes with the first person somebody follows or their first strength workout, whichever is first, and still only once per installation. The workout is why it is not only the follow: the sound when a rest is over, and on Android the lock-screen card, need the permission and would have been gone without a word. The question never holds anything up. The follow is saved and the workout runs whatever the answer is, and a yes brings the sound and the card on in the same workout. Somebody who already follows people is asked at login on a phone that has never asked, such as a new one. An answer already given stands.
  - Not for a walk or a run. A walk is recorded without the permission; on Android 13 and newer its notification is then not among the others, only in the phone's list of active apps.
  - `scripts/test-notification-question.js` and `scripts/test-notification-at-workout.js` run it against Android 13, Android 12 and iPhone.

### Fixed
- **The notification settings ask when the phone has not said yes.** "People you follow" is chosen from the start, and tapping the chosen option did nothing, so somebody who had never been asked could not turn notifications on there. Tapping it now asks, and so does switching on likes, cheers or the lock-screen workout. When the phone will not ask any more, its own settings open.
- **The switch for the workout on the lock screen no longer says on where the card cannot be seen.**
