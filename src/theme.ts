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
          borderRadius: "10px",
          transition:
            "background-color 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease, transform 90ms ease",
          "&:active:not(.Mui-disabled)": {
            transform: "scale(0.97)",
          },
        },
        outlined: ({ theme: t }) => ({
          backgroundColor: t.vars.palette.background.card,
          border: `1px solid ${t.vars.palette.divider}`,
          color: t.vars.palette.text.primary,
          "&:hover": {
            backgroundColor: t.vars.palette.action.hover,
            borderColor: "rgba(255, 255, 255, 0.20)",
          },
          "&:active": {
            backgroundColor: t.vars.palette.action.selected,
          },
          "&.Mui-disabled": {
            backgroundColor: t.vars.palette.action.disabledBackground,
            borderColor: t.vars.palette.divider,
            color: t.vars.palette.text.disabled,
          },
          ...t.applyStyles("light", {
            backgroundColor: t.vars.palette.background.elevated,
            borderColor: t.vars.palette.divider,
            color: t.vars.palette.text.primary,
            "&:hover": {
              backgroundColor: t.vars.palette.action.hover,
              borderColor: "rgba(0, 0, 0, 0.20)",
            },
            "&:active": {
              backgroundColor: t.vars.palette.action.selected,
            },
          }),
        }),
        contained: ({ theme: t }) => ({
          "&.Mui-disabled": {
            backgroundColor: t.vars.palette.action.disabledBackground,
            border: `1px solid ${t.vars.palette.divider}`,
            color: t.vars.palette.text.disabled,
          },
        }),
      },
      variants: [
        {
          props: { variant: "outlined", color: "inherit" },
          style: ({ theme: t }) => ({
            backgroundColor: t.vars.palette.background.card,
            border: `1px solid ${t.vars.palette.divider}`,
            color: t.vars.palette.text.primary,
            "&:hover": {
              backgroundColor: t.vars.palette.action.hover,
              borderColor: "rgba(255, 255, 255, 0.20)",
            },
            "&:active": {
              backgroundColor: t.vars.palette.action.selected,
            },
            "&.Mui-disabled": {
              backgroundColor: t.vars.palette.action.disabledBackground,
              borderColor: t.vars.palette.divider,
              color: t.vars.palette.text.disabled,
            },
            ...t.applyStyles("light", {
              backgroundColor: t.vars.palette.background.elevated,
              borderColor: t.vars.palette.divider,
              color: t.vars.palette.text.primary,
              "&:hover": {
                backgroundColor: t.vars.palette.action.hover,
                borderColor: "rgba(0, 0, 0, 0.20)",
              },
              "&:active": {
                backgroundColor: t.vars.palette.action.selected,
              },
            }),
          }),
        },
        {
          props: { variant: "outlined", color: "primary" },
          style: ({ theme: t }) => ({
            backgroundColor: t.vars.palette.background.card,
            border: `1px solid ${t.vars.palette.divider}`,
            color: t.vars.palette.text.primary,
            "&:hover": {
              backgroundColor: t.vars.palette.action.hover,
              borderColor: "rgba(255, 255, 255, 0.20)",
            },
            "&:active": {
              backgroundColor: t.vars.palette.action.selected,
            },
            "&.Mui-disabled": {
              backgroundColor: t.vars.palette.action.disabledBackground,
              borderColor: t.vars.palette.divider,
              color: t.vars.palette.text.disabled,
            },
            ...t.applyStyles("light", {
              backgroundColor: t.vars.palette.background.elevated,
              borderColor: t.vars.palette.divider,
              color: t.vars.palette.text.primary,
              "&:hover": {
                backgroundColor: t.vars.palette.action.hover,
                borderColor: "rgba(0, 0, 0, 0.20)",
              },
              "&:active": {
                backgroundColor: t.vars.palette.action.selected,
              },
            }),
          }),
        },
        {
          props: { variant: "outlined", color: "error" },
          style: ({ theme: t }) => ({
            backgroundColor: "rgba(239, 68, 68, 0.10)",
            border: "1px solid rgba(239, 68, 68, 0.28)",
            color: t.vars.palette.error.main,
            "&:hover": {
              backgroundColor: "rgba(239, 68, 68, 0.16)",
              borderColor: "rgba(239, 68, 68, 0.45)",
            },
          }),
        },
        {
          props: { variant: "outlined", color: "warning" },
          style: ({ theme: t }) => ({
            backgroundColor: "rgba(245, 158, 11, 0.10)",
            border: "1px solid rgba(245, 158, 11, 0.28)",
            color: t.vars.palette.warning.main,
            "&:hover": {
              backgroundColor: "rgba(245, 158, 11, 0.16)",
              borderColor: "rgba(245, 158, 11, 0.45)",
            },
          }),
        },
        {
          props: { variant: "outlined", color: "success" },
          style: ({ theme: t }) => ({
            backgroundColor: "rgba(34, 197, 94, 0.10)",
            border: "1px solid rgba(34, 197, 94, 0.28)",
            color: t.vars.palette.success.main,
            "&:hover": {
              backgroundColor: "rgba(34, 197, 94, 0.16)",
              borderColor: "rgba(34, 197, 94, 0.45)",
            },
          }),
        },
        {
          props: { variant: "outlined", color: "info" },
          style: ({ theme: t }) => ({
            backgroundColor: "rgba(56, 189, 248, 0.10)",
            border: "1px solid rgba(56, 189, 248, 0.28)",
            color: t.vars.palette.info.main,
            "&:hover": {
              backgroundColor: "rgba(56, 189, 248, 0.16)",
              borderColor: "rgba(56, 189, 248, 0.45)",
            },
          }),
        },
      ],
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
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: "10px",
          backgroundColor: "rgba(255, 255, 255, 0.04)",
          transition: "background-color 140ms ease, box-shadow 140ms ease",
          "& .MuiOutlinedInput-notchedOutline": {
            borderColor: t.vars.palette.divider,
            borderWidth: "1px",
            transition: "border-color 140ms ease",
          },
          "&:hover:not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline": {
            borderColor: "rgba(255, 255, 255, 0.24)",
          },
          "&.Mui-focused:not(.Mui-error)": {
            backgroundColor: "rgba(255, 255, 255, 0.06)",
            boxShadow: "0 0 0 3px rgba(255, 255, 255, 0.08)",
            "& .MuiOutlinedInput-notchedOutline": {
              borderColor: "rgba(255, 255, 255, 0.42)",
              borderWidth: "1px",
            },
          },
          "&.Mui-error": {
            "& .MuiOutlinedInput-notchedOutline": {
              borderColor: t.vars.palette.error.main,
              borderWidth: "1px",
            },
            "&.Mui-focused": {
              boxShadow: "0 0 0 3px rgba(239, 68, 68, 0.14)",
            },
          },
          "& input::placeholder, & textarea::placeholder": {
            color: t.vars.palette.text.secondary,
            opacity: 0.72,
          },
          ...t.applyStyles("light", {
            backgroundColor: "rgba(0, 0, 0, 0.025)",
            "&:hover:not(.Mui-disabled):not(.Mui-error) .MuiOutlinedInput-notchedOutline": {
              borderColor: "rgba(0, 0, 0, 0.26)",
            },
            "&.Mui-focused:not(.Mui-error)": {
              backgroundColor: "#ffffff",
              boxShadow: "0 0 0 3px rgba(15, 15, 15, 0.07)",
              "& .MuiOutlinedInput-notchedOutline": {
                borderColor: "rgba(15, 15, 15, 0.45)",
                borderWidth: "1px",
              },
            },
          }),
        }),
      },
    },
    MuiInputLabel: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          color: t.vars.palette.text.secondary,
          fontSize: "0.875rem",
          "&.Mui-focused:not(.Mui-error)": {
            color: t.vars.palette.text.primary,
          },
        }),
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
