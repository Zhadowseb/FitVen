# Home's widgets: the layout and the cards

Home is a page of cards that people move, resize, add and remove. This file is
what its parts agree on: how a layout is kept, and what a card gets and gives
back. Change it here first, then in the code.

## The layout

One JSON object per account.

```json
{
  "v": 1,
  "width": 360,
  "snap": true,
  "items": [
    { "id": "friends-k3x9", "kind": "friends", "size": "W", "col": "full", "y": 16 },
    { "id": "pr-k3xa", "kind": "pr", "size": "S", "look": "E",
      "exercise": "Bench Press", "col": "left", "y": 164 },
    { "id": "total-k3xb", "kind": "total", "size": "S", "look": "D",
      "col": "free", "x": 0.52, "y": 171.5 },
    { "id": "note-k3xc", "kind": "note", "lines": 6, "col": "full", "y": 284 }
  ]
}
```

| Field | What it is |
|---|---|
| `v` | The format's version. It goes up only when an older app could not read the new one; a new kind, look or field does not raise it. |
| `width` | How wide Home was when this was saved. Used only to fit the layout to another width, never to place a card. |
| `text` | How large the text was when this was saved, 1 to 1.3. Used like `width`, and 1 when missing. |
| `snap` | Snapping on or off. On when missing. |
| `changedAt` | When somebody last changed it, in milliseconds by the phone's clock. Missing with `picked`, and on one changed before this was kept. |
| `items` | The order the cards are read in: top to bottom, then left to right. An empty list is a Home somebody emptied; no layout at all means the start layout. |
| `id` | Unique in the layout and never reused. |
| `kind` | What the card shows. |
| `size` | One of the kind's sizes; it decides the width and the height. |
| `h` | How high the card was when this was saved, only on a kind whose height follows what is on it (`now`). Used like `text`: the cards under it are moved by the difference. |
| `lines` | The height of a `note`, in whole lines. It takes the place of `size`. |
| `look` | `"A"` to `"E"`, on the small cards only. |
| `exercise` | The exercise's stored name (English for the catalog's own), never the translated one. |
| `col` | `left`, `right`, `full`, or `free` for a card dropped between the columns with snapping off. |
| `x` | Only with `free`: 0 is as far left as a card can go, 1 as far right. A share, so it holds on any phone. |
| `y` | Points from the top of the page. Order alone cannot say that a card stands beside the second one and not the first, or keep the gaps snapping leaves alone when it is off. |

**The start layouts** are the same format, by name, in
`src/Utils/homeStartLayouts.js`, with the name of the default one. There are two:

| Name | On it |
|---|---|
| `standard` | `friends`, `now`, `start`, `center`, `tip`, `days` |
| `own` ("Build your own") | `friends` |

A card is added to one, or moved in it, there and nowhere else.

**The choice only decides what is put on Home the first time.** After that there is no
difference between the two, and these hold for both:

- Every card can be moved, removed and added again. That goes for the friends, the start
  card and the tips too.
- A removed card never comes back by itself: not after an update, a new login on the same
  phone, or a change to `standard`. Only undo and "Add widget" bring it back.
- With everything removed, Home says that it is empty and has "Add widget".

**Picking one** is `homeLayoutService.chooseStartLayout(name, { userId })`. Home is
drawn after it has answered:

| Answer | |
|---|---|
| `"kept"` | Written down. |
| `"already"` | The account has a layout on this phone that somebody has changed, an emptied one too. It stays. Only when the person chooses to lose it: `replace: true`. |
| `"memory"` | The phone would not write it. Home shows it for as long as the app is open, and tries again each time it reads the layout. |

What is written is the whole layout, with `"picked": true` until the first change: then
picking again takes its place, for somebody who closed the app in the middle. Nothing
else reads it. So a better `standard` does not reach whoever has picked one. Without a
choice nothing is written and Home shows the default, until the first change writes all
of it.

A choice made while the account has the old Home (`homeChoiceService.decideHome`
answers `"old"`) would not be seen. Whoever asks for it asks that first. `hasOwnLayout`
says whether the answer would be `"already"`, without changing anything.

**The picture of it** in the first start is `src/Pages/HomePage/HomePreview.js`:
`<HomePreview name="own" width={318} gymName={null} showHeader />`. It draws the start
layout with the real cards, as on somebody's first day. It works outside the navigation,
loads nothing, takes no taps and does not scroll by itself. A screen reader hears one
sentence with the cards on it.

**On a new phone, or after the app was removed and installed again,** there is no layout:
it is only on the phone. Home shows `standard`, also to somebody who had built their own,
with the cards they had removed. The tips start over.

**On another width or with text of another size** the columns and `x` follow the phone. `y` is adjusted for
the cards above that became taller or shorter, and the layout is then tidied
(snapping on) or only freed of overlaps (off). At the width and the text size it
was saved at, it comes back exactly as it stood.

**What the app does not know, it keeps:**

- An unknown `kind` is not shown and takes no room. It is saved again untouched.
- An unknown `look` or `size` is drawn as `"A"` or the kind's first size. The
  stored value stays until the person picks another.
- A missing `look` is always `"A"`, never the start look. The start look is
  written when the card is made.
- Unknown fields, on the layout or on a card, are saved again untouched.
- A layout with a higher `v` is not used and never written over. The person sees
  the start layout and can change everything as usual; those changes are kept
  beside the newer layout, and come back the next time this app opens. The app
  that wrote the newer one finds it as it left it.

**Where it is kept.** On the phone, under a key with the account's id: another
account on the same phone has its own, logging out leaves it, and deleting the
account deletes it. It holds no names, numbers or text from the training, only
the exercise a card is about; what is written in the note is kept elsewhere. The
same object can later be a column on the account. An app that finds a higher `v`
there goes on with its own copy and does not send it up.

## A card

A card draws. It does not load, navigate, save or know where it stands.

```jsx
<Card look="E" size="S" width={159} height={104} state="ready" data={...} preview={false} />
```

| Prop | |
|---|---|
| `look` | Always one the app knows. |
| `size` | `"S"` is half the width, `"W"` all of it. |
| `width`, `height` | The room in points. Fill it exactly; never measure the window. |
| `state` | `loading`, `ready`, `empty`, `choose` or `offline`, below. |
| `data` | The kind's data, below. `null` unless `state` is `ready` or `empty`. |
| `preview` | `true` in the sheet and on the page that adds cards: nothing moves. |

| `state` | When | The card shows |
|---|---|---|
| `loading` | The first answer is not here yet | Its background and name, no number. Never 0. |
| `ready` | There is data | |
| `empty` | Nothing trained or nobody yet | Its drawing for a new person |
| `choose` | The card has no exercise, or it no longer exists | "Choose an exercise" in place of the number |
| `offline` | Only the cloud knows, and nothing is kept on the phone | "Shown when you are online" |

How `loading`, `choose` and `offline` look, and the quiet card in place of one that fails
(`CardGuard.js`), is approved by the owner. `scripts/test-home-taps.js` holds which shows when.

**Rules**

- One root `View` of `width` x `height`. The five small cards are 104 high; under
  159 wide the whole card is scaled down, and so is its height
  (`104 * width / 159`, rounded).
- No `Pressable`, `Touchable`, `Button` or `hitSlop` inside. Cards are moved on
  the UI thread, where those answer at the wrong place. The card's holder has the
  one tap.
- **Text follows the phone's text size up to 1.3** (`MAX_CARD_TEXT`), and stays at 1.3
  above it. That is a known limit, not something forgotten: past it a row of faces or
  the rail breaks sideways, where a taller card does not help. The large cards grow
  taller with it (`tall` in `src/Utils/homeWidgets.js`), except the split's; `ThemedText`
  takes the limit from the holder. The five small cards keep their height and size
  their own text by the same limit.
- Colours are looked up from the theme in the component body, never in a
  `*Style.js`. Texts come from `@localization`, numbers from `formatNumber`.
- The same card can be on the screen twice: an id inside an Svg is unique per
  card (`useId`). An Svg is a `PassThroughSvg`.
- A card may throw. Its holder catches it, and the rest of Home stays.

**What a kind gives back** is a component and a sentence:

- `SMALL_CARDS[kind]`, the component, from
  `src/Pages/HomePage/Widgets/SmallCards/index.js`
- `smallCardLabel(kind, { state, data, t })`, what a screen reader says, from
  `src/Utils/smallCardLabel.js`. The same whatever the look. The holder says it, so
  the card itself is not `accessible`: the holder also has "Move up", "Move
  down" and "Remove".

A tap is not the card's: one table, `HOME_WIDGET_TAPS` in
`src/Utils/homeWidgets.js`, says where each kind leads. Where the five small cards lead is
approved: My record to the exercise's statistics, Estimated 1RM to its calculator, Weeks in a
row to statistics, Workouts in total to the calendar, and Followers to the list of followers.
Back from all of them is Home, where the page was; `fromHome` tells `SocialPage` so, also from "See all" on
the friends. A record
or a 1RM without an exercise opens the card's settings, where it is chosen. While Home is
edited a tap only chooses the card.

### The small cards

Weights are kilos, as numbers. A list of people is newest first.

| `kind` | Name | Sizes | Start look | `data` |
|---|---|---|---|---|
| `pr` | My record | S, W | E | `{ exercise, weight }` |
| `orm` | Estimated 1RM | S, W | D | `{ exercise, value, set: { weight, reps }, trainedBefore }` |
| `streak` | Weeks in a row | S | D | `{ weeks, thisWeek, goal }` |
| `total` | Workouts in all | S | D | `{ count }` |
| `followers` | Followers | S, W | D | `{ count, fresh, people: [{ id, name, avatarUrl }] }` |

- `exercise` is the name as it is to be shown, already translated.
- `pr` when `empty`: `weight` is `null`, `exercise` is there.
- `orm` when `empty`: `value` and `set` are `null`. `trainedBefore` is `true` when
  there are older sets, only none in the last 30 days.
- `streak` and `total` when `empty`: the counts are 0. `goal` is always there.
- `followers`: `people` holds at most 35 and can be shorter than `count`; draw the
  rest as grey people. A missing `avatarUrl` is a grey person too. Without a
  connection a kept count is `ready` with no `people`; `offline` is only for when
  nothing is kept.
- `fresh` is how many of the first ones are new: followed within the last 7 days,
  one constant the owner has not confirmed. `null` or missing is "not known":
  nobody is dimmed and nothing is said. 0 is "none are new".

`streak` and `total` are drawn at both widths by their looks, but can only be
half width for now.

#### Their settings

The gear on a lifted small card opens a sheet with its exercise and its look. All
of it is in `src/Pages/HomePage/Widgets/CardSettings/index.js`. It only tells what was
chosen; the page changes the card (`changeCard`) and keeps the layout.

| | What it is given |
|---|---|
| `CardGear` | Nothing. Only the drawing, 30 x 30: the page has the tap (at least 44 x 44) and says `smallCards.settings.open`. On the five small cards and no others. |
| `CardSettings` | `item`: the card in the layout, `null` when closed. `content`: its `{ state, data }`, so the five looks show the person's own number. `numbers`: from `getSmallCardNumbers`. `exerciseNameOf(storedName)`: the name to show, the stored one without it, as everywhere else in the app. `onHome`: the layout's items. |
| | `onChange({ look })` or `onChange({ exercise })`: at once, on every tap. The sheet stays open and there is no Save. `onClose()`. `onHeight(height)`: how much of the screen it covers, again when that changes and 0 when it closes, so the page can scroll the card clear of it. |
| `ChooseExercise` | The exercise list on its own, for adding a card: `visible`, `kind`, `numbers`, `exerciseNameOf`, `onHome`, `onPick(storedName)`, `onClose()`, `onDismiss()`. With `chosen` and `isChange` it is the one the sheet opens. |

Home can hold several "My record" and several "Estimated 1RM" (`many` in `homeWidgets.js`),
each about its own exercise. Only an exercise with a record can be chosen, and not one that a
card of the same kind already has (`src/Utils/exerciseChoices.js`); the two kinds do not
stand in each other's way. The sheet and the list are
never open at the same time: iOS drops a modal shown over one that is leaving. So
when a card has been added, open its settings from the list's `onDismiss`, not from
`onPick`.

### The large cards

`friends`, `now` (Training now), `quick` (the split), `center`, `explore`, `days`,
`steps` and `note` follow the same rules, with a few differences:

- They have no `look`.
- Some have more than one place to tap, and bring those themselves. While Home is
  edited none of them answers.
- They get `home`, what the page has loaded (`useHomeData`), and draw parts that load
  or navigate by themselves. `center` is the exception: it gets `state` and `data`
  like a small card, and its holder has the tap.

A kind can be **away**: not shown and taking no room, but kept in the layout like an
unknown kind (`kindsAway` in `src/Utils/homeCards.js`). `steps` is on a phone without a
step count, and so is every kind this version has no component for
(`Widgets/homeCards.js`).

A card can also **hide itself**, because it has nothing to say: `tip` without a tip, and
`now` with nobody training. Its `state` is `hidden` (`isHidden` in `src/Utils/homeCards.js`). On
Home it takes no room, and what stands under it moves up (`closeUp` in
`src/Utils/homeLayout.js`). While Home is edited it is there with its name and its ×, like
the rest. The places that are kept are always those with every card shown, so hiding
never changes them. Hidden is not removed: only the person removes a card.

`center`'s `data` is `{ gymId, name, photo, users }`. While it is on Home, the Explore
rail leaves out its own card for the centre. `empty` is nobody's centre: a tap opens the
sheet to choose one. `failed` is that there was no answer, and then nobody is asked.

`days` gets `{ days, name }`, the days since the last workout and what it was called;
`empty` is before the first one.

**`now` (Training now)** gets `{ people, cheers, layout }`. `trainingLayout` in
`src/Utils/homeTraining.js` says how high it is: 72 for one friend with the button beside
the name, 104 for one with the button under it and for two or more, sideways from three.
Larger text makes it higher. It is worked out from the length of the words, because the
page needs it before anything is drawn.

- Who is on it is settled when Home reads the friends: when it is opened or pulled down.
  It never comes or goes while somebody looks at the page.
- It has the gym and minutes on it: the minutes after the name and the gym below. Without a
  gym the minutes go below, and with neither it says that the friend is training. A long
  gym or name is cut, the minutes never. Two friends on a narrow phone have no room for both,
  and the gym is left out (`isNarrow`). The minutes count on while Home is open, from
  `trainedFrom` (`buildCloudActivityPreview`), without asking again; a clock that stands
  still does not count.
- The button is the cheer on the notification that the workout started
  (`cheerService.sendCheer`). A friend whose start reached nobody's inbox here, or who does
  not take cheers, has no button. A cheer that fails turns it into "Try again"; nothing
  opens on top of Home. The rest of the friend opens their profile.
- With nobody training there is no card and no line about it. While Home is edited it
  stands there dashed, with its name and when it shows.

**`steps` without a number** (`StepsOffCard.js`, approved by the owner) is a card of the same
height that is one button: what is wrong, and what a tap does. `src/Utils/homeSteps.js` says
which it is. It never asks for access by itself. The numbers stay for as long as the phone
has any, also when Health Connect was installed later and has not been asked. An iPhone never
says that somebody refused, so the card must not claim it.

**Who is training now.** A friend is shown until six hours have been trained, or
six hours have gone since the workout last changed, whichever comes first
(`TRAINING_NOW_HOURS` in `src/Utils/homeSections.js`, not confirmed by the owner).
The second is for a workout that was paused and forgotten: its minutes stand
still. With neither known, the friend is shown. They stand in order of name.

The split's card leaves room for a workout name on two lines.

**`start` (Start a workout)** gets `{ workout, isFirst }`. `workout` is `null`, or
`{ isPaused, params }` of the one in progress, where `params` opens it on `WorkoutPage`. A
tap opens the workout types, or that workout. The treadmill is only named in a build that
has it (`isWorkoutTypeComingSoon`).

The workout comes from `RunningWorkoutContext`: the bar over the menu reads it
(`ThemedBottomNavigation.js`, `onWorkoutInProgress`) and `App.js` keeps it. The card must not
ask by itself: two answers could disagree. One paused more than eight hours after it started
is no longer in progress, for the bar and so for the card.

**`quick` without a split** is Train's own box, where a split is chosen, in the middle of
the fan's height. Its button opens Train.

**`tip` (a short tip)** gets `{ tip }`, the name of the one to show. Its × closes the tip,
not the card.

## Old or new

`src/Pages/HomePage/HomeSwitch.js` draws the new Home or the old one
(`OldHome.js`). `SHOP_RELEASE` in `src/Utils/homeChoice.js` is `"off"`: everybody has the
old one, and the server is not asked. At launch it becomes `"on"`. The old one is
then shown to somebody who chose it, to everybody when the server says `"old"`, and
to a phone where the new one failed: at once when it throws while it is drawn, and
until the next version after two starts in a row that never got through. There is no
switch to choose with yet; `homeChoiceService.setHomeChoice` is what it calls.

**A start is counted when the new Home is about to be drawn,** not when somebody asks which
it is. `decideHome` only answers. `openHome` answers and writes the mark first, so a crash
while drawing counts; `HomeSwitch` asks it, and so does the first start before its picture.
`noteHomeFinished` takes the mark away once it stands. One run of the app is one start.

**Seeing the new one before launch.** Set `EXPO_PUBLIC_NEW_HOME=1` where the app is
bundled: for the development server on the computer, or as `env` on a test profile
in `eas.json`. It is written into that bundle only. The `production` profile must
never have it (`scripts/test-home-choice.js` checks), and without it the app follows
the line in the code. The check reads `eas.json` only: never set it in the shell or on
EAS when a shop version is built.

That build also has "Show the first start" under the settings in the profile: the first
start of a new account, to look at from any account. Nothing in it is kept
(`src/Pages/FirstStartPage/FirstStartTrialPage.js`). It follows that build value alone, so
it is not in the shop, also not after launch.

**Warning:** a `preview` build has the shop version's app id. Installed on a phone, it
replaces the shop app there.

## The page

With no card drawn, Home is an `AddWidgetBox` that says it is empty. With only the friends
on it there is one under them, "Build the rest yourself", whichever way Home began; it goes
when there is another card. Neither is a card, and neither is kept.

`WidgetHome.js` is the page: the top is fixed, and `Widgets/HomeBoard` draws the
layout under it. The board measures its own width before it places anything, and every
card gets a `CardHolder`: its place, its guard, its tap. `editing` is one value for the
whole board; with it on, nothing on a card answers.

The cards sit in one scroll container, in one file. It is an animated one, for the dragging,
with `PageScrollView`'s room (`useRoomForWorkoutBar`), so the bar of a workout in progress
never covers the last card. Undo, snapping and "+" are lifted by the same, and the page
begins to scroll under a dragged card that much higher up.

## Editing Home

**That dragging is smooth is unproven until the internal test.** It is tested in Node and
drawn in a browser, and has never been on a phone.

Everything goes through `useHomeEditing.js`. It takes the board (`boardRef`: the layout and
where the cards stand), asks `src/Utils/homeEdits.js` for the next one, and the page keeps it
at once. The first change writes the whole layout. Done only stops marking the cards.
A drag ends there too, once (`dropCard`).

- **It starts** when a finger has rested on a card for half a second, from the first tip, and
  when a widget is added. All the cards are marked and the one that was held is chosen.
- **The settings can start it** (`EditHomeTile.js`): Home gets the param `edit`, takes it off
  again, and begins at the top with every card marked and none chosen. A Home without cards
  only shows the box that adds one.
- **It ends** with Done, a tap on the empty space, the phone's back button, another tab or
  page, and when the last card has been removed.
- **Cards that hide themselves** come out when the finger lets go, not while it holds a card.
  The page scrolls with them, so what is looked at stays. With Done they fade and the rest
  slides up; with reduced motion at once.
- **Undo** is offered for 6 seconds, also after Done, or longer if the phone asks for it.
- **The handle** on a chosen card with more than one size gives the next size with a tap, and
  goes through them when it is dragged. It is written when it is let go.
- **The numbers** are in `src/Utils/homeEditing.js`. `WOBBLE.restWhileDragging` decides whether
  the other cards stand still while one is dragged. They rock now; it is the first thing to
  try if an old phone cannot keep up.
- **Adding** is `Widgets/AddWidgetPage`, which draws the real cards. A new group or kind goes
  in `WIDGET_GROUPS` (`homeWidgets.js`).

### Dragging

`Widgets/Editing/useCardDrag.js` has the finger, and `Widgets/CardHolder/useCardPlace.js` where
each card stands. All of it runs on the UI thread with the rules in `homeBoard.js`; React hears
when a card is held, begins to move and is dropped, never in between.

- **The first hold can go straight into a drag.** The cards that hide themselves are then not
  out yet; `dropCard` gives them their place under the same card as before.
- **While Home is edited** a card comes loose when a finger has rested on it for `MOVE_HOLD_MS`,
  with a tick and the chosen card's look. A finger that moves first scrolls the page, and never
  gets the card, however long it then rests. One that is let go at once chooses the card. The
  page also scrolls by itself when a card is held near the top or bottom.
- **Interrupted** (a call, another app, a second finger, Android's back) everybody goes back
  and nothing is written.
- **Do not make a card's gesture again while it is on the page, and do not move its holder in
  the tree.** A finger that is down is then lost.
- **Buttons over a card** are `MarkButton`, not `Pressable`: on Android the card under a
  Pressable without a colour takes the touch.
- **"Hold a card to move it"** stands in the row at the top, because no place on a card is
  free on all of them.

It uses `react-native-gesture-handler`, in the version Expo SDK 54 names. The
`GestureHandlerRootView` is around Home's cards only, in `WidgetHome.js`. Nothing in a modal
uses the package: the settings sheet, the exercise list and the page that adds widgets have
ordinary taps. **A gesture inside a modal needs its own root view there.** The package has
native code, so a development build from before it stops at start and has to be built again.
A worktree whose `node_modules` is a junction to another folder does not have the package
before that folder does; the tests do not need it (`scripts/lib/drawTree.js` stands in).

**The tips** (`src/Utils/homeTips.js`) are chosen when Home is opened and again on another
day. The first is done when Home has been changed, or its × is tapped. Removing the card is
something else: then there are no tips until the person adds it again, and they start over.

### To be seen on a phone before launch

Drawn from the code in a browser, which shows neither text that shrinks to fit, nor how a
real finger, a real sheet or an old phone behaves:

- Holding a card, on Android and iPhone: that a scroll does not start it, and that a button
  under the finger does nothing when it is let go.
- Moving a card while Home is edited: that a swipe that begins on one scrolls, and that the
  short rest feels as if it was at once.
- Dragging, on both: that the card stays under the finger, that the page does not scroll with
  it, that it does near the edges, and that a call or a second finger puts everybody back.
- The ×, the gear and the handle on Android, also where they reach outside the card.
- The swipes that are the app's own and not the package's, once each: an exercise row, the
  rows that are dragged into order, the carousel of reps, and a bottom sheet.
- The split's fan on Home: a swipe sideways turns it, a hold edits, and never both.
- The wobble with twelve cards on an old phone, also while one is dragged; that a removed card fades and the rest slide
  up, also after Done.
- The settings sheet over the cards; the way from it to the exercise list and back on iPhone;
  the search field with the keyboard up; the body figures.
- At 320 wide with text at 1.3: "Gutes Training!" on half a card, "Tag seit dem letzten Mal",
  "jour depuis la dernière", the tip's title in Danish, German and French, and what a friend
  is doing under the face.
- The page that adds widgets on a tall and a short phone, and Android's back button on it.
