# T-054 L1: one theme for light and dark, and the basic parts

Stacked branches, to merge together (L1 alone leaves black words on the dark page):
- `agent/T-054-l1-theme` (from `33f847da`): `ui/theme.ts`, `ui/useStyles.ts`, `ui/kit.tsx`, the contrast test.
- `agent/T-054-l1b-colours`: every other colour and word; source tests; the unchanged walk in light and dark.
- `agent/T-054-l1c-book`: the picture book. L2 and L3 start from here.

## For the next builder (L2, L3)

**Use.** Values live only in `ui/theme.ts` (`colours`, `space`, `radius`, `type`, `TOUCH_HEIGHT`). Styles that need a colour:
`const useStyles = themed((c) => ({ box: { backgroundColor: c.tile } }))` at module level, `const styles = useStyles()` in the
component, before any early return. Words: `const look = useText()`, then `look.title | heading | body | strong | small`.
Parts in `ui/kit.tsx`: `Screen`, `Button` (`primary` filled; `secondary` and `link` plain coral words; `danger` filled red),
`Field`, `Notice`, `Chip` (chosen: amber and an edge), `Row`, and new, not yet used anywhere: `Tile`, `PersonCircle name=`.

**Avoid.** A `<Text>` without a style (black in the dark). A colour or a colour name outside the theme (`transparent` is
allowed). A fixed `height`, `numberOfLines`, `allowFontScaling`. Anything to tap under 48. A second sign that is colour only.
`StatusBar` on iOS (React Native reports an error there; `Screen` sets it on Android). Do not wrap `Text` in a new component:
older tests find words by the element's type.

**Check.** `look`, `lookTheme`, `lookWalkLight`, `lookWalkDark`. The book:
`env LOOK_BOOK=1 npm test -w @yaarian/mobile -- lookWalk`, then open `data/look-a/book.html`. It is a likeness, not a phone.

**Open in the pictures.**
- Selected chips differ by colour only in the pictures; I added an edge and bold words.
- "White tiles without outlines", but the spec asks 3 to 1 for a field's edge: fields have a thin edge.
- Error words stay red (the pictures show none); "End" red is the same in both, error words are lighter in the dark.
- `danger` is still a filled red pill where a screen already used it ("Sign out on this phone" on profile setup), so some
  screens show two filled buttons. Which kind each button has is for L2.
- The tabs wrap to two lines at 390 wide and the first touches the left edge: the row is L3's.
- Grey words, chip tints, field edge and dark greys are my own values; the contrast test holds them.

## Android dark mode
`userInterfaceStyle: automatic` needs `expo-system-ui` on Android only to force light or dark. Without it the Expo template's
`Theme.AppCompat.DayNight` follows the phone, and `uiMode` is in `configChanges`, so `useColorScheme` changes while the app is
open. Read from the sources in `node_modules`; not tried on a device. No package added. iOS gets `Automatic` from prebuild.
