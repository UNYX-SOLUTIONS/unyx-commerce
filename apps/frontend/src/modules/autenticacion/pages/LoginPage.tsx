import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Navigate, useNavigate } from "react-router-dom";
import { loginSchema, type LoginInput } from "@unyx-commerce/shared-schemas";

import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/utils/apiError";

import ActionButton from "@/components/common/ActionButton";
import InputField from "@/components/common/InputField";

export default function LoginPage() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const { login, user, loading } = useAuth();
  const { showError, showSuccess } = useToast();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);

  if (!loading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  const onSubmit = async (values: LoginInput) => {
    setSubmitting(true);
    try {
      const loggedUser = await login(values);
      showSuccess(`Bienvenido, ${loggedUser.name || loggedUser.email}`);
      navigate("/dashboard", { replace: true });
    } catch (error) {
      showError(getApiErrorMessage(error, "No fue posible iniciar sesión"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-slate-100 p-4 dark:bg-slate-800">
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="w-full max-w-sm space-y-4 rounded-xl bg-white p-6 shadow dark:bg-slate-900"
      >
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-blue-500">
            UNYX Solutions
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-slate-950 dark:text-slate-100">
            UNYX Commerce
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Acceso a la plataforma multicliente.
          </p>
        </div>

        <InputField
          label="Correo"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />

        <InputField
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register("password")}
        />

        <ActionButton
          label={submitting ? "Ingresando..." : "Ingresar"}
          disabled={submitting}
          className="w-full"
          type="submit"
        />
      </form>
    </main>
  );
}
