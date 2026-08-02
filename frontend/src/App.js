import React, { useEffect, useState } from "react";
import "react-toastify/dist/ReactToastify.css";
import { QueryClient, QueryClientProvider } from "react-query";
import { ptBR } from "@material-ui/core/locale";
import { createTheme, ThemeProvider } from "@material-ui/core/styles";
import { useMediaQuery } from "@material-ui/core";
import ColorModeContext from "./layout/themeContext";
import { SocketContext, SocketManager } from "./context/Socket/SocketContext";
import { getDesignTokens } from "./design/tokens";
import Routes from "./routes";

const queryClient = new QueryClient();

const App = () => {
  const [locale, setLocale] = useState();
  const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)");
  const preferredTheme = window.localStorage.getItem("preferredTheme");
  const [mode, setMode] = useState(
    preferredTheme || (prefersDarkMode ? "dark" : "light")
  );
  const design = getDesignTokens(mode);

  const colorMode = React.useMemo(
    () => ({
      toggleColorMode: () => {
        setMode((previousMode) =>
          previousMode === "light" ? "dark" : "light"
        );
      },
    }),
    []
  );

  const theme = createTheme(
    {
      typography: {
        fontFamily: design.typography.fontFamily,
        h1: design.typography.display,
        h2: design.typography.display,
        h3: design.typography.display,
        h4: design.typography.display,
        h5: design.typography.display,
        h6: design.typography.display,
        button: design.typography.button,
      },
      scrollbarStyles: {
        "&::-webkit-scrollbar": { width: 8, height: 8 },
        "&::-webkit-scrollbar-thumb": {
          backgroundColor: design.colors.primary,
          borderRadius: 4,
        },
      },
      scrollbarStylesSoft: {
        "&::-webkit-scrollbar": { width: 8 },
        "&::-webkit-scrollbar-thumb": {
          backgroundColor: design.colors.steel,
        },
      },
      palette: {
        type: mode,
        primary: {
          main: design.colors.primary,
          light: design.colors.primaryBright,
          dark: design.colors.primaryDeep,
          contrastText: "#FFFFFF",
        },
        secondary: { main: design.colors.ink },
        error: { main: design.colors.error },
        success: { main: design.colors.success },
        textPrimary: design.colors.ink,
        borderPrimary: design.colors.primary,
        dark: { main: design.colors.ink },
        light: { main: design.colors.cloud },
        tabHeaderBackground: design.colors.fog,
        optionsBackground: design.colors.cloud,
        options: design.colors.fog,
        fontecor: design.colors.primary,
        fancyBackground: design.colors.cloud,
        bordabox: design.colors.hairline,
        newmessagebox: design.colors.cloud,
        inputdigita: design.colors.canvas,
        contactdrawer: design.colors.canvas,
        announcements: design.colors.cloud,
        login: design.colors.canvas,
        announcementspopover: design.colors.canvas,
        chatlist: design.colors.cloud,
        boxlist: design.colors.fog,
        boxchatlist: design.colors.cloud,
        total: design.colors.canvas,
        messageIcons: design.colors.graphite,
        inputBackground: design.colors.canvas,
        barraSuperior: mode === "light" ? design.colors.ink : design.colors.cloud,
        boxticket: design.colors.fog,
        campaigntab: design.colors.cloud,
        mediainput: design.colors.cloud,
      },
      mode,
      overrides: {
        MuiCssBaseline: {
          "@global": {
            "*:focus-visible": {
              outline: `3px solid ${design.colors.primaryBright}`,
              outlineOffset: 2,
            },
          },
        },
        MuiButton: {
          root: {
            minHeight: 44,
            borderRadius: 4,
            textTransform: "uppercase",
            letterSpacing: "0.06em",
          },
        },
        MuiIconButton: {
          root: { minWidth: 44, minHeight: 44 },
        },
        MuiPaper: {
          rounded: { borderRadius: 16 },
        },
      },
    },
    locale
  );

  useEffect(() => {
    const language = localStorage.getItem("i18nextLng") || "pt-BR";
    if (language.toLowerCase().startsWith("pt")) setLocale(ptBR);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("preferredTheme", mode);
  }, [mode]);

  return (
    <ColorModeContext.Provider value={{ colorMode }}>
      <ThemeProvider theme={theme}>
        <QueryClientProvider client={queryClient}>
          <SocketContext.Provider value={SocketManager}>
            <Routes />
          </SocketContext.Provider>
        </QueryClientProvider>
      </ThemeProvider>
    </ColorModeContext.Provider>
  );
};

export default App;
