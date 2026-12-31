import { createTheme } from "@mui/material/styles";

declare module "@mui/material/styles" {
  interface TypeBackground {
    card: string;
    elevated: string;
  }
}

export const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif';
export const FONT_MONO =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

export const theme = createTheme({
  cssVariables: {
    colorSchemeSelector: "data-mui-color-scheme",
  },
  colorSchemes: {
    dark: {
      palette: {
        mode: "dark",
        primary: {
          main: "#ff0033",
          light: "#ff335c",
          dark: "#cc0029",
          contrastText: "#ffffff",
        },
        secondary: {
          main: "#a1a1aa",
          contrastText: "#0f0f0f",
        },
        success: {
          main: "#22c55e",
        },
        warning: {
          main: "#f59e0b",
        },
        error: {
          main: "#ef4444",
        },
        info: {
          main: "#38bdf8",
        },
        background: {
          default: "#0f0f0f",
          paper: "#161616",
          card: "#1b1b1b",
          elevated: "#161616",
        },
        text: {
          primary: "#f1f1f1",
          secondary: "#a1a1a1",
        },
        divider: "#2a2a2a",
        action: {
          hover: "rgba(255, 255, 255, 0.08)",
          selected: "rgba(255, 255, 255, 0.12)",
          disabledBackground: "rgba(255, 255, 255, 0.08)",
        },
      },
    },
    light: {
      palette: {
        mode: "light",
        primary: {
          main: "#e6002e",
          light: "#ff335c",
          dark: "#b80024",
          contrastText: "#ffffff",
        },
        secondary: {
          main: "#52525b",
          contrastText: "#ffffff",
        },
        success: {
          main: "#16a34a",
        },
        warning: {
          main: "#d97706",
        },
        error: {
          main: "#dc2626",
        },
        info: {
          main: "#0284c7",
        },
        background: {
          default: "#f8f8f9",
          paper: "#ffffff",
          card: "#ffffff",
          elevated: "#f2f2f4",
        },
        text: {
          primary: "#0f0f0f",
          secondary: "#606060",
        },
        divider: "#e2e2e5",
        action: {
          hover: "rgba(0, 0, 0, 0.05)",
          selected: "rgba(0, 0, 0, 0.09)",
          disabledBackground: "rgba(0, 0, 0, 0.06)",
        },
      },
    },
  },
  breakpoints: {
    values: {
      xs: 0,
      sm: 560,
      md: 768,
      lg: 1024,
      xl: 1440,
    },
  },
  shape: {
    borderRadius: 12,
  },
  typography: {
    fontFamily: FONT_SANS,
    button: {
      textTransform: "none",
      fontWeight: 600,
    },
    h1: { fontWeight: 700, letterSpacing: "-0.02em" },
    h2: { fontWeight: 700, letterSpacing: "-0.015em" },
    h3: { fontWeight: 650, letterSpacing: "-0.01em" },
    h4: { fontWeight: 650 },
    h5: { fontWeight: 600 },
    h6: { fontWeight: 600 },
  },
  zIndex: {
    mobileStepper: 1000,
    fab: 1050,
    speedDial: 1050,
    appBar: 1100,
    drawer: 1200,
    modal: 1300,
    snackbar: 1400,
    tooltip: 1500,
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: (themeParam) => ({
        "html, body, #root": {
          height: "100%",
          margin: 0,
          padding: 0,
          WebkitFontSmoothing: "antialiased",
        },
        "button, a": {
          WebkitTapHighlightColor: "transparent",
        },
        "html.pip-window-root, body.pip-window-root": {
          backgroundColor: "transparent !important",
          overflow: "hidden",
          userSelect: "none",
          WebkitUserSelect: "none",
        },
        "*": {
          boxSizing: "border-box",
          scrollbarColor: `${themeParam.vars.palette.divider} transparent`,
        },
      }),
    },
    MuiButton: {
      defaultProps: {
        disableElevation: true,
      },
      styleOverrides: {
        root: {
          borderRadius: 10,
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
        },
      },
    },
    MuiPaper: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
      },
    },
    MuiCard: {
      defaultProps: {
        elevation: 0,
      },
      styleOverrides: {
        root: ({ theme: t }) => ({
          border: `1px solid ${t.vars.palette.divider}`,
          backgroundImage: "none",
        }),
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: ({ theme: t }) => ({
          borderRadius: 16,
          border: `1px solid ${t.vars.palette.divider}`,
          backgroundImage: "none",
        }),
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: ({ theme: t }) => ({
          borderRadius: 12,
          border: `1px solid ${t.vars.palette.divider}`,
          backgroundImage: "none",
        }),
      },
    },
    MuiTooltip: {
      defaultProps: {
        enterDelay: 350,
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 500,
        },
        sizeSmall: {
          height: 28,
          "& .MuiChip-label": {
            paddingLeft: 10,
            paddingRight: 10,
          },
          "& .MuiChip-icon": {
            marginLeft: 9,
            marginRight: -3,
          },
        },
        sizeMedium: {
          height: 34,
          fontSize: 13,
          "& .MuiChip-label": {
            paddingLeft: 13,
            paddingRight: 13,
          },
          "& .MuiChip-icon": {
            marginLeft: 12,
            marginRight: -4,
          },
        },
      },
    },
  },
});
