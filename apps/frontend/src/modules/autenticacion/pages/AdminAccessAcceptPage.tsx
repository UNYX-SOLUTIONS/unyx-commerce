import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, KeyRound, ShieldCheck } from "lucide-react";
import Card from "@/components/common/Card";
import InputField from "@/components/common/InputField";
import InfoBadge from "@/components/common/InfoBadge";
import ActionButton from "@/components/common/ActionButton";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";
import { acceptAdminAccess } from "@/modules/clientes/services/tenantService";

export default function AdminAccessAcceptPage() {
  // El token de activación/restablecimiento es de alcance limitado (no es JWT de sesión) y se
  // conserva solo en memoria; se retira de la barra de direcciones/historial para evitar filtraciones.
  const [token] = useState(() => new URLSearchParams(window.location.search).get("token") ?? "");
  const { showError } = useToast();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ email: string; message: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (token && window.location.search) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [token]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (!token) { setError("El enlace no contiene un token válido. Solicita un nuevo enlace al SUPER_ADMIN."); return; }
    if (password.length < 12) { setError("La contraseña debe tener al menos 12 caracteres."); return; }
    if (password !== confirmPassword) { setError("La confirmación no coincide con la contraseña."); return; }
    try {
      setSaving(true);
      const result = await acceptAdminAccess({ token, password });
      setDone(result);
    } catch (submitError) {
      const message = getApiErrorMessage(submitError, "No fue posible activar el acceso.");
      setError(message);
      showError(message);
    } finally { setSaving(false); }
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-12 dark:bg-slate-950">
      <div className="mx-auto w-full max-w-lg space-y-4">
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="UNYX Solutions" className="h-8 w-auto" />
          <span className="rounded-md bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-600">Commerce</span>
        </div>
        <Card hover={false} className="p-6">
          {done ? (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">Acceso activado</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300">{done.message}</p>
              <p className="text-xs text-slate-500">Cuenta: {done.email}</p>
              <Link to="/login" className="inline-flex w-full items-center justify-center rounded-lg bg-blue-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-600">Ir a iniciar sesión</Link>
            </div>
          ) : (
            <form onSubmit={(event) => void submit(event)} className="space-y-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-1 h-6 w-6 text-blue-600" />
                <div>
                  <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">Activar acceso administrativo</h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Establece tu contraseña personal mediante el enlace de un solo uso entregado por el SUPER_ADMIN. No se utilizan contraseñas predeterminadas.</p>
                </div>
              </div>
              {!token && <InfoBadge variant="error">Falta el token del enlace. Solicita un nuevo enlace de activación o restablecimiento.</InfoBadge>}
              {error && <InfoBadge variant="error">{error}</InfoBadge>}
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">Requisitos: mínimo 12 caracteres, máximo 72 bytes, al menos una mayúscula, una minúscula y un número; sin caracteres de control.</p>
              <InputField label="Nueva contraseña" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
              <InputField label="Confirmar contraseña" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
              <ActionButton type="submit" className="w-full" disabled={saving || !token}><KeyRound className="h-4 w-4" />{saving ? "Procesando..." : "Establecer contraseña y activar"}</ActionButton>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
