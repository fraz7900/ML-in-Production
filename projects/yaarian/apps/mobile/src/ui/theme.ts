/** The values of the look (T-054), each named by its use. No colour stands anywhere else. */

const light = {
  page: "#FFF6F0",
  tile: "#FFFFFF",
  field: "#FFFFFF",
  text: "#1D1B1A",
  greyText: "#6E6863",
  /** Buttons, links, the active tab. */
  action: "#B8431F",
  onAction: "#FFFFFF",
  /** A chip that is not chosen, and the circle of a person. */
  tint: "#FCE6DA",
  chosen: "#F6C35B",
  onChosen: "#1D1B1A",
  /** The ground of "end" and "delete". */
  danger: "#C62828",
  onDanger: "#FFFFFF",
  error: "#C62828",
  fieldEdge: "#8C827B",
  /** Between a card that lies over the app and the app. */
  divider: "#E5D9D0",
};

export type Colours = Readonly<typeof light>;

const dark: Colours = {
  page: "#1C1411",
  tile: "#2A201C",
  field: "#2A201C",
  text: "#F7F1EE",
  greyText: "#B9AEA8",
  action: "#FF9A76",
  onAction: "#1C1411",
  tint: "#3D2D26",
  chosen: "#F6C35B",
  onChosen: "#1D1B1A",
  danger: "#C62828",
  onDanger: "#FFFFFF",
  error: "#FF8A80",
  fieldEdge: "#8A7B73",
  divider: "#4A3A33",
};

export const colours: { readonly light: Colours; readonly dark: Colours } = { light, dark };

export const space = { small: 8, medium: 16, large: 24, huge: 32 } as const;
export const radius = { tile: 24, round: 999 } as const;
export const type = { title: 28, heading: 20, body: 16, small: 13 } as const;
/** The least a finger is given. */
export const TOUCH_HEIGHT = 48;
