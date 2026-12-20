// The palettes below carry the DEFAULT accent ("Ember"). The user-selectable
// accent themes further down overwrite the accent slice of both palettes via
// applyAccentTheme() — everything else (surfaces, text, status colors) stays.
export const Colors = {

    dark: {
        primary: "#F7742E",
        // Accent for text and icons. On dark surfaces the accent itself is
        // legible; on light ones it is not, so the light palette darkens it.
        primaryText: "#F7742E",
        primaryLight: "rgb(237, 178, 146)",
        primaryDark: "rgb(190, 74, 11)",
        ink: "#14100C",
        inkOnSecondary: "#0C1410",
        secondary: "#4ED39A",
        secondaryLight: "rgb(178, 214, 200)",
        secondaryDark: "rgb(24, 160, 108)",
        fields: "rgba(247, 116, 46, 0.08)",
        // Gold, and gold everywhere: a personal record was blue here and the
        // Records screen wanted gold, which would have meant one thing wearing
        // two colours depending on which screen you were looking at.
        record: "#E8B44A",
        recordLight: "#F4D488",
        recordDark: "#6B4E0A",
        // The trophy room's podium: gold is `record`, then silver and bronze.
        medalSilver: "#C9CED6",
        medalBronze: "#D08A57",
        danger: "#E85C4A",
        dangerDark: "rgb(168, 55, 41)",
        planned: "#F2C14E",
        plannedDark: "rgb(201, 174, 0)",

        // What kind of set a set is. Each has its own colour so a warm-up, a
        // drop set and an AMRAP set read apart at a glance on the card, and
        // none of them follow the accent - they mean a type, not a brand.
        // dropSet shares music's purple; the two never meet on one screen.
        warmup: "#7FA6CC",
        dropSet: "#B48CFF",
        amrap: "#FF7A7A",

        // The four training groups a muscle belongs to, on a shared
        // exercise's tags: push, pull, legs and core. Text as well as dot, so
        // each holds 4.5:1 on a card at 12 % of itself.
        musclePush: "#F7742E",
        musclePull: "#7FA6CC",
        muscleLegs: "#4ED39A",
        muscleCore: "#B48CFF",

        // The workout types' own colours, on the Workout types page and the
        // treadmill screens: strength is the accent, a walk is cyan and the
        // treadmill green, as in the design. Fixed, so an accent theme does
        // not turn two types the same colour.
        workoutWalk: "#22C7F2",
        workoutTreadmill: "#4ED39A",

        // How long since a friend trained, on their resting tile: hot coral,
        // pink, cool blue, then grey. Its own set rather than borrowed, so it
        // stays clear of the status colours (orange, green, yellow) and of
        // music's purple, which shares the tile. fire and fireCore are the
        // embers under a friend training right now; steam is what comes off
        // somebody done for the day; charge and chargeCore the glow and the
        // little bolts on somebody who trained in the last five days; cobweb and spider the
        // silk and the spider on a friend gone a month.
        heatHot: "#FF7A7A",
        heatWarm: "#FF8FD2",
        heatCool: "#7FA6CC",
        fire: "#FF7A2E",
        fireCore: "#FFC94D",
        steam: "#F2F4F8",
        charge: "#FFD84D",
        chargeCore: "#FFF6C2",
        cobweb: "#D9DCE3",
        spider: "#07080B",

        // Music is purple on purpose: it must not be mistaken for a status
        // (orange live, green done, yellow planned). The band on the Friends
        // activity tiles, and the colour exercises wear on Train and Explore;
        // it does not follow the accent.
        music: "#B48CFF",
        musicText: "#F2EBFF",
        musicBandFrom: "rgba(180, 140, 255, 0.45)",
        musicBandTo: "rgba(91, 63, 191, 0.25)",
        musicQuietText: "#9DA2AD",
        musicQuietIcon: "#8A8F9B",

        text: "#A4A8B3",
        textStrong: "#ECEDF1",
        textDisabled: "#3A3D46",
        textInverted: "#14100C",
        quietText: "#868C99",
        // Between text and quietText: a label that has to stay readable at a
        // small size without competing with the title next to it.
        mutedStrong: "#C4C7CF",
        // The chevron that says a row opens: present without competing.
        chevron: "#4A4F5A",
        // One step up from the card: a chain tile, a selected toggle.
        raisedSurface: "#242830",
        title: "#F2F3F5",

        background: "#0A0B0F",
        cardBackground: "#14161C",
        cardBorder: "rgba(255, 255, 255, 0.07)",
        navBackground: "#0D0E13",
        uiBackground: "#0F1116",
        border: "rgba(255, 255, 255, 0.08)",
        hairline: "rgba(255, 255, 255, 0.06)",
        chipBackground: "rgba(255, 255, 255, 0.06)",
        navHandle: "rgba(255, 255, 255, 0.22)",

        // Data tables: the set lists build a surface, gridlines and alternating
        // rows out of these instead of a scheme ternary per component.
        tableSurface: "rgba(16, 17, 24, 0.58)",
        tableGridline: "rgba(255, 255, 255, 0.07)",
        tableRowSurface: "rgba(24, 25, 34, 0.9)",
        tableRowAltSurface: "rgba(255, 255, 255, 0.045)",
        recordSurface: "rgba(232, 180, 74, 0.22)",

        // Neutral overlays for stacked surfaces, strongest first.
        overlayStrong: "rgba(255, 255, 255, 0.14)",
        overlayMedium: "rgba(255, 255, 255, 0.10)",
        overlaySoft: "rgba(255, 255, 255, 0.07)",

        // Fixed in both schemes: a scrim darkens whatever sits under it, and
        // white is the only legible ink on the danger fill.
        onDanger: "#FFFFFF",
        scrim: "rgba(0, 0, 0, 0.5)",
        scrimSoft: "rgba(0, 0, 0, 0.04)",
        // Barely a tint - a tap-catcher behind a popover, not a dimmer.
        scrimSoft: "rgba(0, 0, 0, 0.04)",
        sheetScrim: "rgba(0, 0, 0, 0.62)",

        // The box that says an article was written by AI (Knowledge). A fixed
        // purple, not an accent colour: it means the same in every theme.
        aiBox: {
            surface: "rgba(180, 156, 255, 0.10)",
            border: "rgba(180, 156, 255, 0.28)",
            icon: "#B49CFF",
            text: "#C9BCFF",
            strong: "#E2DAFF",
        },

        // The "Only your data" badge on Ask FitVen: green, like the design, and
        // not an accent colour. The text is the one that reads at 11 px.
        askBadge: {
            surface: "rgba(78, 211, 154, 0.12)",
            text: "#4ED39A",
        },

        // The five step zones (Utils/stepZones.js). Fixed colours, not accent
        // colours: a zone is the same colour on every screen and in every theme.
        stepZones: {
            inactive: "#E0584F",
            moving: "#D9A441",
            active: "#A8C256",
            sweetSpot: "#4ED39A",
            bonus: "#22B8A0",
        },

        iconColor: "#868C99",
        iconColorFocused: "#F7742E",
    },

    light: {
        primary: "#F7742E",
        primaryText: "#B4470B",
        primaryLight: "rgb(237, 178, 146)",
        primaryDark: "rgb(190, 74, 11)",
        ink: "#14100C",
        inkOnSecondary: "#0C1410",
        secondary: "#1E9E6A",
        secondaryLight: "rgb(178, 214, 200)",
        secondaryDark: "rgb(24, 160, 108)",
        fields: "rgba(247, 116, 46, 0.08)",
        // #E8B44A reads at 1.9:1 on white, so light mode darkens it. The
        // design suggested #B8860B; that is 3.25:1, still under the 4.5:1 a
        // text colour needs, so it goes darker still.
        record: "#8A6410",
        // Was a pale tint, and ExerciseRow uses this as the *text* colour for
        // a record exercise in light mode - unreadable then, unreadable in
        // gold. It matches `record` now so the title can actually be read.
        recordLight: "#8A6410",
        recordDark: "#5C4208",
        // Darkened like `record`, so the medal numbers read on white.
        medalSilver: "#69707C",
        medalBronze: "#9A5A2B",
        danger: "#D64533",
        dangerDark: "rgb(150, 40, 26)",
        planned: "#C08A12",
        plannedDark: "rgb(201, 174, 0)",

        // Darker than the dark theme's, to hold contrast against white.
        warmup: "#3F6E9C",
        dropSet: "#7A4FD6",
        amrap: "#C4342F",

        musclePush: "#B4470B",
        musclePull: "#39668F",
        muscleLegs: "#146B47",
        muscleCore: "#5B47D6",

        // Darker than the dark theme's, to read as text on white.
        workoutWalk: "#0A7896",
        workoutTreadmill: "#17794F",

        heatHot: "#C4342F",
        heatWarm: "#C23B8E",
        heatCool: "#3F6E9C",
        fire: "#E0561B",
        fireCore: "#E0A100",
        steam: "#8A93A6",
        charge: "#D9A400",
        chargeCore: "#FFD84D",
        cobweb: "#7A7F8C",
        spider: "#2A2D35",

        music: "#6E5CF0",
        musicText: "#4A3AB8",
        musicBandFrom: "rgba(110, 92, 240, 0.22)",
        musicBandTo: "rgba(110, 92, 240, 0.08)",
        musicQuietText: "#5C6270",
        musicQuietIcon: "#676B76",

        text: "#5C6270",
        textStrong: "#22252C",
        textDisabled: "#C9CDD5",
        textInverted: "#14100C",
        quietText: "#676B76",
        mutedStrong: "#3F4550",
        chevron: "#A8ACB6",
        raisedSurface: "#E9EBF0",
        title: "#16191F",

        background: "#F4F5F7",
        cardBackground: "#FFFFFF",
        cardBorder: "rgba(15, 17, 22, 0.07)",
        navBackground: "#F7F8FA",
        uiBackground: "#F1F2F5",
        border: "rgba(15, 17, 22, 0.08)",
        hairline: "rgba(15, 17, 22, 0.06)",
        chipBackground: "rgba(15, 17, 22, 0.06)",
        navHandle: "rgba(15, 17, 22, 0.22)",

        tableSurface: "#f5f4fa",
        tableGridline: "rgba(32, 30, 43, 0.12)",
        tableRowSurface: "rgba(255, 255, 255, 0.86)",
        tableRowAltSurface: "rgba(32, 30, 43, 0.08)",
        recordSurface: "rgba(232, 180, 74, 0.18)",

        overlayStrong: "rgba(15, 17, 22, 0.14)",
        overlayMedium: "rgba(15, 17, 22, 0.10)",
        overlaySoft: "rgba(15, 17, 22, 0.07)",

        onDanger: "#FFFFFF",
        scrim: "rgba(0, 0, 0, 0.5)",
        sheetScrim: "rgba(0, 0, 0, 0.62)",

        // The box that says an article was written by AI (Knowledge); the same
        // purple, darkened so its text reads on a white page.
        aiBox: {
            surface: "rgba(107, 79, 216, 0.08)",
            border: "rgba(107, 79, 216, 0.28)",
            icon: "#6B4FD8",
            text: "#4B3A9E",
            strong: "#33227A",
        },

        // The same badge, its text darkened to read on a white page.
        askBadge: {
            surface: "rgba(30, 158, 106, 0.12)",
            text: "#146B47",
        },

        // The five step zones (Utils/stepZones.js). The same hues as in dark,
        // darkened so the zone name reads on a white card.
        stepZones: {
            inactive: "#C23F36",
            moving: "#8F6610",
            active: "#5F7A12",
            sweetSpot: "#16825A",
            bonus: "#0F7F6E",
        },

        iconColor: "#676B76",
        iconColorFocused: "#F7742E",
    }
}

// User-selectable accent themes. Each entry defines the accent slice of BOTH
// palettes: primary (per scheme, so dark uses the on-dark variant and light a
// readable on-light variant), ink on primary, secondary (per scheme), derived
// tints and the status/accent aliases that track primary/secondary.
// The ink - `ink` and `textInverted`, the label on every primary button - has
// to clear 4.5:1 on that scheme's primary, so it is dark or light per scheme,
// whichever the primary needs. `npm run test:accent-contrast` measures them.
export const AccentThemes = {
    ember: {
        name: "Ember",
        swatch: { primary: "#F7742E", secondary: "#4ED39A" },
        dark: {
            primary: "#F7742E",
            primaryText: "#F7742E",
            primaryLight: "rgb(237, 178, 146)",
            primaryDark: "rgb(190, 74, 11)",
            ink: "#14100C",
            textInverted: "#14100C",
            inkOnSecondary: "#0C1410",
            secondary: "#4ED39A",
            secondaryLight: "rgb(178, 214, 200)",
            secondaryDark: "rgb(24, 160, 108)",
            fields: "rgba(247, 116, 46, 0.08)",
            iconColorFocused: "#F7742E",
        },
        light: {
            primary: "#F7742E",
            primaryText: "#B4470B",
            primaryLight: "rgb(237, 178, 146)",
            primaryDark: "rgb(190, 74, 11)",
            ink: "#14100C",
            textInverted: "#14100C",
            inkOnSecondary: "#0C1410",
            secondary: "#1E9E6A",
            secondaryLight: "rgb(178, 214, 200)",
            secondaryDark: "rgb(24, 160, 108)",
            fields: "rgba(247, 116, 46, 0.08)",
            iconColorFocused: "#F7742E",
        },
    },

    volt: {
        name: "Volt",
        swatch: { primary: "#C8F04A", secondary: "#7C86FF" },
        dark: {
            primary: "#C8F04A",
            primaryText: "#C8F04A",
            primaryLight: "rgb(222, 246, 146)",
            primaryDark: "rgb(140, 168, 52)",
            ink: "#12160A",
            textInverted: "#12160A",
            inkOnSecondary: "#0E1026",
            secondary: "#7C86FF",
            secondaryLight: "rgb(176, 182, 255)",
            secondaryDark: "rgb(87, 94, 179)",
            fields: "rgba(200, 240, 74, 0.08)",
            iconColorFocused: "#C8F04A",
        },
        light: {
            primary: "#6E8F12",
            primaryText: "#5A7510",
            primaryLight: "rgb(222, 246, 146)",
            primaryDark: "rgb(140, 168, 52)",
            ink: "#12160A",
            textInverted: "#12160A",
            inkOnSecondary: "#0E1026",
            secondary: "#5B6AE8",
            secondaryLight: "rgb(176, 182, 255)",
            secondaryDark: "rgb(87, 94, 179)",
            fields: "rgba(110, 143, 18, 0.08)",
            iconColorFocused: "#6E8F12",
        },
    },

    ultraviolet: {
        name: "Ultraviolet",
        swatch: { primary: "#6E5CF0", secondary: "#FFC24B" },
        dark: {
            primary: "#8B7CF5",
            primaryText: "#8B7CF5",
            primaryLight: "rgb(168, 157, 246)",
            primaryDark: "rgb(77, 64, 168)",
            // Dark ink, as in the other themes' dark schemes: this purple is
            // too light for a white label - #F5F4FF read 3.06:1 on it.
            ink: "#110D26",
            textInverted: "#110D26",
            inkOnSecondary: "#2A1F04",
            secondary: "#FFC24B",
            secondaryLight: "rgb(255, 218, 147)",
            secondaryDark: "rgb(179, 136, 53)",
            fields: "rgba(139, 124, 245, 0.08)",
            iconColorFocused: "#8B7CF5",
        },
        light: {
            primary: "#6E5CF0",
            primaryText: "#5A48D6",
            primaryLight: "rgb(168, 157, 246)",
            primaryDark: "rgb(77, 64, 168)",
            // Pure white: #F5F4FF read 4.33:1 on this purple.
            ink: "#FFFFFF",
            textInverted: "#FFFFFF",
            inkOnSecondary: "#2A1F04",
            secondary: "#D99A16",
            secondaryLight: "rgb(255, 218, 147)",
            secondaryDark: "rgb(179, 136, 53)",
            fields: "rgba(110, 92, 240, 0.08)",
            iconColorFocused: "#6E5CF0",
        },
    },

    coral: {
        name: "Coral",
        swatch: { primary: "#FF5D5D", secondary: "#22D3C0" },
        dark: {
            primary: "#FF7A7A",
            primaryText: "#FF7A7A",
            primaryLight: "rgb(255, 158, 158)",
            primaryDark: "rgb(179, 65, 65)",
            ink: "#2A0C0C",
            textInverted: "#2A0C0C",
            inkOnSecondary: "#062C28",
            secondary: "#22D3C0",
            secondaryLight: "rgb(122, 229, 217)",
            secondaryDark: "rgb(24, 148, 134)",
            fields: "rgba(255, 122, 122, 0.08)",
            iconColorFocused: "#FF7A7A",
        },
        light: {
            primary: "#E23B3B",
            primaryText: "#C22C2C",
            primaryLight: "rgb(255, 158, 158)",
            primaryDark: "rgb(179, 65, 65)",
            // Darker than the dark scheme's ink, because this red is darker
            // than the dark scheme's: #2A0C0C read 4.26:1 on it.
            ink: "#120404",
            textInverted: "#120404",
            inkOnSecondary: "#062C28",
            secondary: "#12A697",
            secondaryLight: "rgb(122, 229, 217)",
            secondaryDark: "rgb(24, 148, 134)",
            fields: "rgba(226, 59, 59, 0.08)",
            iconColorFocused: "#E23B3B",
        },
    },
}

export const DEFAULT_ACCENT_THEME = "ember";

// Overwrites the accent slice of both palettes in place. Existing consumers
// read Colors[scheme] on every render, so a re-render after this call is all
// that is needed for the new accent to take effect everywhere.
export function applyAccentTheme(accentKey) {
    const accent = AccentThemes[accentKey] ?? AccentThemes[DEFAULT_ACCENT_THEME];

    Object.assign(Colors.dark, accent.dark);
    Object.assign(Colors.light, accent.light);
}

// "#RRGGBB" (or "#RGB"/"#RRGGBBAA") -> "rgba(r, g, b, alpha)". Non-hex values
// pass through untouched so callers can feed it any theme token safely.
export function withAlpha(color, alpha) {
    if (typeof color !== "string" || !color.startsWith("#")) {
        return color;
    }

    let hex = color.slice(1);

    if (hex.length === 3) {
        hex = hex
            .split("")
            .map((char) => char + char)
            .join("");
    }

    if (hex.length === 8) {
        hex = hex.slice(0, 6);
    }

    if (hex.length !== 6) {
        return color;
    }

    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);

    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
