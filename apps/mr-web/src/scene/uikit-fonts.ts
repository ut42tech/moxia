/**
 * The font UIKit draws with: LINE Seed JP, as the atlases the build generates (build/uikit-font,
 * served at `/fonts/uikit/`). UIKit picks the file whose weight is nearest the text's, so
 * normal text (400) takes the regular atlas and the 600 and 700 of the UIKitML take the bold
 * one. Set once, on each UIKit root's properties (inherited by everything in it): UIKitML's
 * own `font-family` only accepts UIKit's bundled families, so it cannot name this one.
 */
export const UIKIT_FONT = {
  fontFamily: 'line-seed',
  fontFamilies: {
    'line-seed': {
      normal: `${import.meta.env.BASE_URL}fonts/uikit/line-seed-400.json`,
      bold: `${import.meta.env.BASE_URL}fonts/uikit/line-seed-700.json`,
    },
  },
};
