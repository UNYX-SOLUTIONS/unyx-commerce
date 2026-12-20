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
        Selecciona un cliente con sitio web activo en el selector superior para
        administrar el contenido del CMS.
      </InfoBadge>
    </div>
  );
}
