import { PageHeader } from "@/components/common";
import InfoBadge from "@/components/common/InfoBadge";

export interface CmsNoSiteProps {
  title: string;
}

export default function CmsNoSite({ title }: CmsNoSiteProps) {
  return (
    <div className="w-full space-y-6">
      <PageHeader title={title} subtitle="Contenido del sitio web" />
      <InfoBadge variant="warning">
        Selecciona un cliente y un sitio web en el selector superior para continuar. Si el cliente aún no tiene sitios, créalo desde Clientes → Gestionar → Nuevo sitio; si el módulo correspondiente está deshabilitado, habilítalo en la configuración modular del sitio.
      </InfoBadge>
    </div>
  );
}
