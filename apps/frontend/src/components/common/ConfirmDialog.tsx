import type { ReactNode } from "react";
import Modal from "./Modal";
import ActionButton from "./ActionButton";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "danger",
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title={title} size="sm">
      <div className="space-y-4">
        <div className="text-sm leading-6 text-slate-600 dark:text-slate-300">{message}</div>
        <div className="flex justify-end gap-2">
          <ActionButton variant="secondary" onClick={onClose} disabled={busy}>{cancelLabel}</ActionButton>
          <ActionButton variant={tone} onClick={() => void onConfirm()} disabled={busy}>{busy ? "Procesando…" : confirmLabel}</ActionButton>
        </div>
      </div>
    </Modal>
  );
}
