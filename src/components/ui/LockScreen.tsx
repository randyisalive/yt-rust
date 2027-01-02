import { useCallback, useEffect, useState } from "react";
import BackspaceOutlinedIcon from "@mui/icons-material/BackspaceOutlined";
import LockIcon from "@mui/icons-material/Lock";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { handleWindowDragDoubleClick, handleWindowDragMouseDown } from "../../lib/windowDrag";

interface LockScreenProps {
  mode: "pin" | "password" | string;
  error: string | null;
  unlocking: boolean;
  onUnlock: (secret: string) => void;
}

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function LockScreen({ mode, error, unlocking, onUnlock }: LockScreenProps) {
  const isPin = mode === "pin";
  const [value, setValue] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const submit = useCallback(
    (secret: string) => {
      const trimmed = secret.trim();
      if (!trimmed || unlocking) return;
      onUnlock(trimmed);
    },
    [onUnlock, unlocking],
  );

  useEffect(() => {
    if (error) {
      setValue("");
    }
  }, [error]);

  useEffect(() => {
    if (!isPin) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setValue((prev) => (prev.length < 8 ? prev + e.key : prev));
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setValue((prev) => prev.slice(0, -1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        submit(value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setValue("");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPin, value, submit]);

  const dotCount = Math.max(4, value.length);

  const digitKeySx = (t: import("@mui/material/styles").Theme) => ({
    height: 56,
    minWidth: 0,
    borderRadius: "14px",
    fontSize: 20,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    color: "text.primary",
    bgcolor: "background.card",
    border: "1px solid",
    borderColor: "divider",
    transition: "background-color 120ms ease, border-color 120ms ease, transform 90ms ease",
    "&:hover": {
      bgcolor: "action.hover",
      borderColor: "rgba(255, 255, 255, 0.18)",
    },
    "&:active": {
      transform: "scale(0.96)",
      bgcolor: "action.selected",
    },
    ...t.applyStyles("light", {
      bgcolor: "background.elevated",
      "&:hover": {
        bgcolor: "action.hover",
        borderColor: "rgba(0, 0, 0, 0.18)",
      },
    }),
  });

  const errorBanner = error ? (
    <Box
      role="alert"
      sx={{
        width: "100%",
        px: 1.5,
        py: 0.75,
        borderRadius: "10px",
        bgcolor: "rgba(239, 68, 68, 0.12)",
        border: "1px solid rgba(239, 68, 68, 0.28)",
        color: "error.main",
        fontSize: 12.5,
        fontWeight: 500,
        textAlign: "center",
      }}
    >
      {error}
    </Box>
  ) : null;

  return (
    <Box
      role="dialog"
      aria-modal="true"
      aria-label="yt-rust Locked"
      sx={(t) => ({
        position: "fixed",
        inset: 0,
        zIndex: t.zIndex.modal + 10,
        bgcolor: "background.default",
        backgroundImage:
          "radial-gradient(560px circle at 50% 22%, rgba(255, 0, 51, 0.10), transparent 68%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 3,
        ...t.applyStyles("light", {
          backgroundImage:
            "radial-gradient(560px circle at 50% 22%, rgba(230, 0, 46, 0.06), transparent 68%)",
        }),
      })}
    >
      <Box
        data-tauri-drag-region
        onMouseDown={handleWindowDragMouseDown}
        onDoubleClick={handleWindowDragDoubleClick}
        sx={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: 36,
        }}
      />

      <Paper
        variant="outlined"
        sx={(t) => ({
          width: "100%",
          maxWidth: 364,
          px: { xs: 3, sm: 4 },
          py: 4,
          borderRadius: "20px",
          bgcolor: "background.paper",
          border: "1px solid",
          borderColor: "divider",
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.45)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: 1.5,
          ...t.applyStyles("light", {
            boxShadow: "0 20px 48px rgba(0, 0, 0, 0.08)",
          }),
        })}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.75 }}>
          <Box
            sx={{
              width: 28,
              height: 20,
              borderRadius: "6px",
              bgcolor: "primary.main",
              color: "primary.contrastText",
              boxShadow: "0 4px 12px rgba(255, 0, 51, 0.30)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <PlayArrowIcon sx={{ fontSize: 15 }} />
          </Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, letterSpacing: "-0.02em" }}>
            yt-rust
          </Typography>
        </Stack>

        <Box
          sx={(t) => ({
            width: 54,
            height: 54,
            borderRadius: "50%",
            bgcolor: "rgba(255, 0, 51, 0.12)",
            border: "1px solid rgba(255, 0, 51, 0.24)",
            display: "grid",
            placeItems: "center",
            color: "primary.main",
            mb: 0.25,
            ...t.applyStyles("light", {
              bgcolor: "rgba(230, 0, 46, 0.09)",
              borderColor: "rgba(230, 0, 46, 0.20)",
            }),
          })}
        >
          <LockIcon sx={{ fontSize: 24 }} />
        </Box>

        <Box sx={{ mb: 0.5 }}>
          <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: "-0.02em", mb: 0.5 }}>
            Locked
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
            {isPin ? "Enter your PIN to access yt-rust" : "Enter your password to access yt-rust"}
          </Typography>
        </Box>

        {isPin ? (
          <Stack spacing={2} sx={{ alignItems: "center", width: "100%" }}>
            <Stack
              direction="row"
              spacing={1.75}
              aria-label={`${value.length} digits entered`}
              sx={{ py: 0.75 }}
            >
              {Array.from({ length: dotCount }).map((_, idx) => {
                const filled = idx < value.length;
                return (
                  <Box
                    key={idx}
                    sx={(t) => ({
                      width: 12,
                      height: 12,
                      borderRadius: "50%",
                      border: "1.5px solid",
                      borderColor: filled ? "primary.main" : "rgba(255, 255, 255, 0.22)",
                      bgcolor: filled ? "primary.main" : "action.hover",
                      transform: filled ? "scale(1.15)" : "scale(1)",
                      boxShadow: filled ? "0 0 10px rgba(255, 0, 51, 0.45)" : "none",
                      transition: "all 120ms ease",
                      ...(!filled &&
                        t.applyStyles("light", {
                          borderColor: "rgba(0, 0, 0, 0.22)",
                        })),
                    })}
                  />
                );
              })}
            </Stack>

            {errorBanner}

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 76px)",
                gap: "10px",
                justifyContent: "center",
              }}
            >
              {KEYPAD_DIGITS.map((digit) => (
                <Button
                  key={digit}
                  variant="text"
                  disabled={unlocking}
                  onClick={() => setValue((prev) => (prev.length < 8 ? prev + digit : prev))}
                  sx={digitKeySx}
                >
                  {digit}
                </Button>
              ))}
              <Button
                variant="text"
                disabled={unlocking || value.length === 0}
                onClick={() => setValue((prev) => prev.slice(0, -1))}
                aria-label="Backspace"
                sx={{
                  height: 56,
                  minWidth: 0,
                  borderRadius: "14px",
                  color: "text.secondary",
                  border: "1px solid transparent",
                  bgcolor: "transparent",
                  transition: "background-color 120ms ease, border-color 120ms ease, color 120ms ease",
                  "&:hover": {
                    bgcolor: "action.hover",
                    borderColor: "divider",
                    color: "text.primary",
                  },
                  "&.Mui-disabled": {
                    color: "text.disabled",
                    opacity: 0.45,
                  },
                }}
              >
                <BackspaceOutlinedIcon fontSize="small" />
              </Button>
              <Button
                variant="text"
                disabled={unlocking}
                onClick={() => setValue((prev) => (prev.length < 8 ? prev + "0" : prev))}
                sx={digitKeySx}
              >
                0
              </Button>
              <Button
                variant="contained"
                color="primary"
                disabled={unlocking || value.length < 4}
                onClick={() => submit(value)}
                sx={{
                  height: 56,
                  minWidth: 0,
                  borderRadius: "14px",
                  fontSize: 15,
                  fontWeight: 700,
                  bgcolor: "primary.main",
                  color: "primary.contrastText",
                  boxShadow: "0 6px 18px rgba(255, 0, 51, 0.28)",
                  transition: "background-color 120ms ease, box-shadow 120ms ease, transform 90ms ease",
                  "&:hover": {
                    bgcolor: "primary.dark",
                  },
                  "&:active": {
                    transform: "scale(0.96)",
                  },
                  "&.Mui-disabled": {
                    bgcolor: "action.disabledBackground",
                    color: "text.disabled",
                    border: "1px solid",
                    borderColor: "divider",
                    boxShadow: "none",
                  },
                }}
              >
                {unlocking ? "…" : "OK"}
              </Button>
            </Box>

            <Typography variant="caption" sx={{ color: "text.disabled", fontSize: 11.5, pt: 0.25 }}>
              Use keyboard digits · Enter to unlock
            </Typography>
          </Stack>
        ) : (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              submit(value);
            }}
            sx={{ width: "100%", display: "flex", flexDirection: "column", gap: 1.5, mt: 0.5 }}
          >
            <TextField
              fullWidth
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              value={value}
              autoFocus
              disabled={unlocking}
              onChange={(e) => setValue(e.target.value)}
              sx={{
                "& .MuiOutlinedInput-root": {
                  borderRadius: "12px",
                },
              }}
              slotProps={{
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        size="small"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? (
                          <VisibilityOffIcon fontSize="small" />
                        ) : (
                          <VisibilityIcon fontSize="small" />
                        )}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />

            {errorBanner}

            <Button
              type="submit"
              variant="contained"
              color="primary"
              size="large"
              fullWidth
              disabled={unlocking || value.trim().length < 4}
              sx={{
                height: 46,
                borderRadius: "12px",
                fontWeight: 700,
                boxShadow: "0 6px 18px rgba(255, 0, 51, 0.28)",
                "&.Mui-disabled": {
                  bgcolor: "action.disabledBackground",
                  color: "text.disabled",
                  border: "1px solid",
                  borderColor: "divider",
                  boxShadow: "none",
                },
              }}
            >
              {unlocking ? "Unlocking…" : "Unlock"}
            </Button>
          </Box>
        )}
      </Paper>
    </Box>
  );
}
