const colors = {
  primary: "#024AD8",
  primaryBright: "#296EF9",
  primaryDeep: "#0E3191",
  primarySoft: "#C9E0FC",
  ink: "#1A1A1A",
  inkSoft: "#292929",
  canvas: "#FFFFFF",
  cloud: "#F7F7F7",
  fog: "#E8E8E8",
  steel: "#C2C2C2",
  graphite: "#636363",
  charcoal: "#3D3D3D",
  hairline: "#E8E8E8",
  error: "#B3262B",
  success: "#087443",
};

const darkColors = {
  ...colors,
  canvas: "#101827",
  cloud: "#172235",
  fog: "#223149",
  ink: "#F8FAFC",
  inkSoft: "#E2E8F0",
  steel: "#64748B",
  graphite: "#CBD5E1",
  charcoal: "#E2E8F0",
  hairline: "#334155",
};

export const typography = {
  fontFamily: '"Manrope", "Segoe UI", Arial, sans-serif',
  display: { fontWeight: 700, lineHeight: 1.08 },
  body: { fontWeight: 400, lineHeight: 1.5 },
  button: { fontWeight: 700, letterSpacing: "0.06em" },
};

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  section: 80,
};

export const radius = {
  button: 4,
  card: 16,
  control: 8,
  pill: 9999,
};

export const getDesignTokens = (mode = "light") => ({
  mode,
  colors: mode === "dark" ? darkColors : colors,
  typography,
  spacing,
  radius,
});

export default getDesignTokens;
