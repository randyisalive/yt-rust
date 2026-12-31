import { useEffect, useState } from "react";
import CloseIcon from "@mui/icons-material/Close";
import KeyOutlinedIcon from "@mui/icons-material/KeyOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { FONT_MONO } from "../../theme";

interface ImportCookiesModalProps {
  open: boolean;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
  onSubmit: (cookieHeader: string) => void;
}

export function ImportCookiesModal({
  open,
  loading = false,
  error = null,
  onClose,
  onSubmit,
}: ImportCookiesModalProps) {
  const [cookieText, setCookieText] = useState("");

  useEffect(() => {
    if (!open) setCookieText("");
  }, [open]);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pr: 6 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: 2,
              bgcolor: "action.hover",
              color: "primary.main",
              display: "grid",
              placeItems: "center",
              flexShrink: 0,
            }}
          >
            <KeyOutlinedIcon fontSize="small" />
          </Box>
          <Box>
            <Typography variant="subtitle1" component="span" sx={{ fontWeight: 700, display: "block" }}>
              Connect YouTube Account
            </Typography>
            <Typography variant="caption" color="text.secondary" component="span">
              In server / browser mode, paste your YouTube <code>Cookie</code> header to add an
              account. It is stored with owner-only permissions inside <code>/data/sessions.json</code>.
            </Typography>
          </Box>
        </Stack>
        <IconButton
          onClick={onClose}
          aria-label="Close"
          size="small"
          sx={{ position: "absolute", right: 12, top: 12 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <Box component="ol" sx={{ m: 0, pl: 2.5, fontSize: 13, color: "text.secondary", display: "flex", flexDirection: "column", gap: 0.75 }}>
          <li>Open <strong>youtube.com</strong> in your browser while signed in.</li>
          <li>Open DevTools → <strong>Network</strong> → click any request to <code>youtube.com</code>.</li>
          <li>Copy the value of the <code>Cookie</code> request header and paste it below.</li>
        </Box>

        <TextField
          multiline
          rows={4}
          fullWidth
          placeholder="SAPISID=...; SID=...; HSID=...; SSID=..."
          value={cookieText}
          onChange={(e) => setCookieText(e.target.value)}
          slotProps={{
            input: {
              sx: { fontFamily: FONT_MONO, fontSize: 12.5 },
            },
          }}
        />

        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button color="inherit" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="primary"
          disabled={loading || !cookieText.trim()}
          onClick={() => onSubmit(cookieText.trim())}
        >
          {loading ? "Connecting..." : "Save Account"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
