import { Link } from "react-router-dom";
import EmptyState from "@/components/common/EmptyState";
import { Compass } from "lucide-react";

export default function NotFoundPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-4 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <EmptyState
          icon={<Compass className="h-10 w-10 text-slate-300" aria-hidden="true" />}
          title="Página no encontrada"
          description="La ruta solicitada no existe en UNYX Commerce."
          action={
            <Link
              to="/dashboard"
              className="rounded-lg bg-blue-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-600"
            >
              Volver al dashboard
            </Link>
          }
        />
      </div>
    </main>
  );
}
