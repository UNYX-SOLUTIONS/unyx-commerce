import type { ReactNode } from "react";
import { Construction } from "lucide-react";

import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import StatusBadge from "@/components/common/StatusBadge";
import { useTenant } from "@/hooks/useTenant";

export interface ModulePlaceholderPageProps {
  title: string;
  group: string;
  description: ReactNode;
}

export default function ModulePlaceholderPage({
  title,
  group,
  description,
}: ModulePlaceholderPageProps) {
  const { activeTenant } = useTenant();

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title={title}
        subtitle={`${group} · Estructura inicial de UNYX Commerce`}
        action={<StatusBadge status="Pendiente" />}
      />

      <Card hover={false} className="p-6">
        <div className="flex flex-col items-start gap-5 sm:flex-row">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400">
            <Construction className="h-6 w-6" aria-hidden="true" />
          </span>

          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                Módulo pendiente de implementación
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                {description}
              </p>
            </div>

            <InfoBadge variant="warning">
              Esta ventana no ejecuta operaciones reales ni almacena información
              todavía. Su funcionalidad se desarrollará en una fase posterior,
              manteniendo la identidad visual y la arquitectura multicliente de
              UNYX Commerce.
            </InfoBadge>

            {activeTenant && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cliente seleccionado:{" "}
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  {activeTenant.name}
                </span>
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
