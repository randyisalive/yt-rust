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

  return (
    <Box
      role="dialog"
      aria-modal="true"
      aria-label="yt-rust Locked"
      sx={{
        position: "fixed",
        inset: 0,
        zIndex: (t) => t.zIndex.modal + 10,
        bgcolor: "background.default",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        p: 3,
      }}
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
        sx={{
          width: "100%",
          maxWidth: 380,
          p: 4,
          borderRadius: 4,
          bgcolor: "background.paper",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: 1.5,
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
          <Box
            sx={{
              width: 26,
              height: 20,
              borderRadius: 1.5,
              bgcolor: "primary.main",
              color: "primary.contrastText",
              display: "grid",
              placeItems: "center",
            }}
          >
            <PlayArrowIcon sx={{ fontSize: 16 }} />
          </Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            yt-rust
          </Typography>
        </Stack>

        <Box
          sx={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            bgcolor: "action.hover",
            display: "grid",
            placeItems: "center",
            color: "primary.main",
            mb: 0.5,
          }}
        >
          <LockIcon />
        </Box>

        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          Locked
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {isPin ? "Enter your PIN to access yt-rust" : "Enter your password to access yt-rust"}
        </Typography>

        {isPin ? (
          <Stack spacing={2} sx={{ alignItems: "center", width: "100%" }}>
            <Stack
              direction="row"
              spacing={1.5}
              aria-label={`${value.length} digits entered`}
              sx={{ py: 1 }}
            >
              {Array.from({ length: dotCount }).map((_, idx) => (
                <Box
                  key={idx}
                  sx={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    border: 2,
                    borderColor: idx < value.length ? "primary.main" : "divider",
                    bgcolor: idx < value.length ? "primary.main" : "transparent",
                    transition: "all 120ms ease",
                  }}
                />
              ))}
            </Stack>

            {error && (
              <Typography variant="caption" color="error.main">
                {error}
              </Typography>
            )}

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 68px)",
                gap: 1.25,
                justifyContent: "center",
              }}
            >
              {KEYPAD_DIGITS.map((digit) => (
                <Button
                  key={digit}
                  variant="outlined"
                  color="inherit"
                  disabled={unlocking}
                  onClick={() => setValue((prev) => (prev.length < 8 ? prev + digit : prev))}
                  sx={{ height: 56, borderRadius: 3, fontSize: 18, fontWeight: 600 }}
                >
                  {digit}
                </Button>
              ))}
              <Button
                variant="text"
                color="inherit"
                disabled={unlocking || value.length === 0}
                onClick={() => setValue((prev) => prev.slice(0, -1))}
                aria-label="Backspace"
                sx={{ height: 56, borderRadius: 3 }}
              >
                <BackspaceOutlinedIcon fontSize="small" />
              </Button>
              <Button
                variant="outlined"
                color="inherit"
                disabled={unlocking}
                onClick={() => setValue((prev) => (prev.length < 8 ? prev + "0" : prev))}
                sx={{ height: 56, borderRadius: 3, fontSize: 18, fontWeight: 600 }}
              >
                0
              </Button>
              <Button
                variant="contained"
                color="primary"
                disabled={unlocking || value.length < 4}
                onClick={() => submit(value)}
                sx={{ height: 56, borderRadius: 3, fontWeight: 700 }}
              >
                {unlocking ? "…" : "OK"}
              </Button>
            </Box>
          </Stack>
        ) : (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              submit(value);
            }}
            sx={{ width: "100%", display: "flex", flexDirection: "column", gap: 1.5 }}
          >
            <TextField
              fullWidth
              type={showPassword ? "text" : "password"}
              placeholder="Password"
              value={value}
              autoFocus
              disabled={unlocking}
              onChange={(e) => setValue(e.target.value)}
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

            {error && (
              <Typography variant="caption" color="error.main">
                {error}
              </Typography>
            )}

            <Button
              type="submit"
              variant="contained"
              color="primary"
              size="large"
              fullWidth
              disabled={unlocking || value.trim().length < 4}
            >
              {unlocking ? "Unlocking…" : "Unlock"}
            </Button>
          </Box>
        )}
      </Paper>
    </Box>
  );
}
